/**
 * Respeta «Reducir movimiento» del iPhone (Ajustes › Accesibilidad › Movimiento): con él
 * activado, framer-motion no anima desplazamientos ni escalas (sí opacidades cortas).
 * docs/arquitectura/visibilidad-movil.md, 3.6.
 */
import type { ReactNode } from 'react'
import { MotionConfig } from 'framer-motion'

export function ProveedorMovimiento({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>
}
