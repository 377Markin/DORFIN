from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_
from sqlalchemy.orm import Session
from typing import List
from datetime import date

from app.schemas.training import RoutineCreate, RoutineResponse, PrecargaResponse
from app.controllers.training_logs import (
    clave_nombre, ids_por_nombre, log_resumen, nombre_registro, por_nombre_guardado,
)
from app.models.routine import Routine
from app.utils.deps import get_db, get_current_user
from app.utils.zona_horaria import hoy_usuario
from app.models.user import User
from app.models.rutina_ejercicio import RutinaEjercicio
from app.models.traininglog import TrainingLog
from app.services import ciclo as servicio_ciclo

router = APIRouter(prefix="/rutinas", tags=["Rutinas"])


# ── Orden del ciclo (docs/arquitectura/ciclo-entrenamiento.md, sección 4) ──────────────────────
# La posición de una rutina es su lugar por (dia, id): estable aunque `dia` tenga repetidos o
# huecos (datos de la app anterior). Al crear, editar y borrar, `dia` se deja en 1…N. Leer no
# cambia nada en la BD.

def _ordenadas(db: Session, usuario_id: int) -> List[Routine]:
    return servicio_ciclo.rutinas_en_orden(db, usuario_id)


def _renumerar(rutinas: List[Routine]) -> None:
    for i, r in enumerate(rutinas, start=1):
        if r.dia != i:
            r.dia = i


def _colocar(rutinas: List[Routine], rutina: Routine, posicion: int) -> None:
    """Pone `rutina` en `posicion` (1…N; fuera de rango, al principio o al final) y renumera."""
    resto = [r for r in rutinas if r.id != rutina.id]
    p = min(max(posicion, 1), len(resto) + 1)
    resto.insert(p - 1, rutina)
    _renumerar(resto)


def _con_posicion(rutinas: List[Routine], hoy: date) -> list:
    """rutinas: ya en el orden del ciclo (_ordenadas)."""
    n = len(rutinas)
    return [r.to_dict(hoy, posicion=i, n=n) for i, r in enumerate(rutinas, start=1)]


def _una_con_posicion(db: Session, rutina: Routine, hoy: date) -> dict:
    rutinas = _ordenadas(db, rutina.usuario_id)
    posicion = next(i for i, r in enumerate(rutinas, start=1) if r.id == rutina.id)
    return rutina.to_dict(hoy, posicion=posicion, n=len(rutinas))


