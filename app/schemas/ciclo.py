"""Esquemas del ciclo por vueltas (docs/arquitectura/ciclo-entrenamiento.md, sección 6.3)."""
from datetime import date, datetime
from typing import List, Optional

from pydantic import BaseModel, Field, field_validator


class DiaCompletadoCreate(BaseModel):
    id_cliente: str = Field(min_length=1, max_length=64)
    rutina_id: int
    fecha: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")  # día del teléfono (fechaLocal), YYYY-MM-DD
    momento: Optional[str] = Field(default=None, max_length=40)  # ISO 8601 con zona

    @field_validator("fecha")
    @classmethod
    def fecha_valida(cls, v):
        date.fromisoformat(v)  # ValueError → 422 («2026-02-30» no pasa)
        return v

    @field_validator("momento")
    @classmethod
    def momento_con_zona(cls, v):
        if v is None:
            return v
        try:
            m = datetime.fromisoformat(v)
        except ValueError:
            raise ValueError("momento debe ser ISO 8601 con hora y zona")
        if m.tzinfo is None:
            raise ValueError("momento debe llevar zona horaria")
        return v


class DiaCompletadoResponse(BaseModel):
    id_cliente: str
    rutina_id: int
    nombre_rutina: str
    tipo: str                 # 'entreno' | 'descanso'
    fecha: str
    momento: Optional[str] = None
    vuelta: int
    desmarcado: bool


class CicloRutina(BaseModel):
    rutina_id: int
    nombre: str
    posicion: int
    tipo: str                 # 'entreno' | 'descanso'
    estado: str               # 'hecha' | 'pendiente' | 'no_hecha' | 'no_registrado'
    fecha_hecha: Optional[str] = None
    id_cliente: Optional[str] = None


class CicloDia(BaseModel):
    fecha: str
    estado: str               # 'entreno' | 'descanso' | 'descanso_de_mas' | 'a_medias' | 'sin_entrenar'


class CicloAnterior(BaseModel):
    numero: int
    inicio: str
    fin: str
    cerrada_por: str
    retraso: int
    no_hechas: List[str]
    no_registrados: List[str]


class CicloResponse(BaseModel):
    # La vuelta que se ve: la abierta, la cerrada hoy, o una vacía (numero null) si aún no empieza.
    numero: Optional[int] = None
    inicio: Optional[str] = None
    fin: Optional[str] = None
    cerrada_por: Optional[str] = None
    n: int
    hechos: int
    retraso: int
    siguiente: Optional[int] = None
    rutinas: List[CicloRutina]
    dias: List[CicloDia]
    anterior: Optional[CicloAnterior] = None
