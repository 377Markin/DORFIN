from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session
from typing import List
from datetime import date

from app.schemas.training import RoutineCreate, RoutineResponse, PrecargaResponse
from app.controllers.training_logs import clave_nombre, ids_por_nombre, log_resumen
from app.models.routine import Routine
from app.utils.deps import get_db, get_current_user
from app.utils.zona_horaria import hoy_usuario
from app.models.user import User
from app.models.rutina_ejercicio import RutinaEjercicio
from app.models.traininglog import TrainingLog

router = APIRouter(prefix="/rutinas", tags=["Rutinas"])


@router.get("/", response_model=List[RoutineResponse])
def list_routines(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    routines = (
        db.query(Routine)
        .filter(Routine.usuario_id == current_user.id)
        .order_by(Routine.dia)
        .all()
    )
    return [r.to_dict(hoy) for r in routines]


@router.post("/", response_model=RoutineResponse, status_code=201)
def create_routine(
    body: RoutineCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    routine = Routine(
        usuario_id=current_user.id,
        nombre=body.nombre,
        dia=body.dia,
    )
    db.add(routine)
    db.commit()
    db.refresh(routine)
    return routine.to_dict(hoy)


# Antes de /{routine_id}: si no, FastAPI intentaría convertir «precarga» en entero (422).
@router.get("/precarga", response_model=PrecargaResponse)
def precarga(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    """Todo lo que el teléfono necesita sin red para el detalle de cada rutina y la pantalla de
    cada ejercicio, en una petición (docs/arquitectura/lectura-offline.md, sección 13.2).
    Mismas formas que GET /rutinas/{id}, GET /rutinas/{id}/ejercicios/,
    GET /training-logs/ultimo/{id} y el último del historial por nombre.
    Número fijo de consultas, sean cuantos sean los ejercicios."""
    rutinas = (
        db.query(Routine)
        .filter(Routine.usuario_id == current_user.id)
        .order_by(Routine.dia)
        .all()
    )
    ids_rutinas = [r.id for r in rutinas]
    ejercicios = (
        db.query(RutinaEjercicio)
        .filter(RutinaEjercicio.rutina_id.in_(ids_rutinas))
        .order_by(RutinaEjercicio.id)
        .all()
    ) if ids_rutinas else []

    nombres = {e.nombre for e in ejercicios}
    ids_nombre = ids_por_nombre(db, current_user.id, {clave_nombre(n) for n in nombres})
    todos_ids = {e.id for e in ejercicios} | {i for ids in ids_nombre.values() for i in ids}

    # El último registro del usuario de cada ejercicio, en una sola consulta.
    ultimo: dict = {}
    if todos_ids:
        orden = func.row_number().over(
            partition_by=TrainingLog.ejercicio_id,
            order_by=(TrainingLog.fecha.desc(), TrainingLog.id.desc()),
        ).label("orden")
        sub = (
            db.query(TrainingLog.id.label("id"), orden)
            .filter(TrainingLog.usuario_id == current_user.id, TrainingLog.ejercicio_id.in_(todos_ids))
            .subquery()
        )
        for log in db.query(TrainingLog).join(sub, TrainingLog.id == sub.c.id).filter(sub.c.orden == 1).all():
            ultimo[log.ejercicio_id] = log

    def mas_reciente(ids):
        logs = [ultimo[i] for i in ids if i in ultimo]
        return max(logs, key=lambda l: (l.fecha, l.id)) if logs else None

    por_nombre = {}
    for n in nombres:
        log = mas_reciente(ids_nombre[clave_nombre(n)])
        por_nombre[n] = log_resumen(log) if log else None

    por_rutina: dict = {i: [] for i in ids_rutinas}
    for e in ejercicios:
        por_rutina[e.rutina_id].append(e.to_dict())

    return {
        "rutinas": [{"rutina": r.to_dict(hoy), "ejercicios": por_rutina[r.id]} for r in rutinas],
        "ultimo_por_ejercicio": {
            str(e.id): (ultimo[e.id].to_dict() if e.id in ultimo else None) for e in ejercicios
        },
        "ultimo_por_nombre": por_nombre,
    }


@router.get("/{routine_id}", response_model=RoutineResponse)
def get_routine(
    routine_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    routine = (
        db.query(Routine)
        .filter(Routine.id == routine_id, Routine.usuario_id == current_user.id)
        .first()
    )
    if not routine:
        raise HTTPException(status_code=404, detail="Rutina no encontrada")
    return routine.to_dict(hoy)


@router.put("/{routine_id}", response_model=RoutineResponse)
def update_routine(
    routine_id: int,
    body: RoutineCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    routine = (
        db.query(Routine)
        .filter(Routine.id == routine_id, Routine.usuario_id == current_user.id)
        .first()
    )
    if not routine:
        raise HTTPException(status_code=404, detail="Rutina no encontrada")
    routine.nombre = body.nombre
    routine.dia = body.dia
    db.commit()
    db.refresh(routine)
    return routine.to_dict(hoy)

@router.delete("/{routine_id}", status_code=204)
def delete_routine(
    routine_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    routine = (
        db.query(Routine)
        .filter(Routine.id == routine_id, Routine.usuario_id == current_user.id)
        .first()
    )
    if not routine:
        raise HTTPException(status_code=404, detail="Rutina no encontrada")

    # Borrar logs de todos los ejercicios de esta rutina
    ejercicios = db.query(RutinaEjercicio).filter(RutinaEjercicio.rutina_id == routine_id).all()
    for ej in ejercicios:
        db.query(TrainingLog).filter(TrainingLog.ejercicio_id == ej.id).delete()

    # Borrar los ejercicios de la rutina
    db.query(RutinaEjercicio).filter(RutinaEjercicio.rutina_id == routine_id).delete()

    db.delete(routine)
    db.commit()


@router.post("/{routine_id}/completar", response_model=RoutineResponse)
def completar_rutina(
    routine_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    routine = (
        db.query(Routine)
        .filter(Routine.id == routine_id, Routine.usuario_id == current_user.id)
        .first()
    )
    if not routine:
        raise HTTPException(status_code=404, detail="Rutina no encontrada")
    routine.completado_fecha = hoy
    db.commit()
    db.refresh(routine)
    return routine.to_dict(hoy)
@router.post("/{routine_id}/descanso", response_model=RoutineResponse)
def registrar_descanso(
    routine_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    routine = (
        db.query(Routine)
        .filter(Routine.id == routine_id, Routine.usuario_id == current_user.id)
        .first()
    )
    if not routine:
        raise HTTPException(status_code=404, detail="Rutina no encontrada")
    if not routine.nombre.lower().strip().__contains__('descanso'):
        raise HTTPException(status_code=400, detail="Esta rutina no es un día de descanso")
    
    # Guarda un TrainingLog especial con ejercicio_id=0 para que cuente en la racha
    log_existente = db.query(TrainingLog).filter(
        TrainingLog.usuario_id == current_user.id,
        TrainingLog.ejercicio_id == 0,
        TrainingLog.fecha == hoy,
    ).first()
    
    if not log_existente:
        log = TrainingLog(
            usuario_id=current_user.id,
            ejercicio_id=0,
            series=0,
            repeticiones="0",
            rir=0,
            descanso="0",
            fecha=str(hoy),
            anotaciones="0",
            nombre_ejercicio="Descanso",
        )
        db.add(log)
    
    routine.completado_fecha = hoy
    db.commit()
    db.refresh(routine)
    return routine.to_dict(hoy)

@router.post("/reset-ciclo", response_model=List[RoutineResponse])
def reset_ciclo(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    """Resetea todas las rutinas del usuario a no completado."""
    rutinas = db.query(Routine).filter(
        Routine.usuario_id == current_user.id
    ).all()
    for r in rutinas:
        r.completado_fecha = None
    db.commit()
    return [r.to_dict(hoy) for r in rutinas]
