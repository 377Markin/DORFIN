"""Borrar un ejercicio o una rutina no borra el historial (docs/arquitectura/perfil.md, 1.1 y 6).

Los registros se quedan con su `nombre_ejercicio`, y el historial por nombre, los récords, la
precarga y «la última vez» (de la que sale el peso sugerido) los siguen encontrando aunque su
ejercicio ya no exista. BD SQLite temporal de conftest; solo datos ficticios.
"""
import uuid
from datetime import date

import pytest
from sqlalchemy.dialects.sqlite.base import DATE as SQLITE_DATE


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


def _auth(u):
    return {"Authorization": f"Bearer {u['access_token']}"}


def _registrar(client):
    body = {"nombre": "Otra Atleta", "email": f"otra-{uuid.uuid4().hex[:8]}@example.com",
            "contrasena": "contrasena-de-prueba", "fecha_nacimiento": "2000-01-01",
            "altura": 165, "peso": 60, "meta": "Fuerza"}
    r = client.post("/auth/register", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _rutina(client, u, nombre="Pierna", dia=1):
    r = client.post("/rutinas/", json={"nombre": nombre, "dia": dia}, headers=_auth(u))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _ejercicio(client, u, rutina_id, nombre):
    body = {"nombre": nombre, "musculo": "Pierna", "series": 3, "descanso": 90}
    r = client.post(f"/rutinas/{rutina_id}/ejercicios/", json=body, headers=_auth(u))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _serie(client, u, ejercicio_id, peso, fecha, reps="5", rir=2):
    body = {"ejercicio_id": ejercicio_id, "series": 1, "repeticiones": reps, "rir": rir,
            "descanso": "90s", "anotaciones": str(peso), "fecha": fecha}
    r = client.post("/training-logs/", json=body, headers=_auth(u))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _borrar_ejercicio(client, u, rutina_id, ejercicio_id):
    r = client.delete(f"/rutinas/{rutina_id}/ejercicios/{ejercicio_id}", headers=_auth(u))
    assert r.status_code == 204, r.text


def _borrar_rutina(client, u, rutina_id):
    assert client.delete(f"/rutinas/{rutina_id}", headers=_auth(u)).status_code == 204


def _ids_registros(client, u):
    r = client.get("/training-logs/", params={"limit": 500}, headers=_auth(u))
    assert r.status_code == 200, r.text
    return {log["id"] for log in r.json()}


def _historial(client, u, nombre):
    r = client.get(f"/training-logs/ejercicio/nombre/{nombre}/historial", headers=_auth(u))
    assert r.status_code == 200, r.text
    return r.json()["logs"]


def _prs(client, u):
    return {p["ejercicio_nombre"]: p["peso_max"]
            for p in client.get("/training-logs/stats", headers=_auth(u)).json()["personal_records"]}


def test_borrar_un_ejercicio_conserva_sus_registros_su_historial_y_su_record(client, usuario):
    rutina = _rutina(client, usuario)
    sentadilla = _ejercicio(client, usuario, rutina, "Sentadilla")
    series = {_serie(client, usuario, sentadilla, 60, "2026-12-01"),
              _serie(client, usuario, sentadilla, 70, "2026-12-08")}

    _borrar_ejercicio(client, usuario, rutina, sentadilla)

    assert series <= _ids_registros(client, usuario)
    assert [log["peso"] for log in _historial(client, usuario, "Sentadilla")] == [60.0, 70.0]
    assert _prs(client, usuario)["Sentadilla"] == 70.0
    # El ejercicio sí se quitó de la rutina.
    ejercicios = client.get(f"/rutinas/{rutina}/ejercicios/", headers=_auth(usuario)).json()
    assert ejercicios == []


def test_borrar_una_rutina_conserva_los_registros_de_sus_ejercicios(client, usuario):
    rutina = _rutina(client, usuario, "Torso", 2)
    press = _ejercicio(client, usuario, rutina, "Press banca")
    remo = _ejercicio(client, usuario, rutina, "Remo")
    series = {_serie(client, usuario, press, 80, "2026-12-02"), _serie(client, usuario, remo, 50, "2026-12-02")}

    _borrar_rutina(client, usuario, rutina)

    assert series <= _ids_registros(client, usuario)
    assert len(_historial(client, usuario, "Press banca")) == 1
    assert len(_historial(client, usuario, "remo")) == 1  # sin distinguir mayúsculas
    assert {"Press banca", "Remo"} <= set(_prs(client, usuario))


def test_borrar_mi_ejercicio_no_toca_registros_de_otra_persona(client, usuario):
    rutina = _rutina(client, usuario)
    mio = _ejercicio(client, usuario, rutina, "Sentadilla")
    otra = _registrar(client)
    # Una serie de otra persona con el mismo ejercicio_id (la API no lo impide).
    suya = _serie(client, otra, mio, 150, "2026-12-03")

    _borrar_ejercicio(client, usuario, rutina, mio)

    assert suya in _ids_registros(client, otra)


def test_volver_a_anadir_el_ejercicio_recupera_la_ultima_vez_y_el_peso_sugerido(client, usuario):
    """«La última vez» (y de ahí el peso sugerido) sale del historial por nombre y de la precarga."""
    rutina = _rutina(client, usuario)
    viejo = _ejercicio(client, usuario, rutina, "Peso muerto")
    _ejercicio(client, usuario, rutina, "Prensa")  # para que SQLite no reutilice el id borrado
    _serie(client, usuario, viejo, 120, "2026-12-01")
    _serie(client, usuario, viejo, 125, "2026-12-05", reps="3", rir=1)
    _borrar_ejercicio(client, usuario, rutina, viejo)

    nuevo = _ejercicio(client, usuario, rutina, "PESO MUERTO ")
    assert nuevo != viejo

    logs = _historial(client, usuario, "PESO MUERTO ")
    assert [log["peso"] for log in logs] == [120.0, 125.0]
    esperado = {"fecha": "2026-12-05", "peso": 125.0, "repeticiones": 3, "rir": 1.0, "series": 1}
    assert logs[-1] == esperado

    p = client.get("/rutinas/precarga", headers=_auth(usuario)).json()
    assert p["ultimo_por_nombre"]["PESO MUERTO "] == esperado
    # Por id, el ejercicio nuevo aún no tiene registros (como GET /training-logs/ultimo/{id}).
    assert p["ultimo_por_ejercicio"][str(nuevo)] is None

    # Con una serie nueva, gana la más reciente, sea del ejercicio viejo o del nuevo.
    _serie(client, usuario, nuevo, 130, "2026-12-10")
    p = client.get("/rutinas/precarga", headers=_auth(usuario)).json()
    assert p["ultimo_por_nombre"]["PESO MUERTO "]["peso"] == 130.0
    assert _historial(client, usuario, "Peso muerto")[-1] == p["ultimo_por_nombre"]["PESO MUERTO "]


def test_el_historial_por_nombre_nunca_incluye_registros_de_otra_persona(client, usuario):
    otra = _registrar(client)
    suya = _ejercicio(client, otra, _rutina(client, otra), "Hip thrust")
    _serie(client, otra, suya, 200, "2026-12-04")
    _borrar_rutina(client, otra, client.get("/rutinas/", headers=_auth(otra)).json()[0]["id"])

    mia = _ejercicio(client, usuario, _rutina(client, usuario), "Hip thrust")
    _serie(client, usuario, mia, 90, "2026-12-04")

    assert [log["peso"] for log in _historial(client, usuario, "Hip thrust")] == [90.0]
    p = client.get("/rutinas/precarga", headers=_auth(usuario)).json()
    assert p["ultimo_por_nombre"]["Hip thrust"]["peso"] == 90.0
    assert [log["peso"] for log in _historial(client, otra, "Hip thrust")] == [200.0]
