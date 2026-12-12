/**
 * «La última vez» de un ejercicio (docs/arquitectura/lectura-offline.md, secciones 6 y 7).
 *
 * Distingue cuatro situaciones que antes se mezclaban:
 * - dato:        hay una serie anterior (de la cola del teléfono, del servidor o de su copia).
 * - primera-vez: el servidor respondió que no hay ninguna.
 * - sin-datos:   no se pudo preguntar (sin red, servidor caído) y no hay copia guardada.
 * - cargando:    aún no se sabe (restaurando la caché o esperando la primera respuesta).
 * Sin red no se espera a los reintentos: un primer fallo sin respuesta ya cuenta como sin-datos.
 */
import type { UseQueryResult } from '@tanstack/react-query'
import type { TrainingLog } from '@/types'
import type { SeriePendiente } from '@/lib/sync/cola'

export type EstadoConsulta<T> =
  | { tipo: 'dato'; valor: T }
  | { tipo: 'vacio' }
  | { tipo: 'sin-respuesta' }
  | { tipo: 'cargando' }

export function estadoConsulta<T>(q: Pick<UseQueryResult<T | null>, 'data' | 'isError' | 'failureCount' | 'fetchStatus'>): EstadoConsulta<T> {
  if (q.data !== undefined) return q.data === null ? { tipo: 'vacio' } : { tipo: 'dato', valor: q.data }
  if (q.isError || q.failureCount > 0 || q.fetchStatus === 'paused') return { tipo: 'sin-respuesta' }
  return { tipo: 'cargando' }
}

export interface LogPorNombre { fecha: string; peso: number; repeticiones: number; rir: number; series: number }

export type UltimaVez =
  | { tipo: 'dato'; peso: number; reps: number; rir: number; origen: 'cola' | 'servidor' }
  | { tipo: 'primera-vez' }
  | { tipo: 'sin-datos' }
  | { tipo: 'cargando' }

export function resolverUltimaVez(e: {
  restaurando: boolean
  colaCargada: boolean
  enCola?: SeriePendiente
  porNombre: EstadoConsulta<LogPorNombre>
  porId: EstadoConsulta<TrainingLog>
}): UltimaVez {
  if (e.restaurando || !e.colaCargada) return { tipo: 'cargando' }
  if (e.enCola) {
    const c = e.enCola.cuerpo
    return { tipo: 'dato', peso: parseFloat(String(c.anotaciones)) || 0, reps: parseInt(c.repeticiones) || 10, rir: c.rir, origen: 'cola' }
  }
  const { porNombre, porId } = e
  if (porNombre.tipo === 'dato') {
    const l = porNombre.valor
    return { tipo: 'dato', peso: l.peso, reps: l.repeticiones, rir: l.rir, origen: 'servidor' }
  }
  if (porId.tipo === 'dato') {
    const l = porId.valor
    return { tipo: 'dato', peso: parseFloat(String(l.anotaciones)) || 0, reps: parseInt(String(l.repeticiones)) || 10, rir: l.rir, origen: 'servidor' }
  }
  if (porNombre.tipo === 'cargando' || porId.tipo === 'cargando') return { tipo: 'cargando' }
  if (porNombre.tipo === 'vacio') return { tipo: 'primera-vez' }
  return { tipo: 'sin-datos' }
}
