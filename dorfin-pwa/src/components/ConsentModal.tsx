// ═══════════════════════════════════════════════════════════════
// ConsentModal.tsx — Modal de consentimiento legal obligatorio
//
// Aparece una sola vez al primer uso después de iniciar sesión.
// No puede cerrarse sin marcar ambos checkboxes.
// El estado se persiste en consentStore (localStorage).
// ═══════════════════════════════════════════════════════════════
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Shield, AlertTriangle, Check } from 'lucide-react'
import { useConsentStore } from '@/lib/stores/consentStore'

export default function ConsentModal() {
  const { accept } = useConsentStore()
  const [checkTerms,   setCheckTerms]   = useState(false)
  const [checkPrivacy, setCheckPrivacy] = useState(false)

  const puedeAceptar = checkTerms && checkPrivacy

  return (
    <>
      {/* Backdrop no cancelable */}
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100]" />

      {/* Modal */}
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', damping: 24, stiffness: 280 }}
        className="fixed inset-0 z-[110] flex items-end justify-center sm:items-center px-4 pb-6 sm:pb-0"
        role="dialog"
        aria-modal="true"
        aria-labelledby="consent-title"
      >
        <div className="w-full max-w-sm bg-dorfin-card rounded-3xl p-6 border border-dorfin-border shadow-2xl">

          {/* Logo / ícono */}
          <div className="flex justify-center mb-4">
            <div className="w-14 h-14 rounded-2xl bg-dorfin-green/10 border border-dorfin-green/30 flex items-center justify-center">
              <Shield size={28} className="text-dorfin-green" />
            </div>
          </div>

          {/* Título */}
          <h2 id="consent-title" className="font-display text-2xl text-dorfin-text text-center mb-1">
            ANTES DE CONTINUAR
          </h2>
          <p className="text-dorfin-muted text-xs text-center mb-5 leading-relaxed">
            Por favor revisa y acepta nuestros documentos legales para usar DORFIN.
          </p>

          {/* Aviso médico */}
          <div className="card p-3 border-orange-400/25 bg-orange-400/6 mb-5">
            <div className="flex items-start gap-2">
              <AlertTriangle size={14} className="text-orange-400 mt-0.5 flex-none" />
              <p className="text-orange-300 text-[11px] leading-relaxed">
                DORFIN proporciona <strong>estimaciones antropométricas</strong>, no diagnósticos médicos.
                Los resultados no sustituyen la evaluación de profesionales de la salud.
              </p>
            </div>
          </div>

          {/* Checkboxes */}
          <div className="space-y-3 mb-6">
            <CheckboxItem
              checked={checkTerms}
              onChange={setCheckTerms}
              label={
                <>
                  He leído y acepto los{' '}
                  <Link to="/terms" target="_blank" className="text-dorfin-green underline font-medium">
                    Términos y Condiciones
                  </Link>
                </>
              }
            />
            <CheckboxItem
              checked={checkPrivacy}
              onChange={setCheckPrivacy}
              label={
                <>
                  He leído y acepto la{' '}
                  <Link to="/privacy" target="_blank" className="text-dorfin-green underline font-medium">
                    Política de Privacidad
                  </Link>
                </>
              }
            />
          </div>

          {/* Botón Continuar */}
          <button
            onClick={() => puedeAceptar && accept()}
            disabled={!puedeAceptar}
            className={`w-full py-3.5 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 transition-all ${
              puedeAceptar
                ? 'bg-dorfin-green text-dorfin-bg hover:brightness-110 active:scale-98'
                : 'bg-dorfin-surface text-dorfin-apagado border border-dorfin-border cursor-not-allowed'
            }`}
          >
            {puedeAceptar && <Check size={16} />}
            Continuar con DORFIN
          </button>

          <p className="text-dorfin-faint text-[10px] text-center mt-3 leading-relaxed">
            Al continuar, manifiestas que tienes al menos 14 años de edad.
          </p>
        </div>
      </motion.div>
    </>
  )
}

// ── Checkbox con label reactivo ───────────────────────────────
function CheckboxItem({
  checked, onChange, label,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: React.ReactNode
}) {
  const id = React.useId()
  return (
    <div className="flex items-start gap-3 group">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <label
        htmlFor={id}
        className={`mt-0.5 w-5 h-5 rounded-md border-2 flex items-center justify-center flex-none transition-all cursor-pointer ${
          checked
            ? 'bg-dorfin-green border-dorfin-green'
            : 'border-dorfin-border group-hover:border-dorfin-green/50'
        }`}
      >
        {checked && <Check size={11} className="text-dorfin-bg" strokeWidth={3} />}
      </label>
      <label htmlFor={id} className="text-dorfin-faint text-xs leading-relaxed cursor-pointer">
        {label}
      </label>
    </div>
  )
}