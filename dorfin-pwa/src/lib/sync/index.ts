/**
 * Estado de la cola para la interfaz y disparadores de sincronización.
 */
import { create } from 'zustand'
import apiClient from '@/lib/api/client'
import { useAuthStore } from '@/lib/stores/authStore'
import { navegadorSinRed } from '@/lib/red'
import {
  descartarSerie, encolarSerie, listarCola, nuevoIdCliente, reactivarSerie, sincronizarSeries, cuerpoSerie,
  type DatosSerie, type ResultadoSync, type SeriePendiente,
} from './cola'

export * from './cola'

interface ColaState {
  /** Series en la cola local (pendientes o rechazadas). */
  pendientes: SeriePendiente[]
  /** id_cliente de las series confirmadas por el servidor en esta sesión de la app. */
  sincronizadas: string[]
  /** true en cuanto se ha leído la cola de IndexedDB al menos una vez. */
  cargada: boolean
  requiereSesion: boolean
  sincronizando: boolean
}

export const useColaStore = create<ColaState>()(() => ({
  pendientes: [],
  sincronizadas: [],
  cargada: false,
  requiereSesion: false,
  sincronizando: false,
}))

const usuarioActual = () => {
  const { user, isAuthenticated } = useAuthStore.getState()
  return isAuthenticated && user ? user.id : undefined
}

export async function refrescarCola(): Promise<void> {
  try {
    useColaStore.setState({ pendientes: await listarCola(usuarioActual()), cargada: true })
  } catch {
    // IndexedDB no disponible: se mantiene lo último conocido.
    useColaStore.setState({ cargada: true })
  }
}

type Oyente = (r: ResultadoSync) => void
const oyentes = new Set<Oyente>()

/** Avisa cuando el servidor confirma series (para refrescar consultas y avisar al usuario). */
export function alSincronizar(f: Oyente): () => void {
  oyentes.add(f)
  return () => { oyentes.delete(f) }
}

/** Sincroniza ya las series del usuario con sesión iniciada. Nunca lanza. */
export async function sincronizarAhora(): Promise<ResultadoSync | null> {
  const uid = usuarioActual()
  // Sin sesión, o el teléfono sabe que no hay red: no se intenta (se hará con el evento online).
  if (uid === undefined || navegadorSinRed()) { await refrescarCola(); return null }
  useColaStore.setState({ sincronizando: true })
  try {
    const r = await sincronizarSeries(uid)
    useColaStore.setState((s) => ({
      requiereSesion: r.detenida === 'sesion',
      sincronizadas: [...s.sincronizadas, ...r.enviadas.map((e) => e.id_cliente)],
    }))
    await refrescarCola()
    if (r.enviadas.length) oyentes.forEach((f) => f(r))
    return r
  } catch {
    await refrescarCola()
    return null
  } finally {
    useColaStore.setState({ sincronizando: false })
  }
}

/**
 * Registra una serie: primero en el teléfono, luego (en segundo plano) en el servidor.
 * Si IndexedDB falla, se intenta enviar directamente; solo lanza si ambas cosas fallan.
 */
export async function registrarSerie(nombre: string, datos: DatosSerie): Promise<{ id_cliente: string; enCola: boolean }> {
  const uid = usuarioActual()
  if (uid === undefined) throw new Error('Sin sesión')
  try {
    const serie = await encolarSerie(uid, nombre, datos)
    await refrescarCola()
    void sincronizarAhora()
    return { id_cliente: serie.id_cliente, enCola: true }
  } catch (errLocal) {
    const cuerpo = cuerpoSerie(datos, new Date(), nuevoIdCliente())
    await apiClient.post('/training-logs/', cuerpo) // si también falla, lanza: no se marca como hecha
    useColaStore.setState((s) => ({ sincronizadas: [...s.sincronizadas, cuerpo.id_cliente] }))
    oyentes.forEach((f) => f({ enviadas: [] }))
    console.warn('DORFIN: la cola local falló; la serie se envió directamente', errLocal)
    return { id_cliente: cuerpo.id_cliente, enCola: false }
  }
}

export async function descartar(idCliente: string) {
  await descartarSerie(idCliente)
  await refrescarCola()
}

export async function reintentar(idCliente?: string) {
  if (idCliente) await reactivarSerie(idCliente)
  return sincronizarAhora()
}

export type EstadoSerie = 'pendiente' | 'sincronizada' | 'error'

export function estadoDeSerie(idCliente: string, s: Pick<ColaState, 'pendientes'>): EstadoSerie {
  const p = s.pendientes.find((x) => x.id_cliente === idCliente)
  if (!p) return 'sincronizada'
  return p.estado === 'rechazada' ? 'error' : 'pendiente'
}

// ── Disparadores ──────────────────────────────────────────────
export const sincronizador = { intervaloMs: 30000 }

/**
 * Sincroniza al arrancar, al volver la red, al volver a la app y cada `intervaloMs`
 * mientras haya pendientes. Si navigator.onLine es false no envía nada. Devuelve la función para pararlo.
 */
export function iniciarSincronizador(): () => void {
  const disparar = () => { void sincronizarAhora() }
  const alVolver = () => { if (document.visibilityState === 'visible') disparar() }
  window.addEventListener('online', disparar)
  document.addEventListener('visibilitychange', alVolver)
  const intervalo = setInterval(() => {
    if (!navegadorSinRed() && useColaStore.getState().pendientes.some((p) => p.estado === 'pendiente')) disparar()
  }, sincronizador.intervaloMs)
  disparar()
  return () => {
    window.removeEventListener('online', disparar)
    document.removeEventListener('visibilitychange', alVolver)
    clearInterval(intervalo)
  }
}

/** Pide al navegador que no expulse el almacenamiento por falta de espacio (Safari 17+). */
export function pedirAlmacenamientoPersistente() {
  try {
    void navigator.storage?.persist?.().catch(() => undefined)
  } catch {
    // no soportado
  }
}
