// ═══════════════════════════════════════════════════════════════
// consentStore.ts — Gestión del consentimiento legal del usuario
//
// Persiste en localStorage con clave 'dorfin-consent'.
// Se verifica en App.tsx antes de renderizar la app principal.
// El consentimiento incluye fecha ISO para trazabilidad.
// ═══════════════════════════════════════════════════════════════
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface ConsentState {
  acceptedTerms:   boolean
  acceptedPrivacy: boolean
  acceptedAt:      string | null   // ISO 8601

  accept:  () => void
  revoke:  () => void              // para uso interno / eliminación de cuenta
}

export const useConsentStore = create<ConsentState>()(
  persist(
    (set) => ({
      acceptedTerms:   false,
      acceptedPrivacy: false,
      acceptedAt:      null,

      accept: () =>
        set({
          acceptedTerms:   true,
          acceptedPrivacy: true,
          acceptedAt:      new Date().toISOString(),
        }),

      revoke: () =>
        set({
          acceptedTerms:   false,
          acceptedPrivacy: false,
          acceptedAt:      null,
        }),
    }),
    {
      name: 'dorfin-consent',
    }
  )
)