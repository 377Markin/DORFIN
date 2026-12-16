"""Tabla de casos compartida de la regla de estado del mesociclo (mesociclo-ciclo-de-vida.md, 11.1
punto 3). La misma tabla la recorre la PWA (src/tests/mesociclo-estado-casos.test.ts): si una
implementación cambia sin la otra, falla el CI. Datos ficticios."""
import json
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.utils.mesociclo_estado import estado_mesociclo

CASOS = json.loads((Path(__file__).parent / "casos_mesociclo_estado.json").read_text("utf-8"))["casos"]


@pytest.mark.parametrize("caso", CASOS, ids=[c["nombre"] for c in CASOS])
def test_estado_segun_la_tabla_compartida(caso):
    meso = SimpleNamespace(
        fecha_inicio=caso["inicio"],
        duracion_semanas=caso["duracion"],
        historial_medidas=[{"semana": s} for s in caso["semanas"]],
    )
    assert estado_mesociclo(meso, date.fromisoformat(caso["hoy"])) == caso["esperado"]
