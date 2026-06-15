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
    def _detectar_lado_activo(frames: List[FramePoseData]) -> str:
        """Determina estadísticamente qué pierna generó el mayor rango de movimiento horizontal."""
        var_izq = max(f.left_heel.x for f in frames) - min(f.left_heel.x for f in frames)
        var_der = max(f.right_heel.x for f in frames) - min(f.right_heel.x for f in frames)
        return "left" if var_izq > var_der else "right"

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
            total_hip_extension += abs(f_curr.left_heel.x - f_prev.left_heel.x)

        # Si el movimiento del talón/cadera en el plano horizontal/profundidad es mayor
        if total_hip_extension > total_knee_flexion * 1.5:
            return "Patada en Polea (Glute Kickback)"
        return "Sentadilla"

    def analizar_patrada_polea(self, frames: List[FramePoseData]) -> Dict[str, Any]:
        """
        Lógica premium para Patada en Polea con detección bilateral automática
        y filtro de ruido mecánico para conteo exacto de repeticiones.
        """
        reps = 0
        estado_movimiento = "inicio"  # Estados: inicio -> concentrica -> pico -> excentrica
        angulos_cadera = []
        errores_postura = 0
        
        # Detectamos automáticamente qué pierna está ejecutando el ejercicio
        lado = self._detectar_lado_activo(frames)
        
        for frame in frames:
            # Seleccionar landmarks del lado correcto dinámicamente
            hombro = frame.left_shoulder if lado == "left" else frame.right_shoulder
            cadera = frame.left_hip if lado == "left" else frame.right_hip
            talon = frame.left_heel if lado == "left" else frame.right_heel
            
            # Ángulo de extensión del glúteo (Hombro - Cadera - Talón)
            angulo_cadera = self._calcular_angulo_3d(hombro, cadera, talon)
            angulos_cadera.append(angulo_cadera)
            
            # Ángulo de inclinación del torso respecto a la vertical
            angulo_torso = self._calcular_angulo_3d(
                Keypoint(x=cadera.x, y=0.0, z=0.0, visibility=1.0), cadera, hombro
            )
            
            # El error se computa si el torso se quiebra más allá de un ángulo seguro de carga
            if angulo_torso > 45.0:  
                errores_postura += 1

            # Máquina de estados con histéresis para el conteo de repeticiones inalterable
            if estado_movimiento == "inicio" and angulo_cadera > 140.0:
                estado_movimiento = "concentrica"
            elif estado_movimiento == "concentrica" and angulo_cadera >= 155.0:
                # Llegó al punto de máxima contracción del glúteo
                estado_movimiento = "pico"
            elif estado_movimiento == "pico" and angulo_cadera < 145.0:
                # Comienza el retorno controlado (Fase excéntrica)
                estado_movimiento = "excentrica"
            elif estado_movimiento == "excentrica" and angulo_cadera <= 130.0:
                # Repetición completada con éxito al regresar al punto de partida
                reps += 1
                estado_movimiento = "inicio"

        # Métricas de calidad y feedback inteligente
        total_frames = len(frames) if frames else 1
        score_postura = max(0, 100 - int((errores_postura / total_frames) * 100))
        
        pierna_str = "Izquierda" if lado == "left" else "Derecha"
        feedback = f"Excelente aislamiento. Ejecución limpia con la pierna {pierna_str}."
        if score_postura < 75:
            feedback = "Estás balanceando demasiado el torso hacia adelante para balancear el peso. Clava el abdomen y reduce la carga."

        return {
            "ejercicio": f"Patada en Polea (Pierna {pierna_str})",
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
            return {
                "ejercicio": "Sentadilla / Otro",
                "repeticiones_detectadas": 0,
                "score_tecnico": "100%",
                "feedback_premium": "Patrón de movimiento identificado como vertical. Listo para procesar profundidad."
            }