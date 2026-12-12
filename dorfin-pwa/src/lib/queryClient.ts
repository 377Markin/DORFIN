import { QueryClient } from '@tanstack/react-query'
import type { AxiosError } from 'axios'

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
  return failureCount < MAX_RETRIES && isTransient(error)
}

export function retryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 8000)
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetryQuery,
        retryDelay,
        // Si algo falló, se vuelve a pedir al volver a la app (iOS suspende la PWA en segundo plano).
        refetchOnWindowFocus: (query) => query.state.status === 'error',
        staleTime: 1000 * 60 * 2,
      },
    },
  })
}
