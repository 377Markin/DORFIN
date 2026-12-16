from pydantic import BaseModel, field_validator, model_validator
from pydantic_core import PydanticCustomError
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


# ── Mesociclo (docs/arquitectura/mesociclo.md, 3.1) ──────────
# Las mismas opciones que ofrece la PWA (MesocicloPage.tsx y PerfilPage.tsx).
METAS_MESOCICLO = ('Hipertrofia', 'Definición', 'Fuerza', 'Powerlifting',
                   'Resistencia', 'Pérdida de peso', 'Mantenimiento')
FRECUENCIAS_MEDIDAS = ('semanal', 'mensual')
# Duraciones del formulario, en semanas: semanal 8/12/16/24; mensual 3/6/9/12 meses × 4.
DURACIONES_POR_FRECUENCIA = {'semanal': (8, 12, 16, 24), 'mensual': (12, 24, 36, 48)}
SEMANAS_EXTRA = (4, 8, 12, 16)  # «¿Qué sigue?»
PESO_MAXIMO = 400  # como la grasa corporal (app/schemas/grasa.py)


def _error(mensaje: str) -> PydanticCustomError:
    # PydanticCustomError: el 422 lleva el mensaje tal cual (sin «Value error, »).
    return PydanticCustomError('valor_invalido', mensaje)


def validar_peso(v: float) -> float:
    if not (0 < v <= PESO_MAXIMO):
        raise _error(f'El peso inicial debe ser mayor que 0 y como mucho {PESO_MAXIMO} kg.')
    return v


def validar_meta(v: str) -> str:
    if v not in METAS_MESOCICLO:
        raise _error('La meta debe ser una de: ' + ', '.join(METAS_MESOCICLO) + '.')
    return v


def validar_frecuencia(v: str) -> str:
    if v not in FRECUENCIAS_MEDIDAS:
        raise _error('La frecuencia de medidas debe ser «semanal» o «mensual».')
    return v


def mensaje_duracion(frecuencia: str) -> str:
    if frecuencia == 'mensual':
        return 'Con medidas mensuales, la duración debe ser 3, 6, 9 o 12 meses (12, 24, 36 o 48 semanas).'
    return 'Con medidas semanales, la duración debe ser 8, 12, 16 o 24 semanas.'


def duracion_valida(duracion: int, frecuencia: str) -> bool:
    return duracion in DURACIONES_POR_FRECUENCIA.get(frecuencia, ())


class MesocicloCreate(BaseModel):
    """POST /mesociclos/. Sin meta, duración o frecuencia: lo que el formulario trae marcado."""
    fecha_inicio: str
    peso_inicial: float
    medidas: Optional[dict] = {}
    meta: str = 'Hipertrofia'
    duracion_semanas: int = 12
    frecuencia_medidas: str = 'semanal'

    _peso = field_validator('peso_inicial')(validar_peso)
    _meta = field_validator('meta')(validar_meta)
    _frecuencia = field_validator('frecuencia_medidas')(validar_frecuencia)

    @model_validator(mode='after')
    def _duracion(self):
        if not duracion_valida(self.duracion_semanas, self.frecuencia_medidas):
            raise _error(mensaje_duracion(self.frecuencia_medidas))
        return self


class MesocicloUpdate(BaseModel):
    """PUT /mesociclos/{id}. Lo que falta se queda como está. La duración se comprueba en el
    controlador: además de las opciones del formulario, se acepta la ya guardada (Perfil la reenvía
    al cambiar la meta, y la de un mesociclo antiguo o extendido no es una opción)."""
    fecha_inicio: str
    peso_inicial: float
    medidas: Optional[dict] = {}
    meta: Optional[str] = None
    duracion_semanas: Optional[int] = None
    frecuencia_medidas: Optional[str] = None

    _peso = field_validator('peso_inicial')(validar_peso)

    @field_validator('meta')
    @classmethod
    def _meta(cls, v):
        return None if v is None else validar_meta(v)

    @field_validator('frecuencia_medidas')
    @classmethod
    def _frecuencia(cls, v):
        return None if v is None else validar_frecuencia(v)


class MesocicloExtender(BaseModel):
    semanas_extra: int = 8
    meta: Optional[str] = None  # sin meta: se queda la actual

    @field_validator('semanas_extra')
    @classmethod
    def _semanas(cls, v):
        if v not in SEMANAS_EXTRA:
            raise _error('Solo se puede extender 4, 8, 12 o 16 semanas.')
        return v

    @field_validator('meta')
    @classmethod
    def _meta(cls, v):
        return None if v is None else validar_meta(v)


class MesocicloResponse(BaseModel):
    id: int
    usuario_id: int
    fecha_inicio: str
    peso_inicial: Optional[float] = None
    medidas: Optional[dict] = {}
    meta: Optional[str] = None
    duracion_semanas: Optional[int] = None
    frecuencia_medidas: Optional[str] = None
    historial_medidas: Optional[list] = []
    fecha_creacion: Optional[str] = None
    # Estado en el «hoy» del usuario, calculado (mesociclo-ciclo-de-vida.md, 4): sin columnas nuevas.
    terminado: Optional[bool] = None
    motivo_fin: Optional[str] = None          # "tiempo" | "registros" | None (en curso)
    ultimo_dia: Optional[str] = None          # YYYY-MM-DD: inicio + 7·duración − 1
    semana_actual: Optional[int] = None       # 1…duración
    semanas_registradas: Optional[list[int]] = None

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
