from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List
from datetime import date

from app.schemas.training import (
    MesocicloCreate, MesocicloUpdate, MesocicloExtender, MesocicloResponse,
    duracion_valida, mensaje_duracion,
)
from app.models.mesociclo import Mesociclo
from app.utils.deps import get_db, get_current_user
from app.utils.zona_horaria import hoy_usuario
from app.utils.mesociclo_estado import estado_mesociclo, estado_tras_extender
from app.models.user import User

router = APIRouter(prefix="/mesociclos", tags=["Mesociclos"])


def _respuesta(meso: Mesociclo, hoy: date) -> dict:
    """El mesociclo con su estado en el «hoy» del usuario (mesociclo-ciclo-de-vida.md, 4)."""
    return {**meso.to_dict(), **estado_mesociclo(meso, hoy)}


@router.get("/", response_model=List[MesocicloResponse])
def list_mesociclos(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    items = (
        db.query(Mesociclo)
        .filter(Mesociclo.usuario_id == current_user.id)
        .order_by(Mesociclo.fecha_inicio.desc())
        .all()
    )
    return [_respuesta(m, hoy) for m in items]


@router.post("/", response_model=MesocicloResponse, status_code=201)
def create_mesociclo(
    body: MesocicloCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    meso = Mesociclo(
        usuario_id=current_user.id,
        fecha_inicio=body.fecha_inicio,
        peso_inicial=body.peso_inicial,
        medidas=body.medidas or {},
        meta=body.meta,
        duracion_semanas=body.duracion_semanas,
        frecuencia_medidas=body.frecuencia_medidas,
    )
    db.add(meso)
    db.commit()
    db.refresh(meso)
    return _respuesta(meso, hoy)


@router.get("/activo", response_model=MesocicloResponse)
def get_active_mesociclo(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    """El mesociclo más reciente del usuario, aunque haya terminado: su estado va en la respuesta
    (terminado, motivo_fin…). Con la misma fecha de inicio gana el último creado (D3: crear otro deja
    el anterior como historial)."""
    meso = (
        db.query(Mesociclo)
        .filter(Mesociclo.usuario_id == current_user.id)
        .order_by(Mesociclo.fecha_inicio.desc(), Mesociclo.id.desc())
        .first()
    )
    if not meso:
        raise HTTPException(status_code=404, detail="No hay mesociclos activos")
    return _respuesta(meso, hoy)


@router.get("/{meso_id}", response_model=MesocicloResponse)
def get_mesociclo(
    meso_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    meso = (
        db.query(Mesociclo)
        .filter(Mesociclo.id == meso_id, Mesociclo.usuario_id == current_user.id)
        .first()
    )
    if not meso:
        raise HTTPException(status_code=404, detail="Mesociclo no encontrado")
    return _respuesta(meso, hoy)

@router.post("/{meso_id}/medidas", response_model=MesocicloResponse)
def agregar_medidas(
    meso_id: int,
    body: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    """Agrega un snapshot de medidas corporales al historial."""
    meso = (
        db.query(Mesociclo)
        .filter(Mesociclo.id == meso_id, Mesociclo.usuario_id == current_user.id)
        .first()
    )
    if not meso:
        raise HTTPException(status_code=404, detail="Mesociclo no encontrado")
    # D2: semanas atrasadas solo mientras el ciclo está en curso; terminado, su historial no cambia.
    estado = estado_mesociclo(meso, hoy)
    if estado["terminado"]:
        ultimo = date.fromisoformat(estado["ultimo_dia"]).strftime("%d-%m-%Y")
        mensaje = ("Este mesociclo ya tiene todas sus semanas registradas."
                   if estado["motivo_fin"] == "registros"
                   else f"Este mesociclo terminó el {ultimo}: ya no se pueden registrar semanas.")
        raise HTTPException(status_code=409, detail=mensaje)

    snapshot = {
        "fecha": str(hoy),  # fecha del usuario, no la del servidor (UTC)
        "semana": body.get("semana", 1),
        "mes": body.get("mes", 1),
        "medidas": body.get("medidas", {}),
    }
    historial = list(meso.historial_medidas or [])
    historial.append(snapshot)
    meso.historial_medidas = historial
    db.commit()
    db.refresh(meso)
    return _respuesta(meso, hoy)

@router.put("/{meso_id}", response_model=MesocicloResponse)
def update_mesociclo(
    meso_id: int,
    body: MesocicloUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    meso = (
        db.query(Mesociclo)
        .filter(Mesociclo.id == meso_id, Mesociclo.usuario_id == current_user.id)
        .first()
    )
    if not meso:
        raise HTTPException(status_code=404, detail="Mesociclo no encontrado")
    frecuencia = body.frecuencia_medidas or meso.frecuencia_medidas
    duracion = body.duracion_semanas or meso.duracion_semanas
    # Las opciones del formulario, o la duración ya guardada (mesociclo.md, 3.1).
    if duracion != meso.duracion_semanas and not duracion_valida(duracion, frecuencia):
        raise HTTPException(status_code=422, detail=[{
            "type": "valor_invalido", "loc": ["body", "duracion_semanas"],
            "msg": mensaje_duracion(frecuencia),
        }])
    meso.fecha_inicio = body.fecha_inicio
    meso.peso_inicial = body.peso_inicial
    meso.medidas = body.medidas or {}
    meso.meta = body.meta or meso.meta
    meso.duracion_semanas = duracion
    meso.frecuencia_medidas = frecuencia
    db.commit()
    db.refresh(meso)
    return _respuesta(meso, hoy)

@router.post("/{meso_id}/extender", response_model=MesocicloResponse)
def extender_mesociclo(
    meso_id: int,
    body: MesocicloExtender,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    """Extiende el mesociclo actual con más semanas y/o cambia el objetivo."""
    meso = (
        db.query(Mesociclo)
        .filter(Mesociclo.id == meso_id, Mesociclo.usuario_id == current_user.id)
        .first()
    )
    if not meso:
        raise HTTPException(status_code=404, detail="Mesociclo no encontrado")
    # Terminado por tiempo, las semanas nuevas también estarían en el pasado: solo queda empezar
    # otro (mesociclo-ciclo-de-vida.md, 11.1). Completado al registrarlo todo, sí se extiende.
    estado = estado_mesociclo(meso, hoy)
    if estado["motivo_fin"] == "tiempo":
        ultimo = date.fromisoformat(estado["ultimo_dia"]).strftime("%d-%m-%Y")
        raise HTTPException(status_code=409, detail=(
            f"Este mesociclo terminó el {ultimo}: ya no se puede extender. Empieza uno nuevo."))
    # Tampoco si con la duración nueva ya habría terminado: quedaría cerrado al instante, sin poder
    # registrar las semanas nuevas. Misma regla que el estado (y que «Extender» en la PWA).
    nuevo = estado_tras_extender(meso, body.semanas_extra, hoy)
    if nuevo["motivo_fin"] == "tiempo":
        ultimo = date.fromisoformat(nuevo["ultimo_dia"]).strftime("%d-%m-%Y")
        raise HTTPException(status_code=409, detail=(
            f"Con {body.semanas_extra} semanas más, este mesociclo habría terminado el {ultimo}: no "
            "podrías registrar las semanas nuevas. Elige más semanas o empieza uno nuevo."))

    meso.duracion_semanas = (meso.duracion_semanas or 12) + body.semanas_extra
    meso.meta = body.meta or meso.meta
    db.commit()
    db.refresh(meso)
    return _respuesta(meso, hoy)