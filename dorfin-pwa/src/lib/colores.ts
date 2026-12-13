/**
 * Colores que se usan fuera de Tailwind (estilos en línea, SVG). Deben coincidir con
 * `tailwind.config.js` (la prueba de visibilidad-movil lo comprueba).
 */
export const COLORES = {
  bg: '#0F0B1E',
  card: '#1A1530',
  surface: '#241E3A',
  text: '#F0EEF8',
  /** Texto secundario (AA sobre bg y card). */
  muted: '#A39CC0',
  /** Texto terciario (AA sobre bg y card). */
  faint: '#8780A8',
  /** No es texto: decoración y estados desactivados a propósito. */
  tenue: '#8B84A8',
  apagado: '#4A4468',
} as const
