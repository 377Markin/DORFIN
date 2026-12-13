import os
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from config import Base, engine

from app.models import rutina_ejercicio  # noqa: F401
from app.controllers.auth import router as auth_router
from app.utils.zona_horaria import CABECERA as ZONA_HORARIA_CABECERA
from app.controllers.training_logs import router as logs_router
from app.controllers.routines import router as routines_router
from app.controllers.mesociclos import router as mesos_router
from app.controllers.exercises import router as exercises_router
from app.controllers.rutina_ejercicios import router as rutina_ejercicios_router
from app.controllers.mediciones_grasa import router as mediciones_grasa_router
from app.controllers.ciclo import router as ciclo_router

# Crear todas las tablas al iniciar
Base.metadata.create_all(engine)

# ── Entorno ───────────────────────────────────────────────────
_ENV = os.getenv("ENV", "development").lower()
_IS_PRODUCTION = _ENV == "production"

# ── Rate Limiter ──────────────────────────────────────────────
# Límite global aplicado por IP. Los endpoints de auth tienen
# límites más estrictos definidos en el router de auth.
limiter = Limiter(key_func=get_remote_address, default_limits=["200/minute"])

# ── FastAPI app ───────────────────────────────────────────────
# En producción se deshabilitan /docs y /redoc para no exponer
# la estructura interna de la API públicamente.
app = FastAPI(
    title="DORFIN API",
    description="API para gestión de entrenamiento fitness",
    version="2.0.0",
    # Deshabilitar Swagger UI y ReDoc en producción
    docs_url=None if _IS_PRODUCTION else "/docs",
    redoc_url=None if _IS_PRODUCTION else "/redoc",
    openapi_url=None if _IS_PRODUCTION else "/openapi.json",
)

# ── Inyectar limiter en el estado de la app ───────────────────
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# ── CORS ──────────────────────────────────────────────────────
origins = os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173"
).split(",")

# Cabeceras que envía la PWA, de forma explícita. X-Zona-Horaria: zona IANA del teléfono para
# calcular «hoy» (docs/arquitectura/zona-horaria.md). Accept y similares no hacen falta: el
# navegador no pregunta por ellas.
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["Authorization", "Content-Type", ZONA_HORARIA_CABECERA],
)

# ── Routers ───────────────────────────────────────────────────
app.include_router(auth_router)
app.include_router(logs_router)
app.include_router(routines_router)
app.include_router(mesos_router)
app.include_router(exercises_router)
app.include_router(rutina_ejercicios_router)
app.include_router(mediciones_grasa_router)
app.include_router(ciclo_router)


@app.get("/", tags=["Health"])
def health():
    return {"status": "ok", "version": "2.0.0"}