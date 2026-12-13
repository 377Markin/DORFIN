/**
 * Cola local de días completados (docs/arquitectura/ciclo-entrenamiento.md, sección 7.1; #18).
 *
 * Como las series (cola.ts): cada día completado (o descanso registrado) se guarda en IndexedDB
 * ANTES de enviarlo, con la fecha del teléfono, el momento con su zona y un id_cliente que se
 * reutiliza en todos los reintentos. Sale de la cola solo cuando el servidor confirma (2xx).
 * Sin red o con Render dormido (timeout) no se pierde nada.
 */
import type { AxiosError } from 'axios'
import apiClient, { isCredentialRejected } from '@/lib/api/client'
import { isTransient } from '@/lib/queryClient'
import { db } from '@/lib/db'
import { fechaLocal, nuevoIdCliente, type EstadoCola } from './cola'

export interface CompletadoPendiente {
  id_cliente: string
  usuario_id: number
  rutina_id: number
  nombre: string                     // solo para mostrarlo; no se envía
  tipo: 'entreno' | 'descanso'       // lo decide el servidor; aquí, para verlo sin red
  fecha: string                      // YYYY-MM-DD del teléfono
  momento: string                    // ISO 8601 con la zona del teléfono
  creada_en: number                  // ms desde epoch
  intentos: number
  estado: EstadoCola
  ultimo_error?: string
}

export const esDescanso = (nombre: string) => nombre.toLowerCase().includes('descanso')

/** «2026-12-13T20:26:00-05:00»: hora del teléfono con su desplazamiento (ordena dentro del día). */
export function momentoLocal(d: Date = new Date()): string {
  const p = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0')
  const off = -d.getTimezoneOffset()
  const signo = off >= 0 ? '+' : '-'
  return `${fechaLocal(d)}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${signo}${p(off / 60)}:${p(off % 60)}`
}

/**
 * Encola un día completado. Una sola entrada por rutina y día: marcar, desmarcar y volver a marcar
 * el último ejercicio reutiliza la pendiente (con dos fechas distintas sería una repetición que
 * cierra la vuelta, sección 3.1).
 */
export async function encolarCompletado(
  usuarioId: number, rutina: { id: number; nombre: string }, ahora: Date = new Date(),
): Promise<CompletadoPendiente> {
  const fecha = fechaLocal(ahora)
  const existente = (await db.completados_pendientes.where('usuario_id').equals(usuarioId).toArray())
    .find((c) => c.rutina_id === rutina.id && c.fecha === fecha && c.estado === 'pendiente')
  if (existente) return existente
  const c: CompletadoPendiente = {
    id_cliente: nuevoIdCliente(), usuario_id: usuarioId, rutina_id: rutina.id, nombre: rutina.nombre,
    tipo: esDescanso(rutina.nombre) ? 'descanso' : 'entreno', fecha, momento: momentoLocal(ahora),
    creada_en: ahora.getTime(), intentos: 0, estado: 'pendiente',
  }
  await db.completados_pendientes.add(c)
  return c
}

export async function listarCompletados(usuarioId?: number): Promise<CompletadoPendiente[]> {
  const col = usuarioId === undefined
    ? db.completados_pendientes.toCollection()
    : db.completados_pendientes.where('usuario_id').equals(usuarioId)
  return col.sortBy('creada_en')
}

export async function quitarDeLaCola(idCliente: string): Promise<void> {
  await db.completados_pendientes.delete(idCliente)
}

const mensajeError = (e: unknown): string => {
  const err = e as AxiosError<{ detail?: unknown }>
  const detail = err?.response?.data?.detail
  if (typeof detail === 'string') return detail
  if (err?.response?.status) return `Error ${err.response.status}`
  return err?.message || 'Sin conexión'
}

export interface ResultadoCompletados {
  enviados: CompletadoPendiente[]
  detenida?: 'red' | 'sesion'
}

/** Una pasada, en orden de creación y de uno en uno (el servidor ordena por fecha y momento). */
async function pasada(usuarioId: number): Promise<ResultadoCompletados> {
  const enviados: CompletadoPendiente[] = []
  for (const c of await listarCompletados(usuarioId)) {
    if (c.estado === 'rechazada') continue
    try {
      await apiClient.post('/ciclo/completados', {
        id_cliente: c.id_cliente, rutina_id: c.rutina_id, fecha: c.fecha, momento: c.momento,
      })
      await db.completados_pendientes.delete(c.id_cliente)
      enviados.push(c)
    } catch (e) {
      const intentos = c.intentos + 1
      if (isCredentialRejected(e)) {
        await db.completados_pendientes.update(c.id_cliente, { intentos, ultimo_error: 'Sesión caducada' })
        return { enviados, detenida: 'sesion' }
      }
      if (isTransient(e)) {
        await db.completados_pendientes.update(c.id_cliente, { intentos, ultimo_error: mensajeError(e) })
        return { enviados, detenida: 'red' }
      }
      // 4xx de verdad (p. ej. la rutina se borró): se aparta y se muestra; no bloquea a los demás.
      await db.completados_pendientes.update(c.id_cliente, { intentos, estado: 'rechazada', ultimo_error: mensajeError(e) })
    }
  }
  return { enviados }
}

let enCurso: Promise<ResultadoCompletados> | null = null
let repetir = false

/** Una sincronización a la vez; si se pide otra mientras tanto, se hace una pasada más al acabar. */
export function sincronizarCompletados(usuarioId: number): Promise<ResultadoCompletados> {
  if (enCurso) { repetir = true; return enCurso }
  enCurso = (async () => {
    const enviados: CompletadoPendiente[] = []
    let r: ResultadoCompletados
    do {
      repetir = false
      r = await pasada(usuarioId)
      enviados.push(...r.enviados)
    } while (repetir && r.detenida !== 'sesion')
    return { enviados, detenida: r.detenida }
  })().finally(() => { enCurso = null })
  return enCurso
}
