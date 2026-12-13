import os
import random
import string
from datetime import datetime, timedelta
from app.models.password_reset import PasswordResetCode
from fastapi import APIRouter, Depends, HTTPException, Request, status
from slowapi import Limiter
from slowapi.util import get_remote_address
from sqlalchemy.orm import Session

from app.schemas.auth import (
    RegisterRequest, LoginRequest, OAuthRequest,
    TokenResponse, RefreshRequest, UserResponse
)
from app.models.user import User
from app.models.medicion_grasa import MedicionGrasa
from app.utils.jwt import (
    hash_password, verify_password,
    create_access_token, create_refresh_token, decode_token
)
from app.utils.deps import get_db, get_current_user
from app.utils.foto_perfil import FotoDemasiadoGrande, FotoNoValida, validar_foto

router = APIRouter(prefix="/auth", tags=["Autenticación"])

# Rate limiter para endpoints de autenticación
# Usa la misma instancia del app (inyectada via request.app.state.limiter)
_limiter = Limiter(key_func=get_remote_address)

# Límites por endpoint de auth:
#   login           → 10 intentos/minuto por IP (anti brute-force)
#   register        → 5 registros/minuto por IP (anti spam)
#   solicitar-reset → 5/minuto (anti spam de emails)
#   check-email     → 20/minuto (sin credenciales, más permisivo)
AUTH_RATE_LIMIT = os.getenv("RATE_LIMIT_AUTH", "10/minute")


def _build_token_response(user: User) -> dict:
    payload = {"sub": str(user.id), "email": user.email}
    return {
        "access_token": create_access_token(payload),
        "refresh_token": create_refresh_token(payload),
        "token_type": "bearer",
        "user": user.to_dict(),
    }


