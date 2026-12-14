"""Mesociclo: peso con decimales, meta/duración/frecuencia y validación (docs/arquitectura/mesociclo.md, #19).

BD SQLite temporal de conftest; solo datos ficticios.
"""
import pytest
from sqlalchemy import text

FECHA = "2026-12-12"


@pytest.fixture(autouse=True)
def sin_limite_de_registro(client):
    """Cada prueba registra un usuario nuevo; /auth/register admite 5 por minuto."""
    from app.controllers.auth import _limiter
    _limiter.reset()


def _h(usuario):
    return {"Authorization": f"Bearer {usuario['access_token']}"}


def _crear(client, usuario, **campos):
    body = {"fecha_inicio": FECHA, "peso_inicial": 75, "medidas": {}, "meta": "Hipertrofia",
            "duracion_semanas": 12, "frecuencia_medidas": "semanal", **campos}
    return client.post("/mesociclos/", json=body, headers=_h(usuario))


def _actual(client, usuario):
    r = client.get("/mesociclos/activo", headers=_h(usuario))
    assert r.status_code == 200, r.text
    return r.json()


def _poner_en_bd(meso_id, **valores):
    """Simula un dato puesto a mano en Neon (o uno antiguo)."""
    from config import engine
    sets = ", ".join(f"{k} = :{k}" for k in valores)
    with engine.begin() as c:
        c.execute(text(f"UPDATE mesociclos SET {sets} WHERE id = :id"), {"id": meso_id, **valores})


def _mensajes(r):
    detail = r.json()["detail"]
    return " ".join(d["msg"] for d in detail) if isinstance(detail, list) else detail


# ── 1.1 Peso con decimales ────────────────────────────────────
def test_crear_con_peso_decimal(client, usuario):
    r = _crear(client, usuario, peso_inicial=75.5)
    assert r.status_code == 201, r.text
    assert r.json()["peso_inicial"] == 75.5
    assert _actual(client, usuario)["peso_inicial"] == 75.5


def test_editar_con_peso_decimal(client, usuario):
    meso = _crear(client, usuario).json()
    r = client.put(f"/mesociclos/{meso['id']}", headers=_h(usuario), json={
        "fecha_inicio": FECHA, "peso_inicial": 80.5, "medidas": {}, "meta": "Hipertrofia",
        "duracion_semanas": 12, "frecuencia_medidas": "semanal"})
    assert r.status_code == 200, r.text
    assert r.json()["peso_inicial"] == 80.5


@pytest.mark.parametrize("peso", [80.5, None])
def test_leer_un_peso_decimal_o_nulo_guardado_no_da_500(client, usuario, peso):
    meso = _crear(client, usuario).json()
    _poner_en_bd(meso["id"], peso_inicial=peso)
    assert _actual(client, usuario)["peso_inicial"] == peso


@pytest.mark.parametrize("peso", [0, -5, 400.5])
def test_peso_fuera_de_rango_da_422_con_mensaje(client, usuario, peso):
    r = _crear(client, usuario, peso_inicial=peso)
    assert r.status_code == 422, r.text
    assert "peso inicial" in _mensajes(r)


def test_peso_400_es_valido(client, usuario):
    assert _crear(client, usuario, peso_inicial=400).status_code == 201


# ── 1.3 Meta, duración y frecuencia al crear ─────────────────
def test_crear_guarda_meta_duracion_y_frecuencia(client, usuario):
    r = _crear(client, usuario, meta="Fuerza", duracion_semanas=24, frecuencia_medidas="mensual")
    assert r.status_code == 201, r.text
    meso = _actual(client, usuario)
    assert (meso["meta"], meso["duracion_semanas"], meso["frecuencia_medidas"]) == ("Fuerza", 24, "mensual")


def test_crear_sin_esos_campos_usa_los_del_formulario(client, usuario):
    r = client.post("/mesociclos/", json={"fecha_inicio": FECHA, "peso_inicial": 75}, headers=_h(usuario))
    assert r.status_code == 201, r.text
    m = r.json()
    assert (m["meta"], m["duracion_semanas"], m["frecuencia_medidas"]) == ("Hipertrofia", 12, "semanal")


@pytest.mark.parametrize("campos, texto", [
    ({"duracion_semanas": 10}, "8, 12, 16 o 24 semanas"),
    ({"duracion_semanas": 4}, "8, 12, 16 o 24 semanas"),
    ({"duracion_semanas": 8, "frecuencia_medidas": "mensual"}, "3, 6, 9 o 12 meses"),
    ({"meta": "Volumen"}, "La meta debe ser una de"),
    ({"frecuencia_medidas": "diaria"}, "«semanal» o «mensual»"),
])
def test_valores_fuera_del_formulario_dan_422_con_mensaje(client, usuario, campos, texto):
    r = _crear(client, usuario, **campos)
    assert r.status_code == 422, r.text
    assert texto in _mensajes(r)


# ── Editar (Perfil «Guardar meta») ────────────────────────────
def _editar(client, usuario, meso, **campos):
    body = {k: meso[k] for k in ("fecha_inicio", "peso_inicial", "medidas", "meta",
                                 "duracion_semanas", "frecuencia_medidas")}
    return client.put(f"/mesociclos/{meso['id']}", json={**body, **campos}, headers=_h(usuario))


def test_editar_la_meta_de_un_mesociclo_antiguo_de_4_semanas(client, usuario):
    """Como el activo real (id 5): 4 semanas no es opción del formulario, pero Perfil la reenvía."""
    meso = _crear(client, usuario).json()
    _poner_en_bd(meso["id"], duracion_semanas=4)
    meso["duracion_semanas"] = 4
    r = _editar(client, usuario, meso, meta="Definición")
    assert r.status_code == 200, r.text
    assert (r.json()["meta"], r.json()["duracion_semanas"]) == ("Definición", 4)


def test_editar_a_una_duracion_fuera_del_formulario_da_422(client, usuario):
    meso = _crear(client, usuario).json()
    r = _editar(client, usuario, meso, duracion_semanas=10)
    assert r.status_code == 422, r.text
    assert "8, 12, 16 o 24 semanas" in _mensajes(r)
    assert _actual(client, usuario)["duracion_semanas"] == 12


def test_editar_con_meta_fuera_de_la_lista_da_422(client, usuario):
    meso = _crear(client, usuario).json()
    r = _editar(client, usuario, meso, meta="Volumen")
    assert r.status_code == 422, r.text


# ── Extender («¿Qué sigue?») ──────────────────────────────────
def test_extender_con_opciones_validas(client, usuario):
    meso = _crear(client, usuario).json()
    r = client.post(f"/mesociclos/{meso['id']}/extender", json={"semanas_extra": 8, "meta": "Fuerza"},
                    headers=_h(usuario))
    assert r.status_code == 200, r.text
    assert (r.json()["duracion_semanas"], r.json()["meta"]) == (20, "Fuerza")


@pytest.mark.parametrize("cuerpo, texto", [
    ({"semanas_extra": 5, "meta": "Fuerza"}, "4, 8, 12 o 16 semanas"),
    ({"semanas_extra": 8, "meta": "Volumen"}, "La meta debe ser una de"),
])
def test_extender_fuera_de_las_opciones_da_422(client, usuario, cuerpo, texto):
    meso = _crear(client, usuario).json()
    r = client.post(f"/mesociclos/{meso['id']}/extender", json=cuerpo, headers=_h(usuario))
    assert r.status_code == 422, r.text
    assert texto in _mensajes(r)
    assert _actual(client, usuario)["duracion_semanas"] == 12
