"""Esquemas de /mediciones-grasa (docs/arquitectura/perfil.md, 9.3)."""
import re
from datetime import date, datetime
from typing import Annotated, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

MAX_MEDICIONES_POR_ENVIO = 200   # el mismo máximo que guarda el teléfono
MAX_MEDIDAS = 60

# ISO 8601 con hora y zona: «2026-12-13T13:05:00.000Z», «2026-12-13T08:05:00-05:00».
_ISO_CON_ZONA = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})")

ClaveMedida = Annotated[str, StringConstraints(min_length=1, max_length=40)]
ValorMedida = Annotated[float, Field(ge=0, le=400)]


class MedicionGrasaEntrada(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    id_cliente: str = Field(pattern=r"^[A-Za-z0-9-]{8,36}$")
    fecha: Optional[str] = None
    fecha_original: Optional[str] = Field(default=None, max_length=64)
    peso: Optional[float] = Field(default=None, ge=0, le=400)      # 0 = el teléfono no tenía peso
    grasa: float = Field(ge=1, le=75)
    margen_error: Optional[float] = Field(default=None, ge=0, le=100)
    confianza: Optional[float] = Field(default=None, ge=0, le=100)
    categoria: Optional[str] = Field(default=None, max_length=60)
    masa_muscular: Optional[float] = Field(default=None, ge=0, le=400)
    masa_grasa: Optional[float] = Field(default=None, ge=0, le=400)
    masa_libre_grasa: Optional[float] = Field(default=None, ge=0, le=400)
    medidas: Optional[Dict[ClaveMedida, ValorMedida]] = None
    # Momento de la medición en el teléfono (no es fecha_creacion, que pone el servidor).
    creada_en: Optional[str] = Field(default=None, max_length=40)

    @field_validator("fecha")
    @classmethod
    def _fecha_valida(cls, v):
        if v is None:
            return v
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
            raise ValueError("fecha debe ser YYYY-MM-DD o null")
        date.fromisoformat(v)   # 2026-02-30 → ValueError
        return v

    @field_validator("creada_en")
    @classmethod
    def _creada_en_valida(cls, v):
        if v is None:
            return v
        if not _ISO_CON_ZONA.fullmatch(v):
            raise ValueError("creada_en debe ser ISO 8601 con hora y zona (Z o desfase) o null")
        datetime.fromisoformat(v)   # fecha u hora imposibles → ValueError
        return v

    @field_validator("medidas")
    @classmethod
    def _pocas_medidas(cls, v):
        if v is not None and len(v) > MAX_MEDIDAS:
            raise ValueError(f"como mucho {MAX_MEDIDAS} medidas")
        return v


class SubidaMedicionesGrasa(BaseModel):
    mediciones: List[MedicionGrasaEntrada] = Field(min_length=1, max_length=MAX_MEDICIONES_POR_ENVIO)


class MedicionGrasaRespuesta(BaseModel):
    id: int
    id_cliente: str
    fecha: Optional[str] = None
    fecha_original: Optional[str] = None
    peso: Optional[float] = None
    grasa: float
    margen_error: Optional[float] = None
    confianza: Optional[float] = None
    categoria: Optional[str] = None
    masa_muscular: Optional[float] = None
    masa_grasa: Optional[float] = None
    masa_libre_grasa: Optional[float] = None
    medidas: Optional[Dict[str, float]] = None
    creada_en: Optional[str] = None
    fecha_creacion: Optional[str] = None
