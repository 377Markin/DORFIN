/**
 * Avisos (react-hot-toast) legibles en el iPhone instalado
 * (docs/arquitectura/visibilidad-movil.md, 3.2).
 *
 * - Abajo, 8 px por encima de la barra inferior y del temporizador de descanso (sección 10.3):
 *   arriba tapaban «‹ Volver» y el título, y caían en la franja que iOS 27 difumina bajo la
 *   barra de estado. El temporizador publica su alto en --alto-temporizador.
 * - Fondo opaco (surface) y texto claro: 13,8:1. Sin backdrop-filter.
 * - Borde con ≥ 3:1 frente al fondo de la página, para que el aviso no se confunda con ella
 *   (el fondo card sobre bg daba 1,10:1 y parecía transparente).
 */
import type { CSSProperties } from 'react'
import { Toaster } from 'react-hot-toast'
import { COLORES } from '@/lib/colores'

export const VERDE = '#39FF14'
export const ROJO = '#FF4444'
export const MORADO = '#7C5CBF'

export const ESTILO_CONTENEDOR_AVISOS: CSSProperties = {
  // 5rem = alto de la barra inferior (BottomNav, sin el indicador de inicio).
  bottom: 'calc(5rem + env(safe-area-inset-bottom) + var(--alto-temporizador, 0px) + 8px)',
  left: 16,
  right: 16,
}

export const ESTILO_AVISO: CSSProperties = {
  background: COLORES.surface,
  color: COLORES.text,
  border: `1px solid ${MORADO}`,
  borderRadius: '12px',
  boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
  fontFamily: 'DM Sans, sans-serif',
  fontSize: '15px',
  fontWeight: 500,
  lineHeight: 1.35,
  maxWidth: 'calc(100vw - 32px)',
}

export function Avisos() {
  return (
    <Toaster
      position="bottom-center"
      containerStyle={ESTILO_CONTENEDOR_AVISOS}
      toastOptions={{
        style: ESTILO_AVISO,
        success: {
          style: { ...ESTILO_AVISO, border: `1px solid ${VERDE}` },
          iconTheme: { primary: VERDE, secondary: COLORES.bg },
        },
        error: {
          style: { ...ESTILO_AVISO, border: `1px solid ${ROJO}` },
          iconTheme: { primary: ROJO, secondary: COLORES.bg },
        },
      }}
    />
  )
}
