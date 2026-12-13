"""Vueltas del ciclo (docs/arquitectura/ciclo-entrenamiento.md, secciones 3 y 5).

Reglas (sección 3.1):
- Una vuelta empieza con el primer día completado y se cierra cuando están hechas TODAS las
  rutinas (entrenos y descansos): `completa`.
- Completar un ENTRENO ya hecho en la vuelta en una fecha distinta la cierra (`repeticion`) y ese
  entreno abre la siguiente. En la misma fecha es un duplicado. Un descanso ya hecho es un descanso
  de más: se guarda (y cuenta para la racha), pero no cierra ni resta retraso.
- Retraso = días transcurridos (hasta ayer, o hasta hoy si hoy ya hay algo) − rutinas hechas.

Las vueltas cerradas se congelan (sección 5): solo la abierta se recalcula, con la lista de rutinas
actual. Un completado que llega tarde con una fecha de una vuelta cerrada va a esa vuelta sin
reabrirla ni mover su cierre.
"""
import json
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from app.models.ciclo import DiaCompletado, Vuelta
from app.models.routine import Routine
from app.models.traininglog import TrainingLog

ENTRENO = "entreno"
DESCANSO = "descanso"


class FueraDeLaVueltaVisible(Exception):
    """Desmarcar algo que no está en la vuelta que se ve (409)."""


def es_descanso(nombre: str) -> bool:
    return "descanso" in (nombre or "").lower()


def tipo_de(rutina: Routine) -> str:
    return DESCANSO if es_descanso(rutina.nombre) else ENTRENO


def rutinas_en_orden(db: Session, usuario_id: int) -> List[Routine]:
    """Orden del ciclo: (dia, id). Estable aunque `dia` tenga repetidos (sección 4)."""
    return (
        db.query(Routine)
        .filter(Routine.usuario_id == usuario_id)
        .order_by(Routine.dia, Routine.id)
        .all()
    )


def ahora_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _instante(momento: Optional[str]) -> float:
    if momento:
        try:
            return datetime.fromisoformat(momento).timestamp()
        except ValueError:
            pass
    return float("inf")  # sin momento: al final de su día


def _clave(f: DiaCompletado):
    return (f.fecha, _instante(f.momento), f.id or 0)


# ── Recorrido de una lista de días completados ────────────────────────────────

@dataclass
class _Tramo:
    filas: List[DiaCompletado] = field(default_factory=list)
    contadas: Dict[int, DiaCompletado] = field(default_factory=dict)  # rutina_id -> la que cuenta
    cierre: Optional[str] = None
    fin: Optional[date] = None

    def contar(self, f: DiaCompletado):
        self.filas.append(f)
        self.contadas[f.rutina_id] = f


def _se_queda_tras_el_cierre(f: DiaCompletado, contadas: Dict[int, DiaCompletado], fin: date) -> bool:
    """Tras un cierre «completa», lo del mismo día que ya estaba hecho se queda en la vuelta cerrada:
    un descanso de más o el mismo entreno en la misma fecha. Un entreno hecho en otra fecha no:
    es una repetición (regla 5) y abre la vuelta siguiente."""
    previa = contadas.get(f.rutina_id)
    if f.fecha != fin or previa is None:
        return False
    return f.tipo == DESCANSO or previa.fecha == f.fecha


def _tramos(filas: List[DiaCompletado], ids_rutinas: set) -> List[_Tramo]:
    """Parte los días completados (vigentes) en vueltas aplicando las reglas 4, 5 y 6."""
    tramos = [_Tramo()]
    for f in sorted(filas, key=_clave):
        t = tramos[-1]
        if t.cierre == "completa":
            if _se_queda_tras_el_cierre(f, t.contadas, t.fin):
                t.filas.append(f)
                continue
            t = _Tramo()
            tramos.append(t)
        previa = t.contadas.get(f.rutina_id)
        if previa is not None:
            if f.tipo == ENTRENO and f.fecha != previa.fecha:
                t.cierre, t.fin = "repeticion", max(x.fecha for x in t.filas)
                t = _Tramo()
                tramos.append(t)
                t.contar(f)
            else:
                t.filas.append(f)  # duplicado del mismo día o descanso de más
                continue
        else:
            t.contar(f)
        if ids_rutinas and ids_rutinas <= t.contadas.keys():
            t.cierre, t.fin = "completa", f.fecha
    return [t for t in tramos if t.filas]


