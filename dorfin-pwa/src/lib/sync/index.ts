/**
 * Estado de la cola para la interfaz y disparadores de sincronización.
 */
import { create } from 'zustand'
import apiClient from '@/lib/api/client'
import { useAuthStore } from '@/lib/stores/authStore'
import { navegadorSinRed } from '@/lib/red'
import {
  descartarSerie, encolarSerie, fechaLocal, listarCola, nuevoIdCliente, reactivarSerie, sincronizarSeries, cuerpoSerie,
  type CuerpoSerie, type DatosSerie, type ResultadoSync, type SeriePendiente,
} from './cola'
import {
  encolarCompletado, listarCompletados, momentoLocal, quitarDeLaCola, sincronizarCompletados, type CompletadoPendiente,
} from './completados'
import {
  encolarMedida, listarMedidas, quitarMedida, sincronizarMedidas, cuerpoMedida, type DatosMedida, type MedidaPendiente,
} from './medidas'

export * from './cola'
export * from './completados'
export * from './medidas'

interface ColaState {
  /** Series en la cola local (pendientes o rechazadas). */
  pendientes: SeriePendiente[]
  /** Días completados (y descansos) en la cola local (docs/arquitectura/ciclo-entrenamiento.md, 7.1). */
  completados: CompletadoPendiente[]
  /** Medidas del mesociclo en la cola local (mesociclo-ciclo-de-vida.md, D9). */
  medidas: MedidaPendiente[]
  /** id_cliente de las series confirmadas por el servidor en esta sesión de la app. */
  sincronizadas: string[]
  /** true en cuanto se ha leído la cola de IndexedDB al menos una vez. */
  cargada: boolean
  requiereSesion: boolean
  sincronizando: boolean
}

