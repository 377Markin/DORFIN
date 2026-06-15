import React, { useState } from 'react';
import { useMotionAnalyzer } from '../lib/hooks/useMotionAnalyzer';
import { Play, Square, Camera, Upload, ShieldCheck, Activity, Award } from 'lucide-react';

export const EjercicioAnalisisPage: React.FC = () => {
  // Asumimos un ID genérico o puedes acoplarlo al ID del ejercicio actual de tu rutina
  const { isRecording, isLoading, result, startTracking, processVideoFrame, stopTrackingAndAnalyze } = useMotionAnalyzer(1);
  const [sourceSelected, setSourceSelected] = useState<'camera' | 'upload' | null>(null);

  const handleToggleRecording = async () => {
    if (!isRecording) {
      startTracking();
      // NOTA SIMULADA: Aquí es donde MediaPipe empezaría a enviar datos frame por frame
      // llamando a `processVideoFrame(landmarks)` dentro del bucle de animación de la cámara.
    } else {
      await stopTrackingAndAnalyze();
    }
  };

  return (
    <div className="min-h-screen bg-[#0f0e17] text-[#fffffe] p-6 pb-24 font-sans selection:bg-[#7f5af0]">
      {/* Encabezado Premium */}
      <div className="mb-8">
        <div className="flex items-center gap-2 text-[#2cb67d] text-xs font-bold tracking-wider uppercase mb-1">
          <Activity size={14} className="animate-pulse" />
          DORFIN AI • Biomecánica en tiempo real
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-[#fffffe]">
          Análisis de Ejecución
        </h1>
        <p className="text-[#94a1b2] text-sm mt-1">
          Perfecciona tu técnica, optimiza el RIR y entrena de manera inteligente.
        </p>
      </div>

      {/* Flujo Principal de la UI */}
      {!sourceSelected && !isLoading && !result && (
        <div className="grid grid-cols-1 gap-4 mt-8">
          <button
            onClick={() => setSourceSelected('camera')}
            className="flex flex-col items-center justify-center p-8 bg-[#16161a] border border-[#24242e] rounded-2xl transition-all duration-300 hover:border-[#7f5af0] active:scale-[0.98] group"
          >
            <div className="p-4 bg-[#24242e] rounded-full text-[#7f5af0] group-hover:bg-[#7f5af0] group-hover:text-[#fffffe] transition-all duration-300 mb-4">
              <Camera size={28} />
            </div>
            <span className="text-lg font-bold">Activar Cámara en Vivo</span>
            <span className="text-[#94a1b2] text-xs text-center mt-1 max-w-[200px]">
              Graba tu serie directamente desde el rack o la polea.
            </span>
          </button>

          <button
            onClick={() => setSourceSelected('upload')}
            className="flex flex-col items-center justify-center p-8 bg-[#16161a] border border-[#24242e] rounded-2xl transition-all duration-300 hover:border-[#2cb67d] active:scale-[0.98] group"
          >
            <div className="p-4 bg-[#24242e] rounded-full text-[#2cb67d] group-hover:bg-[#2cb67d] group-hover:text-[#fffffe] transition-all duration-300 mb-4">
              <Upload size={28} />
            </div>
            <span className="text-lg font-bold">Subir Video de la Galería</span>
            <span className="text-[#94a1b2] text-xs text-center mt-1 max-w-[200px]">
              Analiza una serie pesada que hayas grabado previamente.
            </span>
          </button>
        </div>
      )}

      {/* Zona de Grabación / Cámara Activa */}
      {sourceSelected && !isLoading && !result && (
        <div className="flex flex-col items-center mt-4">
          <div className="relative w-full aspect-[9/16] max-w-sm bg-[#16161a] border-2 border-[#24242e] rounded-3xl overflow-hidden shadow-2xl flex items-center justify-center">
            {/* Aquí se renderizaría el elemento <video> de la cámara real */}
            <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#0f0e17]/80 pointer-events-none" />
            
            <div className="text-center p-6 z-10">
              <Camera size={40} className="mx-auto text-[#94a1b2] mb-3 opacity-40" />
              <p className="text-[#fffffe] font-medium text-sm">El visor de la cámara se cargará aquí</p>
              <p className="text-[#94a1b2] text-xs mt-1">Asegúrate de que todo tu cuerpo sea visible de perfil</p>
            </div>

            {/* Indicador de grabación en vivo */}
            {isRecording && (
              <div className="absolute top-4 left-4 bg-[#0f0e17]/80 backdrop-blur-md border border-[#24242e] px-3 py-1.5 rounded-full flex items-center gap-2 text-xs font-semibold">
                <span className="w-2.5 h-2.5 bg-[#2cb67d] rounded-full animate-ping" />
                <span className="text-[#fffffe]">TRACKING ACTIVO</span>
              </div>
            )}
          </div>

          {/* Botonera de Control Inferior */}
          <div className="mt-6 flex items-center gap-4">
            <button
              onClick={handleToggleRecording}
              className={`flex items-center gap-2 px-6 py-3 rounded-full font-bold shadow-lg transition-all duration-200 active:scale-95 ${
                isRecording 
                  ? 'bg-[#ef4444] text-[#fffffe] hover:bg-[#dc2626]' 
                  : 'bg-[#2cb67d] text-[#0f0e17] hover:bg-[#229464]'
              }`}
            >
              {isRecording ? (
                <>
                  <Square size={18} fill="currentColor" /> Finalizar y Analizar
                </>
              ) : (
                <>
                  <Play size={18} fill="currentColor" /> Iniciar Captura
                </>
              )}
            </button>
            
            {!isRecording && (
              <button 
                onClick={() => setSourceSelected(null)}
                className="text-[#94a1b2] hover:text-[#fffffe] text-sm font-semibold px-4 py-2 transition-colors"
              >
                Volver
              </button>
            )}
          </div>
        </div>
      )}

      {/* Estado de carga / Procesamiento Científico */}
      {isLoading && (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="relative w-16 h-16 border-4 border-[#7f5af0]/20 border-t-[#7f5af0] rounded-full animate-spin mb-6" />
          <h3 className="text-xl font-bold text-[#fffffe]">Procesando Biomecánica</h3>
          <p className="text-[#94a1b2] text-sm max-w-xs mt-2">
            Nuestro motor matemático está analizando los vectores de fuerza y rangos de movimiento...
          </p>
        </div>
      )}

      {/* Pantalla de Resultados de Alta Gama (Premium Analytics) */}
      {result && !isLoading && (
        <div className="space-y-6 mt-4 max-w-md mx-auto">
          {/* Tarjeta Principal de Resumen */}
          <div className="bg-[#16161a] border border-[#24242e] rounded-2xl p-6 relative overflow-hidden shadow-xl">
            <div className="absolute top-0 right-0 w-32 h-32 bg-[#7f5af0]/5 rounded-full blur-2xl -mr-8 -mt-8" />
            
            <div className="flex items-center justify-between mb-4">
              <span className="bg-[#7f5af0]/10 text-[#7f5af0] border border-[#7f5af0]/20 text-xs px-3 py-1 rounded-full font-bold">
                {result.ejercicio}
              </span>
              <div className="flex items-center gap-1 text-[#2cb67d] text-sm font-bold">
                <ShieldCheck size={16} /> Verified by DORFIN
              </div>
            </div>

            {/* Métricas Principales en Grid */}
            <div className="grid grid-cols-2 gap-4 my-6">
              <div className="bg-[#24242e]/40 p-4 rounded-xl border border-[#24242e]">
                <span className="text-[#94a1b2] text-xs font-medium block mb-1">REPETICIONES</span>
                <span className="text-4xl font-black text-[#fffffe] tracking-tight">
                  {result.repeticiones_detectadas}
                </span>
              </div>
              <div className="bg-[#24242e]/40 p-4 rounded-xl border border-[#24242e]">
                <span className="text-[#94a1b2] text-xs font-medium block mb-1">SCORE TÉCNICO</span>
                <span className="text-4xl font-black text-[#2cb67d] tracking-tight">
                  {result.score_tecnico}
                </span>
              </div>
            </div>

            {/* Caja de Feedback Inteligente */}
            <div className="bg-[#24242e]/70 border-l-4 border-[#7f5af0] p-4 rounded-r-xl rounded-l-sm">
              <div className="flex items-center gap-2 text-xs font-bold text-[#7f5af0] uppercase tracking-wider mb-1">
                <Award size={14} /> Coach Virtual
              </div>
              <p className="text-sm text-[#fffffe] leading-relaxed">
                {result.feedback_premium}
              </p>
            </div>
          </div>

          {/* Tarjeta de Métricas Secundarias */}
          <div className="bg-[#16161a] border border-[#24242e] rounded-2xl p-5 space-y-3 shadow-lg">
            <h4 className="text-sm font-bold text-[#fffffe] uppercase tracking-wider border-b border-[#24242e] pb-2">
              Estabilidad y Ángulos
            </h4>
            <div className="flex justify-between items-center py-1">
              <span className="text-sm text-[#94a1b2]">Control de Columna:</span>
              <span className={`text-sm font-bold ${result.metricas.estabilidad_columna === 'Estable' ? 'text-[#2cb67d]' : 'text-[#ef4444]'}`}>
                {result.metricas.estabilidad_columna}
              </span>
            </div>
            {result.metricas.angulo_max_extension && (
              <div className="flex justify-between items-center py-1">
                <span className="text-sm text-[#94a1b2]">Extensión máx. de Cadera:</span>
                <span className="text-sm font-mono font-bold text-[#fffffe]">
                  {result.metricas.angulo_max_extension}°
                </span>
              </div>
            )}
          </div>

          {/* Botones de acción final */}
          <div className="flex gap-3">
            <button
              onClick={() => { setSourceSelected(null); }}
              className="flex-1 bg-[#24242e] text-[#fffffe] border border-[#30303f] font-bold py-3 px-4 rounded-xl transition-colors hover:bg-[#2d2d38] active:scale-95 text-center text-sm"
            >
              Volver a Intentar
            </button>
            <button
              onClick={() => alert('¡Guardado en tu historial de entrenamiento!')}
              className="flex-1 bg-[#7f5af0] text-[#fffffe] font-bold py-3 px-4 rounded-xl transition-all hover:bg-[#6c4cd0] shadow-md shadow-[#7f5af0]/20 active:scale-95 text-center text-sm"
            >
              Guardar Serie
            </button>
          </div>
        </div>
      )}
    </div>
    );
};