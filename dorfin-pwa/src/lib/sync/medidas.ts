/**
 * Cola local de medidas del mesociclo (docs/arquitectura/mesociclo-ciclo-de-vida.md, D9 y 10.3, R2).
 *
 * Como los días completados (completados.ts): cada medida de una semana se guarda en IndexedDB ANTES
 * de enviarla, con la fecha del teléfono al medir y el mismo id_cliente que su medición de grasa.
 * Sale de la cola solo cuando el servidor confirma (2xx); el servidor es idempotente por id_cliente.
 * La semana y si el ciclo seguía en curso se deciden con esa fecha, no con la de la subida.
 */
import type { AxiosError } from 'axios'
import apiClient, { isCredentialRejected } from '@/lib/api/client'
import { isTransient } from '@/lib/queryClient'
import { db } from '@/lib/db'
import type { EstadoCola } from './cola'

export interface MedidaPendiente {
  id_cliente: string
  usuario_id: number
  mesociclo_id: number
  semana: number
  mes: number
  fecha: string                      // YYYY-MM-DD del teléfono al medir
  medidas: Record<string, number>
  creada_en: number                  // ms desde epoch
  intentos: number
  estado: EstadoCola
  ultimo_error?: string
}

export type DatosMedida = Pick<MedidaPendiente, 'id_cliente' | 'mesociclo_id' | 'semana' | 'mes' | 'fecha' | 'medidas'>

export async function encolarMedida(usuarioId: number, datos: DatosMedida, ahora: Date = new Date()): Promise<MedidaPendiente> {
  const m: MedidaPendiente = { ...datos, usuario_id: usuarioId, creada_en: ahora.getTime(), intentos: 0, estado: 'pendiente' }
  await db.medidas_pendientes.add(m)
  return m
}

export async function listarMedidas(usuarioId?: number): Promise<MedidaPendiente[]> {
  const col = usuarioId === undefined
    ? db.medidas_pendientes.toCollection()
    : db.medidas_pendientes.where('usuario_id').equals(usuarioId)
  return col.sortBy('creada_en')
}

export async function quitarMedida(idCliente: string): Promise<void> {
  await db.medidas_pendientes.delete(idCliente)
}

/** El cuerpo del POST: lo mismo en el primer envío y en cada reintento. */
export const cuerpoMedida = (m: DatosMedida) =>
  ({ semana: m.semana, mes: m.mes, fecha: m.fecha, id_cliente: m.id_cliente, medidas: m.medidas })

const mensajeError = (e: unknown): string => {
  const err = e as AxiosError<{ detail?: unknown }>
  const detail = err?.response?.data?.detail
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail) && typeof detail[0]?.msg === 'string') return detail[0].msg
  if (err?.response?.status) return `Error ${err.response.status}`
  return err?.message || 'Sin conexión'
}

export interface ResultadoMedidas {
  enviadas: MedidaPendiente[]
  rechazadas: MedidaPendiente[]
  detenida?: 'red' | 'sesion'
}

async function pasada(usuarioId: number): Promise<ResultadoMedidas> {
  const enviadas: MedidaPendiente[] = []
  const rechazadas: MedidaPendiente[] = []
  for (const m of await listarMedidas(usuarioId)) {
    if (m.estado === 'rechazada') continue
    try {
      await apiClient.post(`/mesociclos/${m.mesociclo_id}/medidas`, cuerpoMedida(m))
      await db.medidas_pendientes.delete(m.id_cliente)
      enviadas.push(m)
    } catch (e) {
      const intentos = m.intentos + 1
      if (isCredentialRejected(e)) {
        await db.medidas_pendientes.update(m.id_cliente, { intentos, ultimo_error: 'Sesión caducada' })
        return { enviadas, rechazadas, detenida: 'sesion' }
      }
      if (isTransient(e)) {
        await db.medidas_pendientes.update(m.id_cliente, { intentos, ultimo_error: mensajeError(e) })
        return { enviadas, rechazadas, detenida: 'red' }
      }
      // 4xx de verdad (p. ej. 409: la semana ya estaba registrada): se aparta y se muestra; su
      // medición de grasa ya está guardada. Solo el usuario la descarta.
      const cambios = { intentos, estado: 'rechazada' as const, ultimo_error: mensajeError(e) }
      await db.medidas_pendientes.update(m.id_cliente, cambios)
      rechazadas.push({ ...m, ...cambios })
    }
  }
  return { enviadas, rechazadas }
}

let enCurso: Promise<ResultadoMedidas> | null = null
let repetir = false

/** Una sincronización a la vez; si se pide otra mientras tanto, se hace una pasada más al acabar. */
export function sincronizarMedidas(usuarioId: number): Promise<ResultadoMedidas> {
  if (enCurso) { repetir = true; return enCurso }
  enCurso = (async () => {
    const enviadas: MedidaPendiente[] = []
    const rechazadas: MedidaPendiente[] = []
    let r: ResultadoMedidas
    do {
      repetir = false
      r = await pasada(usuarioId)
      enviadas.push(...r.enviadas)
      rechazadas.push(...r.rechazadas)
    } while (repetir && r.detenida !== 'sesion')
    return { enviadas, rechazadas, detenida: r.detenida }
  })().finally(() => { enCurso = null })
  return enCurso
}