@router.get("/", response_model=List[RoutineResponse])
def list_routines(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    return _con_posicion(_ordenadas(db, current_user.id), hoy)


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
    db.flush()  # id asignado: desempata y la excluye al colocarla
    # `dia` es la posición donde entra; las de esa posición en adelante bajan una.
    _colocar(_ordenadas(db, current_user.id), routine, body.dia)
    db.commit()
    db.refresh(routine)
    return _una_con_posicion(db, routine, hoy)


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
    rutinas = _ordenadas(db, current_user.id)
    ids_rutinas = [r.id for r in rutinas]
    ejercicios = (
        db.query(RutinaEjercicio)
        .filter(RutinaEjercicio.rutina_id.in_(ids_rutinas))
        .order_by(RutinaEjercicio.id)
        .all()
    ) if ids_rutinas else []

    nombres = {e.nombre for e in ejercicios}
    claves = {clave_nombre(n) for n in nombres}
    ids_nombre = ids_por_nombre(db, current_user.id, claves)
    todos_ids = {e.id for e in ejercicios} | {i for ids in ids_nombre.values() for i in ids}

    # En una sola consulta: el último registro del usuario de cada ejercicio (por id) y el último
    # de cada nombre guardado en el registro, aunque su ejercicio ya no exista
    # (docs/arquitectura/perfil.md, 1.1).
    ultimo: dict = {}
    ultimo_guardado: dict = {}
    if todos_ids or claves:
        reciente = (TrainingLog.fecha.desc(), TrainingLog.id.desc())
        clave = nombre_registro().label("clave")
        orden_id = func.row_number().over(partition_by=TrainingLog.ejercicio_id, order_by=reciente).label("orden_id")
        orden_nombre = func.row_number().over(partition_by=nombre_registro(), order_by=reciente).label("orden_nombre")
        sub = (
            db.query(TrainingLog.id.label("id"), clave, orden_id, orden_nombre)
            .filter(
                TrainingLog.usuario_id == current_user.id,
                or_(TrainingLog.ejercicio_id.in_(todos_ids), por_nombre_guardado(claves)),
            )
            .subquery()
        )
        filas = (
            db.query(TrainingLog, sub.c.clave, sub.c.orden_id, sub.c.orden_nombre)
            .join(sub, TrainingLog.id == sub.c.id)
            .filter(or_(sub.c.orden_id == 1, sub.c.orden_nombre == 1))
            .all()
        )
        for log, clave_log, o_id, o_nombre in filas:
            if o_id == 1 and log.ejercicio_id in todos_ids:
                ultimo[log.ejercicio_id] = log
            if o_nombre == 1 and log.ejercicio_id != 0 and clave_log in claves:
                ultimo_guardado[clave_log] = log

    def mas_reciente(logs):
        logs = [l for l in logs if l is not None]
        return max(logs, key=lambda l: (l.fecha, l.id)) if logs else None

    por_nombre = {}
    for n in nombres:
        k = clave_nombre(n)
        log = mas_reciente([ultimo.get(i) for i in ids_nombre[k]] + [ultimo_guardado.get(k)])
        por_nombre[n] = log_resumen(log) if log else None

    por_rutina: dict = {i: [] for i in ids_rutinas}
    for e in ejercicios:
        por_rutina[e.rutina_id].append(e.to_dict())

    return {
        "rutinas": [
            {"rutina": d, "ejercicios": por_rutina[d["id"]]} for d in _con_posicion(rutinas, hoy)
        ],
        "ultimo_por_ejercicio": {
            str(e.id): (ultimo[e.id].to_dict() if e.id in ultimo else None) for e in ejercicios
        },
        "ultimo_por_nombre": por_nombre,
        # Igual que GET /ciclo, para tenerlo sin red (docs/arquitectura/ciclo-entrenamiento.md, 6.3).
        "ciclo": servicio_ciclo.ciclo_actual(db, current_user.id, hoy, rutinas=rutinas),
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
    return _una_con_posicion(db, routine, hoy)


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
    rutinas = _ordenadas(db, current_user.id)
    posicion_actual = next(i for i, r in enumerate(rutinas, start=1) if r.id == routine.id)
    # Se mueve solo si `dia` cambia de verdad. La app nueva envía la posición; la anterior, el `dia`
    # guardado (que con datos antiguos puede no coincidir): ninguno de los dos la mueve.
    if body.dia in (posicion_actual, routine.dia):
        _renumerar(rutinas)
    else:
        _colocar(rutinas, routine, body.dia)
    db.commit()
    db.refresh(routine)
    return _una_con_posicion(db, routine, hoy)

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

    # Se borran los ejercicios de la rutina, pero NO sus registros: conservan nombre_ejercicio
    # y el historial por nombre los sigue encontrando (docs/arquitectura/perfil.md, 1.1).
    db.query(RutinaEjercicio).filter(RutinaEjercicio.rutina_id == routine_id).delete()

    db.delete(routine)
    db.flush()
    _renumerar(_ordenadas(db, current_user.id))  # sin huecos
    # Si era la única pendiente, la vuelta abierta queda completa (ciclo-entrenamiento.md, 3.2).
    servicio_ciclo.recalcular_abierta(db, current_user.id)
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
    # Versiones de la PWA en caché: también cuenta en la vuelta. Un id por rutina y día:
    # llamarlo otra vez el mismo día no duplica (docs/arquitectura/ciclo-entrenamiento.md, 6.3).
    _registrar_compat(db, current_user.id, routine, hoy)
    db.commit()
    db.refresh(routine)
    return _una_con_posicion(db, routine, hoy)


def _registrar_compat(db: Session, usuario_id: int, routine: Routine, hoy: date) -> None:
    id_cliente = f"srv-r{routine.id}-{hoy.isoformat()}"
    if not servicio_ciclo.buscar(db, usuario_id, id_cliente):
        servicio_ciclo.registrar(db, usuario_id, routine, hoy, servicio_ciclo.ahora_iso(), id_cliente)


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
    
    # Registro de descanso (ejercicio_id = 0, cuenta para la racha) y día completado de la vuelta.
    servicio_ciclo.registrar_log_descanso(db, current_user.id, hoy)
    routine.completado_fecha = hoy
    _registrar_compat(db, current_user.id, routine, hoy)
    db.commit()
    db.refresh(routine)
    return _una_con_posicion(db, routine, hoy)

@router.post("/reset-ciclo", response_model=List[RoutineResponse])
def reset_ciclo(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    hoy: date = Depends(hoy_usuario),
):
    """Resetea todas las rutinas del usuario a no completado."""
    rutinas = _ordenadas(db, current_user.id)
    for r in rutinas:
        r.completado_fecha = None
    db.commit()
    return _con_posicion(rutinas, hoy)
