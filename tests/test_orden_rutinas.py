"""Orden estable del ciclo (docs/arquitectura/ciclo-entrenamiento.md, sección 4).

La posición de cada rutina es su orden por (dia, id): estable aunque `dia` tenga repetidos o huecos.
El servidor mantiene `dia` = posición (1…N) al crear, editar y borrar. Datos ficticios.
"""
from datetime import date

import pytest
from sqlalchemy.dialects.sqlite.base import DATE as SQLITE_DATE

from app.models.routine import Routine


@pytest.fixture(autouse=True)
def fechas_como_postgres(monkeypatch):
    """Routine guarda fecha_creacion como cadena 'YYYY-MM-DD'; SQLite exige un date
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


def _crear(client, u, nombre, dia):
    r = client.post("/rutinas/", json={"nombre": nombre, "dia": dia}, headers=_auth(u))
    assert r.status_code == 201, r.text
    return r.json()


def _lista(client, u):
    r = client.get("/rutinas/", headers=_auth(u))
    assert r.status_code == 200, r.text
    return r.json()


def _orden(client, u):
    """[(nombre, dia, posicion, n)] en el orden en que llegan."""
    return [(r["nombre"], r["dia"], r.get("posicion"), r.get("n")) for r in _lista(client, u)]


def _usuario_id(client, u):
    return client.get("/auth/me", headers=_auth(u)).json()["id"]


def _datos_antiguos(client, u, filas):
    """Escribe rutinas directamente en la BD, como las dejó la app anterior (con `dia` repetidos
    o con huecos), sin pasar por la normalización. Devuelve {nombre: id} en orden de inserción."""
    from config import SessionLocal
    uid = _usuario_id(client, u)
    db = SessionLocal()
    try:
        ids = {}
        for nombre, dia in filas:
            r = Routine(usuario_id=uid, nombre=nombre, dia=dia)
            db.add(r)
            db.flush()
            ids[nombre] = r.id
        db.commit()
        return ids
    finally:
        db.close()


# Tus datos reales del 13-12-2026 (sección 2 del documento), con nombres de rutina y sin ids reales:
# Pierna y el primer Descanso comparten dia = 3; Pierna se creó antes (id menor).
CICLO_ANTIGUO = [
    ("Empuje", 1), ("Jale", 2), ("Pierna", 3), ("Descanso A", 3),
    ("Pecho y espalda", 4), ("Brazo", 5), ("Descanso B", 6),
]
ORDEN_ESPERADO = ["Empuje", "Jale", "Pierna", "Descanso A", "Pecho y espalda", "Brazo", "Descanso B"]


def test_dos_rutinas_con_el_mismo_dia_tienen_posiciones_distintas_por_id(client, usuario):
    ids = _datos_antiguos(client, usuario, CICLO_ANTIGUO)
    assert ids["Pierna"] < ids["Descanso A"]

    lista = _lista(client, usuario)
    assert [r["nombre"] for r in lista] == ORDEN_ESPERADO
    por_nombre = {r["nombre"]: r for r in lista}
    assert (por_nombre["Pierna"]["dia"], por_nombre["Pierna"].get("posicion")) == (3, 3)
    assert (por_nombre["Descanso A"]["dia"], por_nombre["Descanso A"].get("posicion")) == (3, 4)
    assert [r.get("posicion") for r in lista] == list(range(1, 8))
    assert {r.get("n") for r in lista} == {7}

    # Leer no cambia nada en la BD: `dia` sigue como estaba.
    assert [r["dia"] for r in lista] == [1, 2, 3, 3, 4, 5, 6]


def test_la_posicion_es_la_misma_en_el_detalle_y_en_la_precarga(client, usuario):
    ids = _datos_antiguos(client, usuario, CICLO_ANTIGUO)
    h = _auth(usuario)
    detalle = client.get(f"/rutinas/{ids['Descanso A']}", headers=h).json()
    assert (detalle.get("posicion"), detalle.get("n")) == (4, 7)

    precarga = client.get("/rutinas/precarga", headers=h).json()
    assert [p["rutina"].get("posicion") for p in precarga["rutinas"]] == list(range(1, 8))
    assert [p["rutina"]["nombre"] for p in precarga["rutinas"]] == ORDEN_ESPERADO


def test_el_primer_cambio_desde_la_app_normaliza_los_datos_antiguos(client, usuario):
    _datos_antiguos(client, usuario, CICLO_ANTIGUO)
    _crear(client, usuario, "Hombros", 99)  # al final

    assert _orden(client, usuario) == [
        (nombre, i, i, 8) for i, nombre in enumerate(ORDEN_ESPERADO + ["Hombros"], start=1)
    ]


def test_crear_en_una_posicion_desplaza_las_siguientes(client, usuario):
    for i, nombre in enumerate(["A", "B", "C", "D", "E", "F", "G"], start=1):
        _crear(client, usuario, nombre, i)

    nueva = _crear(client, usuario, "Nueva", 2)
    assert (nueva["dia"], nueva.get("posicion"), nueva.get("n")) == (2, 2, 8)
    assert _orden(client, usuario) == [
        (nombre, i, i, 8) for i, nombre in enumerate(["A", "Nueva", "B", "C", "D", "E", "F", "G"], start=1)
    ]


def test_crear_fuera_de_rango_va_al_principio_o_al_final(client, usuario):
    _crear(client, usuario, "A", 1)
    _crear(client, usuario, "B", 2)
    _crear(client, usuario, "Al final", 50)
    _crear(client, usuario, "Al principio", 0)
    assert [(n, d) for n, d, _, _ in _orden(client, usuario)] == [
        ("Al principio", 1), ("A", 2), ("B", 3), ("Al final", 4),
    ]


def test_borrar_compacta_sin_huecos(client, usuario):
    creadas = [_crear(client, usuario, nombre, i) for i, nombre in enumerate(["A", "B", "C", "D", "E", "F", "G"], start=1)]
    r = client.delete(f"/rutinas/{creadas[2]['id']}", headers=_auth(usuario))
    assert r.status_code == 204
    assert _orden(client, usuario) == [
        (nombre, i, i, 6) for i, nombre in enumerate(["A", "B", "D", "E", "F", "G"], start=1)
    ]


def test_editar_dia_mueve_la_rutina(client, usuario):
    creadas = [_crear(client, usuario, nombre, i) for i, nombre in enumerate(["A", "B", "C", "D", "E", "F", "G"], start=1)]
    f = creadas[5]
    r = client.put(f"/rutinas/{f['id']}", json={"nombre": "F", "dia": 2}, headers=_auth(usuario))
    assert r.status_code == 200, r.text
    assert (r.json()["dia"], r.json().get("posicion")) == (2, 2)
    assert _orden(client, usuario) == [
        (nombre, i, i, 7) for i, nombre in enumerate(["A", "F", "B", "C", "D", "E", "G"], start=1)
    ]


def test_editar_solo_el_nombre_no_cambia_el_orden_aunque_haya_repetidos(client, usuario):
    ids = _datos_antiguos(client, usuario, CICLO_ANTIGUO)
    # La app anterior envía el `dia` guardado (3); la nueva, la posición (4). Ninguno mueve nada.
    for dia_enviado in (3, 4):
        r = client.put(f"/rutinas/{ids['Descanso A']}", json={"nombre": "Descanso A", "dia": dia_enviado},
                       headers=_auth(usuario))
        assert r.status_code == 200, r.text
        assert [n for n, *_ in _orden(client, usuario)] == ORDEN_ESPERADO
    assert [(d, p) for _, d, p, _ in _orden(client, usuario)] == [(i, i) for i in range(1, 8)]


def test_normalizar_no_toca_las_rutinas_de_otro_usuario(client, usuario):
    import uuid
    otro_body = {
        "nombre": "Otro Atleta", "email": f"otro-{uuid.uuid4().hex[:8]}@example.com",
        "contrasena": "contrasena-de-prueba", "fecha_nacimiento": "2000-01-01",
        "altura": 170, "peso": 70, "meta": "Hipertrofia",
    }
    otro = client.post("/auth/register", json=otro_body).json()
    _datos_antiguos(client, otro, [("X", 5), ("Y", 5)])

    _crear(client, usuario, "Mía", 1)
    _crear(client, usuario, "Mía 2", 1)

    assert [(n, d, p) for n, d, p, _ in _orden(client, otro)] == [("X", 5, 1), ("Y", 5, 2)]
