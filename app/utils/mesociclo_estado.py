"""Estado de un mesociclo en un día dado (docs/arquitectura/mesociclo-ciclo-de-vida.md, 2 y 4).

Termina por tiempo (pasó su último día) o al registrar todas sus semanas, lo que llegue antes (D1).
Se calcula con el «hoy» del usuario (hoy_usuario), nunca con date.today(). Sin columnas nuevas:
la respuesta solo añade campos calculados.
"""
from datetime import date, timedelta
from types import SimpleNamespace

DIAS_POR_SEMANA = 7
DURACION_POR_DEFECTO = 4  # la del modelo (Mesociclo.duracion_semanas)


def inicio_de(meso) -> date:
    return date.fromisoformat(str(meso.fecha_inicio)[:10])


def semanas_registradas(meso) -> list[int]:
    """Semanas distintas con registro, dentro del ciclo: dos registros de la misma semana cuentan uno."""
    duracion = meso.duracion_semanas or DURACION_POR_DEFECTO
    semanas = set()
    for h in meso.historial_medidas or []:
        s = numero_de_semana(h.get("semana") if isinstance(h, dict) else None)
        if s is not None and 1 <= s <= duracion:
            semanas.add(s)
    return sorted(semanas)


def numero_de_semana(valor) -> int | None:
    """Un número entero (o su texto, «2»); None si no lo es. Como Number() + Number.isInteger en la
    PWA: 2.5 no es la semana 2 (antes, int(2.5) la contaba). Ver tests/casos_mesociclo_estado.json."""
    if isinstance(valor, bool) or valor is None:
        return None
    if isinstance(valor, str):
        try:
            valor = float(valor.strip())
        except ValueError:
            return None
    if isinstance(valor, (int, float)) and float(valor).is_integer():
        return int(valor)
    return None


def estado_mesociclo(meso, hoy: date) -> dict:
    duracion = meso.duracion_semanas or DURACION_POR_DEFECTO
    inicio = inicio_de(meso)
    ultimo_dia = inicio + timedelta(days=DIAS_POR_SEMANA * duracion - 1)
    registradas = semanas_registradas(meso)
    dias = (hoy - inicio).days
    semana = max(1, dias // DIAS_POR_SEMANA + 1)

    if len(registradas) >= duracion:
        motivo = "registros"
    elif hoy > ultimo_dia:
        motivo = "tiempo"
    else:
        motivo = None
    return {
        "terminado": motivo is not None,
        "motivo_fin": motivo,
        "ultimo_dia": ultimo_dia.isoformat(),
        "semana_actual": min(semana, duracion),
        "semanas_registradas": registradas,
    }


def estado_tras_extender(meso, semanas_extra: int, hoy: date) -> dict:
    """El estado que tendría con `semanas_extra` semanas más, con la misma regla (sin tocar el ciclo)."""
    extendido = SimpleNamespace(
        fecha_inicio=meso.fecha_inicio,
        duracion_semanas=(meso.duracion_semanas or DURACION_POR_DEFECTO) + semanas_extra,
        historial_medidas=meso.historial_medidas,
    )
    return estado_mesociclo(extendido, hoy)
