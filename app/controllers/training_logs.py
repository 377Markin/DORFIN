from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session
from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from datetime import datetime, date, timedelta
from typing import List

from app.schemas.training import (
    TrainingLogCreate, TrainingLogResponse,
    UserStatsResponse, StreakResponse,
    WeeklyVolume, PersonalRecord, DiaCompletado
)
from app.models.traininglog import TrainingLog
from app.models.exercise import Exercise
from app.models.rutina_ejercicio import RutinaEjercicio
from app.models.routine import Routine
from app.utils.deps import get_db, get_current_user
from app.utils.zona_horaria import hoy_usuario
from app.models.user import User

router = APIRouter(prefix="/training-logs", tags=["Training Logs"])


def _get_nombre_ejercicio(db: Session, ejercicio_id: int, log: 'TrainingLog | None' = None) -> str:
    # Primero intenta usar el nombre guardado en el propio log (sobrevive a borrados)
    if log and getattr(log, 'nombre_ejercicio', None):
        return log.nombre_ejercicio
    rej = db.query(RutinaEjercicio).filter(RutinaEjercicio.id == ejercicio_id).first()
    if rej:
        return rej.nombre
    ex = db.query(Exercise).filter(Exercise.id == ejercicio_id).first()
    if ex:
        return ex.nombre
    return f"Ejercicio {ejercicio_id}"


MESES_CORTOS = ("ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic")
SEMANAS_COMPLETAS = 4


def _numeros(texto) -> 'list[float]':
    """Los números de «10,8,6» (uno por serie); lo que no sea un número se ignora."""
    valores = []
    for parte in str(texto or "").split(","):
        try:
            valores.append(float(parte.strip()))
        except ValueError:
            pass
    return valores


def volumen_registro(log: TrainingLog) -> float:
    """Peso × repeticiones (docs/arquitectura/perfil.md, 9.1). Varias repeticiones separadas por
    comas se suman (una por serie); una sola se multiplica por las series. El descanso
    (ejercicio_id 0) no cuenta."""
    if log.ejercicio_id == 0:
        return 0.0
    reps = _numeros(log.repeticiones)
    if not reps:
        return 0.0
    total_reps = sum(reps) if len(reps) > 1 else reps[0] * max(log.series or 1, 1)
    return _parse_peso(log.anotaciones) * total_reps


def _fecha_de(log: TrainingLog) -> 'date | None':
    if not log.fecha:
        return None
    if isinstance(log.fecha, date):
        return log.fecha
    try:
        return date.fromisoformat(str(log.fecha)[:10])
    except ValueError:
        return None


def semanas_de_volumen(logs, hoy: date) -> 'list[WeeklyVolume]':
    """Las 4 semanas completas anteriores y la actual, de lunes a domingo en la zona del
    usuario (hoy ya viene en esa zona), en orden y con las vacías a 0
    (docs/arquitectura/perfil.md, 9.2). Etiqueta: el lunes, «7 dic»."""
    lunes_actual = hoy - timedelta(days=hoy.weekday())
    lunes = [lunes_actual - timedelta(weeks=k) for k in range(SEMANAS_COMPLETAS, -1, -1)]
    volumen = {l: 0.0 for l in lunes}
    for log in logs:
        f = _fecha_de(log)
        if f is None:
            continue
        semana = f - timedelta(days=f.weekday())
        if semana in volumen:
            volumen[semana] += volumen_registro(log)
    return [
        WeeklyVolume(semana=f"{l.day} {MESES_CORTOS[l.month - 1]}", volumen=round(volumen[l], 1),
                     en_curso=(l == lunes_actual))
        for l in lunes
    ]


def _parse_peso(anotaciones) -> float:
    try:
        return float(str(anotaciones).strip())
    except (ValueError, TypeError):
        return 0.0


