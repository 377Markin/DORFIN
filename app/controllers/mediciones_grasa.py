"""Historial de grasa corporal en el servidor (docs/arquitectura/perfil.md, 9.3).

La subida es idempotente por `id_cliente`: el teléfono puede reenviar todo su historial cuantas
veces quiera y solo se guardan las mediciones que faltan.
"""
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.medicion_grasa import MedicionGrasa
from app.models.user import User
from app.schemas.grasa import MedicionGrasaRespuesta, SubidaMedicionesGrasa
from app.utils.deps import get_current_user, get_db

router = APIRouter(prefix="/mediciones-grasa", tags=["Grasa corporal"])

# Si otro envío a la vez guarda alguna de las mismas, el índice único rechaza el lote: se vuelve
# a mirar cuáles faltan. Tres vueltas bastan de sobra para un solo usuario.
MAX_INTENTOS = 3


def _ids_existentes(db: Session, usuario_id: int, ids: List[str]) -> 'set[str]':
    # Siempre filtrado por usuario: el id de otra persona nunca cuenta como «ya está».
    if not ids:
        return set()
    filas = (
        db.query(MedicionGrasa.id_cliente)
        .filter(MedicionGrasa.usuario_id == usuario_id, MedicionGrasa.id_cliente.in_(ids))
        .all()
    )
    return {f[0] for f in filas}


def _listar(db: Session, usuario_id: int) -> list:
    mediciones = (
        db.query(MedicionGrasa)
        .filter(MedicionGrasa.usuario_id == usuario_id)
        .order_by(MedicionGrasa.fecha.asc().nulls_first(), MedicionGrasa.id.asc())
        .all()
    )
    return [m.to_dict() for m in mediciones]


@router.get("", response_model=List[MedicionGrasaRespuesta])
def listar_mediciones(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _listar(db, current_user.id)


@router.post("", response_model=List[MedicionGrasaRespuesta])
def subir_mediciones(
    body: SubidaMedicionesGrasa,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Guarda las que no existen (por id_cliente), ignora las repetidas y devuelve todas."""
    unicas = {}
    for m in body.mediciones:
        unicas.setdefault(m.id_cliente, m)   # un id repetido en el mismo envío cuenta una vez

    for _ in range(MAX_INTENTOS):
        existentes = _ids_existentes(db, current_user.id, list(unicas))
        nuevas = [
            MedicionGrasa(usuario_id=current_user.id, **m.model_dump())
            for id_cliente, m in unicas.items() if id_cliente not in existentes
        ]
        if not nuevas:
            return _listar(db, current_user.id)
        db.add_all(nuevas)
        try:
            db.commit()
            return _listar(db, current_user.id)
        except IntegrityError:
            db.rollback()

    raise HTTPException(status_code=409, detail="Otra subida está guardando las mismas mediciones; reinténtalo")
