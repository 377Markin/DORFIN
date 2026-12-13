"""«Hoy» y «esta semana» en la zona horaria del usuario (docs/arquitectura/zona-horaria.md).

El servidor (Render) corre en UTC. Desde las 19:00 en Colombia ya es «mañana» en UTC: la
racha daba 0 y el descanso se guardaba con la fecha de mañana. El cliente envía su zona IANA
en la cabecera X-Zona-Horaria; sin cabecera o con una inválida, America/Bogota.

El reloj se congela con freezegun. BD SQLite temporal de conftest; solo datos ficticios.
"""
import uuid
from datetime import date

import pytest
from freezegun import freeze_time
from sqlalchemy.dialects.sqlite.base import DATE as SQLITE_DATE

CABECERA = "X-Zona-Horaria"
BOGOTA = {CABECERA: "America/Bogota"}

# 2026-12-12 es sábado. Hora de Colombia = UTC − 5 (sin horario de verano).
SABADO_2026_NOCHE_CO = "2026-12-13 01:26:00"    # sáb 12 a las 20:26 en Colombia; dom 13 en UTC
DOMINGO_2026_MANANA_CO = "2026-12-13 15:00:00"  # dom 13 a las 10:00 en Colombia
DOMINGO_2026_NOCHE_CO = "2026-12-14 02:00:00"   # dom 13 a las 21:00 en Colombia; lun 14 en UTC
SABADO_2026_TARDE_CO = "2026-12-12 23:00:00"    # sáb 12 a las 18:00 en Colombia (aún sáb en UTC)


@pytest.fixture(autouse=True)
def fechas_como_postgres(monkeypatch):
    """TrainingLog guarda la fecha como cadena 'YYYY-MM-DD'. PostgreSQL la convierte solo;
    SQLite exige un objeto date. Como en test_registro_offline.py."""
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


def _auth(usuario, extra=None):
    """Token nuevo emitido «ahora» (con el reloj congelado, en el instante congelado): el del
    fixture se emitió con el reloj real y caducaría en los instantes futuros de estas pruebas."""
    from jose import jwt as jose_jwt
    from app.utils.jwt import SECRET_KEY, ALGORITHM, create_access_token
    sub = jose_jwt.decode(usuario["access_token"], SECRET_KEY, algorithms=[ALGORITHM],
                          options={"verify_exp": False})["sub"]
    return {"Authorization": f"Bearer {create_access_token({'sub': sub})}", **(extra or {})}


def _serie(client, usuario, fecha):
    body = {"ejercicio_id": 3, "series": 1, "repeticiones": "8", "rir": 2, "descanso": "90s",
            "anotaciones": "60", "fecha": fecha, "id_cliente": str(uuid.uuid4())}
    r = client.post("/training-logs/", json=body, headers=_auth(usuario))
    assert r.status_code == 201, r.text


def _racha(client, usuario, cabeceras=None):
    r = client.get("/training-logs/streak", headers=_auth(usuario, cabeceras))
    assert r.status_code == 200, r.text
    return r.json()


def _tres_dias_hasta_el_sabado(client, usuario):
    for fecha in ("2026-12-10", "2026-12-11", "2026-12-12"):  # jue, vie, sáb (fecha local)
        _serie(client, usuario, fecha)


# ── Racha ─────────────────────────────────────────────────────
def test_racha_el_sabado_por_la_noche_en_colombia_cuenta_el_sabado(client, usuario):
    """La captura del problema: series del sábado, 20:26 en Colombia (ya domingo en UTC)."""
    _tres_dias_hasta_el_sabado(client, usuario)
    with freeze_time(SABADO_2026_NOCHE_CO):
        assert _racha(client, usuario, BOGOTA)["racha"] == 3


def test_racha_empieza_desde_ayer_si_hoy_aun_no_hay_series(client, usuario):
    """Domingo por la mañana sin entrenar todavía: la racha de jue–sáb sigue viva."""
    _tres_dias_hasta_el_sabado(client, usuario)
    with freeze_time(DOMINGO_2026_MANANA_CO):
        assert _racha(client, usuario, BOGOTA)["racha"] == 3


def test_racha_se_corta_si_ayer_tampoco_hubo_series(client, usuario):
    _serie(client, usuario, "2026-12-10")  # jueves; nada el viernes ni el sábado
    with freeze_time(DOMINGO_2026_MANANA_CO):
        assert _racha(client, usuario, BOGOTA)["racha"] == 0


