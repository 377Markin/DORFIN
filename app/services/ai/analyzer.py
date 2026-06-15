import math
from typing import List, Dict, Any
from app.schemas.ai import FramePoseData, Keypoint
# Importamos los submódulos especializados que procesarán la lista de los 54 ejercicios
from app.services.ai.patterns.tren_inferior import AnalizadorTrenInferior
from app.services.ai.patterns.empujes_torso import AnalizadorEmpujes

class DORFINMotionAnalyzer:
    @staticmethod
    def _calcular_angulo_3d(p1: Keypoint, p2: Keypoint, p3: Keypoint) -> float:
        """Calcula el ángulo interno entre tres puntos usando el punto 2 como vértice."""
        v1 = [p1.x - p2.x, p1.y - p2.y, p1.z - p2.z]
        v2 = [p3.x - p2.x, p3.y - p2.y, p3.z - p2.z]
        
        dot_product = sum(a * b for a, b in zip(v1, v2))
        mag1 = math.sqrt(sum(a**2 for a in v1))
        mag2 = math.sqrt(sum(a**2 for a in v2))
        
        if mag1 == 0 or mag2 == 0:
            return 180.0
            
        cos_theta = dot_product / (mag1 * mag2)
        cos_theta = max(-1.0, min(1.0, cos_theta))
        return round(math.degrees(math.acos(cos_theta)), 1)

    @staticmethod
    def _detectar_lado_activo(frames: List[FramePoseData], landmark_type: str = "heel") -> str:
        """Determina estadísticamente qué lado del cuerpo generó la mayor varianza de movimiento."""
        if landmark_type == "heel":
            var_izq = max(f.left_heel.x for f in frames) - min(f.left_heel.x for f in frames)
            var_der = max(f.right_heel.x for f in frames) - min(f.right_heel.x for f in frames)
        else: # Por defecto para brazos o rodillas
            var_izq = max(f.left_wrist.y for f in frames) - min(f.left_wrist.y for f in frames)
            var_der = max(f.right_wrist.y for f in frames) - min(f.right_wrist.y for f in frames)
            
        return "left" if var_izq > var_der else "right"

    def clasificar_ejercicio_por_patron(self, frames: List[FramePoseData]) -> str:
        """
        Analiza las amplitudes cinemáticas globales para auto-detectar el ejercicio
        en caso de que el usuario no lo haya seleccionado explícitamente.
        """
        if len(frames) < 10:
            return "Desconocido"

        # Capturamos deltas globales de movimiento
        mov_vertical_rodilla = abs(frames[-1].left_knee.y - frames[0].left_knee.y)
        mov_horizontal_talon = abs(frames[-1].left_heel.x - frames[0].left_heel.x)
        
        # Clasificador estadístico base
        if mov_horizontal_talon > mov_vertical_rodilla * 1.5:
            return "Patada en Polea (Glute Kickback)"
        return "Sentadilla"

    def procesar_analisis_completo(self, frames: List[FramePoseData], exercise_id: int = None) -> Dict[str, Any]:
        """
        Punto de entrada único para FastAPI.
        Soporta mapeo explícito por ID (Lista de 54) o auto-detección inteligente por patrón.
        """
        if not frames:
            return {"error": "No se recibieron frames válidos"}

        # Instanciamos los submódulos pasando la función matemática común
        tren_inferior = AnalizadorTrenInferior(self._calcular_angulo_3d, self._detectar_lado_activo)
        empujes = AnalizadorEmpujes(self._calcular_angulo_3d, self._detectar_lado_activo)

        # 1. Si el frontend manda un exercise_id explícito desde la rutina seleccionada
        if exercise_id is not None:
            if exercise_id in [31, 32, 33]: # Sentadillas (Libre, Frontal, Hack)
                return tren_inferior.analizar_sentadilla(frames, exercise_id)
            elif exercise_id == 43: # Patada de glúteo en polea
                return tren_inferior.analizar_patada_polea(frames)
            elif exercise_id in [1, 2, 14]: # Presses (Banca, Inclinado, Militar)
                return empujes.analizar_press(frames, exercise_id)
            
        # 2. Fallback: Si no hay ID, la IA intenta clasificar el patrón cinemático automáticamente
        tipo_detectado = self.clasificar_ejercicio_por_patron(frames)
        if tipo_detectado == "Patada en Polea (Glute Kickback)":
            return tren_inferior.analizar_patada_polea(frames)
        else:
            return tren_inferior.analizar_sentadilla(frames, exercise_id=31)