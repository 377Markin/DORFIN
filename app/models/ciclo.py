from sqlalchemy import Column, Date, Index, Integer, String, Text
from config import Base
from app.models.base_model import BaseModel


class Vuelta(BaseModel, Base):
    """Una vuelta del ciclo de un usuario (docs/arquitectura/ciclo-entrenamiento.md, secciones 3 y 5).

    Abierta mientras `fin` es NULL. Al cerrarse se congela: `fin`, `cerrada_por` ('completa' o
    'repeticion') y `rutinas`, la lista de rutinas de ese momento en JSON
    ([{rutina_id, nombre, posicion, tipo}]), para saber qué quedó sin hacer aunque luego se borren
    o renombren rutinas. Las cerradas no se recalculan nunca.

    En Neon la tabla se creó a mano antes de fusionar (sección 6.2); `tests/test_ciclo.py` comprueba
    que estas columnas e índices son los de ese SQL.
    """
    __tablename__ = 'vueltas'
    __table_args__ = (
        Index('uq_vueltas_usuario_numero', 'usuario_id', 'numero', unique=True),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    usuario_id = Column(Integer, nullable=False, index=True)
    numero = Column(Integer, nullable=False)
    inicio = Column(Date, nullable=False)
    fin = Column(Date)
    cerrada_por = Column(String(12))
    rutinas = Column(Text)
    fecha_creacion = Column(String)

    def __init__(self, usuario_id: int, numero: int, inicio, fecha_creacion=None):
        super().__init__(fecha_creacion)
        self.usuario_id = usuario_id
        self.numero = numero
        self.inicio = inicio


class DiaCompletado(BaseModel, Base):
    """Un día de la rutina completado (o un descanso registrado) en el teléfono.

    - `id_cliente`: UUID del teléfono; los reenvíos de la cola no duplican. El endpoint antiguo
      `/rutinas/{id}/completar` (sin id) usa `srv-r{rutina}-{fecha}`.
    - `fecha`: día del teléfono; `momento`: ISO 8601 con zona, para ordenar dentro del día.
    - `vuelta`: `vueltas.numero` del mismo usuario.
    - `desmarcado_en`: desmarcar no borra la fila.
    - `fecha_creacion`: día en que el servidor guardó la fila (`BaseModel`), no el del entreno.
    """
    __tablename__ = 'dias_completados'
    __table_args__ = (
        Index('uq_dias_completados_usuario_cliente', 'usuario_id', 'id_cliente', unique=True),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    usuario_id = Column(Integer, nullable=False, index=True)
    id_cliente = Column(String(64), nullable=False)
    vuelta = Column(Integer, nullable=False)
    rutina_id = Column(Integer, nullable=False)
    nombre_rutina = Column(String, nullable=False)
    tipo = Column(String(10), nullable=False)
    fecha = Column(Date, nullable=False)
    momento = Column(String(40))
    desmarcado_en = Column(String(40))
    fecha_creacion = Column(String)

    def __init__(self, usuario_id: int, id_cliente: str, vuelta: int, rutina_id: int,
                 nombre_rutina: str, tipo: str, fecha, momento: str = None, fecha_creacion=None):
        super().__init__(fecha_creacion)
        self.usuario_id = usuario_id
        self.id_cliente = id_cliente
        self.vuelta = vuelta
        self.rutina_id = rutina_id
        self.nombre_rutina = nombre_rutina
        self.tipo = tipo
        self.fecha = fecha
        self.momento = momento

    def to_dict(self):
        return {
            "id_cliente": self.id_cliente,
            "rutina_id": self.rutina_id,
            "nombre_rutina": self.nombre_rutina,
            "tipo": self.tipo,
            "fecha": self.fecha.isoformat(),
            "momento": self.momento,
            "vuelta": self.vuelta,
            "desmarcado": self.desmarcado_en is not None,
        }