export const useColaStore = create<ColaState>()(() => ({
  pendientes: [],
  completados: [],
  medidas: [],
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
    const uid = usuarioActual()
    const [pendientes, completados, medidas] = await Promise.all([listarCola(uid), listarCompletados(uid), listarMedidas(uid)])
    useColaStore.setState({ pendientes, completados, medidas, cargada: true })
  } catch {
    // IndexedDB no disponible: se mantiene lo último conocido.
    useColaStore.setState({ cargada: true })
  }
}

/** Series enviadas y, aparte, días completados y medidas enviados (y medidas rechazadas). */
export type ResultadoEnvio = ResultadoSync & {
  completados: CompletadoPendiente[]
  medidas?: MedidaPendiente[]
  medidasRechazadas?: MedidaPendiente[]
}
type Oyente = (r: ResultadoEnvio) => void
const oyentes = new Set<Oyente>()

/** Avisa cuando el servidor confirma series (para refrescar consultas y avisar al usuario). */
export function alSincronizar(f: Oyente): () => void {
  oyentes.add(f)
  return () => { oyentes.delete(f) }
}

let enCurso: Promise<ResultadoEnvio | null> | null = null
let otraVez = false

/**
 * Sincroniza ya las series del usuario con sesión iniciada. Nunca lanza.
 *
 * Una sola a la vez (incidencia #33): el evento online, visibilitychange, el intervalo, el
 * montaje y cada serie registrada la disparan, y pueden coincidir. Quien llega mientras hay una
 * en curso se une a ella y pide otra pasada al terminar (por si trajo una serie nueva), salvo si
 * la sesión ha caducado (como sincronizarSeries y sincronizarCompletados). Los
 * oyentes reciben un aviso por pasada, solo con lo que envió esa pasada: nunca dos avisos de la
 * misma serie. Todas las llamadas reciben el resultado de la última pasada.
 */
export function sincronizarAhora(): Promise<ResultadoEnvio | null> {
  if (enCurso) { otraVez = true; return enCurso }
  enCurso = (async () => {
    let r: ResultadoEnvio | null
    do {
      otraVez = false
      r = await unaPasada()
    } while (otraVez && r?.detenida !== 'sesion') // con la credencial rechazada no se insiste
    return r
  })().finally(() => { enCurso = null })
  return enCurso
}

/** Añade ids a `sincronizadas` sin repetir ninguno. */
function marcarSincronizadas(ids: string[]) {
  useColaStore.setState((s) => ({ sincronizadas: [...new Set([...s.sincronizadas, ...ids])] }))
}

async function unaPasada(): Promise<ResultadoEnvio | null> {
  const uid = usuarioActual()
  // Sin sesión, o el teléfono sabe que no hay red: no se intenta (se hará con el evento online).
  if (uid === undefined || navegadorSinRed()) { await refrescarCola(); return null }
  useColaStore.setState({ sincronizando: true })
  try {
    const series = await sincronizarSeries(uid)
    // Los días completados, después de las series (y no con la sesión caducada).
    const dias = series.detenida === 'sesion' ? { enviados: [], detenida: 'sesion' as const } : await sincronizarCompletados(uid)
    // Las medidas del mesociclo, al final (no dependen de las series ni de los días).
    const sesionRechazada = (series.detenida ?? dias.detenida) === 'sesion'
    const medidas = sesionRechazada
      ? { enviadas: [], rechazadas: [], detenida: 'sesion' as const }
      : await sincronizarMedidas(uid)
    const r: ResultadoEnvio = {
      ...series, detenida: series.detenida ?? dias.detenida ?? medidas.detenida, completados: dias.enviados,
      medidas: medidas.enviadas, medidasRechazadas: medidas.rechazadas,
    }
    useColaStore.setState({ requiereSesion: r.detenida === 'sesion' })
    marcarSincronizadas(r.enviadas.map((e) => e.id_cliente))
    await refrescarCola()
    if (r.enviadas.length || r.completados.length || medidas.enviadas.length || medidas.rechazadas.length) oyentes.forEach((f) => f(r))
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
 * Con `cuerpoDado` se usa ese cuerpo (mismo id_cliente) en la cola o en el envío directo.
 */
export async function registrarSerie(nombre: string, datos: DatosSerie, cuerpoDado?: CuerpoSerie): Promise<{ id_cliente: string; enCola: boolean }> {
  const uid = usuarioActual()
  if (uid === undefined) throw new Error('Sin sesión')
  try {
    const serie = await encolarSerie(uid, nombre, datos, cuerpoDado)
    await refrescarCola()
    void sincronizarAhora()
    return { id_cliente: serie.id_cliente, enCola: true }
  } catch (errLocal) {
    const cuerpo = cuerpoDado ?? cuerpoSerie(datos, new Date(), nuevoIdCliente())
    await apiClient.post('/training-logs/', cuerpo) // si también falla, lanza: no se marca como hecha
    marcarSincronizadas([cuerpo.id_cliente])
    oyentes.forEach((f) => f({ enviadas: [], completados: [] }))
    console.warn('DORFIN: la cola local falló; la serie se envió directamente', errLocal)
    return { id_cliente: cuerpo.id_cliente, enCola: false }
  }
}

export async function descartar(idCliente: string) {
  await descartarSerie(idCliente)
  await quitarDeLaCola(idCliente) // si era un día completado
  await quitarMedida(idCliente)   // si era una medida del mesociclo
  await refrescarCola()
}

/** Cómo terminó la subida de una medida recién encolada. */
export type ResultadoMedida =
  | { estado: 'subida' }
  | { estado: 'pendiente' }                   // sin red o servidor dormido: sigue en la cola
  | { estado: 'rechazada'; mensaje: string }  // 4xx: apartada en la cola, con el mensaje del servidor

/**
 * Registra la medida de una semana del mesociclo: primero en el teléfono, luego en el servidor
 * (mesociclo-ciclo-de-vida.md, D9). Devuelve en cuanto está en la cola; `subida` dice después cómo
 * terminó el intento de envío. Si IndexedDB falla, se envía directamente (solo lanza si también falla).
 */
export async function registrarMedida(datos: DatosMedida): Promise<{ enCola: boolean; subida: Promise<ResultadoMedida> }> {
  const uid = usuarioActual()
  if (uid === undefined) throw new Error('Sin sesión')
  try {
    await encolarMedida(uid, datos)
    await refrescarCola()
  } catch (errLocal) {
    console.warn('DORFIN: la cola local falló; la medida se envía directamente', errLocal)
    await apiClient.post(`/mesociclos/${datos.mesociclo_id}/medidas`, cuerpoMedida(datos))
    oyentes.forEach((f) => f({ enviadas: [], completados: [], medidas: [] }))
    return { enCola: false, subida: Promise.resolve({ estado: 'subida' }) }
  }
  const subida = sincronizarAhora().then(async (): Promise<ResultadoMedida> => {
    const m = (await listarMedidas(uid)).find((x) => x.id_cliente === datos.id_cliente)
    if (!m) return { estado: 'subida' }
    if (m.estado === 'rechazada') return { estado: 'rechazada', mensaje: m.ultimo_error ?? 'No se pudo guardar la semana' }
    return { estado: 'pendiente' }
  }).catch((): ResultadoMedida => ({ estado: 'pendiente' }))
  return { enCola: true, subida }
}

/**
 * Completa un día (o registra un descanso): primero en el teléfono, luego en el servidor.
 * Si IndexedDB falla, se envía directamente; solo lanza si ambas cosas fallan.
 */
export async function registrarCompletado(rutina: { id: number; nombre: string }): Promise<CompletadoPendiente | null> {
  const uid = usuarioActual()
  if (uid === undefined) throw new Error('Sin sesión')
  try {
    const c = await encolarCompletado(uid, rutina)
    await refrescarCola()
    void sincronizarAhora()
    return c
  } catch (errLocal) {
    const ahora = new Date()
    await apiClient.post('/ciclo/completados', {
      id_cliente: nuevoIdCliente(), rutina_id: rutina.id, fecha: fechaLocal(ahora), momento: momentoLocal(ahora),
    })
    oyentes.forEach((f) => f({ enviadas: [], completados: [] }))
    console.warn('DORFIN: la cola local falló; el día completado se envió directamente', errLocal)
    return null
  }
}

/** Quita de la cola un día completado que aún no se subió (desmarcar, también sin red). */
export async function quitarCompletado(idCliente: string) {
  await quitarDeLaCola(idCliente)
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
    const { pendientes, completados, medidas } = useColaStore.getState()
    const hay = [...pendientes, ...completados, ...medidas].some((p) => p.estado === 'pendiente')
    if (!navegadorSinRed() && hay) disparar()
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
