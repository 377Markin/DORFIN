// ═══════════════════════════════════════════════════════════════
// CampoMedidaUnificado.tsx
// Componente único de campo de medida antropométrica.
// Usado tanto en CuerpoDorfinPage (tab Medidas) como en
// SheetMedidas (registro semanal de MesocicloPage).
//
// Props:
//   campo        — configuración del campo (de medidas.config.ts)
//   form / setForm — estado del formulario
//   advertencias  — array de advertencias de validarMedidas()
//   onAyuda      — callback cuando se pulsa ⓘ (recibe campo.key)
//   variant      — 'perfil' (CuerpoDorfinPage) | 'semanal' (SheetMedidas)
// ═══════════════════════════════════════════════════════════════

import { Info, Check, AlertCircle, AlertTriangle } from 'lucide-react'
import type { CampoConfig } from './medidas.config'

interface Advertencia {
  campo: string
  nivel: string
  mensaje: string
}

interface Props {
  campo:        CampoConfig
  form:         Record<string, string>
  setForm:      (f: Record<string, string>) => void
  advertencias?: Advertencia[]
  onAyuda?:     (key: string) => void
  variant?:     'perfil' | 'semanal'
}

export default function CampoMedidaUnificado({
  campo, form, setForm, advertencias = [], onAyuda, variant = 'perfil',
}: Props) {
  const val     = form[campo.key] ?? ''
  const adv     = advertencias.filter(a => a.campo === campo.key)
  const esError = adv.some(a => a.nivel === 'error_digitacion')
  const esAviso = !esError && adv.length > 0
  const lleno   = val.length > 0

  const borderClass = esError
    ? 'border-red-500/60 bg-red-500/5'
    : esAviso
    ? 'border-amber-500/50 bg-amber-500/5'
    : lleno
    ? 'border-dorfin-green/30 bg-dorfin-green/5'
    : 'border-dorfin-border bg-dorfin-surface/30'

  // El label visible depende de la variante:
  // 'perfil' usa label completo, 'semanal' usa labelCorto si existe
  const labelVisible = variant === 'semanal' && campo.labelCorto
    ? campo.labelCorto
    : campo.label

  return (
    <div className="space-y-1">
      <div className={`flex items-center gap-2 px-2.5 py-2.5 rounded-xl border transition-all ${borderClass}`}>

        {/* Variante semanal: checkmark de completado */}
        {variant === 'semanal' && (
          <div className={`w-4 h-4 rounded-md border flex items-center justify-center flex-shrink-0 ${
            lleno ? 'bg-dorfin-green border-dorfin-green' : 'border-dorfin-border'
          }`}>
            {lleno && <Check size={9} className="text-dorfin-bg" />}
          </div>
        )}

        {/* Botón ⓘ — visible si hay ayuda definida */}
        {campo.ayuda && onAyuda ? (
          <button
            type="button"
            onClick={() => onAyuda(campo.key)}
            className="flex-none w-6 h-6 rounded-full border border-dorfin-border/50 flex items-center justify-center text-dorfin-faint hover:text-dorfin-green hover:border-dorfin-green/40 transition-colors"
            title={`Ayuda: ${labelVisible}`}
          >
            <Info size={11} />
          </button>
        ) : (
          <div className="flex-none w-6" />
        )}

        {/* Label + hint */}
        <div className="flex-1 min-w-0">
          <p className="text-dorfin-text text-sm font-medium leading-tight truncate">{labelVisible}</p>
          {campo.hint && !lleno && variant === 'semanal' && (
            <p className="text-dorfin-faint text-[10px] leading-tight mt-0.5 truncate">{campo.hint}</p>
          )}
        </div>

        {/* Input numérico: 16 px (text-base); con menos, iOS amplía la página al enfocarlo
            (docs/arquitectura/zoom-campos-ios.md). */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <input
            type="number"
            inputMode="decimal"
            placeholder="—"
            value={val}
            onChange={e => setForm({ ...form, [campo.key]: e.target.value })}
            className={`text-center text-base py-1.5 px-2 rounded-xl outline-none transition-colors bg-dorfin-surface border ${
              esError
                ? 'border-red-500 text-red-400'
                : lleno
                ? 'border-dorfin-green/40 text-dorfin-text focus:border-dorfin-green'
                : 'border-dorfin-border text-dorfin-text focus:border-dorfin-green'
            }`}
            style={{ width: 64 }}
          />
          <span className="text-dorfin-faint text-xs w-5 text-left">{campo.unit}</span>
        </div>
      </div>

      {/* Advertencias bajo el campo */}
      {adv.map((a, i) => (
        <div key={i} className={`flex items-start gap-1.5 px-3 py-1.5 rounded-lg ${
          a.nivel === 'error_digitacion'
            ? 'bg-red-500/10 border border-red-500/30'
            : 'bg-amber-500/10 border border-amber-500/20'
        }`}>
          {a.nivel === 'error_digitacion'
            ? <AlertCircle size={11} className="text-red-400 mt-0.5 flex-shrink-0" />
            : <AlertTriangle size={11} className="text-amber-400 mt-0.5 flex-shrink-0" />
          }
          <p className={`text-[10px] leading-relaxed ${
            a.nivel === 'error_digitacion' ? 'text-red-300' : 'text-amber-300'
          }`}>{a.mensaje}</p>
        </div>
      ))}
    </div>
  )
}