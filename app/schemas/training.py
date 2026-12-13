from pydantic import BaseModel
from typing import Optional, List, Dict, Any
from uuid import UUID

from app.schemas.ciclo import CicloResponse


class TrainingLogCreate(BaseModel):
    ejercicio_id: int
    series: int
    repeticiones: str
    rir: float
    descanso: str
    fecha: Optional[str] = None
    anotaciones: Optional[str] = "Sin anotaciones"
    # UUID generado en el teléfono; el mismo en todos los reintentos de una serie.
    id_cliente: Optional[UUID] = None


class TrainingLogResponse(BaseModel):
    id: int
    usuario_id: int
    ejercicio_id: int
    series: int
    repeticiones: str
    rir: float
    descanso: str
    fecha: Optional[str] = None
    anotaciones: Optional[str] = None
    fecha_creacion: Optional[str] = None
    id_cliente: Optional[str] = None

    class Config:
        from_attributes = True


class ExerciseCreate(BaseModel):
    nombre: str
    musculo: str
    descripcion: str


class ExerciseResponse(BaseModel):
    id: int
    nombre: str
    musculo: str
    descripcion: str
    fecha_creacion: Optional[str] = None

    class Config:
        from_attributes = True


class RoutineCreate(BaseModel):
    nombre: str
    dia: int
    ejercicio_ids: Optional[List[int]] = []


class RoutineResponse(BaseModel):
    id: int
    nombre: str
    dia: int
    fecha_creacion: Optional[str] = None
    completado_hoy: Optional[bool] = False
    # Lugar en el ciclo (1…n) por orden (dia, id): docs/arquitectura/ciclo-entrenamiento.md, 4.
    posicion: Optional[int] = None
    n: Optional[int] = None

    class Config:
        from_attributes = True


class MesocicloCreate(BaseModel):
    fecha_inicio: str
    peso_inicial: int
    medidas: Optional[dict] = {}
    meta: Optional[str] = 'Hipertrofia'
    duracion_semanas: Optional[int] = 4
    frecuencia_medidas: Optional[str] = 'semanal'


class MesocicloResponse(BaseModel):
    id: int
    usuario_id: int
    fecha_inicio: str
    peso_inicial: int
    medidas: Optional[dict] = {}
    meta: Optional[str] = None
    duracion_semanas: Optional[int] = None
    frecuencia_medidas: Optional[str] = None
    historial_medidas: Optional[list] = []
    fecha_creacion: Optional[str] = None

    class Config:
        from_attributes = True


class MedidaSnapshot(BaseModel):
    fecha: str
    semana: int
    medidas: dict

    class Config:
        from_attributes = True


class WeeklyVolume(BaseModel):
    semana: str          # lunes de la semana, «7 dic»
    volumen: float       # Σ peso × repeticiones
    en_curso: bool = False  # la semana actual (a medias)


class PersonalRecord(BaseModel):
    ejercicio_id: int
    ejercicio_nombre: str
    peso_max: float
    fecha: str


class UserStatsResponse(BaseModel):
    entrenos_mes: int
    kg_totales_mes: float
    prs_nuevos: int
    volumen_semanal: List[WeeklyVolume]
    personal_records: List[PersonalRecord]


class DiaCompletado(BaseModel):
    dia: str
    completado: bool


class StreakResponse(BaseModel):
    racha: int
    dias_completados: List[DiaCompletado]


class RutinaEjercicioCreate(BaseModel):
    nombre: str
    musculo: Optional[str] = None
    descripcion: Optional[str] = None
    series: Optional[int] = 4
    descanso: Optional[int] = 90
    rir_objetivo: Optional[List[int]] = None


class RutinaEjercicioResponse(BaseModel):
    id: int
    rutina_id: int
    nombre: str
    musculo: Optional[str] = None
    descripcion: Optional[str] = None
    series: Optional[int] = 4
    descanso: Optional[int] = 90
    rir_objetivo: Optional[List[int]] = None

# ── Precarga para usar la app sin red (docs/arquitectura/lectura-offline.md, 13.2) ──
class PrecargaRutina(BaseModel):
    rutina: RoutineResponse                    # igual que GET /rutinas/{id}
    ejercicios: List[RutinaEjercicioResponse]  # igual que GET /rutinas/{id}/ejercicios/


class PrecargaResponse(BaseModel):
    rutinas: List[PrecargaRutina]
    # Igual que GET /training-logs/ultimo/{id}; null si no hay registros (allí, 404).
    ultimo_por_ejercicio: Dict[str, Optional[TrainingLogResponse]]
    # Clave: el nombre tal como está guardado. Valor: el último elemento de
    # GET /training-logs/ejercicio/nombre/{nombre}/historial, o null.
    ultimo_por_nombre: Dict[str, Optional[Dict[str, Any]]]
    # Igual que GET /ciclo (docs/arquitectura/ciclo-entrenamiento.md, 6.3), para tenerlo sin red.
    ciclo: Optional[CicloResponse] = None
