import os
import bcrypt
from datetime import datetime, timedelta
from jose import jwt, JWTError
from fastapi import HTTPException, status

# ── SECRET_KEY ────────────────────────────────────────────────
# OBLIGATORIO en producción. Genera con: openssl rand -hex 32
# Si no está definido en entorno de producción, la app falla al arrancar.
SECRET_KEY = os.getenv("SECRET_KEY")

_ENV = os.getenv("ENV", "development").lower()

if not SECRET_KEY:
    if _ENV == "production":
        raise RuntimeError(
            "SECRET_KEY no está definida. "
            "Genera una con: openssl rand -hex 32 "
            "y agrégala al entorno de producción."
        )
    else:
        # En desarrollo se usa un fallback explícitamente inseguro
        # para no bloquear el arranque local. NUNCA en producción.
        SECRET_KEY = "dev-only-insecure-key-do-not-use-in-production"
        import warnings
        warnings.warn(
            "⚠ SECRET_KEY no definida. Usando clave de desarrollo insegura. "
            "Define SECRET_KEY en .env antes de desplegar.",
            UserWarning,
            stacklevel=1,
        )

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", 30))
# El refresh token se renueva (rota) en cada /auth/refresh, así que la sesión
# solo caduca tras REFRESH_TOKEN_EXPIRE_DAYS días SIN abrir la app.
REFRESH_TOKEN_EXPIRE_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", 30))


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))


def create_access_token(data: dict) -> str:
    payload = data.copy()
    payload.update({
        "exp": datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
        "type": "access",
    })
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def create_refresh_token(data: dict) -> str:
    payload = data.copy()
    payload.update({
        "exp": datetime.utcnow() + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS),
        "type": "refresh",
    })
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token inválido o expirado",
        )