def test_racha_sin_cabecera_usa_america_bogota(client, usuario):
    _tres_dias_hasta_el_sabado(client, usuario)
    with freeze_time(SABADO_2026_NOCHE_CO):
        assert _racha(client, usuario)["racha"] == 3


@pytest.mark.parametrize("zona", ["Marte/Olimpo", "../../etc/passwd", "UTC+5", "", "A" * 300, "america/bogota "])
def test_zona_invalida_usa_america_bogota_sin_error(client, usuario, zona):
    _tres_dias_hasta_el_sabado(client, usuario)
    with freeze_time(SABADO_2026_NOCHE_CO):
        assert _racha(client, usuario, {CABECERA: zona})["racha"] == 3


def test_respeta_la_zona_valida_del_cliente(client, usuario):
    """A la misma hora UTC, en Madrid ya es domingo y en Bogotá aún sábado."""
    _serie(client, usuario, "2026-12-13")  # solo el domingo
    with freeze_time(SABADO_2026_NOCHE_CO):
        assert _racha(client, usuario, {CABECERA: "Europe/Madrid"})["racha"] == 1
        assert _racha(client, usuario, BOGOTA)["racha"] == 0  # el domingo aún no ha llegado


# ── Esta semana ───────────────────────────────────────────────
def test_esta_semana_el_domingo_por_la_noche_sigue_siendo_esta_semana(client, usuario):
    """Domingo 21:00 en Colombia = lunes en UTC: la semana no debe saltar a la siguiente."""
    _serie(client, usuario, "2026-12-12")  # sábado
    _serie(client, usuario, "2026-12-13")  # domingo
    with freeze_time(DOMINGO_2026_NOCHE_CO):
        dias = _racha(client, usuario, BOGOTA)["dias_completados"]
    assert [d["dia"] for d in dias] == ["L", "M", "M", "J", "V", "S", "D"]
    assert [d["completado"] for d in dias] == [False, False, False, False, False, True, True]


# ── completado_hoy y descanso ─────────────────────────────────
def _rutina(client, usuario, nombre):
    r = client.post("/rutinas/", json={"nombre": nombre, "dia": 1}, headers=_auth(usuario))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_completado_hoy_sigue_siendo_hoy_por_la_noche(client, usuario):
    rutina = _rutina(client, usuario, "Torso A")
    with freeze_time(SABADO_2026_TARDE_CO):
        r = client.post(f"/rutinas/{rutina}/completar", headers=_auth(usuario, BOGOTA))
        assert r.status_code == 200, r.text
    with freeze_time(SABADO_2026_NOCHE_CO):  # el mismo sábado en Colombia, domingo en UTC
        rutinas = client.get("/rutinas/", headers=_auth(usuario, BOGOTA)).json()
    assert next(x for x in rutinas if x["id"] == rutina)["completado_hoy"] is True


def test_completar_de_noche_guarda_la_fecha_local(client, usuario):
    rutina = _rutina(client, usuario, "Torso A")
    with freeze_time(SABADO_2026_NOCHE_CO):
        client.post(f"/rutinas/{rutina}/completar", headers=_auth(usuario, BOGOTA))
    with freeze_time(DOMINGO_2026_MANANA_CO):  # al día siguiente ya no está «completada hoy»
        rutinas = client.get("/rutinas/", headers=_auth(usuario, BOGOTA)).json()
    assert next(x for x in rutinas if x["id"] == rutina)["completado_hoy"] is False


def test_descanso_registrado_de_noche_cuenta_para_hoy(client, usuario):
    rutina = _rutina(client, usuario, "Descanso")
    with freeze_time(SABADO_2026_NOCHE_CO):
        r = client.post(f"/rutinas/{rutina}/descanso", headers=_auth(usuario, BOGOTA))
        assert r.status_code == 200, r.text
        assert r.json()["completado_hoy"] is True
        assert _racha(client, usuario, BOGOTA)["racha"] == 1
    logs = client.get("/training-logs/", headers=_auth(usuario)).json()
    assert [l["fecha"] for l in logs if l["ejercicio_id"] == 0] == ["2026-12-12"]


# ── Estadísticas del mes y medidas semanales (decisión 3) ─────
NOVIEMBRE_2026_NOCHE_CO = "2026-12-01 03:00:00"  # lun 30-11 a las 22:00 en Colombia; 1-12 en UTC