def _contadas(filas: List[DiaCompletado]) -> Dict[int, DiaCompletado]:
    """En una vuelta ya formada: la primera fila de cada rutina (las demás son duplicados, descansos
    de más o subidas tardías de algo ya hecho)."""
    contadas: Dict[int, DiaCompletado] = {}
    for f in sorted(filas, key=_clave):
        contadas.setdefault(f.rutina_id, f)
    return contadas


def _foto(rutinas: List[Routine]) -> str:
    return json.dumps([
        {"rutina_id": r.id, "nombre": r.nombre, "posicion": i, "tipo": tipo_de(r)}
        for i, r in enumerate(rutinas, start=1)
    ], ensure_ascii=False)


def _vueltas(db: Session, usuario_id: int) -> List[Vuelta]:
    return db.query(Vuelta).filter(Vuelta.usuario_id == usuario_id).order_by(Vuelta.numero).all()


def _vigentes(db: Session, usuario_id: int, numeros) -> List[DiaCompletado]:
    if not numeros:
        return []
    return (
        db.query(DiaCompletado)
        .filter(
            DiaCompletado.usuario_id == usuario_id,
            DiaCompletado.vuelta.in_(list(numeros)),
            DiaCompletado.desmarcado_en.is_(None),
        )
        .all()
    )


def recalcular_abierta(db: Session, usuario_id: int) -> None:
    """Vuelve a recorrer la vuelta abierta con las rutinas actuales; si se cierra, la congela y lo
    posterior al cierre pasa a vueltas nuevas. Las cerradas no se tocan."""
    vueltas = _vueltas(db, usuario_id)
    if not vueltas or vueltas[-1].fin is not None:
        return
    abierta = vueltas[-1]
    filas = _vigentes(db, usuario_id, [abierta.numero])
    if not filas:
        return
    rutinas = rutinas_en_orden(db, usuario_id)
    for i, t in enumerate(_tramos(filas, {r.id for r in rutinas})):
        if i == 0:
            v = abierta
        else:
            v = Vuelta(usuario_id=usuario_id, numero=abierta.numero + i, inicio=t.filas[0].fecha)
            db.add(v)
        v.inicio = min(f.fecha for f in t.filas)
        if t.cierre:
            v.fin, v.cerrada_por, v.rutinas = t.fin, t.cierre, _foto(rutinas)
        for f in t.filas:
            f.vuelta = v.numero
    db.flush()


def registrar_log_descanso(db: Session, usuario_id: int, fecha: date) -> None:
    """Registro especial con ejercicio_id = 0 para que el descanso cuente en la racha; uno por día."""
    existe = db.query(TrainingLog.id).filter(
        TrainingLog.usuario_id == usuario_id,
        TrainingLog.ejercicio_id == 0,
        TrainingLog.fecha == fecha,
    ).first()
    if not existe:
        db.add(TrainingLog(
            usuario_id=usuario_id, ejercicio_id=0, series=0, repeticiones="0", rir=0,
            descanso="0", fecha=str(fecha), anotaciones="0", nombre_ejercicio="Descanso",
        ))


def buscar(db: Session, usuario_id: int, id_cliente: str) -> Optional[DiaCompletado]:
    # Siempre filtrado por usuario: un id_cliente de otra persona nunca devuelve su fila.
    return db.query(DiaCompletado).filter(
        DiaCompletado.usuario_id == usuario_id, DiaCompletado.id_cliente == id_cliente,
    ).first()


