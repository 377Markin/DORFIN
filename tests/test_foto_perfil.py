"""Foto de perfil como data URL en users.foto_url (docs/arquitectura/perfil.md, 2.2-2.3 y 6).

Antes se escribía en el disco de Render (efímero) y se guardaba una ruta /static/… que la API
ni siquiera servía. Ahora la PWA envía la foto ya recortada (256 × 256 JPEG) como data URL y
la API valida tipo, tamaño y contenido. Solo datos ficticios.
"""
import base64

import pytest

LIMITE = 150 * 1024  # caracteres de la data URL completa

JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00" + b"\x00" * 200 + b"\xff\xd9"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"\x00" * 200


@pytest.fixture(autouse=True)
def sin_limite_de_registro(client):
    from app.controllers.auth import _limiter
    _limiter.reset()


def _auth(u):
    return {"Authorization": f"Bearer {u['access_token']}"}


def _data_url(tipo, datos):
    return f"data:{tipo};base64,{base64.b64encode(datos).decode()}"


def _subir(client, u, foto):
    return client.put("/auth/me/foto", json={"foto": foto}, headers=_auth(u))


def _foto_en_me(client, u):
    return client.get("/auth/me", headers=_auth(u)).json()["foto_url"]


@pytest.mark.parametrize("tipo,datos", [("image/jpeg", JPEG), ("image/png", PNG), ("image/webp", WEBP)],
                         ids=["jpeg", "png", "webp"])
def test_guarda_la_foto_y_auth_me_la_devuelve(client, usuario, tipo, datos):
    foto = _data_url(tipo, datos)
    r = _subir(client, usuario, foto)
    assert r.status_code == 200, r.text
    assert r.json() == {"foto_url": foto}
    assert _foto_en_me(client, usuario) == foto


def test_una_foto_nueva_reemplaza_a_la_anterior(client, usuario):
    assert _subir(client, usuario, _data_url("image/png", PNG)).status_code == 200
    nueva = _data_url("image/jpeg", JPEG)
    assert _subir(client, usuario, nueva).status_code == 200
    assert _foto_en_me(client, usuario) == nueva


def test_justo_en_el_limite_se_acepta_y_un_byte_mas_no(client, usuario):
    cabecera = "data:image/jpeg;base64,"
    # Contenido base64 válido (múltiplo de 4) que empieza por la firma JPEG.
    base = base64.b64encode(JPEG).decode()
    relleno = (LIMITE - len(cabecera) - len(base)) // 4 * 4
    en_el_limite = cabecera + base + "A" * relleno
    assert len(en_el_limite) <= LIMITE
    assert _subir(client, usuario, en_el_limite).status_code == 200

    demasiado = cabecera + base + "A" * (relleno + 4 * ((LIMITE - len(en_el_limite)) // 4 + 1))
    assert len(demasiado) > LIMITE
    r = _subir(client, usuario, demasiado)
    assert r.status_code == 413, r.text
    assert _foto_en_me(client, usuario) == en_el_limite


@pytest.mark.parametrize("foto", [
    _data_url("image/gif", b"GIF89a" + b"\x00" * 50),            # tipo no permitido
    _data_url("image/svg+xml", b"<svg></svg>"),                   # SVG puede llevar scripts
    "data:image/jpeg;base64,esto no es base64!!",                 # base64 roto
    _data_url("image/png", JPEG),                                 # dice PNG pero es JPEG
    _data_url("image/jpeg", b"hola, no soy una imagen"),          # sin firma de imagen
    "data:image/jpeg,sin-base64",                                 # no es base64
    "/static/fotos/1_abc.png",                                    # una ruta, no una foto
    "https://ejemplo.com/foto.jpg",                               # una URL externa
    "",
], ids=["gif", "svg", "base64-roto", "png-que-es-jpeg", "sin-firma", "sin-base64", "ruta", "url-externa", "vacia"])
def test_rechaza_lo_que_no_es_una_imagen_permitida(client, usuario, foto):
    r = _subir(client, usuario, foto)
    assert r.status_code == 400, r.text
    assert _foto_en_me(client, usuario) is None


def test_quitar_la_foto(client, usuario):
    assert _subir(client, usuario, _data_url("image/jpeg", JPEG)).status_code == 200
    r = client.delete("/auth/me/foto", headers=_auth(usuario))
    assert r.status_code == 200, r.text
    assert r.json() == {"foto_url": None}
    assert _foto_en_me(client, usuario) is None


def test_sin_sesion_no_se_puede_cambiar(client):
    assert client.put("/auth/me/foto", json={"foto": _data_url("image/jpeg", JPEG)}).status_code == 403
    assert client.delete("/auth/me/foto").status_code == 403


def test_ya_no_se_suben_archivos_al_disco_del_servidor(client, usuario, tmp_path, monkeypatch):
    """El POST multipart que escribía en fotos/ (efímero en Render) ya no existe."""
    monkeypatch.chdir(tmp_path)
    r = client.post("/auth/me/foto", files={"file": ("yo.png", PNG, "image/png")}, headers=_auth(usuario))
    assert r.status_code == 405
    assert not (tmp_path / "fotos").exists()
    assert _foto_en_me(client, usuario) is None
