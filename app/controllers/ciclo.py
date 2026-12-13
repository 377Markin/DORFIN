"""Vueltas del ciclo (docs/arquitectura/ciclo-entrenamiento.md, sección 6.3).

- POST /ciclo/completados: un día completado (o un descanso) desde la cola del teléfono, con su
  fecha y un id_cliente. Idempotente: el mismo id_cliente devuelve la fila guardada (200).
- DELETE /ciclo/completados/{id_cliente}: desmarcar, solo en la vuelta que se ve (si no, 409).
- GET /ciclo: la vuelta que se ve, con retraso, estados, tira de días y la vuelta anterior.
"""
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.routine import Routine
from app.models.user import User
from app.schemas.ciclo import CicloResponse, DiaCompletadoCreate, DiaCompletadoResponse
from app.services import ciclo as servicio
from app.utils.deps import get_current_user, get_db
from app.utils.zona_horaria import hoy_usuario

router = APIRouter(prefix="/ciclo", tags=["Ciclo"])


@router.get("", response_model=CicloResponse)
def ver_ciclo(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    return servicio.ciclo_actual(db, current_user.id, hoy)


@router.post("/completados", response_model=DiaCompletadoResponse, status_code=201)
def completar_dia(
    body: DiaCompletadoCreate,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    existente = servicio.buscar(db, current_user.id, body.id_cliente)
    if existente:
        response.status_code = 200
        return existente.to_dict()

    fecha = date.fromisoformat(body.fecha)
    # Un día de margen por la zona horaria; nada del futuro.
    if fecha > hoy + timedelta(days=1):
        raise HTTPException(status_code=422, detail="La fecha no puede ser futura")

    rutina = db.query(Routine).filter(
        Routine.id == body.rutina_id, Routine.usuario_id == current_user.id,
    ).first()
    if not rutina:
        raise HTTPException(status_code=404, detail="Rutina no encontrada")

    fila = servicio.registrar(db, current_user.id, rutina, fecha,
                             body.momento or servicio.ahora_iso(), body.id_cliente)
    try:
        db.commit()
    except IntegrityError:
        # Dos envíos del mismo día completado a la vez: el índice único rechaza el segundo.
        db.rollback()
        existente = servicio.buscar(db, current_user.id, body.id_cliente)
        if not existente:
            raise
        response.status_code = 200
        return existente.to_dict()
    db.refresh(fila)
    return fila.to_dict()


@router.delete("/completados/{id_cliente}", response_model=DiaCompletadoResponse)
def desmarcar_dia(
    id_cliente: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    fila = servicio.buscar(db, current_user.id, id_cliente)
    if not fila:
        raise HTTPException(status_code=404, detail="Día completado no encontrado")
    try:
        servicio.desmarcar(db, current_user.id, fila, hoy)
    except servicio.FueraDeLaVueltaVisible:
        raise HTTPException(status_code=409, detail="Solo se puede desmarcar en la vuelta actual")
    db.commit()
    db.refresh(fila)
    return fila.to_dict()
