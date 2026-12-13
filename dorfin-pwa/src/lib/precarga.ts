/**
 * Precarga para usar la app sin red (docs/arquitectura/lectura-offline.md, sección 13.2).
 *
 * GET /rutinas/precarga trae en una petición el detalle de cada rutina, sus ejercicios y «la
 * última vez» de cada ejercicio, con las mismas formas que los endpoints de siempre. Aquí cada
 * pieza se coloca en la clave que ya leen las pantallas (y que se guarda en el teléfono), sin
 * pisar nunca un dato más reciente. «La última vez» de la cola sigue teniendo prioridad: la
 * resuelve la pantalla del ejercicio (src/lib/ultimaVez.ts) antes de mirar estas claves.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import type { PrecargaResponse } from '@/lib/api'

export const CLAVE_PRECARGA = ['precarga'] as const

/** Tras sincronizar la cola o cambiar rutinas o ejercicios: se vuelve a pedir. */
export function invalidarPrecarga(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: CLAVE_PRECARGA })
}

/** Pone `valor` en `clave` solo si no hay dato o el que hay es más viejo que la precarga. */
function rellenar(qc: QueryClient, clave: QueryKey, valor: unknown, updatedAt: number): boolean {
  const actual = qc.getQueryState(clave)
  if (actual?.data !== undefined && actual.dataUpdatedAt >= updatedAt) return false
  qc.setQueryData(clave, valor, { updatedAt })
  return true
}

/**
 * Coloca la precarga en las claves de las pantallas. `updatedAt` = hora de la respuesta.
 * Claves (el id de la ruta es texto; el del ejercicio, número):
 *   ['routine', '1'], ['rutina-ejercicios', '1'], ['ultimo-log', 3], ['ultimo-log-nombre', 'Sentadilla'],
 *   ['ciclo'].
 * Devuelve cuántas claves se rellenaron.
 */
export function aplicarPrecarga(qc: QueryClient, p: PrecargaResponse, updatedAt: number): number {
  if (!p || !Array.isArray(p.rutinas)) return 0
  let n = 0
  for (const { rutina, ejercicios } of p.rutinas) {
    if (rellenar(qc, ['routine', String(rutina.id)], rutina, updatedAt)) n++
    if (rellenar(qc, ['rutina-ejercicios', String(rutina.id)], ejercicios, updatedAt)) n++
  }
  for (const [id, log] of Object.entries(p.ultimo_por_ejercicio ?? {})) {
    if (rellenar(qc, ['ultimo-log', Number(id)], log, updatedAt)) n++
  }
  for (const [nombre, log] of Object.entries(p.ultimo_por_nombre ?? {})) {
    if (rellenar(qc, ['ultimo-log-nombre', nombre], log, updatedAt)) n++
  }
  // La vuelta del ciclo (docs/arquitectura/ciclo-entrenamiento.md, 6.3): sin red, Rutinas la tiene.
  if (p.ciclo && rellenar(qc, ['ciclo'], p.ciclo, updatedAt)) n++
  return n
}
