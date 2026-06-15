export interface Keypoint {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface FramePoseData {
  timestamp: number;
  left_hip: Keypoint;
  right_hip: Keypoint;
  left_knee: Keypoint;
  right_knee: Keypoint;
  left_ankle: Keypoint;
  right_ankle: Keypoint;
  left_heel: Keypoint;
  right_heel: Keypoint;
  left_shoulder: Keypoint;
  right_shoulder: Keypoint;
}

export interface VideoAnalysisRequest {
  exercise_id?: number;
  frames: FramePoseData[];
}

export interface AnalysisResponse {
  ejercicio: string;
  repeticiones_detectadas: number; // Corregido también un typo aquí ('repeticiones')
  score_tecnico: string;
  feedback_premium: string;
  metricas: {
    angulo_max_extension?: number;
    angulo_min_profundidad?: number;
    estabilidad_columna: string;
  };
}