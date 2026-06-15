import { useState, useRef } from 'react';
import { aiAPI } from '../api/ai';
import { FramePoseData, AnalysisResponse } from '../../types/ai';

export const useMotionAnalyzer = (exerciseId?: number) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  
  // Usamos una referencia para acumular los frames rápidamente sin provocar re-renders innecesarios en cada frame de la cámara
  const framesBuffer = useRef<FramePoseData[]>([]);
  const startTime = useRef<number>(0);

  const startTracking = () => {
    framesBuffer.current = [];
    startTime.current = performance.now();
    setIsRecording(true);
    setResult(null);
  };

  /**
   * Captura los landmarks crudos que entrega MediaPipe Pose en cada frame
   * y los mapea exactamente a la estructura que espera tu backend en FastAPI
   */
  const processVideoFrame = (landmarks: any) => {
    if (!isRecording || !landmarks) return;

    const timestamp = (performance.now() - startTime.current) / 1000;

    // Mapeador seguro de los índices oficiales de MediaPipe Pose
    const mapLandmark = (index: number) => ({
        x: landmarks[index]?.x || 0,
        y: landmarks[index]?.y || 0,
        z: landmarks[index]?.z || 0,
        visibility: landmarks[index]?.visibility || 0,
    });

    const frameData: FramePoseData = {
        timestamp,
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