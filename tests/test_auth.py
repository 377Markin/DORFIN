"""Sesión: el acceso vence y se renueva; la renovación caducada sí cierra sesión."""
from datetime import datetime, timedelta

from jose import jwt

from app.utils import jwt as jwt_utils


def _token(sub, tipo, delta):
    payload = {"sub": str(sub), "type": tipo, "exp": datetime.utcnow() + delta}
    return jwt.encode(payload, jwt_utils.SECRET_KEY, algorithm=jwt_utils.ALGORITHM)


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_login_devuelve_ambos_tokens(client, usuario):
    cred = usuario["credenciales"]
    r = client.post("/auth/login", json={"email": cred["email"], "contrasena": cred["contrasena"]})
    assert r.status_code == 200
    assert r.json()["access_token"] and r.json()["refresh_token"]


def test_access_vencido_da_401(client, usuario):
    vencido = _token(usuario["user"]["id"], "access", timedelta(minutes=-1))
    assert client.get("/auth/me", headers=_auth(vencido)).status_code == 401


def test_refresh_valido_renueva_y_rota(client, usuario):
    r = client.post("/auth/refresh", json={"refresh_token": usuario["refresh_token"]})
    assert r.status_code == 200
    data = r.json()
    assert client.get("/auth/me", headers=_auth(data["access_token"])).status_code == 200
    # El refresh nuevo vuelve a extender la ventana (sesión deslizante).
    exp = jwt.get_unverified_claims(data["refresh_token"])["exp"]
    assert exp > (datetime.utcnow() + timedelta(days=29)).timestamp()


def test_refresh_caducado_da_401(client, usuario):
    caducado = _token(usuario["user"]["id"], "refresh", timedelta(seconds=-1))
    r = client.post("/auth/refresh", json={"refresh_token": caducado})
    assert r.status_code == 401


def test_refresh_rechaza_access_token(client, usuario):
    r = client.post("/auth/refresh", json={"refresh_token": usuario["access_token"]})
    assert r.status_code == 401


def test_refresh_con_sub_invalido_da_401_y_no_500(client):
    raro = _token("no-es-un-id", "refresh", timedelta(days=1))
    r = client.post("/auth/refresh", json={"refresh_token": raro})
    assert r.status_code == 401


def test_sesion_dura_al_menos_30_dias_sin_abrir_la_app():
    # Antes eran 7 días: quien no entrenaba en una semana tenía que volver a escribir la contraseña.
    assert jwt_utils.REFRESH_TOKEN_EXPIRE_DAYS >= 30


def test_logout_responde_ok(client):
    assert client.post("/auth/logout").status_code == 200
