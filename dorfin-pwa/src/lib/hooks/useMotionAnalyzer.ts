import { useState, useRef } from 'react';
import { aiAPI } from '@/lib/api/ai'; // CORREGIDO: Usando alias global @
import { FramePoseData, AnalysisResponse } from '@/types/ai'; // CORREGIDO: Usando alias global @

export const useMotionAnalyzer = (exerciseId?: number) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  
  // Referencia para acumular los frames rápidamente sin provocar re-renders innecesarios
  const framesBuffer = useRef<FramePoseData[]>([]);

  const startTracking = () => {
    framesBuffer.current = [];
    setIsRecording(true);
    setResult(null);
  };

  /**
   * Captura los landmarks crudos que entrega MediaPipe Pose en cada frame
   * y los mapea exactamente a la estructura que espera tu backend en FastAPI
   */
  const processVideoFrame = (landmarks: any) => {
    if (!isRecording || !landmarks) return;

    // Mapeador seguro de los índices oficiales de MediaPipe Pose
    const mapLandmark = (index: number) => ({
      x: landmarks[index]?.x || 0,
      y: landmarks[index]?.y || 0,
      z: landmarks[index]?.z || 0,
      visibility: landmarks[index]?.visibility || 0,
    });

    // CORREGIDO: Eliminamos el campo 'timestamp' para cumplir estrictamente con FramePoseData
    const frameData: FramePoseData = {
      left_shoulder: mapLandmark(11),
      right_shoulder: mapLandmark(12),
      left_hip: mapLandmark(23),
      right_hip: mapLandmark(24),
      left_knee: mapLandmark(25),
      right_knee: mapLandmark(26),
      left_ankle: mapLandmark(27),
      right_ankle: mapLandmark(28),
      left_heel: mapLandmark(29),
      right_heel: mapLandmark(30),
    };

    framesBuffer.current.push(frameData);
  };

  const stopTrackingAndAnalyze = async (): Promise<AnalysisResponse | null> => {
    if (!isRecording) return null;
    setIsRecording(false);
    setIsLoading(true);

    try {
      const payload = {
        exercise_id: exerciseId,
        frames: framesBuffer.current,
      };

      // Llamada síncrona al motor biomecánico en FastAPI
      const analysisResult = await aiAPI.analyzeMotion(payload);
      setResult(analysisResult);
      return analysisResult;
    } catch (error) {
      console.error('Error al analizar la biomecánica en DORFIN:', error);
      return null;
    } finally {
      setIsLoading(false);
    }
  };

  return {
    isRecording,
    isLoading,
    result,
    startTracking,
    processVideoFrame,
    stopTrackingAndAnalyze,
    frameCount: framesBuffer.current.length,
  };
};