def registrar(db: Session, usuario_id: int, rutina: Routine, fecha: date, momento: Optional[str],
              id_cliente: str) -> DiaCompletado:
    """Guarda un día completado en su vuelta (sección 5). Sin commit: lo hace quien llama."""
    fila = DiaCompletado(
        usuario_id=usuario_id, id_cliente=id_cliente, vuelta=0, rutina_id=rutina.id,
        nombre_rutina=rutina.nombre, tipo=tipo_de(rutina), fecha=fecha, momento=momento,
    )
    vueltas = _vueltas(db, usuario_id)
    cerradas = [v for v in vueltas if v.fin is not None]

    # 1. Fecha dentro de una vuelta cerrada (subida tardía): a esa vuelta, sin recalcularla.
    destino = None
    for k, v in enumerate(vueltas):
        siguiente = vueltas[k + 1].inicio if k + 1 < len(vueltas) else None
        if (v.fin is not None and fecha <= v.fin and (fecha >= v.inicio or k == 0)
                and (siguiente is None or fecha < siguiente)):
            destino = v
            break
    # Excepción: el día del cierre «completa» de la última vuelta cerrada, un entreno ya hecho en
    # ella en otra fecha es una repetición (regla 5): va a la vuelta siguiente (paso 2).
    if (destino is not None and destino is cerradas[-1] and destino.cerrada_por == "completa"
            and fecha == destino.fin and fila.tipo == ENTRENO):
        previa = _contadas(_vigentes(db, usuario_id, [destino.numero])).get(rutina.id)
        if previa is not None and previa.fecha != fecha:
            destino = None

    if destino is not None:
        fila.vuelta = destino.numero
        db.add(fila)
    else:
        # 2. A la vuelta abierta (o a una nueva), que se recorre otra vez entera.
        if vueltas and vueltas[-1].fin is None:
            abierta = vueltas[-1]
        else:
            abierta = Vuelta(usuario_id=usuario_id, numero=(vueltas[-1].numero + 1 if vueltas else 1),
                             inicio=fecha)
            db.add(abierta)
        fila.vuelta = abierta.numero
        db.add(fila)
        db.flush()
        recalcular_abierta(db, usuario_id)

    if fila.tipo == DESCANSO:
        registrar_log_descanso(db, usuario_id, fecha)
    db.flush()
    return fila


def desmarcar(db: Session, usuario_id: int, fila: DiaCompletado, hoy: date) -> DiaCompletado:
    """Solo en la vuelta que se ve: la abierta, o la cerrada hoy si es la última (que se reabre)."""
    if fila.desmarcado_en is not None:
        return fila
    vueltas = _vueltas(db, usuario_id)
    ultima = vueltas[-1] if vueltas else None
    if ultima is None or fila.vuelta != ultima.numero:
        raise FueraDeLaVueltaVisible()
    if ultima.fin is not None:
        if ultima.fin != hoy:
            raise FueraDeLaVueltaVisible()
        ultima.fin = ultima.cerrada_por = ultima.rutinas = None
    fila.desmarcado_en = ahora_iso()
    db.flush()
    recalcular_abierta(db, usuario_id)
    return fila


# ── Lo que se ve ──────────────────────────────────────────────────────────────

def _retraso(inicio: date, hasta: date, hechos: int) -> int:
    transcurridos = (hasta - inicio).days + 1 if hasta >= inicio else 0
    return transcurridos - hechos


def _resumen_anterior(v: Vuelta, filas: List[DiaCompletado]) -> dict:
    foto = json.loads(v.rutinas or "[]")
    contadas = _contadas(filas)
    faltan = [r for r in foto if r["rutina_id"] not in contadas]
    return {
        "numero": v.numero,
        "inicio": v.inicio.isoformat(),
        "fin": v.fin.isoformat(),
        "cerrada_por": v.cerrada_por,
        "retraso": _retraso(v.inicio, v.fin, len(contadas)),
        "no_hechas": [r["nombre"] for r in faltan if r["tipo"] == ENTRENO],
        "no_registrados": [r["nombre"] for r in faltan if r["tipo"] == DESCANSO],
    }


