// ═══════════════════════════════════════════════════════════════
// ModalAyudaMedida.tsx
// Bottom sheet de ayuda contextual científica para cada medida.
// Reutilizado por CuerpoDorfinPage y SheetMedidas.
// ═══════════════════════════════════════════════════════════════

import { motion, AnimatePresence } from 'framer-motion'
import { X, Info } from 'lucide-react'
import { AYUDAS } from './medidas.config'

interface Props {
  campoKey: string | null
  onClose:  () => void
  // Label del campo para el título (puede ser distinto al titulo de AYUDAS)
  labelOverride?: string
}

export default function ModalAyudaMedida({ campoKey, onClose, labelOverride }: Props) {
  const ayuda = campoKey ? AYUDAS[campoKey] : null

  return (
    <AnimatePresence>
      {campoKey && ayuda && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/75 z-[80]"
            onClick={onClose}
          />

          {/* Sheet */}
          <motion.div
            initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="fixed bottom-0 left-0 right-0 z-[90] bg-dorfin-card rounded-t-3xl max-w-lg mx-auto"
            style={{ maxHeight: '88dvh', overflowY: 'auto' }}
          >
            <div className="p-5 pb-10">
              {/* Handle */}
              <div className="w-10 h-1 bg-dorfin-border rounded-full mx-auto mb-4" />

              {/* Header */}
              <div className="flex items-start justify-between mb-4">
                <div className="flex-1 min-w-0 mr-3">
                  <div className="flex items-center gap-2 mb-0.5">
                    <Info size={14} className="text-dorfin-green flex-none" />
                    <h2 className="text-dorfin-text font-display text-lg leading-tight">
                      {labelOverride ?? ayuda.titulo}
                    </h2>
                  </div>
                  <p className="text-dorfin-faint text-[10px]">Protocolo ISAK / ACSM / NSCA</p>
                </div>
                <button
                  onClick={onClose}
                  className="w-8 h-8 rounded-xl bg-dorfin-surface border border-dorfin-border flex items-center justify-center flex-none"
                >
                  <X size={16} className="text-dorfin-muted" />
                </button>
              </div>

              {/* Qué es */}
              <div className="card p-3 mb-3 border-dorfin-purple/20 bg-dorfin-purple/5">
                <p className="text-dorfin-muted text-[10px] uppercase tracking-widest mb-1.5">Qué es</p>
                <p className="text-dorfin-faint text-xs leading-relaxed">{ayuda.queEs}</p>
              </div>

              {/* Dónde exactamente */}
              <div className="card p-3 mb-3">
                <p className="text-dorfin-muted text-[10px] uppercase tracking-widest mb-1.5">Dónde medir exactamente</p>
                <p className="text-dorfin-text text-xs leading-relaxed">{ayuda.dondeExacto}</p>
              </div>

              {/* Cómo medir */}
              <div className="card p-3 mb-3 border-dorfin-green/20 bg-dorfin-green/5">
                <p className="text-dorfin-muted text-[10px] uppercase tracking-widest mb-1.5">Cómo medir</p>
                <p className="text-dorfin-text text-xs leading-relaxed">{ayuda.comoMedir}</p>
              </div>

              {/* Respiración */}
              <div className="card p-3 mb-3">
                <p className="text-dorfin-muted text-[10px] uppercase tracking-widest mb-1.5">Respiración</p>
                <p className="text-dorfin-faint text-xs leading-relaxed">{ayuda.respiracion}</p>
              </div>

              {/* Errores frecuentes */}
              <div className="card p-3 mb-3 border-orange-400/20 bg-orange-400/5">
                <p className="text-dorfin-muted text-[10px] uppercase tracking-widest mb-2">Errores frecuentes</p>
                <ul className="space-y-1.5">
                  {ayuda.erroresFrecuentes.map((err, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-orange-400 text-[10px] mt-0.5 flex-none">✕</span>
                      <span className="text-dorfin-faint text-xs leading-relaxed">{err}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Para usuarios con alta masa muscular (opcional) */}
              {ayuda.paraMusculosos && (
                <div className="card p-3 mb-3 border-dorfin-green/20 bg-dorfin-green/5">
                  <p className="text-dorfin-muted text-[10px] uppercase tracking-widest mb-1.5">
                    Si tienes alta masa muscular
                  </p>
                  <p className="text-dorfin-faint text-xs leading-relaxed">{ayuda.paraMusculosos}</p>
                </div>
              )}

              <button onClick={onClose} className="btn-primary w-full mt-2">
                Entendido
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}