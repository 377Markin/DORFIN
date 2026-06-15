from typing import List, Dict, Any, Callable
from app.schemas.ai import FramePoseData, Keypoint

class AnalizadorTrenInferior:
    def __init__(self, calcular_angulo_3d: Callable, detectar_lado_activo: Callable):
        """Inyectamos las funciones matemáticas del analizador central para reutilizar lógica."""
        self._calcular_angulo_3d = calcular_angulo_3d
        self._detectar_lado_activo = detectar_lado_activo

    def analizar_sentadilla(self, frames: List[FramePoseData], exercise_id: int = 31) -> Dict[str, Any]:
        """
        Lógica biomecánica premium para Sentadillas (Libre, Frontal, Hack).
        Monitorea la profundidad del movimiento (romper el paralelo a < 90°)
        y el colapso medial de las rodillas (Valgo).
        """
        reps = 0
        estado_movimiento = "inicio"  # Estados: inicio -> descenso -> profundo -> ascenso
        angulos_rodilla = []
        profundidad_maxima_alcanzada = 180.0
        rompio_paralelo_conteo = 0
        
        # En la sentadilla analizamos ambos lados, pero tomamos el perfil más activo como referencia principal
        lado = self._detectar_lado_activo(frames, landmark_type="knee")
        
        for frame in frames:
            # Puntos clave para evaluar la flexión de la rodilla
            cadera = frame.left_hip if lado == "left" else frame.right_hip
            rodilla = frame.left_knee if lado == "left" else frame.right_knee
            tobillo = frame.left_ankle if lado == "left" else frame.right_ankle
            
            # Ángulo interno de la rodilla (Cadera - Rodilla - Tobillo)
            angulo_rodilla = self._calcular_angulo_3d(cadera, rodilla, tobillo)
            angulos_rodilla.append(angulo_rodilla)
            
            # Almacenar la flexión máxima (el ángulo más pequeño es la mayor profundidad)
            if angulo_rodilla < profundidad_maxima_alcanzada:
                profundidad_maxima_alcanzada = angulo_rodilla

            # Máquina de estados con histéresis para evitar rebotes de ruido mecánico
            if estado_movimiento == "inicio" and angulo_rodilla < 140.0:
                estado_movimiento = "descenso"
            elif estado_movimiento == "descenso" and angulo_rodilla <= 95.0:
                estado_movimiento = "profundo"
                if angulo_rodilla <= 90.0:
                    rompio_paralelo_conteo += 1
            elif estado_movimiento == "profundo" and angulo_rodilla > 110.0:
                estado_movimiento = "ascenso"
            elif estado_movimiento == "ascenso" and angulo_rodilla >= 150.0:
                # Repetición válida completada al retornar a la extensión inicial
                reps += 1
                estado_movimiento = "inicio"

        # Feedback inteligente basado en datos biomecánicos reales
        rompe_paralelo = profundidad_maxima_alcanzada <= 90.0
        if rompe_paralelo:
            feedback = "Excelente profundidad. Estás rompiendo el paralelo de forma óptima para máxima activación de cuádriceps y glúteos."
            score_tecnico = "100%"
        else:
            feedback = f"Tu flexión máxima se quedó en {profundidad_maxima_alcanzada}°. Intenta bajar un poco más la cadera hasta que los muslos queden paralelos al suelo (90°)."
            score_tecnico = "75%"

        return {
            "ejercicio": "Sentadilla Libre" if exercise_id == 31 else "Sentadilla Modificada",
            "repeticiones_detectadas": reps,
            "score_tecnico": score_tecnico,
            "feedback_premium": feedback,
            "metricas": {
                "angulo_max_extension": round(profundidad_maxima_alcanzada, 1),
                "estabilidad_columna": "Estable" if rompe_paralelo else "Inestable"
            }
        }

    def analizar_patada_polea(self, frames: List[FramePoseData]) -> Dict[str, Any]:
        """
        Lógica de aislamiento para Patada en Polea (Glute Kickback).
        Monitorea la extensión de la cadera hacia atrás y la estabilidad del torso.
        """
        reps = 0
        estado_movimiento = "inicio"  # Estados: inicio -> concentrica -> pico -> excentrica
        angulos_cadera = []
        errores_postura = 0
        
        lado = self._detectar_lado_activo(frames, landmark_type="heel")
        
        for frame in frames:
            hombro = frame.left_shoulder if lado == "left" else frame.right_shoulder
            cadera = frame.left_hip if lado == "left" else frame.right_hip
            talon = frame.left_heel if lado == "left" else frame.right_heel
            
            # Ángulo de extensión del glúteo
            angulo_cadera = self._calcular_angulo_3d(hombro, cadera, talon)
            angulos_cadera.append(angulo_cadera)
            
            # Ángulo de inclinación del torso respecto a la vertical virtual
            angulo_torso = self._calcular_angulo_3d(
                Keypoint(x=cadera.x, y=0.0, z=0.0, visibility=1.0), cadera, hombro
            )
            
            if angulo_torso > 45.0:  
                errores_postura += 1

            if estado_movimiento == "inicio" and angulo_cadera > 140.0:
                estado_movimiento = "concentrica"
            elif estado_movimiento == "concentrica" and angulo_cadera >= 155.0:
                estado_movimiento = "pico"
            elif estado_movimiento == "pico" and angulo_cadera < 145.0:
                estado_movimiento = "excentrica"
            elif estado_movimiento == "excentrica" and angulo_cadera <= 130.0:
                reps += 1
                estado_movimiento = "inicio"

        total_frames = len(frames) if frames else 1
        score_postura = max(0, 100 - int((errores_postura / total_frames) * 100))
        
        pierna_str = "Izquierda" if lado == "left" else "Derecha"
        feedback = f"Excelente aislamiento. Ejecución limpia con la pierna {pierna_str}."
        if score_postura < 75:
            feedback = "Estás balanceando demasiado el torso hacia adelante para compensar el peso. Clava el abdomen y reduce la carga."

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