def test_estadisticas_del_mes_usan_el_mes_del_usuario(client, usuario):
    """El 30 de noviembre a las 22:00 en Colombia aún es noviembre (en UTC ya es diciembre)."""
    _serie(client, usuario, "2026-11-30")
    with freeze_time(NOVIEMBRE_2026_NOCHE_CO):
        r = client.get("/training-logs/stats", headers=_auth(usuario, BOGOTA))
    assert r.status_code == 200, r.text
    assert r.json()["entrenos_mes"] == 1


def test_medidas_semanales_llevan_la_fecha_del_usuario(client, usuario):
    r = client.post("/mesociclos/", json={"fecha_inicio": "2026-11-01", "peso_inicial": 75},
                    headers=_auth(usuario))
    assert r.status_code == 201, r.text
    meso = r.json()["id"]
    with freeze_time(SABADO_2026_NOCHE_CO):
        r = client.post(f"/mesociclos/{meso}/medidas", json={"semana": 6, "medidas": {"cintura": 85}},
                        headers=_auth(usuario, BOGOTA))
    assert r.status_code == 200, r.text
    assert r.json()["historial_medidas"][-1]["fecha"] == "2026-12-12"


# ── Registro en el log (decisión 1) ───────────────────────────
def test_cabecera_invalida_se_registra_en_el_log(client, usuario, caplog):
    caplog.set_level("INFO", logger="dorfin.zona_horaria")
    _racha(client, usuario, {CABECERA: "Marte/Olimpo"})
    mensajes = [r for r in caplog.records if r.name == "dorfin.zona_horaria"]
    assert any(r.levelname == "WARNING" and "Marte/Olimpo" in r.getMessage() for r in mensajes)
    # El valor se registra con repr() y recortado: nunca se escribe tal cual lo manda el cliente.
    assert any("'Marte/Olimpo'" in r.getMessage() for r in mensajes)


def test_cabecera_ausente_se_registra_en_el_log(client, usuario, caplog):
    caplog.set_level("INFO", logger="dorfin.zona_horaria")
    _racha(client, usuario)
    assert any(r.name == "dorfin.zona_horaria" and "sin cabecera" in r.getMessage().lower()
               for r in caplog.records)


def test_cabecera_valida_no_ensucia_el_log(client, usuario, caplog):
    caplog.set_level("INFO", logger="dorfin.zona_horaria")
    _racha(client, usuario, BOGOTA)
    assert [r for r in caplog.records if r.name == "dorfin.zona_horaria"] == []


# ── CORS: la cabecera nueva no debe romper nada mientras se despliega ──
ORIGEN = "http://localhost:5173"  # origen permitido por defecto (ALLOWED_ORIGINS sin definir en pruebas)


def _preflight(client, cabeceras):
    return client.options("/training-logs/streak", headers={
        "Origin": ORIGEN, "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": cabeceras,
    })


def test_cors_permite_la_cabecera_de_forma_explicita(client):
    from main import app
    from starlette.middleware.cors import CORSMiddleware
    cors = next(m for m in app.user_middleware if m.cls is CORSMiddleware)
    permitidas = {h.lower() for h in cors.kwargs["allow_headers"]}
    assert "*" not in permitidas
    assert {"authorization", "content-type", "x-zona-horaria"} <= permitidas
    r = _preflight(client, "authorization,content-type,x-zona-horaria")
    assert r.status_code == 200, r.text
    assert "x-zona-horaria" in r.headers["access-control-allow-headers"].lower()


def test_backend_anterior_ya_aceptaba_la_cabecera():
    """Orden de despliegue: Vercel suele terminar antes que Render. Con la configuración CORS
    que había en main antes de este cambio (allow_headers=["*"] y credenciales), Starlette
    responde a la petición previa con las cabeceras pedidas: el frontend nuevo funciona contra
    el backend anterior. (Comprobado también contra producción el 13-12-2026.)"""
    from fastapi import FastAPI
    from fastapi.middleware.cors import CORSMiddleware
    from fastapi.testclient import TestClient
    anterior = FastAPI()
    anterior.add_middleware(CORSMiddleware, allow_origins=[ORIGEN], allow_credentials=True,
                            allow_methods=["*"], allow_headers=["*"])

    @anterior.get("/training-logs/streak")
    def _racha_anterior():
        return {"racha": 0}

    with TestClient(anterior) as c:
        r = _preflight(c, "authorization,content-type,x-zona-horaria")
        assert r.status_code == 200
        assert "x-zona-horaria" in r.headers["access-control-allow-headers"].lower()
        # Y la petición real con la cabecera: el backend anterior simplemente la ignora.
        r = c.get("/training-logs/streak", headers={"Origin": ORIGEN, CABECERA: "America/Bogota"})
        assert r.status_code == 200
