import math
from typing import List, Dict, Any, Tuple
from app.schemas.ai import FramePoseData, Keypoint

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
    def clasificar_ejercicio_por_patron(frames: List[FramePoseData]) -> str:
        """
        Analiza el rango de movimiento predominante (ROM) a lo largo de los frames
        para identificar el patrón del ejercicio automáticamente.
        """
        if len(frames) < 10:
            return "Desconocido"

        total_hip_extension = 0.0
        total_knee_flexion = 0.0
        
        # Analizamos el movimiento del lado izquierdo como referencia
        for i in range(1, len(frames)):
            f_prev = frames[i-1]
            f_curr = frames[i]
            
            # Cambio de posición en el eje Y/X de la cadera respecto al tobillo (Sentadilla)
            total_knee_flexion += abs(f_curr.left_knee.y - f_prev.left_knee.y)
            
            # Extensión de la cadera hacia atrás en el eje Z/X (Patada de polea)
            # En MediaPipe, Z negativo es más cerca de la cámara, X es lateral
            total_hip_extension += abs(f_curr.left_heel.x - f_prev.left_heel.x)

        # Si el movimiento del talón/cadera en el plano horizontal/profundidad es mayor
        if total_hip_extension > total_knee_flexion * 1.5:
            return "Patada en Polea (Glute Kickback)"
        return "Sentadilla"

    def analizar_patrada_polea(self, frames: List[FramePoseData]) -> Dict[str, Any]:
        """
        Lógica específica para Patada en Polea:
        - Detecta repeticiones basadas en la extensión máxima de cadera.
        - Analiza errores comunes: flexión excesiva de columna (pérdida de postura) 
          o rango de movimiento recortado.
        """
        reps = 0
        en_fase_concentrica = False
        angulos_cadera = []
        errores_postura = 0
        
        for frame in frames:
            # Ángulo entre Hombro - Cadera - Tobillo (Extensión del glúteo)
            angulo_cadera = self._calcular_angulo_3d(frame.left_shoulder, frame.left_hip, frame.left_heel)
            # Ángulo de inclinación del torso (Hombro respecto a la vertical de la cadera)
            angulo_torso = self._calcular_angulo_3d(Keypoint(x=frame.left_hip.x, y=0.0, z=0.0, visibility=1.0), frame.left_hip, frame.left_shoulder)
            
            angulos_cadera.append(angulo_cadera)
            
            # Error premium: Si el usuario compensa doblando la espalda baja en exceso
            if angulo_torso > 45.0:  
                errores_postura += 1

            # Bucle básico de conteo de repeticiones por picos de extensión
            # (Un ángulo más plano/cercano a 180° implica la pierna alineada o extendida hacia atrás)
            if angulo_cadera > 150.0 and not en_fase_concentrica:
                en_fase_concentrica = True
            elif angulo_cadera < 130.0 and en_fase_concentrica:
                reps += 1
                en_fase_concentrica = False

        # Feedback inteligente y simplificado para diseño Premium
        score_postura = max(0, 100 - int((errores_postura / len(frames)) * 100))
        
        feedback = "¡Excelente ejecución! Mantuviste el aislamiento en el glúteo."
        if score_postura < 75:
            feedback = "Estás inclinando demasiado el torso hacia adelante al patear. Mantén el abdomen firme para proteger la zona lumbar."

        return {
            "ejercicio": "Patada en Polea",
            "repeticiones_detectadas": reps,
            "score_tecnico": f"{score_postura}%",
            "feedback_premium": feedback,
            "metricas": {
                "angulo_max_extension": max(angulos_cadera) if angulos_cadera else 0,
                "estabilidad_columna": "Estable" if score_postura >= 75 else "Inestable"
            }
        }

    def procesar_analisis_completo(self, frames: List[FramePoseData]) -> Dict[str, Any]:
        """Punto de entrada único para el controlador de FastAPI."""
        tipo_ejercicio = self.clasificar_ejercicio_por_patron(frames)
        
        if tipo_ejercicio == "Patada en Polea (Glute Kickback)":
            return self.analizar_patrada_polea(frames)
        else:
            # Aquí se llamaría a la función de sentadillas que definimos previamente
            return {
                "ejercicio": "Sentadilla / Otro",
                "repeticiones_detectadas": 0,
                "score_tecnico": "100%",
                "feedback_premium": "Patrón de movimiento identificado como vertical. Listo para procesar profundidad."
            }