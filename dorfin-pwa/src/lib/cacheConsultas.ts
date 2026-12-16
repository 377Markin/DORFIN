/**
 * Copia de las consultas al servidor en el teléfono (docs/arquitectura/lectura-offline.md).
 *
 * Se guarda en IndexedDB (tabla cache_consultas), una fila por usuario, lo que está en la
 * lista CLAVES_PERSISTIDAS y tiene datos. Dura 30 días.
 *
 * Invariante (sección 13): una sesión sin red nunca borra ni empeora la copia guardada. Solo
 * una respuesta correcta del servidor (dataUpdatedAt más nuevo) reemplaza un dato guardado. Al cerrar sesión se borra
 * la del usuario; la cola de series (otra tabla) no se toca.
 */
import { hydrate, type Query, type QueryClient } from '@tanstack/react-query'
import type { PersistedClient, Persister, PersistQueryClientOptions } from '@tanstack/react-query-persist-client'
import { db, type CacheConsultas } from '@/lib/db'
import { useAuthStore } from '@/lib/stores/authStore'

/**
 * Versión de la forma de los datos guardados. Una caché con otra versión se descarta entera.
 *
 * SÚBELA (y actualiza HUELLA_API) cuando cambie la forma de una respuesta que lee el
 * frontend. La prueba «huella de la API» falla si src/types/index.ts o src/lib/api/index.ts
 * cambian y HUELLA_API no se actualiza, para obligar a decidir si hay que subirla.
 * No se usa el hash del commit: cada despliegue borraría la caché y la primera apertura sin
 * red tras actualizarse quedaría vacía.
 */
export const VERSION_CACHE = 1
// ea3ebb6d6832 (B2, mesociclo-ciclo-de-vida.md 11.4): MedidaSnapshot gana `id_cliente?`, opcional.
// Una copia guardada sin él sigue siendo válida (las instantáneas antiguas tampoco lo tienen): no se
// sube VERSION_CACHE, así la primera apertura sin red después de publicar no se queda vacía.
export const HUELLA_API = 'ea3ebb6d6832'

export const MAX_EDAD_CACHE_MS = 1000 * 60 * 60 * 24 * 30

/** Consultas que se guardan (sección 3 del documento). */
export const CLAVES_PERSISTIDAS = new Set([
  'routines',
  'routine',
  'rutina-ejercicios',
  'exercise',
  'ultimo-log',
  'ultimo-log-nombre',
  'historial-ejercicio-nombre',
  'historial-semanal',
  'streak',
  'stats',
  'mesociclo-activo',
  'mediciones-grasa',   // historial de grasa del servidor (perfil.md, 9.3)
  'ciclo',              // vuelta del ciclo (ciclo-entrenamiento.md, 7.1)
])

/** Espera máxima entre escrituras (una escritura como mucho cada `esperaMs`). */
export const persistencia = { esperaMs: 1000 }

export const claveCache = (usuarioId: number) => `rq-u${usuarioId}`

/**
 * Toda consulta de la lista con datos, sea cual sea su estado: si la última actualización
 * falló (status 'error', p. ej. sin red), sus datos siguen siendo el último dato bueno.
 * dataUpdatedAt solo cambia con una respuesta correcta del servidor.
 */
export function debePersistir(q: Pick<Query, 'queryKey' | 'state'>): boolean {
  return (
    q.state.data !== undefined &&
    CLAVES_PERSISTIDAS.has(String(q.queryKey[0])) &&
    Date.now() - q.state.dataUpdatedAt < MAX_EDAD_CACHE_MS
  )
}

const usuarioConSesion = () => {
  const { user, isAuthenticated } = useAuthStore.getState()
  return isAuthenticated && user ? user.id : undefined
}

/**
 * Quita errores (AxiosError no se puede guardar en IndexedDB) y estados de petición en curso.
 * Una consulta con datos se guarda como 'success': al reabrir es un dato viejo, no un error
 * (se vuelve a pedir porque está vencida).
 */
function limpiar(c: PersistedClient): PersistedClient {
  return {
    ...c,
    clientState: {
      mutations: [],
      queries: c.clientState.queries.map((q) => ({
        ...q,
        state: {
          ...q.state,
          ...(q.state.data !== undefined && { status: 'success' as const }),
          error: null, fetchFailureReason: null, fetchFailureCount: 0, fetchStatus: 'idle' as const,
        },
      })),
    },
  }
}

