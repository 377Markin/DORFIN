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


# ── Ciclo de vida (docs/arquitectura/mesociclo-ciclo-de-vida.md, #49) ──
HOY = "2026-12-13"


@pytest.fixture
def hoy_fijo():
    """«Hoy» del usuario fijado en HOY (la dependencia hoy_usuario de los endpoints)."""
    from datetime import date
    from main import app
    from app.utils.zona_horaria import hoy_usuario
    app.dependency_overrides[hoy_usuario] = lambda: date.fromisoformat(HOY)
    yield
    app.dependency_overrides.pop(hoy_usuario, None)


def _registrar(client, usuario, meso_id, semana):
    return client.post(f"/mesociclos/{meso_id}/medidas", headers=_h(usuario),
                       json={"semana": semana, "mes": 1, "medidas": {"cintura": 80}})


def _de_4_semanas(client, usuario, inicio):
    """Como tu mesociclo 5: 4 semanas, que ya no es una opción del formulario."""
    meso = _crear(client, usuario, fecha_inicio=inicio).json()
    _poner_en_bd(meso["id"], duracion_semanas=4)
    return meso


def test_terminado_por_tiempo_sin_registros(client, usuario, hoy_fijo):
    meso = _de_4_semanas(client, usuario, "2026-07-15")   # día 152
    a = _actual(client, usuario)
    assert a["id"] == meso["id"]
    assert a["terminado"] is True
    assert a["motivo_fin"] == "tiempo"
    assert a["ultimo_dia"] == "2026-08-11"                  # día 28
    assert a["semana_actual"] == 4
    assert a["semanas_registradas"] == []


def test_en_curso(client, usuario, hoy_fijo):
    _crear(client, usuario, fecha_inicio="2026-12-01")      # día 13 → semana 2 de 12
    a = _actual(client, usuario)
    assert (a["terminado"], a["motivo_fin"], a["semana_actual"]) == (False, None, 2)
    assert a["ultimo_dia"] == "2027-02-22"


def test_el_ultimo_dia_sigue_en_curso(client, usuario, hoy_fijo):
    _de_4_semanas(client, usuario, "2026-11-16")            # 16-11 + 27 días = 13-12
    a = _actual(client, usuario)
    assert (a["terminado"], a["ultimo_dia"], a["semana_actual"]) == (False, HOY, 4)


def test_terminado_al_registrar_todas_las_semanas(client, usuario, hoy_fijo):
    meso = _de_4_semanas(client, usuario, "2026-11-20")     # semana 4, en curso
    for s in (1, 2, 3, 4):
        assert _registrar(client, usuario, meso["id"], s).status_code == 200
    a = _actual(client, usuario)
    assert (a["terminado"], a["motivo_fin"]) == (True, "registros")
    assert a["semanas_registradas"] == [1, 2, 3, 4]


def test_una_semana_registrada_dos_veces_cuenta_una(client, usuario, hoy_fijo):
    meso = _de_4_semanas(client, usuario, "2026-11-20")
    for s in (1, 1, 2, 3):
        _registrar(client, usuario, meso["id"], s)
    a = _actual(client, usuario)
    assert a["semanas_registradas"] == [1, 2, 3]
    assert a["terminado"] is False


def test_misma_fecha_de_inicio_gana_el_mas_reciente(client, usuario, hoy_fijo):
    viejo = _crear(client, usuario, fecha_inicio=HOY).json()
    nuevo = _crear(client, usuario, fecha_inicio=HOY, meta="Fuerza").json()
    assert nuevo["id"] > viejo["id"]
    assert _actual(client, usuario)["id"] == nuevo["id"]


def test_crear_otro_deja_el_anterior_como_historial(client, usuario, hoy_fijo):
    viejo = _de_4_semanas(client, usuario, "2026-07-15")
    nuevo = _crear(client, usuario, fecha_inicio=HOY).json()
    assert _actual(client, usuario)["id"] == nuevo["id"]
    ids = [m["id"] for m in client.get("/mesociclos/", headers=_h(usuario)).json()]
    assert viejo["id"] in ids


def test_registrar_una_semana_atrasada_mientras_esta_en_curso(client, usuario, hoy_fijo):
    meso = _crear(client, usuario, fecha_inicio="2026-11-29").json()   # semana 3
    r = _registrar(client, usuario, meso["id"], 1)
    assert r.status_code == 200, r.text
    assert r.json()["semanas_registradas"] == [1]


def test_no_se_registra_en_un_ciclo_terminado(client, usuario, hoy_fijo):
    meso = _de_4_semanas(client, usuario, "2026-07-15")
    r = _registrar(client, usuario, meso["id"], 2)
    assert r.status_code == 409, r.text
    assert "terminó el 11-08-2026" in _mensajes(r)
    assert _actual(client, usuario)["historial_medidas"] == []


