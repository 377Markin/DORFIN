"""Validación de la foto de perfil (docs/arquitectura/perfil.md, 2.2-2.3).

La foto llega ya recortada por el teléfono (256 × 256 JPEG) como data URL y se guarda tal cual
en users.foto_url: la BD sobrevive a los reinicios de Render; su disco no.
"""
import base64
import binascii
import re

# Caracteres de la data URL completa. Una foto de 256 × 256 en JPEG ocupa del orden de 15-40 KB.
LIMITE_FOTO = 150 * 1024

_DATA_URL = re.compile(r"data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})")

# Firma de los primeros bytes de cada tipo permitido (SVG no: puede llevar scripts).
_FIRMAS = {
    "image/jpeg": lambda b: b.startswith(b"\xff\xd8\xff"),
    "image/png": lambda b: b.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/webp": lambda b: b[:4] == b"RIFF" and b[8:12] == b"WEBP",
}


class FotoNoValida(ValueError):
    """La foto no es una imagen permitida (400)."""


class FotoDemasiadoGrande(ValueError):
    """La foto supera LIMITE_FOTO (413)."""


def validar_foto(foto: str) -> str:
    """Devuelve la data URL si es una imagen JPEG, PNG o WebP en base64 de como mucho
    LIMITE_FOTO caracteres cuyo contenido empieza por la firma del tipo declarado."""
    if len(foto) > LIMITE_FOTO:
        raise FotoDemasiadoGrande(f"La foto supera {LIMITE_FOTO // 1024} KB")
    coincide = _DATA_URL.fullmatch(foto)
    if not coincide:
        raise FotoNoValida("La foto debe ser una imagen JPEG, PNG o WebP en base64")
    tipo, datos = coincide.groups()
    try:
        contenido = base64.b64decode(datos, validate=True)
    except (binascii.Error, ValueError):
        raise FotoNoValida("La foto no es base64 válido")
    if not _FIRMAS[tipo](contenido):
        raise FotoNoValida("El contenido no corresponde al tipo de imagen declarado")
    return foto