type ConsultaGuardada = PersistedClient['clientState']['queries'][number]

/** ¿Es una copia con la forma esperada? (otra cosa = corrupta). */
function esCopiaValida(c: unknown): c is PersistedClient {
  const x = c as PersistedClient | undefined
  return !!x && typeof x.timestamp === 'number' && !!x.clientState && Array.isArray(x.clientState.queries) &&
    x.clientState.queries.every((q) => !!q && typeof q.queryHash === 'string' && !!q.state)
}

/** Copia que se puede usar: válida, de esta VERSION_CACHE y de menos de 30 días. */
function esCopiaVigente(c: unknown): c is PersistedClient {
  return esCopiaValida(c) && c.buster === String(VERSION_CACHE) && Date.now() - c.timestamp <= MAX_EDAD_CACHE_MS
}

/**
 * Une la copia guardada con la de memoria: por cada consulta se queda la de dataUpdatedAt más
 * reciente (a igualdad, la de memoria). Lo guardado que no está en memoria se conserva. Al final
 * se aplican las reglas de siempre (lista y 30 días), también a lo guardado.
 */
export function combinarCopias(guardada: PersistedClient | undefined, nueva: PersistedClient): PersistedClient {
  const porHash = new Map<string, ConsultaGuardada>()
  if (esCopiaVigente(guardada)) for (const q of guardada.clientState.queries) porHash.set(q.queryHash, q)
  for (const q of nueva.clientState.queries) {
    const previa = porHash.get(q.queryHash)
    if (!previa || q.state.dataUpdatedAt >= previa.state.dataUpdatedAt) porHash.set(q.queryHash, q)
  }
  const queries = [...porHash.values()].filter((q) => debePersistir(q as unknown as Query))
  return { ...nueva, clientState: { ...nueva.clientState, queries } }
}

/**
 * Lee, combina y escribe en una sola transacción de Dexie: dos escrituras (dos pestañas, el
 * proveedor que se vuelve a montar) nunca se pisan. Si la lectura falla, no se escribe.
 * Nunca lanza.
 */
export async function guardarCombinando(usuarioId: number, cliente: PersistedClient): Promise<void> {
  const clave = claveCache(usuarioId)
  try {
    await db.transaction('rw', db.cache_consultas, async () => {
      // Dentro de la transacción: si la sesión se cerró (y su borrado va antes), no se recrea.
      if (usuarioConSesion() !== usuarioId) return
      const guardada = (await db.cache_consultas.get(clave))?.cliente
      await db.cache_consultas.put({ clave, usuario_id: usuarioId, cliente: limpiar(combinarCopias(guardada, cliente)) })
    })
  } catch (e) {
    console.warn('DORFIN: no se pudo guardar la caché de consultas', e)
  }
}

/** Persisters con un guardado programado o en curso: su función para terminarlo ya. */
const conGuardadoPendiente = new Set<() => Promise<void>>()

/**
 * Ejecuta ya los guardados programados de todos los persisters y espera a que estén escritos
 * (también los que se programen mientras tanto). Devuelve cuántos persisters tenían algo
 * pendiente. Existe para que las pruebas esperen a los guardados pendientes en lugar de a un
 * tiempo fijo, y que ninguno llegue a la prueba siguiente (docs/arquitectura/pruebas-estables.md).
 * La app no la usa. Respeta las mismas reglas que el guardado normal (sesión, removeClient).
 */
export async function vaciarGuardados(): Promise<number> {
  let vaciados = 0
  for (let vuelta = 0; conGuardadoPendiente.size > 0 && vuelta < 10; vuelta++) {
    const terminar = [...conGuardadoPendiente]
    vaciados += terminar.length
    await Promise.all(terminar.map((f) => f()))
  }
  return vaciados
}

