export interface Keypoint {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface FramePoseData {
  left_shoulder: Keypoint;
  right_shoulder: Keypoint;
  left_hip: Keypoint;
  right_hip: Keypoint;
  left_knee: Keypoint;
  right_knee: Keypoint;
  left_ankle: Keypoint;
  right_ankle: Keypoint;
  left_heel: Keypoint;
  right_heel: Keypoint;
}

export interface VideoAnalysisRequest {
  exercise_id?: number;
  frames: FramePoseData[];
}

export interface AnalysisMetrics {
  angulo_max_extension: number;
  estabilidad_columna: 'Estable' | 'Inestable';
}

export interface AnalysisResponse {
  ejercicio: string;
  repeticiones_detectadas: number;
  score_tecnico: string;
  feedback_premium: string;
  metricas: AnalysisMetrics;
}