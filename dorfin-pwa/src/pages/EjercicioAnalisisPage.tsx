import React, { useState } from 'react';
import { useMotionAnalyzer } from '@/lib/hooks/useMotionAnalyzer';
import { motion } from 'framer-motion';

export const EjercicioAnalisisPage: React.FC = () => {
  // Inicializamos nuestro analizador biomecánico
  const {
    isRecording,
    isLoading,
    result,
    startTracking,
    stopTrackingAndAnalyze,
    frameCount
  } = useMotionAnalyzer();

  // Estado local exclusivo para controlar el origen o flujo de la cámara/video en la UI
  const [sourceSelected, setSourceSelected] = useState<string | null>(null);

  return (
    <div className="p-4 text-white flex flex-col gap-4 min-h-screen bg-[#0F0B1E]">
      {/* Encabezado Premium */}
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold font-sans tracking-wide text-[#F0EEF8]">
          Escáner <span className="text-[#39FF14]">Biomecánico</span>
        </h1>
        <p className="text-xs text-[#A29CB8]">Análisis de postura por Inteligencia Artificial</p>
      </div>

      {/* Ventana de Previsualización / Estado del Escáner */}
      <div className="w-full aspect-video bg-[#1A1530] rounded-2xl border border-[#3A3060] flex flex-col items-center justify-center relative overflow-hidden">
        {isRecording ? (
          <div className="flex flex-col items-center gap-2">
            <div className="w-4 h-4 rounded-full bg-[#FF4444] animate-ping" />
            <span className="text-sm font-semibold tracking-wider text-[#F0EEF8]">GRABANDO MOVIMIENTO</span>
            <span className="text-xs text-[#39FF14] bg-[#0F0B1E] px-2 py-0.5 rounded-full border border-[#3A3060]">
              {frameCount} frames capturados
            </span>
          </div>
        ) : isLoading ? (
          <div className="flex flex-col items-center gap-3">
            <div className="w-8 h-8 border-4 border-[#39FF14] border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-[#A29CB8]">Procesando cinemática en tiempo real...</span>
          </div>
        ) : result ? (
          /* Pantalla de Resultados Premium */
          <div className="p-4 w-full h-full flex flex-col justify-between bg-[#140F28]">
            <div>
              <div className="flex justify-between items-center border-b border-[#3A3060] pb-2 mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#39FF14]">{result.ejercicio}</span>
                <span className="text-sm font-bold text-[#F0EEF8]">Score: {result.score_tecnico}</span>
              </div>
              <p className="text-xs text-[#F0EEF8] leading-relaxed bg-[#1A1530] p-3 rounded-xl border border-[#3A3060]">
                {result.feedback_premium}
              </p>
            </div>
            
            <div className="grid grid-cols-2 gap-2 text-center text-xs">
              <div className="bg-[#1A1530] p-2 rounded-lg border border-[#3A3060]">
                <div className="text-[#A29CB8]">Reps</div>
                <div className="text-lg font-bold text-[#39FF14]">{result.repeticiones_detectadas}</div>
              </div>
              <div className="bg-[#1A1530] p-2 rounded-lg border border-[#3A3060]">
                <div className="text-[#A29CB8]">Columna</div>
                <div className="text-lg font-bold text-[#F0EEF8]">{result.metricas.estabilidad_columna}</div>
              </div>
            </div>
          </div>
        ) : (
          <span className="text-xs text-[#A29CB8]">Cámara inactiva. Selecciona una fuente de video.</span>
        )}
      </div>

      {/* Panel Dinámico de Controles y Acciones */}
      <div className="mt-auto flex flex-col gap-3">
        {!isRecording && !result && !isLoading && (
          <button
            onClick={() => {
              setSourceSelected('camera');
              startTracking();
            }}
            className="w-full bg-[#39FF14] text-[#0F0B1E] font-bold py-3.5 rounded-xl transition-all shadow-[0_0_15px_rgba(57,255,20,0.3)] hover:opacity-90 text-sm"
          >
            Iniciar Captura de Video
          </button>
        )}

        {isRecording && (
          <button
            onClick={() => stopTrackingAndAnalyze()}
            className="w-full bg-[#FF4444] text-white font-bold py-3.5 rounded-xl transition-all text-sm uppercase tracking-wider shadow-[0_0_15px_rgba(255,68,68,0.3)] hover:opacity-90"
          >
            Detener y Analizar Repeticiones
          </button>
        )}

        {result && (
          <div className="flex gap-3">
            <button
              onClick={() => {
                setSourceSelected(null);
                startTracking(); // Reinicia el flujo usando el método nativo del hook
              }}
              className="flex-1 bg-[#24242E] text-[#ffffff] border border-[#30303F] font-bold py-3 px-4 rounded-xl transition-all text-xs hover:bg-[#2D2D3A]"
            >
              Volver a Intentar
            </button>
            <button
              onClick={() => alert('¡Guardado en tu historial de entrenamiento!')}
              className="flex-1 bg-[#7f5af0] text-[#ffffff] font-bold py-3 px-4 rounded-xl transition-all text-xs hover:bg-[#6b46c1] shadow-[0_0_10px_rgba(127,90,240,0.2)]"
            >
              Guardar Serie
            </button>
          </div>
        )}
      </div>
    </div>
  );
};