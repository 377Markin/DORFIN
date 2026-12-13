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
from app.models.user import User

router = APIRouter(prefix="/mesociclos", tags=["Mesociclos"])


@router.get("/", response_model=List[MesocicloResponse])
def list_mesociclos(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    items = (
        db.query(Mesociclo)
        .filter(Mesociclo.usuario_id == current_user.id)
        .order_by(Mesociclo.fecha_inicio.desc())
        .all()
    )
    return [m.to_dict() for m in items]


@router.post("/", response_model=MesocicloResponse, status_code=201)
def create_mesociclo(
    body: MesocicloCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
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
    return meso.to_dict()


@router.get("/activo", response_model=MesocicloResponse)
def get_active_mesociclo(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retorna el mesociclo más reciente del usuario."""
    meso = (
        db.query(Mesociclo)
        .filter(Mesociclo.usuario_id == current_user.id)
        .order_by(Mesociclo.fecha_inicio.desc())
        .first()
    )
    if not meso:
        raise HTTPException(status_code=404, detail="No hay mesociclos activos")
    return meso.to_dict()


@router.get("/{meso_id}", response_model=MesocicloResponse)
def get_mesociclo(
    meso_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    meso = (
        db.query(Mesociclo)
        .filter(Mesociclo.id == meso_id, Mesociclo.usuario_id == current_user.id)
        .first()
    )
    if not meso:
        raise HTTPException(status_code=404, detail="Mesociclo no encontrado")
    return meso.to_dict()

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
    return meso.to_dict()

@router.put("/{meso_id}", response_model=MesocicloResponse)
def update_mesociclo(
    meso_id: int,
    body: MesocicloUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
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
    return meso.to_dict()

@router.post("/{meso_id}/extender", response_model=MesocicloResponse)
def extender_mesociclo(
    meso_id: int,
    body: MesocicloExtender,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Extiende el mesociclo actual con más semanas y/o cambia el objetivo."""
    meso = (
        db.query(Mesociclo)
        .filter(Mesociclo.id == meso_id, Mesociclo.usuario_id == current_user.id)
        .first()
    )
    if not meso:
        raise HTTPException(status_code=404, detail="Mesociclo no encontrado")
    
    meso.duracion_semanas = (meso.duracion_semanas or 12) + body.semanas_extra
    meso.meta = body.meta or meso.meta
    db.commit()
    db.refresh(meso)
    return meso.to_dict()