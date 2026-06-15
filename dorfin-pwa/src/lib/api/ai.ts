import client from './client'; // Tu cliente Axios o fetch configurado
import { VideoAnalysisRequest, AnalysisResponse } from '@/types/ai'; // CORREGIDO: Usando el alias de ruta global @

export const aiAPI = {
  /**
   * Envía las coordenadas secuenciales de los landmarks al backend de DORFIN
   */
  analyzeMotion: async (data: VideoAnalysisRequest): Promise<AnalysisResponse> => {
    const response = await client.post<AnalysisResponse>('/ai/analyze', data);
    return response.data;
  },
};