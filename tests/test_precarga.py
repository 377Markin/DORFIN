"""GET /rutinas/precarga (docs/arquitectura/lectura-offline.md, sección 13.2).

En una sola respuesta, todo lo que el teléfono necesita sin red para el detalle de cada rutina
y la pantalla de cada ejercicio, con las mismas formas que los endpoints de siempre.
BD SQLite temporal de conftest; solo datos ficticios.
"""
import uuid
from datetime import date

import pytest
from sqlalchemy import event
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


def _registrar(client, nombre="Otra Atleta"):
    body = {"nombre": nombre, "email": f"otra-{uuid.uuid4().hex[:8]}@example.com",
            "contrasena": "contrasena-de-prueba", "fecha_nacimiento": "2000-01-01",
            "altura": 165, "peso": 60, "meta": "Fuerza"}
    r = client.post("/auth/register", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _rutina(client, u, nombre, dia):
    r = client.post("/rutinas/", json={"nombre": nombre, "dia": dia}, headers=_auth(u))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _ejercicio(client, u, rutina_id, nombre, rir=None):
    body = {"nombre": nombre, "musculo": "Pierna", "series": 4, "descanso": 90, "rir_objetivo": rir}
    r = client.post(f"/rutinas/{rutina_id}/ejercicios/", json=body, headers=_auth(u))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _serie(client, u, ejercicio_id, peso, fecha, reps="5", rir=2):
    body = {"ejercicio_id": ejercicio_id, "series": 1, "repeticiones": reps, "rir": rir,
            "descanso": "90s", "anotaciones": str(peso), "fecha": fecha}
    r = client.post("/training-logs/", json=body, headers=_auth(u))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _precarga(client, u):
    r = client.get("/rutinas/precarga", headers=_auth(u))
    assert r.status_code == 200, r.text
    return r.json()


def test_coincide_con_los_endpoints_de_siempre(client, usuario):
    pierna = _rutina(client, usuario, "Pierna pesada", 1)
    torso = _rutina(client, usuario, "Torso", 2)
    sentadilla = _ejercicio(client, usuario, pierna, "Sentadilla", [2, 2, 1, 1])
    prensa = _ejercicio(client, usuario, pierna, "Prensa")
    # El mismo ejercicio en otro día: «la última vez» por nombre comparte el historial.
    sentadilla_torso = _ejercicio(client, usuario, torso, "SENTADILLA")
    _serie(client, usuario, sentadilla, 100, "2026-12-01")
    _serie(client, usuario, sentadilla, 102.5, "2026-12-08")
    _serie(client, usuario, sentadilla_torso, 105, "2026-12-10", reps="4", rir=1)
    _serie(client, usuario, prensa, 200, "2026-12-08")

    p = _precarga(client, usuario)
    h = _auth(usuario)

    assert [r["rutina"]["id"] for r in p["rutinas"]] == [pierna, torso]
    for r in p["rutinas"]:
        rid = r["rutina"]["id"]
        assert r["rutina"] == client.get(f"/rutinas/{rid}", headers=h).json()
        assert r["ejercicios"] == client.get(f"/rutinas/{rid}/ejercicios/", headers=h).json()

    ids = {sentadilla, prensa, sentadilla_torso}
    assert set(p["ultimo_por_ejercicio"]) == {str(i) for i in ids}
    for i in ids:
        assert p["ultimo_por_ejercicio"][str(i)] == client.get(f"/training-logs/ultimo/{i}", headers=h).json()

    assert set(p["ultimo_por_nombre"]) == {"Sentadilla", "Prensa", "SENTADILLA"}
    for nombre, valor in p["ultimo_por_nombre"].items():
        logs = client.get(f"/training-logs/ejercicio/nombre/{nombre}/historial", headers=h).json()["logs"]
        assert valor == logs[-1]
    # Por nombre gana la serie más reciente de cualquiera de los dos días.
    assert p["ultimo_por_nombre"]["Sentadilla"] == {"fecha": "2026-12-10", "peso": 105.0, "repeticiones": 4, "rir": 1.0, "series": 1}


def test_rutina_sin_ejercicios_y_ejercicio_sin_registros(client, usuario):
    vacia = _rutina(client, usuario, "Descanso activo", 3)
    pierna = _rutina(client, usuario, "Pierna", 1)
    nuevo = _ejercicio(client, usuario, pierna, "Zancada búlgara")

    p = _precarga(client, usuario)
    por_id = {r["rutina"]["id"]: r for r in p["rutinas"]}
    assert por_id[vacia]["ejercicios"] == []
    assert [e["id"] for e in por_id[pierna]["ejercicios"]] == [nuevo]
    # Sin registros: null (equivale al 404 de /training-logs/ultimo/{id}).
    assert p["ultimo_por_ejercicio"] == {str(nuevo): None}
    assert p["ultimo_por_nombre"] == {"Zancada búlgara": None}
    assert client.get(f"/training-logs/ultimo/{nuevo}", headers=_auth(usuario)).status_code == 404


def test_usuario_sin_rutinas(client, usuario):
    p = _precarga(client, usuario)
    assert {k: p[k] for k in ("rutinas", "ultimo_por_ejercicio", "ultimo_por_nombre")} == \
        {"rutinas": [], "ultimo_por_ejercicio": {}, "ultimo_por_nombre": {}}
    # El ciclo de un usuario sin rutinas ni días completados (docs/arquitectura/ciclo-entrenamiento.md).
    assert (p.get("ciclo") or {}).get("rutinas") == [] and p["ciclo"]["numero"] is None


def test_nunca_devuelve_rutinas_ni_registros_de_otro_usuario(client, usuario):
    mia = _rutina(client, usuario, "Mi pierna", 1)
    mi_sentadilla = _ejercicio(client, usuario, mia, "Sentadilla")
    _serie(client, usuario, mi_sentadilla, 80, "2026-12-01")

    otra = _registrar(client)
    suya = _rutina(client, otra, "Rutina ajena", 1)
    su_sentadilla = _ejercicio(client, otra, suya, "Sentadilla")
    _serie(client, otra, su_sentadilla, 150, "2026-12-11")
    # Aunque la otra persona registre una serie con el id de MI ejercicio, no es mía.
    _serie(client, otra, mi_sentadilla, 160, "2026-12-11")

    p = _precarga(client, usuario)
    texto = str(p)
    assert [r["rutina"]["id"] for r in p["rutinas"]] == [mia]
    assert "Rutina ajena" not in texto and "150" not in texto and "160" not in texto
    assert p["ultimo_por_ejercicio"][str(mi_sentadilla)]["anotaciones"] == "80"
    assert p["ultimo_por_nombre"]["Sentadilla"]["peso"] == 80.0

    q = _precarga(client, otra)
    assert [r["rutina"]["id"] for r in q["rutinas"]] == [suya]
    assert "Mi pierna" not in str(q)


def test_sin_sesion_no_devuelve_nada(client):
    # Sin cabecera, HTTPBearer responde 403 en toda la API (igual que GET /rutinas/).
    assert client.get("/rutinas/precarga").status_code == client.get("/rutinas/").status_code == 403
    r = client.get("/rutinas/precarga", headers={"Authorization": "Bearer token-falso"})
    assert r.status_code == 401


def test_numero_fijo_de_consultas_a_la_bd(client, usuario):
    """No una consulta por ejercicio: con 1 o con 12 ejercicios, las mismas."""
    from config import engine

    def consultas():
        n = []
        escuchar = lambda *a, **k: n.append(1)  # noqa: E731
        event.listen(engine, "before_cursor_execute", escuchar)
        try:
            _precarga(client, usuario)
        finally:
            event.remove(engine, "before_cursor_execute", escuchar)
        return len(n)

    r1 = _rutina(client, usuario, "Uno", 1)
    _serie(client, usuario, _ejercicio(client, usuario, r1, "Ejercicio 0"), 50, "2026-12-01")
    con_uno = consultas()

    for d in range(2, 5):
        r = _rutina(client, usuario, f"Día {d}", d)
        for k in range(3):
            e = _ejercicio(client, usuario, r, f"Ejercicio {d}-{k}")
            _serie(client, usuario, e, 60 + k, "2026-12-02")
    con_doce = consultas()

    assert con_doce == con_uno
    # Usuario de la sesión + rutinas, ejercicios, catálogo, últimos registros, y las vueltas del ciclo
    # (docs/arquitectura/ciclo-entrenamiento.md). Con días completados, 2 fijas más: sus filas y las
    # fechas con series de la tira.
    assert con_uno <= 7
