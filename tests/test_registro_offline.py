"""Diagnóstico del registro sin conexión (docs/arquitectura/registro-offline.md).

Describen el comportamiento de HOY, no el deseado: en la fase 2 se invertirán.
BD SQLite temporal de conftest; solo datos ficticios.
"""
from datetime import date, datetime

import pytest
from sqlalchemy.dialects.sqlite.base import DATE as SQLITE_DATE

SERIE = {"ejercicio_id": 3, "series": 1, "repeticiones": "8", "rir": 2,
         "descanso": "90s", "anotaciones": "100"}


@pytest.fixture(autouse=True)
def fechas_como_postgres(monkeypatch):
    """TrainingLog guarda la fecha como cadena 'YYYY-MM-DD'. PostgreSQL la convierte solo;
    SQLite exige un objeto date. Solo en estas pruebas se imita a PostgreSQL."""
    original = SQLITE_DATE.bind_processor

    def bind_processor(self, dialect):
        proc = original(self, dialect)
        return lambda v: proc(date.fromisoformat(v) if isinstance(v, str) else v)

    monkeypatch.setattr(SQLITE_DATE, "bind_processor", bind_processor)


@pytest.fixture(autouse=True)
def sin_limite_de_registro(client):
    """Cada prueba registra un usuario nuevo; /auth/register admite 5 por minuto."""
    from app.controllers.auth import _limiter
    _limiter.reset()


def _auth(usuario):
    return {"Authorization": f"Bearer {usuario['access_token']}"}


def _logs(client, usuario):
    r = client.get("/training-logs/", headers=_auth(usuario))
    assert r.status_code == 200
    return r.json()


def test_hoy_reenviar_la_misma_serie_crea_dos_filas(client, usuario):
    """Un reintento tras un timeout (el servidor ya había guardado) duplica la serie."""
    for _ in range(2):
        assert client.post("/training-logs/", json=SERIE, headers=_auth(usuario)).status_code == 201
    assert len(_logs(client, usuario)) == 2


def test_hoy_sin_fecha_se_usa_la_del_servidor(client, usuario):
    """Una serie que se sincroniza más tarde quedaría con el día del envío, no el del entreno."""
    r = client.post("/training-logs/", json=SERIE, headers=_auth(usuario))
    assert r.json()["fecha"] == datetime.now().strftime("%Y-%m-%d")


def test_la_fecha_enviada_por_el_telefono_se_respeta(client, usuario):
    """Ya existe un campo para enviar la fecha del entreno: una cola local puede usarlo sin tocar el esquema."""
    r = client.post("/training-logs/", json={**SERIE, "fecha": "2026-12-10"}, headers=_auth(usuario))
    assert r.status_code == 201
    assert r.json()["fecha"] == "2026-12-10"