@router.get("/", response_model=List[TrainingLogResponse])
def list_logs(
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    logs = (
        db.query(TrainingLog)
        .filter(TrainingLog.usuario_id == current_user.id)
        .order_by(TrainingLog.fecha.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [log.to_dict() for log in logs]


def _log_por_id_cliente(db: Session, usuario_id: int, id_cliente: str) -> 'TrainingLog | None':
    # Siempre filtrado por usuario: un id_cliente de otra persona nunca devuelve su serie.
    return (
        db.query(TrainingLog)
        .filter(TrainingLog.usuario_id == usuario_id, TrainingLog.id_cliente == id_cliente)
        .first()
    )


@router.post("/", response_model=TrainingLogResponse, status_code=201)
def create_log(
    body: TrainingLogCreate,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    id_cliente = str(body.id_cliente) if body.id_cliente else None

    # Reintento de una serie ya guardada (p. ej. el primer envío agotó el timeout del
    # teléfono pero llegó a guardarse): se devuelve la existente con 200.
    if id_cliente:
        existente = _log_por_id_cliente(db, current_user.id, id_cliente)
        if existente:
            response.status_code = 200
            return existente.to_dict()

    nombre_guardado = _get_nombre_ejercicio(db, body.ejercicio_id)

    log = TrainingLog(
        usuario_id=current_user.id,
        ejercicio_id=body.ejercicio_id,
        series=body.series,
        repeticiones=body.repeticiones,
        rir=body.rir,
        descanso=body.descanso,
        fecha=body.fecha,
        anotaciones=body.anotaciones or "0",
        nombre_ejercicio=nombre_guardado,
        id_cliente=id_cliente,
    )
    db.add(log)
    try:
        db.commit()
    except IntegrityError:
        # Dos envíos de la misma serie a la vez: el índice único rechaza el segundo.
        db.rollback()
        existente = _log_por_id_cliente(db, current_user.id, id_cliente) if id_cliente else None
        if not existente:
            raise
        response.status_code = 200
        return existente.to_dict()
    db.refresh(log)
    return log.to_dict()


@router.get("/streak", response_model=StreakResponse)
def get_streak(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    today: date = Depends(hoy_usuario),
):
    # «Hoy» y «esta semana» en la zona del usuario, no en la del servidor (UTC):
    # docs/arquitectura/zona-horaria.md.
    start_of_week = today - timedelta(days=today.weekday())
    week_days = [start_of_week + timedelta(days=i) for i in range(7)]
    day_labels = ["L", "M", "M", "J", "V", "S", "D"]

    cutoff = today - timedelta(days=90)
    # Consulta de la columna (tipada): func.distinct() devolvía cadenas con SQLite.
    log_dates_raw = (
        db.query(TrainingLog.fecha)
        .filter(
            TrainingLog.usuario_id == current_user.id,
            TrainingLog.fecha >= cutoff,
        )
        .distinct()
        .all()
    )
    log_dates = {
        r[0] if isinstance(r[0], date) else date.fromisoformat(str(r[0]))
        for r in log_dates_raw if r[0] is not None
    }

    # Si hoy aún no hay series, la racha sigue viva y se cuenta desde ayer.
    check = today if today in log_dates else today - timedelta(days=1)
    streak = 0
    while check in log_dates:
        streak += 1
        check -= timedelta(days=1)

    dias_completados = [
        DiaCompletado(dia=day_labels[i], completado=(d in log_dates))
        for i, d in enumerate(week_days)
    ]
    return StreakResponse(racha=streak, dias_completados=dias_completados)


@router.get("/stats", response_model=UserStatsResponse)
def get_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    today: date = Depends(hoy_usuario),
):
    start_of_month = today.replace(day=1)

    all_logs = (
        db.query(TrainingLog)
        .filter(TrainingLog.usuario_id == current_user.id)
        .all()
    )

    month_logs = [
        log for log in all_logs
        if log.fecha and str(log.fecha) >= str(start_of_month)
    ]

    entrenos_mes = len({str(log.fecha) for log in month_logs})

    kg_totales = sum(volumen_registro(log) for log in month_logs)

    # PRs agrupados por nombre normalizado — evita duplicados entre rutinas
    exercise_best: dict = {}
    for log in all_logs:
        eid = log.ejercicio_id
        nombre = _get_nombre_ejercicio(db, eid, log)
        nombre_key = nombre.lower().strip()
        peso = _parse_peso(log.anotaciones)
        try:
            reps = int(str(log.repeticiones).split(",")[0])
        except (ValueError, AttributeError):
            reps = 0
        rir = float(log.rir) if log.rir is not None else 4.0

        if nombre_key not in exercise_best:
            exercise_best[nombre_key] = {
                "peso": peso, "reps": reps, "rir": rir,
                "fecha": str(log.fecha), "nombre": nombre, "eid": eid
            }
        else:
            prev = exercise_best[nombre_key]
            if (peso > prev["peso"] or
                (peso == prev["peso"] and reps > prev["reps"]) or
                (peso == prev["peso"] and reps == prev["reps"] and rir < prev["rir"])):
                exercise_best[nombre_key] = {
                    "peso": peso, "reps": reps, "rir": rir,
                    "fecha": str(log.fecha), "nombre": nombre, "eid": eid
                }

    prs: List[PersonalRecord] = []
    prs_nuevos = 0
    for nombre_key, data in exercise_best.items():
        if data["peso"] == 0:
            continue
        pr = PersonalRecord(
            ejercicio_id=data["eid"],
            ejercicio_nombre=data["nombre"],
            peso_max=data["peso"],
            fecha=data["fecha"],
        )
        prs.append(pr)
        if data["fecha"] and data["fecha"] >= str(start_of_month):
            prs_nuevos += 1

    volumen_semanal = semanas_de_volumen(all_logs, today)

    return UserStatsResponse(
        entrenos_mes=entrenos_mes,
        kg_totales_mes=round(kg_totales, 1),
        prs_nuevos=prs_nuevos,
        volumen_semanal=volumen_semanal,
        personal_records=sorted(prs, key=lambda x: x.peso_max, reverse=True)[:10],
    )


@router.get("/ultimo/{ejercicio_id}", response_model=TrainingLogResponse)
def get_ultimo_log(
    ejercicio_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    log = (
        db.query(TrainingLog)
        .filter(
            TrainingLog.usuario_id == current_user.id,
            TrainingLog.ejercicio_id == ejercicio_id,
        )
        .order_by(TrainingLog.fecha.desc(), TrainingLog.id.desc())
        .first()
    )
    if not log:
        raise HTTPException(
            status_code=404,
            detail=f"No hay registros previos para el ejercicio {ejercicio_id}"
        )
    return log.to_dict()


@router.get("/{log_id}", response_model=TrainingLogResponse)
def get_log(
    log_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    log = (
        db.query(TrainingLog)
        .filter(TrainingLog.id == log_id, TrainingLog.usuario_id == current_user.id)
        .first()
    )
    if not log:
        raise HTTPException(status_code=404, detail="Log no encontrado")
    return log.to_dict()


@router.get("/ejercicio/{ejercicio_id}/historial")
def get_historial_ejercicio(
    ejercicio_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    logs = (
        db.query(TrainingLog)
        .filter(
            TrainingLog.usuario_id == current_user.id,
            TrainingLog.ejercicio_id == ejercicio_id,
        )
        .order_by(TrainingLog.fecha.asc(), TrainingLog.id.asc())
        .all()
    )
    nombre = _get_nombre_ejercicio(db, ejercicio_id, logs[0] if logs else None)
    return {
        "ejercicio_id": ejercicio_id,
        "ejercicio_nombre": nombre,
        "logs": [
            {
                "fecha": str(log.fecha),
                "peso": _parse_peso(log.anotaciones),
                "repeticiones": int(str(log.repeticiones).split(",")[0]) if log.repeticiones else 0,
                "rir": log.rir,
                "series": log.series,
            }
            for log in logs
        ]
    }


def log_resumen(log: TrainingLog) -> dict:
    """Formato de un registro en los historiales (y en «la última vez» por nombre)."""
    return {
        "fecha": str(log.fecha),
        "peso": _parse_peso(log.anotaciones),
        "repeticiones": int(str(log.repeticiones).split(",")[0]) if log.repeticiones else 0,
        "rir": log.rir,
        "series": log.series,
    }


def clave_nombre(nombre: str) -> str:
    """Cómo se compara un nombre de ejercicio (se compara con func.lower del nombre guardado)."""
    return nombre.lower().strip()


def nombre_registro():
    """clave_nombre del nombre guardado en el propio registro, en SQL."""
    return func.lower(func.trim(TrainingLog.nombre_ejercicio))


def por_nombre_guardado(claves):
    """Registros cuyo nombre guardado es una de las claves, exista o no su ejercicio: el
    historial sobrevive al borrado (docs/arquitectura/perfil.md, 1.1). Nunca los de descanso
    (ejercicio_id 0, nombre «Descanso»)."""
    return and_(TrainingLog.ejercicio_id != 0, nombre_registro().in_(list(claves)))


def ids_por_nombre(db: Session, usuario_id: int, claves: 'set[str]') -> 'dict[str, list[int]]':
    """Para cada clave_nombre: ids de los ejercicios de las rutinas del usuario y del catálogo
    con ese nombre (sin distinguir mayúsculas). Dos consultas, sean cuantas sean las claves."""
    resultado: 'dict[str, list[int]]' = {c: [] for c in claves}
    if not claves:
        return resultado
    rutinas_usuario = db.query(Routine.id).filter(Routine.usuario_id == usuario_id).subquery()
    nombre_rutina = func.lower(RutinaEjercicio.nombre)
    for id_, nombre in db.query(RutinaEjercicio.id, nombre_rutina).filter(
        RutinaEjercicio.rutina_id.in_(rutinas_usuario), nombre_rutina.in_(claves)
    ).all():
        resultado[nombre].append(id_)
    nombre_global = func.lower(Exercise.nombre)
    for id_, nombre in db.query(Exercise.id, nombre_global).filter(nombre_global.in_(claves)).all():
        resultado[nombre].append(id_)
    return resultado


@router.get("/ejercicio/nombre/{nombre}/historial")
def get_historial_por_nombre(
    nombre: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from urllib.parse import unquote
    nombre_decoded = clave_nombre(unquote(nombre))
    ids = ids_por_nombre(db, current_user.id, {nombre_decoded})[nombre_decoded]
    # Por id (ejercicios que existen con ese nombre) o por el nombre guardado en el registro.
    del_ejercicio = por_nombre_guardado({nombre_decoded})
    if ids:
        del_ejercicio = or_(TrainingLog.ejercicio_id.in_(ids), del_ejercicio)

    logs = (
        db.query(TrainingLog)
        .filter(TrainingLog.usuario_id == current_user.id, del_ejercicio)
        .order_by(TrainingLog.fecha.asc(), TrainingLog.id.asc())
        .all()
    )

    return {
        "ejercicio_nombre": nombre,
        "logs": [log_resumen(log) for log in logs],
    }

@router.get("/historial/semanal")
def get_historial_semanal(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Logs agrupados por semana y fecha para el historial completo."""
    from collections import defaultdict
    
    logs = (
        db.query(TrainingLog)
        .filter(
            TrainingLog.usuario_id == current_user.id,
            TrainingLog.ejercicio_id != 0,  # Excluir días de descanso
        )
        .order_by(TrainingLog.fecha.desc(), TrainingLog.id.desc())
        .all()
    )

    # Agrupar por semana → fecha → ejercicios
    semanas: dict = defaultdict(lambda: defaultdict(list))
    for log in logs:
        if not log.fecha:
            continue
        try:
            log_date = log.fecha if isinstance(log.fecha, date) else date.fromisoformat(str(log.fecha))
            week_start = log_date - timedelta(days=log_date.weekday())
            week_key = str(week_start)
            date_key = str(log_date)
            semanas[week_key][date_key].append({
                "nombre": _get_nombre_ejercicio(db, log.ejercicio_id, log),
                "peso": _parse_peso(log.anotaciones),
                "repeticiones": int(str(log.repeticiones).split(",")[0]) if log.repeticiones else 0,
                "rir": log.rir,
                "series": log.series,
            })
        except Exception:
            pass

    resultado = []
    for week_key in sorted(semanas.keys(), reverse=True):
        dias = []
        for date_key in sorted(semanas[week_key].keys(), reverse=True):
            dias.append({
                "fecha": date_key,
                "ejercicios": semanas[week_key][date_key]
            })
        resultado.append({
            "semana_inicio": week_key,
            "dias": dias,
        })

    return resultado

@router.delete("/{log_id}", status_code=204)
def delete_log(
    log_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    log = (
        db.query(TrainingLog)
        .filter(TrainingLog.id == log_id, TrainingLog.usuario_id == current_user.id)
        .first()
    )
    if not log:
        raise HTTPException(status_code=404, detail="Log no encontrado")
    db.delete(log)
    db.commit()