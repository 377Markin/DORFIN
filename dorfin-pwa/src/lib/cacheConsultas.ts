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
import type { Query, QueryClient } from '@tanstack/react-query'
import type { PersistedClient, Persister, PersistQueryClientOptions } from '@tanstack/react-query-persist-client'
import { db } from '@/lib/db'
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
export const HUELLA_API = 'ff712399580f'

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

export function crearPersister(usuarioId: number): Persister {
  const clave = claveCache(usuarioId)
  let pendiente: PersistedClient | null = null
  let temporizador: ReturnType<typeof setTimeout> | null = null

  const escribir = async () => {
    temporizador = null
    const cliente = pendiente
    pendiente = null
    // Si la sesión se cerró entretanto, no se vuelve a escribir lo que se acaba de borrar.
    if (!cliente || usuarioConSesion() !== usuarioId) return
    try {
      await db.cache_consultas.put({ clave, usuario_id: usuarioId, cliente: limpiar(cliente) })
    } catch (e) {
      console.warn('DORFIN: no se pudo guardar la caché de consultas', e)
    }
  }

  return {
    persistClient: (cliente) => {
      pendiente = cliente
      if (!temporizador) temporizador = setTimeout(escribir, persistencia.esperaMs)
    },
    restoreClient: async () => (await db.cache_consultas.get(clave))?.cliente,
    removeClient: async () => {
      pendiente = null
      if (temporizador) clearTimeout(temporizador)
      temporizador = null
      await db.cache_consultas.delete(clave)
    },
  }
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
