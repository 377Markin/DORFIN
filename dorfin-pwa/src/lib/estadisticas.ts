/**
 * Volumen semanal de Perfil (docs/arquitectura/perfil.md, 9.2).
 * El servidor manda las 4 semanas completas anteriores y la actual (`en_curso`), de lunes a
 * domingo en la zona del usuario.
 */
import type { WeeklyVolume } from '@/types'

/** % de cambio entre las dos últimas semanas completas, o null si no se puede calcular (menos
 * de dos semanas completas, o la anterior a 0). La semana en curso no cuenta: va a medias. */
export function cambioSemanal(semanas: WeeklyVolume[]): number | null {
  const completas = semanas.filter((s) => !s.en_curso)
  if (completas.length < 2) return null
  const anterior = completas[completas.length - 2].volumen
  const ultima = completas[completas.length - 1].volumen
  if (!(anterior > 0)) return null
  return Math.round(((ultima - anterior) / anterior) * 100)
}

/** Hay algo que dibujar: alguna semana con volumen. */
export const hayVolumen = (semanas: WeeklyVolume[] | undefined) => !!semanas?.some((s) => s.volumen > 0)
