"""Registro de series sin conexión (docs/arquitectura/registro-offline.md).

El teléfono genera un id_cliente (UUID) por serie y lo reutiliza en cada reintento:
el backend guarda una sola fila por (usuario, id_cliente) y devuelve la existente.
BD SQLite temporal de conftest; solo datos ficticios.
"""
import uuid
from datetime import date

import pytest
from sqlalchemy.dialects.sqlite.base import DATE as SQLITE_DATE

SERIE = {"ejercicio_id": 3, "series": 1, "repeticiones": "8", "rir": 2,
         "descanso": "90s", "anotaciones": "100", "fecha": "2026-12-12"}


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
    """Cada prueba registra usuarios nuevos; /auth/register admite 5 por minuto."""
    from app.controllers.auth import _limiter
    _limiter.reset()


def _auth(usuario):
    return {"Authorization": f"Bearer {usuario['access_token']}"}


def _logs(client, usuario):
    r = client.get("/training-logs/", headers=_auth(usuario))
    assert r.status_code == 200
    return r.json()


def _otro_usuario(client):
    body = {"nombre": "Otra Atleta", "email": f"otra-{uuid.uuid4().hex[:8]}@example.com",
            "contrasena": "contrasena-de-prueba", "fecha_nacimiento": "2000-01-01",
            "altura": 165, "peso": 60, "meta": "Fuerza"}
    r = client.post("/auth/register", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_reintento_con_el_mismo_id_cliente_no_duplica(client, usuario):
    """Timeout con guardado fantasma: el teléfono reenvía la serie con el mismo id_cliente."""
    serie = {**SERIE, "id_cliente": str(uuid.uuid4())}
    primero = client.post("/training-logs/", json=serie, headers=_auth(usuario))
    reintento = client.post("/training-logs/", json=serie, headers=_auth(usuario))

    assert primero.status_code == 201
    assert reintento.status_code == 200           # éxito: el teléfono la saca de la cola
    assert reintento.json()["id"] == primero.json()["id"]
    assert reintento.json()["id_cliente"] == serie["id_cliente"]
    assert len(_logs(client, usuario)) == 1


def test_un_id_cliente_de_otro_usuario_nunca_devuelve_una_serie_ajena(client, usuario):
    id_compartido = str(uuid.uuid4())
    ajena = client.post("/training-logs/", json={**SERIE, "id_cliente": id_compartido, "anotaciones": "40"},
                        headers=_auth(_otro_usuario(client)))
    propia = client.post("/training-logs/", json={**SERIE, "id_cliente": id_compartido},
                         headers=_auth(usuario))

    assert ajena.status_code == 201
    assert propia.status_code == 201
    assert propia.json()["id"] != ajena.json()["id"]
    assert propia.json()["usuario_id"] == usuario["user"]["id"]
    assert propia.json()["anotaciones"] == "100"


def test_dos_series_distintas_e_identicas_en_valores_se_guardan_las_dos(client, usuario):
    """Dos series iguales seguidas son normales en fuerza: solo el id_cliente las distingue."""
    for _ in range(2):
        r = client.post("/training-logs/", json={**SERIE, "id_cliente": str(uuid.uuid4())}, headers=_auth(usuario))
        assert r.status_code == 201
    assert len(_logs(client, usuario)) == 2


def test_sin_id_cliente_sigue_funcionando_como_antes(client, usuario):
    """Versiones antiguas de la PWA en caché no envían id_cliente."""
    for _ in range(2):
        assert client.post("/training-logs/", json=SERIE, headers=_auth(usuario)).status_code == 201
    assert len(_logs(client, usuario)) == 2


def test_id_cliente_que_no_es_uuid_se_rechaza(client, usuario):
    r = client.post("/training-logs/", json={**SERIE, "id_cliente": "x" * 80}, headers=_auth(usuario))
    assert r.status_code == 422


def test_la_fecha_enviada_por_el_telefono_se_respeta(client, usuario):
    """Una serie sincronizada días después conserva el día del entrenamiento."""
    r = client.post("/training-logs/", json={**SERIE, "fecha": "2026-12-10", "id_cliente": str(uuid.uuid4())},
                    headers=_auth(usuario))
    assert r.status_code == 201
    assert r.json()["fecha"] == "2026-12-10"


def test_dos_envios_simultaneos_los_frena_el_indice_unico(client, usuario, monkeypatch):
    """Si la comprobación previa no ve la fila (otro envío aún sin commit), el índice
    único rechaza el segundo INSERT y se devuelve la serie existente."""
    from app.controllers import training_logs as ctrl

    serie = {**SERIE, "id_cliente": str(uuid.uuid4())}
    primero = client.post("/training-logs/", json=serie, headers=_auth(usuario))

    original = ctrl._log_por_id_cliente
    llamadas = []

    def no_la_ve_la_primera_vez(db, usuario_id, id_cliente):
        llamadas.append(id_cliente)
        return None if len(llamadas) == 1 else original(db, usuario_id, id_cliente)

    monkeypatch.setattr(ctrl, "_log_por_id_cliente", no_la_ve_la_primera_vez)
    segundo = client.post("/training-logs/", json=serie, headers=_auth(usuario))

    assert segundo.status_code == 200
    assert segundo.json()["id"] == primero.json()["id"]
    assert len(_logs(client, usuario)) == 1
