import { QueryClient } from '@tanstack/react-query'
import type { AxiosError } from 'axios'
import { navegadorSinRed } from '@/lib/red'

/**
 * El backend (Render, plan gratuito) se duerme tras un rato sin tráfico y tarda
 * ~40 s o más en despertar. Con retry: 1 y timeout de 15 s la app se rendía a los
 * ~31 s y no volvía a intentarlo: la pantalla se quedaba vacía hasta recargar.
 *
 * Ahora: se reintenta solo lo que puede arreglarse esperando (sin red, timeout, 5xx,
 * 408, 429) durante ~2 min; los 4xx de verdad (404, 403…) no se reintentan.
 */
export const MAX_RETRIES = 7
export const REQUEST_TIMEOUT_MS = 15000

export function isTransient(error: unknown): boolean {
  const status = (error as AxiosError)?.response?.status
  if (status === undefined) return true // sin respuesta: red caída, timeout, servidor arrancando
  return status >= 500 || status === 408 || status === 429
}

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  // En modo avión no se reintenta: la pantalla pasa enseguida a lo guardado o a «sin conexión»,
  // y la consulta se vuelve a pedir sola al volver la red (refetchOnReconnect).
  if (navegadorSinRed()) return false
  return failureCount < MAX_RETRIES && isTransient(error)
}

export function retryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 8000)
}

/**
 * Las consultas no se borran de memoria: si una que nadie mira se borrara, desaparecería
 * también de la copia del teléfono en la siguiente escritura. La edad máxima (30 días) la
 * aplica cacheConsultas al guardar y al restaurar.
 * Ojo: NO usar 30 días en ms: pasa de 2^31−1 y setTimeout lo convierte en ~1 ms (se borraría
 * todo al instante). TanStack trata Infinity como «nunca».
 */
export const GC_TIME_MS = Infinity

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // offlineFirst: lo guardado se muestra ya y la consulta se intenta una vez; si no hay
        // red, los reintentos esperan a que vuelva (docs/arquitectura/lectura-offline.md).
        // Con navigator.onLine === false el interceptor de axios corta la petición sin salir.
        networkMode: 'offlineFirst',
        gcTime: GC_TIME_MS,
        retry: shouldRetryQuery,
        retryDelay,
        // Al volver a la app (iOS suspende la PWA en segundo plano) se vuelve a pedir lo vencido,
        // y lo que falló (también vence). Antes solo lo que falló: un dato viejo pero correcto
        // (p. ej. la racha del backend anterior) se quedaba en pantalla. Lo que no ha vencido no
        // se vuelve a pedir: no hay más peticiones a Render que las necesarias.
        refetchOnWindowFocus: true,
        staleTime: 1000 * 60 * 2,
      },
    },
  })
}