def ciclo_actual(db: Session, usuario_id: int, hoy: date,
                 rutinas: Optional[List[Routine]] = None) -> dict:
    """GET /ciclo. `rutinas`, si ya se tienen en el orden del ciclo (la precarga), no se vuelven a pedir."""
    if rutinas is None:
        rutinas = rutinas_en_orden(db, usuario_id)
    vueltas = _vueltas(db, usuario_id)
    ultima = vueltas[-1] if vueltas else None
    penultima = vueltas[-2] if len(vueltas) > 1 else None

    if ultima is not None and (ultima.fin is None or ultima.fin == hoy):
        visible, anterior = ultima, penultima
    else:
        visible, anterior = None, ultima

    filas = _vigentes(db, usuario_id, [v.numero for v in (visible, anterior) if v is not None])
    de_visible = [f for f in filas if visible is not None and f.vuelta == visible.numero]
    de_anterior = [f for f in filas if anterior is not None and f.vuelta == anterior.numero]
    if visible is not None and not de_visible:
        visible = None  # vuelta abierta sin nada vigente (todo desmarcado): aún no empieza

    resumen_anterior = _resumen_anterior(anterior, de_anterior) if anterior is not None and anterior.fin else None

    if visible is None:
        return {
            "numero": None, "inicio": None, "fin": None, "cerrada_por": None,
            "n": len(rutinas), "hechos": 0, "retraso": 0, "siguiente": None,
            "rutinas": [
                {"rutina_id": r.id, "nombre": r.nombre, "posicion": i, "tipo": tipo_de(r),
                 "estado": "pendiente", "fecha_hecha": None, "id_cliente": None}
                for i, r in enumerate(rutinas, start=1)
            ],
            "dias": [],
            "anterior": resumen_anterior,
        }

    contadas = _contadas(de_visible)
    cerrada = visible.fin is not None
    if cerrada:
        lista = json.loads(visible.rutinas or "[]")
    else:
        lista = [{"rutina_id": r.id, "nombre": r.nombre, "posicion": i, "tipo": tipo_de(r)}
                 for i, r in enumerate(rutinas, start=1)]

    def estado(r):
        if r["rutina_id"] in contadas:
            return "hecha"
        if not cerrada:
            return "pendiente"
        return "no_registrado" if r["tipo"] == DESCANSO else "no_hecha"

    inicio = min(f.fecha for f in de_visible)
    if cerrada:
        hasta = visible.fin
    else:
        hasta = hoy if any(f.fecha >= hoy for f in de_visible) else hoy - timedelta(days=1)
        hasta = max([hasta] + [f.fecha for f in de_visible])

    # «a medias»: días con series pero sin rutina completada. Solo fechas, nunca ejercicio_id (#21).
    fechas_series = {
        (d if isinstance(d, date) else date.fromisoformat(str(d)))
        for (d,) in db.query(TrainingLog.fecha).filter(
            TrainingLog.usuario_id == usuario_id,
            TrainingLog.ejercicio_id != 0,
            TrainingLog.fecha >= inicio,
            TrainingLog.fecha <= hasta,
        ).distinct().all() if d is not None
    }
    contadas_ids = {id(f) for f in contadas.values()}
    dias = []
    d = inicio
    while d <= hasta:
        del_dia = [f for f in de_visible if f.fecha == d]
        cuentan = [f for f in del_dia if id(f) in contadas_ids]
        if any(f.tipo == ENTRENO for f in cuentan):
            e = "entreno"
        elif cuentan:
            e = "descanso"
        elif any(f.tipo == DESCANSO for f in del_dia):
            e = "descanso_de_mas"
        elif d in fechas_series:
            e = "a_medias"
        else:
            e = "sin_entrenar"
        dias.append({"fecha": d.isoformat(), "estado": e})
        d += timedelta(days=1)

    siguiente = None
    if not cerrada:
        posiciones = {r["rutina_id"]: i for i, r in enumerate(lista)}
        hechas_aqui = [f for f in contadas.values() if f.rutina_id in posiciones]
        if hechas_aqui:
            ultima_hecha = max(hechas_aqui, key=_clave)
            p = posiciones[ultima_hecha.rutina_id]
            for k in range(1, len(lista) + 1):
                r = lista[(p + k) % len(lista)]
                if r["rutina_id"] not in contadas:
                    siguiente = r["rutina_id"]
                    break

    return {
        "numero": visible.numero,
        "inicio": inicio.isoformat(),
        "fin": visible.fin.isoformat() if cerrada else None,
        "cerrada_por": visible.cerrada_por,
        "n": len(lista),
        "hechos": len(contadas),
        "retraso": _retraso(inicio, hasta, len(contadas)),
        "siguiente": siguiente,
        "rutinas": [
            {**r, "estado": estado(r),
             "fecha_hecha": contadas[r["rutina_id"]].fecha.isoformat() if r["rutina_id"] in contadas else None,
             "id_cliente": contadas[r["rutina_id"]].id_cliente if r["rutina_id"] in contadas else None}
            for r in lista
        ],
        "dias": dias,
        "anterior": resumen_anterior,
    }
