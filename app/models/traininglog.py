from sqlalchemy import Column, String, Integer, Float, Date, Index, text
from datetime import datetime
from config import Base
from app.models.base_model import BaseModel


class TrainingLog(BaseModel, Base):
    __tablename__ = 'training_logs'
    # Una sola fila por (usuario, id_cliente): los reintentos del teléfono no duplican series.
    # Parcial: las filas antiguas (sin id_cliente) no chocan. En Neon se crea a mano
    # (docs/arquitectura/registro-offline.md, sección 4): create_all no altera tablas existentes.
    __table_args__ = (
        Index('ux_training_logs_usuario_id_cliente', 'usuario_id', 'id_cliente', unique=True,
              postgresql_where=text('id_cliente IS NOT NULL'),
              sqlite_where=text('id_cliente IS NOT NULL')),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    usuario_id = Column(Integer, nullable=False, index=True)
    ejercicio_id = Column(Integer, nullable=False, index=True)
    series = Column(Integer)
    repeticiones = Column(String)
    rir = Column(Float)
    descanso = Column(String)
    fecha = Column(Date)
    fecha_creacion = Column(Date)
    anotaciones = Column(String, default='Sin anotaciones')
    nombre_ejercicio = Column(String, nullable=True)
    id_cliente = Column(String(36), nullable=True)  # UUID generado en el teléfono

    def __init__(self, usuario_id: int, ejercicio_id: int, series: int,
                    repeticiones: str, rir: float, descanso: str,
                    fecha: str = None, fecha_creacion=None,
                    anotaciones: str = 'Sin anotaciones',
                    nombre_ejercicio: str = None,
                    id_cliente: str = None):
        super().__init__(fecha_creacion)
        self.usuario_id = usuario_id
        self.ejercicio_id = ejercicio_id
        self.series = series
        self.repeticiones = repeticiones
        self.rir = rir
        self.descanso = descanso
        self.anotaciones = anotaciones
        self.nombre_ejercicio = nombre_ejercicio
        self.id_cliente = id_cliente
        self.fecha = fecha or datetime.now().strftime("%Y-%m-%d")

    def to_dict(self):
        return {
            "id": self.id,
            "usuario_id": self.usuario_id,
            "ejercicio_id": self.ejercicio_id,
            "series": self.series,
            "repeticiones": self.repeticiones,
            "rir": self.rir,
            "descanso": self.descanso,
            "fecha": str(self.fecha) if self.fecha else None,
            "anotaciones": self.anotaciones,
            "nombre_ejercicio": self.nombre_ejercicio,
            "id_cliente": self.id_cliente,
            "fecha_creacion": str(self.fecha_creacion) if self.fecha_creacion else None,
        }
