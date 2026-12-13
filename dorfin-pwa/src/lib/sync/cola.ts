/**
 * Cola local de series (docs/arquitectura/registro-offline.md).
 *
 * Cada serie se escribe en IndexedDB ANTES de enviarla, con un id_cliente (UUID) que se
 * reutiliza en todos los reintentos: el backend guarda una sola fila por (usuario, id_cliente).
 * Una serie solo sale de la cola cuando el servidor confirma (2xx). Nunca se descarta sola.
 */
import type { AxiosError } from 'axios'
import apiClient, { isCredentialRejected } from '@/lib/api/client'
import { isTransient } from '@/lib/queryClient'
import type { TrainingLogCreate } from '@/types'
import { db } from '@/lib/db'

export { db }

export type EstadoCola = 'pendiente' | 'rechazada'

export interface CuerpoSerie extends TrainingLogCreate {
  fecha: string
  id_cliente: string
}

export interface SeriePendiente {
  id_cliente: string
  usuario_id: number
  nombre: string        // solo para mostrarla; no se envía
  cuerpo: CuerpoSerie
  creada_en: number     // ms desde epoch
  intentos: number
  estado: EstadoCola
  ultimo_error?: string
}

/** Fecha del entrenamiento en la zona horaria del teléfono (YYYY-MM-DD), no en UTC. */
export function fechaLocal(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function nuevoIdCliente(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // iOS < 15.4: UUID v4 a partir de getRandomValues.
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export type DatosSerie = Omit<TrainingLogCreate, 'fecha'>

/** Construye el cuerpo del POST: siempre con la fecha local y un id_cliente. */
export function cuerpoSerie(datos: DatosSerie, ahora: Date = new Date(), idCliente = nuevoIdCliente()): CuerpoSerie {
  return { ...datos, fecha: fechaLocal(ahora), id_cliente: idCliente }
}

/**
 * Pone la serie en la cola. Con `cuerpo` (ya construido, p. ej. el que la copia del ejercicio en
 * curso escribió antes, docs/arquitectura/ejercicio-en-curso.md 6.1) se encola tal cual: mismo
 * id_cliente y misma fecha.
 */
export async function encolarSerie(usuarioId: number, nombre: string, datos: DatosSerie, cuerpo?: CuerpoSerie): Promise<SeriePendiente> {
  const ahora = new Date()
  const c = cuerpo ?? cuerpoSerie(datos, ahora)
  const serie: SeriePendiente = {
    id_cliente: c.id_cliente, usuario_id: usuarioId, nombre, cuerpo: c,
    creada_en: ahora.getTime(), intentos: 0, estado: 'pendiente',
  }
  await db.series_pendientes.add(serie)
  return serie
}

/** Series en cola, de un usuario o (sin usuario: p. ej. con la sesión caducada) de todos. */
export async function listarCola(usuarioId?: number): Promise<SeriePendiente[]> {
  const col = usuarioId === undefined
    ? db.series_pendientes.toCollection()
    : db.series_pendientes.where('usuario_id').equals(usuarioId)
  return col.sortBy('creada_en')
}

export async function descartarSerie(idCliente: string): Promise<void> {
  await db.series_pendientes.delete(idCliente)
}

export interface ResultadoSync {
  enviadas: SeriePendiente[]
  /** Por qué se detuvo antes de vaciar la cola, si se detuvo. */
  detenida?: 'red' | 'sesion'
}

const mensajeError = (e: unknown): string => {
  const err = e as AxiosError<{ detail?: unknown }>
  const detail = err?.response?.data?.detail
  if (typeof detail === 'string') return detail
  if (err?.response?.status) return `Error ${err.response.status}`
  return err?.message || 'Sin conexión'
}

let enCurso: Promise<ResultadoSync> | null = null
let repetir = false

/** Una pasada por la cola: en orden y de una en una. */
async function pasada(usuarioId: number): Promise<ResultadoSync> {
  const enviadas: SeriePendiente[] = []
  for (const serie of await listarCola(usuarioId)) {
    if (serie.estado === 'rechazada') continue // apartada: no bloquea a las demás
    try {
      await apiClient.post('/training-logs/', serie.cuerpo)
      await db.series_pendientes.delete(serie.id_cliente)
      enviadas.push(serie)
    } catch (e) {
      const intentos = serie.intentos + 1
      if (isCredentialRejected(e)) {
        await db.series_pendientes.update(serie.id_cliente, { intentos, ultimo_error: 'Sesión caducada' })
        return { enviadas, detenida: 'sesion' }
      }
      if (isTransient(e)) {
        // Sin red, timeout, servidor dormido: se queda en cola y se reintenta más tarde.
        await db.series_pendientes.update(serie.id_cliente, { intentos, ultimo_error: mensajeError(e) })
        return { enviadas, detenida: 'red' }
      }
      // 4xx de verdad (p. ej. 422): se aparta y se muestra; solo el usuario la descarta.
      await db.series_pendientes.update(serie.id_cliente, { intentos, estado: 'rechazada', ultimo_error: mensajeError(e) })
    }
  }
  return { enviadas }
}

/**
 * Envía las series pendientes del usuario. Solo una sincronización a la vez: si se pide
 * otra mientras tanto (p. ej. llega el evento `online` durante un envío que va a fallar),
 * se hace una pasada más al terminar y todas las llamadas reciben el resultado final.
 */
export function sincronizarSeries(usuarioId: number): Promise<ResultadoSync> {
  if (enCurso) { repetir = true; return enCurso }
  enCurso = (async () => {
    const enviadas: SeriePendiente[] = []
    let r: ResultadoSync
    do {
      repetir = false
      r = await pasada(usuarioId)
      enviadas.push(...r.enviadas)
    } while (repetir && r.detenida !== 'sesion')
    return { enviadas, detenida: r.detenida }
  })().finally(() => { enCurso = null })
  return enCurso
}

/** Vuelve a intentar una serie rechazada (p. ej. tras corregir algo en el servidor). */
export async function reactivarSerie(idCliente: string): Promise<void> {
  await db.series_pendientes.update(idCliente, { estado: 'pendiente' })
}
