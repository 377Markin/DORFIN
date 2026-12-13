"""«Hoy» en la zona horaria del usuario (docs/arquitectura/zona-horaria.md).

El servidor corre en UTC; el usuario, en Colombia (UTC − 5). Desde las 19:00 en Colombia,
date.today() en el servidor ya es mañana. El cliente envía su zona IANA en la cabecera
X-Zona-Horaria; si falta o no es válida se usa America/Bogota, sin error, y se registra.
"""
import logging
import re
from datetime import date, datetime
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Request

CABECERA = "X-Zona-Horaria"
ZONA_POR_DEFECTO = "America/Bogota"

log = logging.getLogger("dorfin.zona_horaria")

# Nombres IANA: partes de [A-Za-z0-9_+-] separadas por «/» (p. ej. America/Argentina/Buenos_Aires).
# Descarta rutas («../»), espacios, saltos de línea y valores largos antes de tocar ZoneInfo.
_NOMBRE_IANA = re.compile(r"^[A-Za-z][A-Za-z0-9_+\-]*(/[A-Za-z0-9_+\-]+){0,2}$")
_LARGO_MAXIMO = 64


def zona_de(valor: Optional[str]) -> ZoneInfo:
    """Zona IANA validada; America/Bogota si falta o no es válida (nunca lanza)."""
    if valor is None:
        log.info("Petición sin cabecera %s: se usa %s", CABECERA, ZONA_POR_DEFECTO)
        return ZoneInfo(ZONA_POR_DEFECTO)
    if len(valor) <= _LARGO_MAXIMO and _NOMBRE_IANA.match(valor):
        try:
            return ZoneInfo(valor)
        except (ZoneInfoNotFoundError, ValueError, OSError):
            pass
    # repr() y recorte: el valor lo manda el cliente y no debe escribirse tal cual en el log.
    log.warning("Cabecera %s no válida (%s): se usa %s", CABECERA, repr(valor[:_LARGO_MAXIMO]), ZONA_POR_DEFECTO)
    return ZoneInfo(ZONA_POR_DEFECTO)


def hoy_en(zona: ZoneInfo) -> date:
    return datetime.now(zona).date()


def hoy_por_defecto() -> date:
    """«Hoy» en America/Bogota, para donde no hay petición (p. ej. Routine.to_dict sin hoy)."""
    return hoy_en(ZoneInfo(ZONA_POR_DEFECTO))


def hoy_usuario(request: Request) -> date:
    """Dependencia de FastAPI: la fecha de hoy en la zona del usuario."""
    return hoy_en(zona_de(request.headers.get(CABECERA)))
