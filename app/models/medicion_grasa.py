from sqlalchemy import Column, Double, Index, Integer, JSON, String
from config import Base
from app.models.base_model import BaseModel


class MedicionGrasa(BaseModel, Base):
    """Una medición de grasa corporal hecha en el teléfono (docs/arquitectura/perfil.md, 9.3).

    En Neon la tabla se creó a mano antes de fusionar; `tests/test_mediciones_grasa.py` comprueba
    que estas columnas e índices son los de ese SQL.

    Dos marcas de tiempo distintas:
    - `creada_en`: momento de la medición en el teléfono, ISO 8601 con hora y zona
      («2026-12-13T13:05:00.000Z»). La pone la PWA; las mediciones antiguas no la tienen (NULL).
    - `fecha_creacion`: día en que el servidor guardó la fila (`BaseModel`, reloj del servidor,
      YYYY-MM-DD). En la primera subida, todas las antiguas llevan ese día.

    `fecha` es el día de la medición (YYYY-MM-DD del teléfono, o NULL si la entrada vieja no
    tenía uno válido) y `fecha_original`, el texto tal como estaba en el teléfono.
    """
    __tablename__ = 'mediciones_grasa'
    # El id que pone el teléfono es único por usuario: los reenvíos no duplican.
    __table_args__ = (
        Index('uq_mediciones_grasa_usuario_cliente', 'usuario_id', 'id_cliente', unique=True),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    usuario_id = Column(Integer, nullable=False, index=True)
    id_cliente = Column(String(36), nullable=False)
    fecha = Column(String(10))
    fecha_original = Column(String)
    peso = Column(Double)
    grasa = Column(Double, nullable=False)
    margen_error = Column(Double)
    confianza = Column(Double)
    categoria = Column(String)
    masa_muscular = Column(Double)      # estimación (~85 % de la masa libre de grasa)
    masa_grasa = Column(Double)
    masa_libre_grasa = Column(Double)
    medidas = Column(JSON)
    creada_en = Column(String)
    fecha_creacion = Column(String)

    def __init__(self, usuario_id: int, id_cliente: str, grasa: float, fecha: str = None,
                 fecha_original: str = None, peso: float = None, margen_error: float = None,
                 confianza: float = None, categoria: str = None, masa_muscular: float = None,
                 masa_grasa: float = None, masa_libre_grasa: float = None, medidas: dict = None,
                 creada_en: str = None, fecha_creacion=None):
        super().__init__(fecha_creacion)
        self.usuario_id = usuario_id
        self.id_cliente = id_cliente
        self.fecha = fecha
        self.fecha_original = fecha_original
        self.peso = peso
        self.grasa = grasa
        self.margen_error = margen_error
        self.confianza = confianza
        self.categoria = categoria
        self.masa_muscular = masa_muscular
        self.masa_grasa = masa_grasa
        self.masa_libre_grasa = masa_libre_grasa
        self.medidas = medidas
        self.creada_en = creada_en

    def to_dict(self):
        return {
            "id": self.id,
            "id_cliente": self.id_cliente,
            "fecha": self.fecha,
            "fecha_original": self.fecha_original,
            "peso": self.peso,
            "grasa": self.grasa,
            "margen_error": self.margen_error,
            "confianza": self.confianza,
            "categoria": self.categoria,
            "masa_muscular": self.masa_muscular,
            "masa_grasa": self.masa_grasa,
            "masa_libre_grasa": self.masa_libre_grasa,
            "medidas": self.medidas,
            "creada_en": self.creada_en,
            "fecha_creacion": self.fecha_creacion,
        }
