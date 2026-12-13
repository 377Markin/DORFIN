"""Grasa corporal en el servidor: tabla `mediciones_grasa` y /mediciones-grasa
(docs/arquitectura/perfil.md, secciones 9.3, 9.4 y 10). Solo datos ficticios."""
import re
import uuid
from pathlib import Path

import pytest

DOC = Path(__file__).resolve().parent.parent / "docs" / "arquitectura" / "perfil.md"


@pytest.fixture(autouse=True)
def sin_limite_de_registro(client):
    """Cada prueba registra usuarios nuevos; /auth/register admite 5 por minuto."""
    from app.controllers.auth import _limiter
    _limiter.reset()


def _auth(u):
    return {"Authorization": f"Bearer {u['access_token']}"}


def _otro_usuario(client):
    body = {
        "nombre": "Otra Atleta", "email": f"otra-{uuid.uuid4().hex[:8]}@example.com",
        "contrasena": "contrasena-de-prueba", "fecha_nacimiento": "2000-01-01",
        "altura": 165, "peso": 60, "meta": "Hipertrofia",
    }
    r = client.post("/auth/register", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _medicion(**cambios):
    m = {
        "id_cliente": str(uuid.uuid4()),
        "fecha": "2026-12-01",
        "fecha_original": "2026-12-01",
        "peso": 75.0,
        "grasa": 18.5,
        "margen_error": 3.0,
        "confianza": 70.0,
        "categoria": "Promedio",
        "masa_muscular": 52.0,
        "masa_grasa": 13.9,
        "masa_libre_grasa": 61.1,
        "medidas": {"cintura": 82.0, "cuello": 38.0},
        "creada_en": None,
    }
    m.update(cambios)
    return m


def _subir(client, u, mediciones):
    return client.post("/mediciones-grasa", json={"mediciones": mediciones}, headers=_auth(u))


def _listar(client, u):
    r = client.get("/mediciones-grasa", headers=_auth(u))
    assert r.status_code == 200, r.text
    return r.json()


# ── Esquema: el modelo y el SQL ejecutado en Neon no se desvían ──────────────

def _normalizar(sql: str) -> str:
    return re.sub(r"\s+", " ", sql).strip()


def _columnas(cuerpo: str):
    """{nombre: (TIPO, not_null)} y la clave primaria de las líneas de un CREATE TABLE."""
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
        not_null = "NOT NULL" in resto
        tipo = _normalizar(resto.replace("NOT NULL", ""))
        columnas[nombre] = (tipo, not_null)
    return columnas, pk


def _sql_del_documento():
    texto = DOC.read_text(encoding="utf-8")
    m = re.search(r"CREATE TABLE IF NOT EXISTS mediciones_grasa \((.*?)\n\s*\);(.*?)COMMIT;", texto, re.S)
    assert m, "no encuentro el CREATE TABLE de mediciones_grasa en perfil.md"
    indices = {
        _normalizar(i).replace(" IF NOT EXISTS", "")
        for i in m.group(2).split(";") if i.strip()
    }
    return _columnas(m.group(1)), indices


def test_create_all_genera_lo_mismo_que_el_sql_ejecutado_en_neon():
    from sqlalchemy.dialects import postgresql
    from sqlalchemy.schema import CreateIndex, CreateTable
    from app.models.medicion_grasa import MedicionGrasa

    tabla = MedicionGrasa.__table__
    dialecto = postgresql.dialect()
    ddl = str(CreateTable(tabla).compile(dialect=dialecto))
    cuerpo = ddl[ddl.index("(") + 1: ddl.rindex(")")]
    generadas = _columnas(cuerpo)
    indices_generados = {_normalizar(str(CreateIndex(i).compile(dialect=dialecto))) for i in tabla.indexes}

    (columnas_doc, pk_doc), indices_doc = _sql_del_documento()

    assert list(generadas[0]) == list(columnas_doc)          # mismas columnas, mismo orden
    assert generadas[0] == columnas_doc                       # mismos tipos y NOT NULL
    assert generadas[1] == pk_doc == {"id"}
    assert indices_generados == indices_doc
    assert len(columnas_doc) == 16
    assert "creada_en" in columnas_doc and columnas_doc["creada_en"] == ("VARCHAR", False)


def test_el_modelo_explica_que_creada_en_no_es_fecha_creacion():
    from app.models.medicion_grasa import MedicionGrasa
    doc = MedicionGrasa.__doc__ or ""
    assert "creada_en" in doc and "fecha_creacion" in doc


# ── Subida idempotente ───────────────────────────────────────────────────────

def test_subir_tres_y_repetir_las_mismas_mas_una_nueva_deja_cuatro(client, usuario):
    tres = [_medicion(fecha=f"2026-11-0{i}") for i in range(1, 4)]
    r = _subir(client, usuario, tres)
    assert r.status_code == 200, r.text
    assert len(r.json()) == 3

    r = _subir(client, usuario, tres + [_medicion(fecha="2026-11-09")])
    assert r.status_code == 200, r.text
    assert len(r.json()) == 4
    assert len(_listar(client, usuario)) == 4


def test_un_id_repetido_dentro_del_mismo_envio_se_guarda_una_vez(client, usuario):
    m = _medicion()
    r = _subir(client, usuario, [m, dict(m)])
    assert r.status_code == 200, r.text
    assert len(_listar(client, usuario)) == 1


def test_dos_envios_simultaneos_con_el_mismo_id_dejan_una(client, usuario, monkeypatch):
    """Si la comprobación previa no ve la fila (el otro envío aún sin commit), el índice
    único rechaza el INSERT repetido y no se duplica nada."""
    from app.controllers import mediciones_grasa as ctrl

    m = _medicion()
    assert _subir(client, usuario, [m]).status_code == 200

    original = ctrl._ids_existentes
    llamadas = []

    def no_la_ve_la_primera_vez(db, usuario_id, ids):
        llamadas.append(ids)
        return set() if len(llamadas) == 1 else original(db, usuario_id, ids)

    monkeypatch.setattr(ctrl, "_ids_existentes", no_la_ve_la_primera_vez)
    nueva = _medicion()
    r = _subir(client, usuario, [m, nueva])

    assert r.status_code == 200, r.text
    ids = [x["id_cliente"] for x in _listar(client, usuario)]
    assert sorted(ids) == sorted([m["id_cliente"], nueva["id_cliente"]])


def test_nunca_devuelve_las_de_otro_usuario_aunque_compartan_id_cliente(client, usuario):
    otra = _otro_usuario(client)
    m = _medicion(grasa=20.0)
    assert _subir(client, usuario, [m]).status_code == 200

    r = _subir(client, otra, [dict(m, grasa=30.0)])
    assert r.status_code == 200, r.text
    assert [x["grasa"] for x in r.json()] == [30.0]
    assert [x["grasa"] for x in _listar(client, usuario)] == [20.0]
    assert [x["grasa"] for x in _listar(client, otra)] == [30.0]


def test_sin_sesion_no_hay_acceso(client):
    assert client.get("/mediciones-grasa").status_code in (401, 403)
    assert client.post("/mediciones-grasa", json={"mediciones": [_medicion()]}).status_code in (401, 403)


def test_orden_por_fecha_con_las_que_no_tienen_fecha_primero(client, usuario):
    _subir(client, usuario, [
        _medicion(fecha="2026-12-05"),
        _medicion(fecha=None, fecha_original="Sin fecha"),
        _medicion(fecha="2026-10-01"),
    ])
    fechas = [x["fecha"] for x in _listar(client, usuario)]
    assert fechas == [None, "2026-10-01", "2026-12-05"]


def test_se_guarda_todo_lo_que_envia_el_telefono(client, usuario):
    m = _medicion(fecha_original="2026-06-15T23:10:00.000Z", fecha="2026-06-15",
                  creada_en=None, medidas={"cintura": 82.5, "bicep_der": 34.0})
    _subir(client, usuario, [m])
    guardada = _listar(client, usuario)[0]
    for clave, valor in m.items():
        assert guardada[clave] == valor, clave


def test_creada_en_es_el_momento_del_telefono_y_fecha_creacion_el_dia_del_servidor(client, usuario):
    m = _medicion(creada_en="2026-12-13T08:05:00-05:00")
    _subir(client, usuario, [m])
    guardada = _listar(client, usuario)[0]
    assert guardada["creada_en"] == "2026-12-13T08:05:00-05:00"
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", guardada["fecha_creacion"])


@pytest.mark.parametrize("creada_en", [
    "2026-12-13T13:05:00.000Z",
    "2026-12-13T13:05:00Z",
    "2026-12-13T08:05:00-05:00",
    "2026-12-13T08:05-05:00",
    "2026-12-13T08:05:00.123456+0100",
])
def test_creada_en_valida(client, usuario, creada_en):
    r = _subir(client, usuario, [_medicion(creada_en=creada_en)])
    assert r.status_code == 200, r.text


@pytest.mark.parametrize("creada_en", [
    "2026-12-13",                          # sin hora
    "2026-12-13T08:05:00",                 # sin zona
    "2026-12-13 08:05:00Z",                # sin la T
    "ayer por la tarde",
    "2026-13-45T08:05:00Z",                # fecha imposible
    "2026-12-13T25:05:00Z",                # hora imposible
    "2026-12-13T08:05:00.0000000000000000000000Z",  # más de 40 caracteres
    1765631100,
])
def test_creada_en_invalida_da_422(client, usuario, creada_en):
    r = _subir(client, usuario, [_medicion(creada_en=creada_en)])
    assert r.status_code == 422, r.text
    assert _listar(client, usuario) == []


@pytest.mark.parametrize("cambios", [
    {"grasa": 0.5},
    {"grasa": 76},
    {"grasa": None},
    {"peso": -1},
    {"peso": 401},
    {"fecha": "13/12/2026"},
    {"fecha": "2026-02-30"},
    {"id_cliente": "corto"},
    {"id_cliente": "x" * 37},
    {"id_cliente": "id con espacios!"},
    {"medidas": {"cintura": 401}},
    {"medidas": {"cintura": -1}},
    {"medidas": {"k" * 41: 10}},
    {"medidas": {f"m{i}": 10 for i in range(61)}},
    {"medidas": {"cintura": "ochenta"}},
])
def test_la_validacion_rechaza_lo_que_esta_fuera_de_rango(client, usuario, cambios):
    r = _subir(client, usuario, [_medicion(**cambios)])
    assert r.status_code == 422, r.text
    assert _listar(client, usuario) == []


def test_peso_cero_y_fecha_nula_son_validos(client, usuario):
    r = _subir(client, usuario, [_medicion(peso=0, fecha=None, fecha_original="Sin fecha", medidas=None)])
    assert r.status_code == 200, r.text


def test_entre_1_y_200_mediciones_por_envio(client, usuario):
    assert _subir(client, usuario, []).status_code == 422
    assert _subir(client, usuario, [_medicion() for _ in range(201)]).status_code == 422
    assert _subir(client, usuario, [_medicion() for _ in range(200)]).status_code == 200
    assert len(_listar(client, usuario)) == 200


def test_borrar_la_cuenta_borra_sus_mediciones(client, usuario):
    from config import SessionLocal
    from app.models.medicion_grasa import MedicionGrasa

    otra = _otro_usuario(client)
    _subir(client, usuario, [_medicion(), _medicion()])
    _subir(client, otra, [_medicion()])
    mi_id = client.get("/auth/me", headers=_auth(usuario)).json()["id"]
    otra_id = client.get("/auth/me", headers=_auth(otra)).json()["id"]

    assert client.delete("/auth/me", headers=_auth(usuario)).status_code == 200

    db = SessionLocal()
    try:
        assert db.query(MedicionGrasa).filter(MedicionGrasa.usuario_id == mi_id).count() == 0
        assert db.query(MedicionGrasa).filter(MedicionGrasa.usuario_id == otra_id).count() == 1
    finally:
        db.close()
