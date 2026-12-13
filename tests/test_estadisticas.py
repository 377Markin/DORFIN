"""«KG totales» como volumen real y gráfica por semanas reales (docs/arquitectura/perfil.md,
9.1, 9.2 y 10).

Antes «KG totales» sumaba solo el peso de cada registro, y la gráfica agrupaba por «semana del
mes» según el día, así que mezclaba meses y los ordenaba como texto. El reloj se congela con
freezegun. BD SQLite temporal de conftest; solo datos ficticios.
"""
import uuid
from datetime import date

import pytest
from freezegun import freeze_time
from sqlalchemy.dialects.sqlite.base import DATE as SQLITE_DATE

BOGOTA = {"X-Zona-Horaria": "America/Bogota"}
# 2026-12-12 es sábado. Hora de Colombia = UTC − 5.
SABADO_NOCHE_CO = "2026-12-13 01:26:00"   # sáb 12 a las 20:26 en Colombia; dom 13 en UTC
DOMINGO_NOCHE_CO = "2026-12-14 02:00:00"  # dom 13 a las 21:00 en Colombia; lun 14 en UTC


@pytest.fixture(autouse=True)
def fechas_como_postgres(monkeypatch):
    """TrainingLog guarda la fecha como cadena 'YYYY-MM-DD'; SQLite exige un date
    (ver tests/test_registro_offline.py)."""
    original = SQLITE_DATE.bind_processor

    def bind_processor(self, dialect):
        proc = original(self, dialect)
        return lambda v: proc(date.fromisoformat(v) if isinstance(v, str) else v)

    monkeypatch.setattr(SQLITE_DATE, "bind_processor", bind_processor)


@pytest.fixture(autouse=True)
def sin_limite_de_registro(client):
    from app.controllers.auth import _limiter
    _limiter.reset()


def _auth(usuario, extra=None):
    """Token emitido con el reloj congelado (el del fixture caducaría en estos instantes)."""
    from jose import jwt as jose_jwt
    from app.utils.jwt import SECRET_KEY, ALGORITHM, create_access_token
    sub = jose_jwt.decode(usuario["access_token"], SECRET_KEY, algorithms=[ALGORITHM],
                          options={"verify_exp": False})["sub"]
    return {"Authorization": f"Bearer {create_access_token({'sub': sub})}", **(extra or {})}


def _serie(client, u, fecha, peso, reps="5", series=1, ejercicio_id=3):
    body = {"ejercicio_id": ejercicio_id, "series": series, "repeticiones": reps, "rir": 2,
            "descanso": "90s", "anotaciones": str(peso), "fecha": fecha, "id_cliente": str(uuid.uuid4())}
    r = client.post("/training-logs/", json=body, headers=_auth(u))
    assert r.status_code == 201, r.text


def _stats(client, u, instante=SABADO_NOCHE_CO):
    with freeze_time(instante):
        r = client.get("/training-logs/stats", headers=_auth(u, BOGOTA))
    assert r.status_code == 200, r.text
    return r.json()


# ── Volumen ───────────────────────────────────────────────────
def test_kg_totales_es_peso_por_repeticiones(client, usuario):
    _serie(client, usuario, "2026-12-01", 60)
    _serie(client, usuario, "2026-12-08", 70)
    assert _stats(client, usuario)["kg_totales_mes"] == 650.0  # 60 × 5 + 70 × 5 (antes: 130)


def test_varias_repeticiones_separadas_por_comas_se_suman(client, usuario):
    _serie(client, usuario, "2026-12-02", 50, reps="10,8,6")
    assert _stats(client, usuario)["kg_totales_mes"] == 1200.0  # 50 × (10 + 8 + 6)


def test_un_solo_valor_con_varias_series_se_multiplica_por_las_series(client, usuario):
    _serie(client, usuario, "2026-12-02", 40, reps="10", series=3)
    assert _stats(client, usuario)["kg_totales_mes"] == 1200.0  # 40 × 10 × 3


def test_los_registros_de_descanso_y_los_de_otro_mes_no_suman(client, usuario):
    _serie(client, usuario, "2026-12-03", 100, ejercicio_id=0)  # descanso: nunca cuenta
    _serie(client, usuario, "2026-11-28", 80)                    # noviembre
    _serie(client, usuario, "2026-12-03", 20, reps="12")
    assert _stats(client, usuario)["kg_totales_mes"] == 240.0


# ── Semanas ───────────────────────────────────────────────────
def test_cuatro_semanas_completas_y_la_actual_en_orden_y_con_las_vacias(client, usuario):
    _serie(client, usuario, "2026-11-05", 100)              # semana del 2 nov: fuera
    _serie(client, usuario, "2026-11-20", 50)               # semana del 16 nov
    _serie(client, usuario, "2026-12-02", 60)               # semana del 30 nov
    _serie(client, usuario, "2026-12-06", 60, reps="10")    # domingo: aún semana del 30 nov
    _serie(client, usuario, "2026-12-07", 70)               # lunes: semana actual
    _serie(client, usuario, "2026-12-14", 90)               # semana que viene: fuera

    assert _stats(client, usuario)["volumen_semanal"] == [
        {"semana": "9 nov", "volumen": 0.0, "en_curso": False},
        {"semana": "16 nov", "volumen": 250.0, "en_curso": False},
        {"semana": "23 nov", "volumen": 0.0, "en_curso": False},
        {"semana": "30 nov", "volumen": 900.0, "en_curso": False},
        {"semana": "7 dic", "volumen": 350.0, "en_curso": True},
    ]


def test_sin_registros_las_cinco_semanas_a_cero(client, usuario):
    semanas = _stats(client, usuario)["volumen_semanal"]
    assert [s["semana"] for s in semanas] == ["9 nov", "16 nov", "23 nov", "30 nov", "7 dic"]
    assert all(s["volumen"] == 0 for s in semanas)


def test_el_domingo_por_la_noche_en_colombia_sigue_siendo_esa_semana(client, usuario):
    """Dom 13-12 a las 21:00 en Colombia: en UTC ya es lunes 14 (otra semana)."""
    _serie(client, usuario, "2026-12-13", 80)
    semanas = _stats(client, usuario, DOMINGO_NOCHE_CO)["volumen_semanal"]
    assert semanas[-1] == {"semana": "7 dic", "volumen": 400.0, "en_curso": True}


def test_la_semana_actual_puede_ser_de_otro_mes_que_su_lunes(client, usuario):
    with freeze_time("2027-01-01 15:00:00"):  # vie 1-1-2027; su lunes es el 28-12-2026
        r = client.get("/training-logs/stats", headers=_auth(usuario, BOGOTA))
    assert [s["semana"] for s in r.json()["volumen_semanal"]] == [
        "30 nov", "7 dic", "14 dic", "21 dic", "28 dic",
    ]
