import type { Routine } from '@/types'

/**
 * «Día x de N»: posición en el ciclo que calcula el servidor por (dia, id), no el `dia` guardado,
 * que con datos antiguos puede estar repetido (docs/arquitectura/ciclo-entrenamiento.md, sección 4).
 * Sin posición (backend anterior o copia guardada antigua): «Día {dia}», como antes.
 */
export function etiquetaDia(r: Pick<Routine, 'dia' | 'posicion' | 'n'>): string {
  return r.posicion != null && r.n != null ? `Día ${r.posicion} de ${r.n}` : `Día ${r.dia}`
}