# ── Extender un ciclo terminado (mesociclo-ciclo-de-vida.md, 11.1, punto 1) ──
def test_no_se_extiende_un_ciclo_terminado_por_tiempo(client, usuario, hoy_fijo):
    """Las semanas nuevas también estarían en el pasado: el servidor lo rechaza, como /medidas."""
    meso = _de_4_semanas(client, usuario, "2026-07-15")
    r = client.post(f"/mesociclos/{meso['id']}/extender", json={"semanas_extra": 8, "meta": "Fuerza"},
                    headers=_h(usuario))
    assert r.status_code == 409, r.text
    assert "terminó el 11-08-2026" in _mensajes(r)
    a = _actual(client, usuario)
    assert (a["duracion_semanas"], a["meta"]) == (4, "Hipertrofia")


def test_se_extiende_un_ciclo_completado_por_registros(client, usuario, hoy_fijo):
    meso = _de_4_semanas(client, usuario, "2026-11-20")
    for s in (1, 2, 3, 4):
        assert _registrar(client, usuario, meso["id"], s).status_code == 200
    r = client.post(f"/mesociclos/{meso['id']}/extender", json={"semanas_extra": 8, "meta": "Fuerza"},
                    headers=_h(usuario))
    assert r.status_code == 200, r.text
    assert (r.json()["duracion_semanas"], r.json()["terminado"]) == (12, False)


def _completado_hace_tiempo(client, usuario, inicio):
    """4 semanas registradas en su día y terminado hace semanas: completado, no por tiempo."""
    import json
    meso = _de_4_semanas(client, usuario, inicio)
    _poner_en_bd(meso["id"], historial_medidas=json.dumps(
        [{"fecha": inicio, "semana": s, "mes": 1, "medidas": {"cintura": 80}} for s in (1, 2, 3, 4)]))
    assert _actual(client, usuario)["motivo_fin"] == "registros"
    return meso


def test_no_se_extiende_si_con_la_duracion_nueva_ya_habria_terminado(client, usuario, hoy_fijo):
    """Completado el 28-10; +4 semanas → último día 25-11, ya pasado: quedaría terminado al instante."""
    meso = _completado_hace_tiempo(client, usuario, "2026-10-01")
    r = client.post(f"/mesociclos/{meso['id']}/extender", json={"semanas_extra": 4, "meta": "Fuerza"},
                    headers=_h(usuario))
    assert r.status_code == 409, r.text
    assert "25-11-2026" in _mensajes(r)
    a = _actual(client, usuario)
    assert (a["duracion_semanas"], a["meta"], a["motivo_fin"]) == (4, "Hipertrofia", "registros")


def test_se_extiende_si_con_la_duracion_nueva_sigue_en_curso(client, usuario, hoy_fijo):
    meso = _completado_hace_tiempo(client, usuario, "2026-10-01")
    r = client.post(f"/mesociclos/{meso['id']}/extender", json={"semanas_extra": 16, "meta": "Fuerza"},
                    headers=_h(usuario))
    assert r.status_code == 200, r.text
    assert (r.json()["duracion_semanas"], r.json()["terminado"], r.json()["ultimo_dia"]) == (20, False, "2027-02-17")


# ── B2: semana validada, fecha de la medición e idempotencia (mesociclo-ciclo-de-vida.md, D9, D10,
#    11.1 punto 2) ──
def _medida(client, usuario, meso_id, **cuerpo):
    return client.post(f"/mesociclos/{meso_id}/medidas", headers=_h(usuario),
                       json={"mes": 1, "medidas": {"cintura": 80}, **cuerpo})


def test_medidas_sin_semana_es_422(client, usuario, hoy_fijo):
    """Antes, sin «semana» se guardaba como la 1 (body.get("semana", 1))."""
    meso = _crear(client, usuario, fecha_inicio="2026-11-29").json()
    r = _medida(client, usuario, meso["id"])
    assert r.status_code == 422, r.text
    assert "semana" in _mensajes(r)
    assert _actual(client, usuario)["historial_medidas"] == []


@pytest.mark.parametrize("semana", [0, 13, -1, "x", 2.5, None])
def test_medidas_con_semana_fuera_del_ciclo_es_422(client, usuario, hoy_fijo, semana):
    meso = _crear(client, usuario, fecha_inicio="2026-11-29").json()   # 12 semanas
    r = _medida(client, usuario, meso["id"], semana=semana)
    assert r.status_code == 422, r.text
    assert _actual(client, usuario)["historial_medidas"] == []