export function crearPersister(usuarioId: number): Persister {
  const clave = claveCache(usuarioId)
  let pendiente: PersistedClient | null = null
  let temporizador: ReturnType<typeof setTimeout> | null = null
  // Las escrituras de este persister van en fila (además, la transacción las aísla de otras).
  let cola: Promise<void> = Promise.resolve()
  // Escrituras en la fila que aún no han terminado (puede haber varias encadenadas).
  let enCurso = 0

  const sinPendientes = () => {
    if (!temporizador && !pendiente && enCurso === 0) conGuardadoPendiente.delete(terminarYa)
  }

  const escribir = () => {
    temporizador = null
    const cliente = pendiente
    pendiente = null
    // Si la sesión se cerró entretanto, no se vuelve a escribir lo que se acaba de borrar.
    if (!cliente || usuarioConSesion() !== usuarioId) { sinPendientes(); return }
    enCurso++
    cola = cola.then(() => guardarCombinando(usuarioId, cliente)).then(() => { enCurso--; sinPendientes() })
  }

  /** Para vaciarGuardados: el guardado programado, ahora; y espera a la fila de escrituras. */
  async function terminarYa() {
    if (temporizador) {
      clearTimeout(temporizador)
      escribir()
    }
    await cola
    sinPendientes()
  }

  return {
    persistClient: (cliente) => {
      pendiente = cliente
      conGuardadoPendiente.add(terminarYa)
      if (!temporizador) temporizador = setTimeout(escribir, persistencia.esperaMs)
    },
    restoreClient: async () => (await db.cache_consultas.get(clave))?.cliente,
    removeClient: async () => {
      pendiente = null
      if (temporizador) clearTimeout(temporizador)
      temporizador = null
      void cola.then(sinPendientes) // sale de vaciarGuardados cuando termine lo que ya estaba en curso
      await db.cache_consultas.delete(clave)
    },
  }
}

export type ResultadoRestauracion = 'restaurada' | 'vacia' | 'descartada' | 'no-leida'

/**
 * Restaura la copia del usuario en memoria. Distingue:
 * - 'no-leida':   IndexedDB falló al leer. NO se borra nada: la copia sigue para la próxima
 *                 apertura y las escrituras de esta sesión se combinan con ella.
 * - 'descartada': se leyó algo inválido (corrupto, otra VERSION_CACHE, más de 30 días o
 *                 hydrate falla): se borra, como hasta ahora.
 * Nunca lanza.
 */
export async function restaurarCache(queryClient: QueryClient, usuarioId: number): Promise<ResultadoRestauracion> {
  const clave = claveCache(usuarioId)
  let fila: CacheConsultas | undefined
  try {
    fila = await db.cache_consultas.get(clave)
  } catch (e) {
    console.warn('DORFIN: no se pudo leer la caché de consultas; se conserva', e)
    return 'no-leida'
  }
  if (!fila) return 'vacia'
  const descartar = async (): Promise<ResultadoRestauracion> => {
    await borrarCacheUsuario(usuarioId)
    return 'descartada'
  }
  if (!esCopiaVigente(fila.cliente)) return descartar()
  try {
    hydrate(queryClient, fila.cliente.clientState)
  } catch (e) {
    console.warn('DORFIN: caché de consultas corrupta; se descarta', e)
    return descartar()
  }
  return 'restaurada'
}

export function opcionesPersistencia(
  queryClient: QueryClient,
  usuarioId: number,
): Omit<PersistQueryClientOptions, 'queryClient'> & { queryClient: QueryClient } {
  return {
    queryClient,
    persister: crearPersister(usuarioId),
    maxAge: MAX_EDAD_CACHE_MS,
    buster: String(VERSION_CACHE),
    dehydrateOptions: { shouldDehydrateQuery: debePersistir, shouldDehydrateMutation: () => false },
  }
}

/** Al cerrar sesión o borrar la cuenta. Nunca lanza. */
export async function borrarCacheUsuario(usuarioId: number): Promise<void> {
  try {
    await db.cache_consultas.delete(claveCache(usuarioId))
  } catch {
    // IndexedDB no disponible: no hay nada que borrar.
  }
}

/** Al entrar un usuario: fuera las cachés de cualquier otro. Nunca lanza. */
export async function borrarCachesDeOtros(usuarioId: number): Promise<void> {
  try {
    await db.cache_consultas.where('usuario_id').notEqual(usuarioId).delete()
  } catch {
    // ídem
  }
}

/** Hora (ms) del dato del servidor más reciente que hay en memoria, o null. */
export function horaDatosMasRecientes(queryClient: QueryClient): number | null {
  let max = 0
  for (const q of queryClient.getQueryCache().getAll()) {
    if (q.state.data !== undefined && q.state.dataUpdatedAt > max) max = q.state.dataUpdatedAt
  }
  return max || null
}