@router.post("/register", response_model=TokenResponse, status_code=201)
@_limiter.limit("5/minute")
def register(request: Request, body: RegisterRequest, db: Session = Depends(get_db)):
    existing = db.query(User).filter(User.email == body.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="El email ya está registrado")

    hashed = hash_password(body.contrasena)
    user = User(
        nombre=body.nombre,
        email=body.email,
        contrasena=hashed,
        fecha_nacimiento=body.fecha_nacimiento,
        altura=body.altura,
        peso=body.peso,
        meta=body.meta,
        sexo=body.sexo,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return _build_token_response(user)


from pydantic import BaseModel as PydanticBase


class CheckEmailRequest(PydanticBase):
    email: str


@router.post("/check-email")
@_limiter.limit("20/minute")
def check_email(request: Request, body: CheckEmailRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == body.email).first()
    return {"exists": user is not None}


@router.post("/login", response_model=TokenResponse)
@_limiter.limit("10/minute")
def login(request: Request, body: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == body.email).first()
    if not user or not verify_password(body.contrasena, user.contrasena):
        raise HTTPException(status_code=401, detail="Credenciales incorrectas")
    return _build_token_response(user)


@router.post("/google", response_model=TokenResponse)
@_limiter.limit("10/minute")
def google_oauth(request: Request, body: OAuthRequest, db: Session = Depends(get_db)):
    """
    Verificar el id_token de Google usando google-auth library.
    Por ahora retorna error claro hasta configurar GOOGLE_CLIENT_ID.
    """
    client_id = os.getenv("GOOGLE_CLIENT_ID")
    if not client_id:
        raise HTTPException(
            status_code=501,
            detail="Google OAuth no configurado. Agrega GOOGLE_CLIENT_ID al .env"
        )
    try:
        from google.oauth2 import id_token as google_id_token
        from google.auth.transport import requests as google_requests
        idinfo = google_id_token.verify_oauth2_token(
            body.id_token, google_requests.Request(), client_id
        )
        email = idinfo["email"]
        nombre = idinfo.get("name", email.split("@")[0])
    except Exception as e:
        raise HTTPException(status_code=401, detail=f"Token de Google inválido: {str(e)}")

    user = db.query(User).filter(User.email == email).first()
    if not user:
        user = User(nombre=nombre, email=email, contrasena=hash_password("oauth_google"))
        db.add(user)
        db.commit()
        db.refresh(user)
    return _build_token_response(user)


@router.post("/apple", response_model=TokenResponse)
def apple_oauth(body: OAuthRequest, db: Session = Depends(get_db)):
    """Apple Sign In — requiere configuración adicional."""
    raise HTTPException(
        status_code=501,
        detail="Apple OAuth — configura APPLE_CLIENT_ID y APPLE_TEAM_ID en .env"
    )


@router.post("/refresh", response_model=TokenResponse)
@_limiter.limit("30/minute")
def refresh_token(request: Request, body: RefreshRequest, db: Session = Depends(get_db)):
    payload = decode_token(body.refresh_token)
    if payload.get("type") != "refresh":
        raise HTTPException(status_code=401, detail="Token de refresh inválido")

    try:
        user_id = int(payload.get("sub"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=401, detail="Token de refresh inválido")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="Usuario no encontrado")
    return _build_token_response(user)


@router.post("/logout")
def logout():
    # El logout real ocurre en el cliente borrando los tokens.
    # En una implementación con token blacklist esto invalidaría el token en DB.
    return {"message": "Sesión cerrada"}


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user.to_dict()


@router.put("/me")
def update_me(
    body: dict,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    allowed_fields = {"nombre", "meta", "peso", "altura", "fecha_nacimiento", "sexo"}
    for field, value in body.items():
        if field in allowed_fields:
            setattr(current_user, field, value)
    db.commit()
    db.refresh(current_user)
    return current_user.to_dict()


@router.delete("/me")
def delete_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Sus mediciones de grasa se van con la cuenta (perfil.md, 9.3). Registros y mesociclos
    # siguen como antes: es un pendiente aparte.
    db.query(MedicionGrasa).filter(MedicionGrasa.usuario_id == current_user.id).delete(
        synchronize_session=False)
    db.delete(current_user)
    db.commit()
    return {"message": "Cuenta eliminada"}


class FotoRequest(PydanticBase):
    foto: str


@router.put("/me/foto")
def subir_foto(
    body: FotoRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Guarda la foto (data URL ya recortada por el teléfono) en users.foto_url."""
    try:
        current_user.foto_url = validar_foto(body.foto)
    except FotoDemasiadoGrande as e:
        raise HTTPException(status_code=413, detail=str(e))
    except FotoNoValida as e:
        raise HTTPException(status_code=400, detail=str(e))
    db.commit()
    return {"foto_url": current_user.foto_url}


@router.delete("/me/foto")
def quitar_foto(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.foto_url = None
    db.commit()
    return {"foto_url": None}


# ── Password Reset ────────────────────────────────────────────
from pydantic import BaseModel as PydanticBase2


class SolicitarResetRequest(PydanticBase2):
    email: str


class ConfirmarResetRequest(PydanticBase2):
    email: str
    codigo: str
    nueva_contrasena: str


@router.post("/solicitar-reset")
@_limiter.limit("5/minute")
def solicitar_reset(
    request: Request,
    body: SolicitarResetRequest,
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.email == body.email).first()

    # Respuesta ambigua siempre — no revelar si el email existe
    if not user:
        return {"message": "Si el email existe, recibirás un código"}

    codigo = ''.join(random.choices(string.digits, k=6))
    expira = datetime.utcnow() + timedelta(minutes=15)

    # Invalidar códigos anteriores
    db.query(PasswordResetCode).filter(
        PasswordResetCode.usuario_id == user.id,
        PasswordResetCode.usado == False  # noqa: E712
    ).update({"usado": True})

    reset = PasswordResetCode(
        usuario_id=user.id,
        codigo=codigo,
        expira_en=expira,
    )
    db.add(reset)
    db.commit()

    # Enviar email con Gmail SMTP
    import smtplib
    from email.mime.multipart import MIMEMultipart
    from email.mime.text import MIMEText

    gmail_user = os.getenv("GMAIL_USER")
    gmail_password = os.getenv("GMAIL_APP_PASSWORD")

    if gmail_user and gmail_password:
        msg = MIMEMultipart("alternative")
        msg["Subject"] = "Código de verificación DORFIN"
        msg["From"] = f"DORFIN <{gmail_user}>"
        msg["To"] = user.email

        html = f"""
        <div style="font-family: sans-serif; max-width: 400px; margin: 0 auto; padding: 24px;">
            <h2 style="color: #39FF14;">DORFIN</h2>
            <p>Tu código para restablecer la contraseña es:</p>
            <div style="background: #1a1a2e; border: 2px solid #39FF14; border-radius: 12px;
                        padding: 24px; text-align: center; margin: 24px 0;">
                <span style="font-size: 48px; font-weight: bold; color: #39FF14;
                             letter-spacing: 8px;">{codigo}</span>
            </div>
            <p style="color: #888;">Este código expira en 15 minutos.</p>
            <p style="color: #888;">Si no solicitaste este cambio, ignora este mensaje.</p>
        </div>
        """

        msg.attach(MIMEText(html, "html"))

        try:
            with smtplib.SMTP_SSL("smtp.gmail.com", 465) as server:
                server.login(gmail_user, gmail_password)
                server.sendmail(gmail_user, user.email, msg.as_string())
        except Exception:
            # No exponer el error — el código está guardado en DB
            pass

    return {"message": "Si el email existe, recibirás un código"}


@router.post("/confirmar-reset")
@_limiter.limit("10/minute")
def confirmar_reset(
    request: Request,
    body: ConfirmarResetRequest,
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.email == body.email).first()
    if not user:
        raise HTTPException(status_code=400, detail="Datos inválidos")

    reset = db.query(PasswordResetCode).filter(
        PasswordResetCode.usuario_id == user.id,
        PasswordResetCode.codigo == body.codigo,
        PasswordResetCode.usado == False,  # noqa: E712
        PasswordResetCode.expira_en > datetime.utcnow()
    ).first()

    if not reset:
        raise HTTPException(status_code=400, detail="Código inválido o expirado")

    user.contrasena = hash_password(body.nueva_contrasena)
    reset.usado = True
    db.commit()

    return {"message": "Contraseña actualizada correctamente"}