def test_medidas_de_una_semana_futura_es_422(client, usuario, hoy_fijo):
    meso = _crear(client, usuario, fecha_inicio="2026-12-01").json()   # hoy, semana 2
    r = _medida(client, usuario, meso["id"], semana=3)
    assert r.status_code == 422, r.text
    assert "semana 3" in _mensajes(r)


def test_sin_fecha_cuenta_el_dia_del_usuario(client, usuario, hoy_fijo):
    meso = _crear(client, usuario, fecha_inicio="2026-12-01").json()
    r = _medida(client, usuario, meso["id"], semana=2, id_cliente="medida-ficticia-1")
    assert r.status_code == 200, r.text
    snap = r.json()["historial_medidas"][0]
    assert (snap["fecha"], snap["semana"], snap["id_cliente"]) == (HOY, 2, "medida-ficticia-1")


def test_misma_medida_dos_veces_guarda_una(client, usuario, hoy_fijo):
    """La cola reintenta con el mismo id_cliente: el reenvío responde 200 sin duplicar."""
    meso = _crear(client, usuario, fecha_inicio="2026-12-01").json()
    for _ in range(2):
        r = _medida(client, usuario, meso["id"], semana=2, id_cliente="medida-ficticia-2")
        assert r.status_code == 200, r.text
    assert len(_actual(client, usuario)["historial_medidas"]) == 1


def test_reenvio_de_la_medida_que_completo_el_ciclo_es_200(client, usuario, hoy_fijo):
    """La respuesta se perdió y la cola la reenvía: el ciclo ya está completado, pero es la misma."""
    meso = _de_4_semanas(client, usuario, "2026-11-20")
    for s in (1, 2, 3, 4):
        assert _medida(client, usuario, meso["id"], semana=s, id_cliente=f"medida-ficticia-s{s}").status_code == 200
    r = _medida(client, usuario, meso["id"], semana=4, id_cliente="medida-ficticia-s4")
    assert r.status_code == 200, r.text
    assert len(r.json()["historial_medidas"]) == 4


def test_semana_ya_registrada_con_otra_medida_es_409(client, usuario, hoy_fijo):
    """D10: la semana conserva su primer registro."""
    meso = _crear(client, usuario, fecha_inicio="2026-12-01").json()
    assert _medida(client, usuario, meso["id"], semana=2, id_cliente="medida-ficticia-a").status_code == 200
    r = _medida(client, usuario, meso["id"], semana=2, id_cliente="medida-ficticia-b")
    assert r.status_code == 409, r.text
    assert "semana 2 ya está registrada" in _mensajes(r)
    assert [h["id_cliente"] for h in _actual(client, usuario)["historial_medidas"]] == ["medida-ficticia-a"]


def test_medida_sin_red_el_ultimo_dia_se_acepta_al_dia_siguiente(client, usuario, hoy_fijo):
    """D9: cuenta la fecha local de la medición. Último día 12-12; llega el 13-12, ya terminado."""
    meso = _de_4_semanas(client, usuario, "2026-11-15")
    assert _actual(client, usuario)["motivo_fin"] == "tiempo"
    r = _medida(client, usuario, meso["id"], semana=4, fecha="2026-12-12", id_cliente="medida-ficticia-3")
    assert r.status_code == 200, r.text
    snap = r.json()["historial_medidas"][0]
    assert (snap["fecha"], snap["semana"]) == ("2026-12-12", 4)
    assert r.json()["semanas_registradas"] == [4]


def test_medida_de_un_dia_ya_terminado_sigue_siendo_409(client, usuario, hoy_fijo):
    meso = _de_4_semanas(client, usuario, "2026-11-14")                 # último día 11-12
    r = _medida(client, usuario, meso["id"], semana=4, fecha="2026-12-12")
    assert r.status_code == 409, r.text
    assert "terminó el 11-12-2026" in _mensajes(r)


def test_la_semana_se_compara_con_la_fecha_de_la_medicion(client, usuario, hoy_fijo):
    """Hoy es la semana 3, pero una medición del 05-12 (semana 1) no puede contar para la 2."""
    meso = _crear(client, usuario, fecha_inicio="2026-11-29").json()
    r = _medida(client, usuario, meso["id"], semana=2, fecha="2026-12-05")
    assert r.status_code == 422, r.text
    assert _medida(client, usuario, meso["id"], semana=1, fecha="2026-12-05").status_code == 200


@pytest.mark.parametrize("fecha", ["2026-12-14", "2026-11-28", "13-12-2026", "ayer", 20261213])
def test_fecha_futura_anterior_al_inicio_o_invalida_es_422(client, usuario, hoy_fijo, fecha):
    meso = _crear(client, usuario, fecha_inicio="2026-11-29").json()
    r = _medida(client, usuario, meso["id"], semana=1, fecha=fecha)
    assert r.status_code == 422, r.text
    assert _actual(client, usuario)["historial_medidas"] == []
