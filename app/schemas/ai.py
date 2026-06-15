from pydantic import BaseModel
from typing import List, Optional

class Keypoint(BaseModel):
    x: float
    y: float
    z: float
    visibility: float  # Confianza de MediaPipe (0.0 a 1.0)

class FramePoseData(BaseModel):
    timestamp: float  # Tiempo en segundos desde el inicio del video
    # Puntos clave necesarios para miembro inferior y tronco
    left_hip: Keypoint
    right_hip: Keypoint
    left_knee: Keypoint
    right_knee: Keypoint
    left_ankle: Keypoint
    right_ankle: Keypoint
    left_heel: Keypoint
    right_heel: Keypoint
    left_shoulder: Keypoint
    right_shoulder: Keypoint

class VideoAnalysisRequest(BaseModel):
    exercise_id: Optional[int] = None  # Por si el usuario seleccionó previamente el ejercicio
    frames: List[FramePoseData]