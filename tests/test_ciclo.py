"""Ciclo por vueltas (docs/arquitectura/ciclo-entrenamiento.md, secciones 3, 5 y 6).

Ciclo de 7 como el del documento (sección 2): Empuje, Jale, Pierna, Descanso, Pecho y espalda,
Brazo, Descanso. Fechas de diciembre de 2026 (el 14 es lunes). El reloj se congela a mediodía de
Colombia con freezegun. BD SQLite temporal de conftest; solo datos ficticios.
"""
import re
import uuid
from contextlib import contextmanager
from datetime import date
from pathlib import Path

import pytest
from freezegun import freeze_time
from sqlalchemy.dialects.sqlite.base import DATE as SQLITE_DATE

BOGOTA = {"X-Zona-Horaria": "America/Bogota"}
DOC = Path(__file__).resolve().parent.parent / "docs" / "arquitectura" / "ciclo-entrenamiento.md"
CICLO = [("E", "Empuje"), ("J", "Jale"), ("P", "Pierna"), ("D4", "Descanso"),
         ("PE", "Pecho y espalda"), ("B", "Brazo"), ("D7", "Descanso")]


@pytest.fixture(autouse=True)
def fechas_como_postgres(monkeypatch):
    """Routine y TrainingLog guardan fechas como cadena 'YYYY-MM-DD'; SQLite exige un date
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


@contextmanager
def el_dia(fecha: str):
    """Mediodía de Colombia (17:00 UTC) del día dado."""
    with freeze_time(f"{fecha} 17:00:00"):
        yield


def _auth(usuario):
    """Token emitido en el instante congelado (el del fixture caducaría en fechas futuras)."""
    from jose import jwt as jose_jwt
    from app.utils.jwt import SECRET_KEY, ALGORITHM, create_access_token
    sub = jose_jwt.decode(usuario["access_token"], SECRET_KEY, algorithms=[ALGORITHM],
                          options={"verify_exp": False})["sub"]
    return {"Authorization": f"Bearer {create_access_token({'sub': sub})}", **BOGOTA}


def _ciclo_de_7(client, u):
    ids = {}
    with el_dia("2026-12-13"):
        for i, (clave, nombre) in enumerate(CICLO, start=1):
            r = client.post("/rutinas/", json={"nombre": nombre, "dia": i}, headers=_auth(u))
            assert r.status_code == 201, r.text
            ids[clave] = r.json()["id"]
    return ids


def _completar(client, u, rutina_id, fecha, id_cliente=None, momento=None, esperado=(200, 201)):
    body = {"id_cliente": id_cliente or str(uuid.uuid4()), "rutina_id": rutina_id, "fecha": fecha}
    if momento:
        body["momento"] = momento
    r = client.post("/ciclo/completados", json=body, headers=_auth(u))
    assert r.status_code in esperado, r.text
    return r.json()


def _hacer(client, u, ids, *pasos):
    """pasos: (fecha, clave) en orden. Cada uno, enviado ese día con el reloj de ese día."""
    hechos = {}
    for fecha, clave in pasos:
        with el_dia(fecha):
            hechos[(fecha, clave)] = _completar(client, u, ids[clave], fecha)
    return hechos


def _ciclo(client, u, hoy):
    with el_dia(hoy):
        r = client.get("/ciclo", headers=_auth(u))
    assert r.status_code == 200, r.text
    return r.json()


def _estado(c, rutina_id):
    return next(r for r in c["rutinas"] if r["rutina_id"] == rutina_id)["estado"]


def _dias(c):
    return {d["fecha"]: d["estado"] for d in c["dias"]}


# ── Reglas básicas ─────────────────────────────────────────────────────────────

def test_completar_con_el_endpoint_antiguo_sigue_hecho_al_dia_siguiente(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    with el_dia("2026-12-14"):
        r = client.post(f"/rutinas/{ids['E']}/completar", headers=_auth(usuario))
        assert r.status_code == 200, r.text
    c = _ciclo(client, usuario, "2026-12-15")
    assert _estado(c, ids["E"]) == "hecha"
    assert c["numero"] == 1 and c["inicio"] == "2026-12-14"
    # completado_hoy no cambia: lo siguen leyendo las versiones de la PWA en caché.
    with el_dia("2026-12-15"):
        lista = client.get("/rutinas/", headers=_auth(usuario)).json()
    assert next(r for r in lista if r["id"] == ids["E"])["completado_hoy"] is False


def test_completar_con_el_endpoint_antiguo_dos_veces_el_mismo_dia_no_duplica(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    with el_dia("2026-12-14"):
        for _ in range(2):
            assert client.post(f"/rutinas/{ids['E']}/completar", headers=_auth(usuario)).status_code == 200
    c = _ciclo(client, usuario, "2026-12-14")
    assert c["hechos"] == 1 and c["retraso"] == 0


def test_empezar_en_jale_y_cerrar_al_completar_empuje(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "J"), ("2026-12-15", "P"), ("2026-12-16", "D4"),
           ("2026-12-17", "PE"), ("2026-12-18", "B"), ("2026-12-19", "D7"))
    c = _ciclo(client, usuario, "2026-12-19")
    assert c["cerrada_por"] is None and c["siguiente"] == ids["E"]

    _hacer(client, usuario, ids, ("2026-12-20", "E"))
    c = _ciclo(client, usuario, "2026-12-20")
    assert (c["numero"], c["inicio"], c["fin"], c["cerrada_por"]) == (1, "2026-12-14", "2026-12-20", "completa")
    assert c["retraso"] == 0 and c["hechos"] == 7 and c["n"] == 7
    assert {r["estado"] for r in c["rutinas"]} == {"hecha"}


def test_faltar_a_pierna_es_retraso_y_pierna_sigue_pendiente(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"))
    c = _ciclo(client, usuario, "2026-12-17")  # el 16 no entrenó; el 17 aún nada
    assert (c["hechos"], c["retraso"]) == (2, 1)
    assert _estado(c, ids["P"]) == "pendiente" and c["siguiente"] == ids["P"]
    assert _dias(c)["2026-12-16"] == "sin_entrenar"

    _hacer(client, usuario, ids, ("2026-12-17", "P"))
    c = _ciclo(client, usuario, "2026-12-17")
    assert (c["hechos"], c["retraso"]) == (3, 1)
    assert c["siguiente"] == ids["D4"]


def test_dos_dias_sin_entrenar_no_saltan_ninguna_rutina(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"), ("2026-12-16", "P"),
           ("2026-12-17", "D4"))
    c = _ciclo(client, usuario, "2026-12-20")
    assert c["retraso"] == 2
    assert c["siguiente"] == ids["PE"]
    assert [_dias(c)[f] for f in ("2026-12-18", "2026-12-19")] == ["sin_entrenar", "sin_entrenar"]
    assert {_estado(c, ids[k]) for k in ("PE", "B", "D7")} == {"pendiente"}


def test_dia_con_series_sin_completar_la_rutina_sale_a_medias(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"))
    with el_dia("2026-12-15"):
        r = client.post("/training-logs/", headers=_auth(usuario), json={
            "ejercicio_id": 3, "series": 1, "repeticiones": "5", "rir": 2, "descanso": "90s",
            "anotaciones": "60", "fecha": "2026-12-15", "id_cliente": str(uuid.uuid4())})
        assert r.status_code == 201, r.text
    c = _ciclo(client, usuario, "2026-12-17")
    assert _dias(c) == {"2026-12-14": "entreno", "2026-12-15": "a_medias", "2026-12-16": "sin_entrenar"}


def test_dos_rutinas_el_mismo_dia_son_adelanto(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-14", "J"))
    c = _ciclo(client, usuario, "2026-12-14")
    assert (c["hechos"], c["retraso"]) == (2, -1)


# ── Cierre por repetición (solo entrenos) y descansos de más ───────────────────

def test_repetir_un_entreno_en_otra_fecha_cierra_la_vuelta(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"), ("2026-12-16", "E"))
    c = _ciclo(client, usuario, "2026-12-16")
    assert (c["numero"], c["inicio"], c["hechos"]) == (2, "2026-12-16", 1)
    assert _estado(c, ids["E"]) == "hecha" and _estado(c, ids["J"]) == "pendiente"
    a = c["anterior"]
    assert (a["numero"], a["inicio"], a["fin"], a["cerrada_por"]) == (1, "2026-12-14", "2026-12-15", "repeticion")
    assert a["no_hechas"] == ["Pierna", "Pecho y espalda", "Brazo"]
    assert a["no_registrados"] == ["Descanso", "Descanso"]


def test_repetir_un_entreno_la_misma_fecha_no_cierra_nada(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-14", "E"))
    c = _ciclo(client, usuario, "2026-12-14")
    assert (c["numero"], c["hechos"], c["cerrada_por"], c["anterior"]) == (1, 1, None, None)


def test_descanso_de_mas_en_otra_fecha_no_cierra_y_mantiene_la_racha(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"), ("2026-12-16", "P"),
           ("2026-12-17", "D4"), ("2026-12-18", "D4"))
    c = _ciclo(client, usuario, "2026-12-18")
    assert (c["numero"], c["cerrada_por"], c["anterior"]) == (1, None, None)
    assert (c["hechos"], c["retraso"]) == (4, 1)          # el descanso de más no resta retraso
    assert _dias(c)["2026-12-17"] == "descanso" and _dias(c)["2026-12-18"] == "descanso_de_mas"
    with el_dia("2026-12-18"):
        racha = client.get("/training-logs/streak", headers=_auth(usuario)).json()["racha"]
    assert racha == 2  # registros de descanso del 17 y del 18 (los entrenos aquí no tienen series)


def test_con_todos_los_entrenos_y_un_descanso_pendiente_la_vuelta_sigue_abierta(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"), ("2026-12-16", "P"),
           ("2026-12-17", "D4"), ("2026-12-18", "PE"), ("2026-12-19", "B"))
    c = _ciclo(client, usuario, "2026-12-19")
    assert c["cerrada_por"] is None and c["siguiente"] == ids["D7"]


def test_brazo_y_al_dia_siguiente_descanso_cierran_la_vuelta_completa(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"), ("2026-12-16", "P"),
           ("2026-12-17", "D4"), ("2026-12-18", "PE"), ("2026-12-19", "B"), ("2026-12-20", "D7"))
    c = _ciclo(client, usuario, "2026-12-20")  # el día del cierre se ve completa
    assert (c["numero"], c["fin"], c["cerrada_por"], c["retraso"]) == (1, "2026-12-20", "completa", 0)

    c = _ciclo(client, usuario, "2026-12-21")  # al día siguiente, vuelta nueva vacía
    assert (c["numero"], c["inicio"], c["hechos"], c["retraso"], c["siguiente"]) == (None, None, 0, 0, None)
    assert {r["estado"] for r in c["rutinas"]} == {"pendiente"}
    assert (c["anterior"]["numero"], c["anterior"]["cerrada_por"]) == (1, "completa")


def test_olvidar_el_descanso_y_repetir_un_entreno_cierra_con_no_registrado(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"), ("2026-12-16", "P"),
           ("2026-12-17", "D4"), ("2026-12-18", "PE"), ("2026-12-19", "B"), ("2026-12-21", "E"))
    c = _ciclo(client, usuario, "2026-12-21")
    assert (c["numero"], c["inicio"]) == (2, "2026-12-21")
    a = c["anterior"]
    assert (a["fin"], a["cerrada_por"], a["no_hechas"], a["no_registrados"]) == \
        ("2026-12-19", "repeticion", [], ["Descanso"])


# ── El mismo día del cierre «completa» ─────────────────────────────────────────

SEMANA_COMPLETA = (("2026-12-14", "E"), ("2026-12-15", "J"), ("2026-12-16", "P"), ("2026-12-17", "D4"),
                   ("2026-12-18", "PE"), ("2026-12-19", "B"), ("2026-12-20", "D7"))
VUELTA_1_CERRADA = {"numero": 1, "inicio": "2026-12-14", "fin": "2026-12-20", "cerrada_por": "completa",
                    "retraso": 0, "no_hechas": [], "no_registrados": []}


def test_entreno_el_mismo_dia_del_cierre_abre_la_vuelta_siguiente(client, usuario):
    """Domingo 20: el Descanso cierra la vuelta 1; esa tarde, Empuje (hecho el 14). Es un entreno
    repetido en otra fecha (regla 5): abre la vuelta 2, no se queda como duplicado en la 1."""
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, *SEMANA_COMPLETA)
    with el_dia("2026-12-20"):
        e = _completar(client, usuario, ids["E"], "2026-12-20")
    assert e["vuelta"] == 2
    c = _ciclo(client, usuario, "2026-12-20")
    assert (c["numero"], c["inicio"], c["cerrada_por"], c["hechos"]) == (2, "2026-12-20", None, 1)
    assert _estado(c, ids["E"]) == "hecha"
    assert c["anterior"] == VUELTA_1_CERRADA


def test_descanso_de_mas_el_mismo_dia_del_cierre_se_queda_en_la_vuelta_cerrada(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, *SEMANA_COMPLETA)
    with el_dia("2026-12-20"):
        d = _completar(client, usuario, ids["D4"], "2026-12-20")
    assert d["vuelta"] == 1
    c = _ciclo(client, usuario, "2026-12-20")
    assert (c["numero"], c["fin"], c["cerrada_por"], c["anterior"]) == (1, "2026-12-20", "completa", None)
    assert _ciclo(client, usuario, "2026-12-21")["numero"] is None  # no abrió otra


def test_el_mismo_entreno_dos_veces_el_dia_del_cierre_cuenta_una_vez_en_la_nueva(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, *SEMANA_COMPLETA)
    with el_dia("2026-12-20"):
        a = _completar(client, usuario, ids["E"], "2026-12-20")
        b = _completar(client, usuario, ids["E"], "2026-12-20")
    assert (a["vuelta"], b["vuelta"]) == (2, 2)
    c = _ciclo(client, usuario, "2026-12-20")
    assert (c["numero"], c["hechos"], c["retraso"]) == (2, 1, 0)
    e = next(r for r in c["rutinas"] if r["rutina_id"] == ids["E"])
    assert e["id_cliente"] == a["id_cliente"]
    assert c["anterior"] == VUELTA_1_CERRADA


# ── Vueltas congeladas, rutinas que cambian ────────────────────────────────────

def test_cambiar_rutinas_despues_de_cerrar_no_cambia_la_vuelta_cerrada(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"), ("2026-12-17", "E"))
    antes = _ciclo(client, usuario, "2026-12-17")["anterior"]
    with el_dia("2026-12-18"):
        assert client.post("/rutinas/", json={"nombre": "Hombros", "dia": 8}, headers=_auth(usuario)).status_code == 201
        assert client.delete(f"/rutinas/{ids['P']}", headers=_auth(usuario)).status_code == 204
    c = _ciclo(client, usuario, "2026-12-18")
    assert c["anterior"] == antes
    assert (c["numero"], c["inicio"], c["hechos"]) == (2, "2026-12-17", 1)


def test_anadir_a_mitad_y_borrar_la_unica_pendiente(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"))
    with el_dia("2026-12-14"):
        hombros = client.post("/rutinas/", json={"nombre": "Hombros", "dia": 8}, headers=_auth(usuario)).json()["id"]
    c = _ciclo(client, usuario, "2026-12-14")
    assert c["n"] == 8 and _estado(c, hombros) == "pendiente"

    _hacer(client, usuario, ids, ("2026-12-15", "J"), ("2026-12-16", "P"), ("2026-12-17", "D4"),
           ("2026-12-18", "PE"), ("2026-12-19", "B"), ("2026-12-20", "D7"))
    assert _ciclo(client, usuario, "2026-12-20")["cerrada_por"] is None  # falta Hombros
    with el_dia("2026-12-20"):
        assert client.delete(f"/rutinas/{hombros}", headers=_auth(usuario)).status_code == 204
    c = _ciclo(client, usuario, "2026-12-20")
    assert (c["cerrada_por"], c["fin"], c["n"]) == ("completa", "2026-12-20", 7)


def test_reordenar_no_cambia_lo_hecho(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"))
    with el_dia("2026-12-14"):
        r = client.put(f"/rutinas/{ids['E']}", json={"nombre": "Empuje", "dia": 3}, headers=_auth(usuario))
        assert r.status_code == 200
    c = _ciclo(client, usuario, "2026-12-14")
    e = next(r for r in c["rutinas"] if r["rutina_id"] == ids["E"])
    assert (e["estado"], e["posicion"]) == ("hecha", 3)


# ── Sin red: fecha del teléfono, subidas tardías, idempotencia ─────────────────

def test_completado_que_llega_tarde_cuenta_en_su_fecha(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    with el_dia("2026-12-15"):
        _completar(client, usuario, ids["E"], "2026-12-14")
    c = _ciclo(client, usuario, "2026-12-15")
    e = next(r for r in c["rutinas"] if r["rutina_id"] == ids["E"])
    assert (c["inicio"], e["fecha_hecha"]) == ("2026-12-14", "2026-12-14")


def test_completado_tardio_dentro_de_una_vuelta_cerrada_va_a_esa_vuelta(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"), ("2026-12-17", "E"))
    with el_dia("2026-12-18"):
        _completar(client, usuario, ids["P"], "2026-12-15")  # hecha sin red el 15, subida el 18
    c = _ciclo(client, usuario, "2026-12-18")
    assert (c["numero"], c["inicio"], c["hechos"]) == (2, "2026-12-17", 1)
    assert _estado(c, ids["P"]) == "pendiente"
    assert (c["anterior"]["fin"], c["anterior"]["no_hechas"]) == ("2026-12-15", ["Pecho y espalda", "Brazo"])


def test_mismo_id_cliente_dos_veces_es_una_sola_fila(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    with el_dia("2026-12-14"):
        a = client.post("/ciclo/completados", headers=_auth(usuario),
                        json={"id_cliente": "id-ficticio-1", "rutina_id": ids["E"], "fecha": "2026-12-14"})
        b = client.post("/ciclo/completados", headers=_auth(usuario),
                        json={"id_cliente": "id-ficticio-1", "rutina_id": ids["E"], "fecha": "2026-12-14"})
    assert (a.status_code, b.status_code) == (201, 200)
    assert a.json() == b.json()
    assert a.json()["vuelta"] == 1 and a.json()["tipo"] == "entreno"
    assert _ciclo(client, usuario, "2026-12-14")["hechos"] == 1


def test_orden_dentro_del_dia_por_momento(client, usuario):
    """En la vuelta abierta cuenta el momento del teléfono, no el orden de llegada: Pierna
    (18:00) llega antes que Empuje (08:00), pero Empuje fue antes y es el que cierra la vuelta 1."""
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"))
    with el_dia("2026-12-16"):
        p = _completar(client, usuario, ids["P"], "2026-12-16", momento="2026-12-16T18:00:00-05:00")
        assert p["vuelta"] == 1
        _completar(client, usuario, ids["E"], "2026-12-16", momento="2026-12-16T08:00:00-05:00")
    c = _ciclo(client, usuario, "2026-12-16")
    assert (c["numero"], c["inicio"], c["hechos"]) == (2, "2026-12-16", 2)
    assert _estado(c, ids["P"]) == "hecha"
    assert (c["anterior"]["fin"], c["anterior"]["no_hechas"]) == ("2026-12-15", ["Pierna", "Pecho y espalda", "Brazo"])


def test_descanso_por_la_cola_con_fecha_de_ayer_cuenta_para_la_racha(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    with el_dia("2026-12-15"):
        _completar(client, usuario, ids["D4"], "2026-12-14")
        logs = client.get("/training-logs/", headers=_auth(usuario)).json()
        racha = client.get("/training-logs/streak", headers=_auth(usuario)).json()["racha"]
    descansos = [l for l in logs if l["ejercicio_id"] == 0]
    assert [l["fecha"] for l in descansos] == ["2026-12-14"]
    assert racha == 1


def test_validaciones(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    with el_dia("2026-12-14"):
        h = _auth(usuario)
        base = {"id_cliente": "id-ficticio-2", "rutina_id": ids["E"]}
        assert client.post("/ciclo/completados", headers=h, json={**base, "fecha": "2026-12-16"}).status_code == 422
        assert client.post("/ciclo/completados", headers=h, json={**base, "fecha": "2026-12-15"}).status_code in (200, 201)
        assert client.post("/ciclo/completados", headers=h,
                           json={**base, "id_cliente": "id-ficticio-3", "fecha": "2026-12-14", "momento": "ayer"}).status_code == 422
        assert client.post("/ciclo/completados", headers=h,
                           json={**base, "id_cliente": "x" * 65, "fecha": "2026-12-14"}).status_code == 422


# ── Desmarcar ──────────────────────────────────────────────────────────────────

def test_desmarcar_en_la_vuelta_abierta_conserva_la_fila(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    h = _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"))
    id_jale = h[("2026-12-15", "J")]["id_cliente"]
    with el_dia("2026-12-15"):
        for _ in range(2):  # idempotente
            r = client.delete(f"/ciclo/completados/{id_jale}", headers=_auth(usuario))
            assert r.status_code == 200, r.text
    c = _ciclo(client, usuario, "2026-12-15")
    assert _estado(c, ids["J"]) == "pendiente" and c["hechos"] == 1

    from config import SessionLocal
    from app.models.ciclo import DiaCompletado
    db = SessionLocal()
    try:
        fila = db.query(DiaCompletado).filter(DiaCompletado.id_cliente == id_jale).one()
        assert fila.desmarcado_en is not None
    finally:
        db.close()


def test_desmarcar_el_que_cerro_hoy_reabre_y_en_una_vuelta_anterior_da_409(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    h = _hacer(client, usuario, ids, ("2026-12-14", "E"), ("2026-12-15", "J"), ("2026-12-16", "P"),
               ("2026-12-17", "D4"), ("2026-12-18", "PE"), ("2026-12-19", "B"), ("2026-12-20", "D7"))
    with el_dia("2026-12-20"):
        r = client.delete(f"/ciclo/completados/{h[('2026-12-20', 'D7')]['id_cliente']}", headers=_auth(usuario))
        assert r.status_code == 200, r.text
    c = _ciclo(client, usuario, "2026-12-20")
    assert (c["numero"], c["cerrada_por"], c["fin"]) == (1, None, None)
    assert _estado(c, ids["D7"]) == "pendiente"

    _hacer(client, usuario, ids, ("2026-12-21", "E"))  # repetición: cierra la 1 y abre la 2
    with el_dia("2026-12-21"):
        r = client.delete(f"/ciclo/completados/{h[('2026-12-15', 'J')]['id_cliente']}", headers=_auth(usuario))
    assert r.status_code == 409


# ── Aislamiento, compatibilidad y esquema ──────────────────────────────────────

def test_rutinas_y_completados_de_otro_usuario(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    h = _hacer(client, usuario, ids, ("2026-12-14", "E"))
    otro_body = {"nombre": "Otra Atleta", "email": f"otra-{uuid.uuid4().hex[:8]}@example.com",
                 "contrasena": "contrasena-de-prueba", "fecha_nacimiento": "2000-01-01",
                 "altura": 170, "peso": 70, "meta": "Hipertrofia"}
    otro = client.post("/auth/register", json=otro_body).json()
    with el_dia("2026-12-14"):
        assert client.post("/ciclo/completados", headers=_auth(otro),
                           json={"id_cliente": "id-ficticio-4", "rutina_id": ids["E"], "fecha": "2026-12-14"}).status_code == 404
        assert client.delete(f"/ciclo/completados/{h[('2026-12-14', 'E')]['id_cliente']}",
                             headers=_auth(otro)).status_code == 404
    c = _ciclo(client, otro, "2026-12-14")
    assert (c["rutinas"], c["numero"], c["hechos"]) == ([], None, 0)


def test_el_endpoint_antiguo_de_descanso_tambien_cuenta_en_la_vuelta(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    with el_dia("2026-12-14"):
        assert client.post(f"/rutinas/{ids['D4']}/descanso", headers=_auth(usuario)).status_code == 200
    c = _ciclo(client, usuario, "2026-12-14")
    assert _estado(c, ids["D4"]) == "hecha"
    with el_dia("2026-12-14"):
        logs = client.get("/training-logs/", headers=_auth(usuario)).json()
    assert len([l for l in logs if l["ejercicio_id"] == 0]) == 1


def test_la_precarga_incluye_el_ciclo(client, usuario):
    ids = _ciclo_de_7(client, usuario)
    _hacer(client, usuario, ids, ("2026-12-14", "E"))
    with el_dia("2026-12-15"):
        p = client.get("/rutinas/precarga", headers=_auth(usuario)).json()
    assert p.get("ciclo") == _ciclo(client, usuario, "2026-12-15")


def _normalizar(sql: str) -> str:
    return re.sub(r"\s+", " ", sql).strip()


def _columnas(cuerpo: str):
    columnas, pk = {}, set()
    for linea in cuerpo.split("\n"):
        linea = linea.split("--")[0].strip().rstrip(",")
        if not linea:
            continue
        m = re.fullmatch(r"PRIMARY KEY \((.+)\)", linea)
        if m:
            pk |= {c.strip() for c in m.group(1).split(",")}
            continue
        nombre, resto = linea.split(None, 1)
        if "PRIMARY KEY" in resto:
            pk.add(nombre)
            resto = resto.replace("PRIMARY KEY", "NOT NULL")
        columnas[nombre] = (_normalizar(resto.replace("NOT NULL", "")), "NOT NULL" in resto)
    return columnas, pk


@pytest.mark.parametrize("tabla_nombre, modelo, n_columnas", [
    ("vueltas", "Vuelta", 8), ("dias_completados", "DiaCompletado", 11),
])
def test_create_all_genera_lo_mismo_que_el_sql_ejecutado_en_neon(tabla_nombre, modelo, n_columnas):
    from sqlalchemy.dialects import postgresql
    from sqlalchemy.schema import CreateIndex, CreateTable
    import app.models.ciclo as modelos

    tabla = getattr(modelos, modelo).__table__
    dialecto = postgresql.dialect()
    ddl = str(CreateTable(tabla).compile(dialect=dialecto))
    generadas = _columnas(ddl[ddl.index("(") + 1: ddl.rindex(")")])
    indices_generados = {_normalizar(str(CreateIndex(i).compile(dialect=dialecto))) for i in tabla.indexes}

    texto = DOC.read_text(encoding="utf-8")
    bloque = texto[texto.index("### 6.1 SQL"): texto.index("### 6.2")]
    m = re.search(rf"CREATE TABLE IF NOT EXISTS {tabla_nombre} \((.*?)\n\);", bloque, re.S)
    assert m, f"no encuentro el CREATE TABLE de {tabla_nombre} en la sección 6.1"
    columnas_doc = _columnas(m.group(1))
    indices_doc = {
        _normalizar(i).replace(" IF NOT EXISTS", "")
        for i in re.findall(rf"(CREATE (?:UNIQUE )?INDEX IF NOT EXISTS \w+\s+ON {tabla_nombre} \([^)]*\))", bloque)
    }

    assert list(generadas[0]) == list(columnas_doc[0])
    assert generadas[0] == columnas_doc[0]
    assert generadas[1] == columnas_doc[1] == {"id"}
    assert indices_generados == indices_doc and len(indices_doc) == 2
    assert len(columnas_doc[0]) == n_columnas
