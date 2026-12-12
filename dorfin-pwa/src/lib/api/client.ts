import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios'
import { useAuthStore } from '@/lib/stores/authStore'
import { REQUEST_TIMEOUT_MS } from '@/lib/queryClient'

const BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8000'

export const apiClient = axios.create({
  baseURL: BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: REQUEST_TIMEOUT_MS,
})

/**
 * Despierta el backend en cuanto se abre la app, en paralelo a la carga de la interfaz.
 * GET / es una petición "simple" (sin cabeceras propias): no necesita preflight CORS.
 */
export function warmUpApi(fetchImpl: typeof fetch = fetch) {
  return fetchImpl(`${BASE_URL}/`, { method: 'GET', cache: 'no-store' }).catch(() => undefined)
}

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean; _skipAuthRefresh?: boolean }

// Endpoints en los que un 401 significa "credenciales incorrectas", no "token vencido".
// Nunca deben disparar una renovación ni una redirección.
const AUTH_ENDPOINTS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/google', '/auth/apple',
  '/auth/check-email', '/auth/solicitar-reset', '/auth/confirmar-reset']

const isAuthEndpoint = (url?: string) => !!url && AUTH_ENDPOINTS.some((p) => url.endsWith(p))

/**
 * Cierra la sesión por credencial caducada. Solo borra credenciales:
 * historial, rutinas y medidas (otras claves de localStorage) se conservan.
 * Al poner isAuthenticated=false, ProtectedRoute lleva a /auth sin recargar la página.
 */
export function expireSession() {
  useAuthStore.getState().clearAuth()
}

// ── Request interceptor: adjuntar access token ────────────────
apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = localStorage.getItem('access_token')
  if (token && config.headers && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// ── Renovación de sesión (una sola a la vez) ──────────────────
let refreshInFlight: Promise<string> | null = null

/** true solo si el servidor rechazó la credencial de renovación. */
export const isCredentialRejected = (err: unknown) => {
  const status = (err as AxiosError)?.response?.status
  return status === 401 || status === 403
}

export function refreshSession(): Promise<string> {
  if (refreshInFlight) return refreshInFlight

  const refreshToken = localStorage.getItem('refresh_token')
  if (!refreshToken) {
    const err = Object.assign(new Error('Sin refresh token'), { response: { status: 401 } })
    return Promise.reject(err)
  }

  refreshInFlight = apiClient
    .post('/auth/refresh', { refresh_token: refreshToken }, {
      _skipAuthRefresh: true,
      timeout: 20000,
    } as RetriableConfig)
    .then(({ data }) => {
      // Si mientras tanto se cerró sesión (o cambió de cuenta), la respuesta llega tarde:
      // se descarta para no volver a iniciar la sesión.
      if (localStorage.getItem('refresh_token') !== refreshToken || !useAuthStore.getState().isAuthenticated) {
        throw new Error('Sesión cerrada durante la renovación')
      }
      const { user, access_token, refresh_token } = data
      useAuthStore.getState().setAuth(user, access_token, refresh_token)
      return access_token as string
    })
    .finally(() => {
      refreshInFlight = null
    })

  return refreshInFlight
}

// ── Response interceptor: 401 → renovar y reintentar ──────────
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetriableConfig | undefined

    if (
      error.response?.status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      originalRequest._skipAuthRefresh ||
      isAuthEndpoint(originalRequest.url)
    ) {
      return Promise.reject(error)
    }

    originalRequest._retry = true

    let newToken: string
    try {
      newToken = await refreshSession()
    } catch (refreshError) {
      // Solo se cierra la sesión si el servidor dijo que la credencial ya no vale.
      // Sin red, timeout, 5xx o 429: se conservan los tokens y se reintenta más tarde.
      if (isCredentialRejected(refreshError)) expireSession()
      return Promise.reject(refreshError)
    }

    originalRequest.headers.Authorization = `Bearer ${newToken}`
    return apiClient(originalRequest)
  }
)

export default apiClient
