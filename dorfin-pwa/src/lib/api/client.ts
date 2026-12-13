import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios'
import { useAuthStore } from '@/lib/stores/authStore'
import { onlineManager } from '@tanstack/react-query'
import { REQUEST_TIMEOUT_MS } from '@/lib/queryClient'
import { navegadorSinRed, useRedStore } from '@/lib/red'

const BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8000'

export const apiClient = axios.create({
  baseURL: BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: REQUEST_TIMEOUT_MS,
})

/**
 * Despierta el backend en cuanto se abre la app, en paralelo a la carga de la interfaz.
 * GET / es una petición "simple" (sin cabeceras propias): no necesita preflight CORS.
 * Si el teléfono sabe que no hay red, no sale nada: se despierta al volver la red.
 */
export function warmUpApi(fetchImpl: typeof fetch = fetch): Promise<unknown> {
  if (navegadorSinRed()) {
    window.addEventListener('online', () => { void warmUpApi(fetchImpl) }, { once: true })
    return Promise.resolve(undefined)
  }
  // Además dice pronto si hay salida a internet (para el indicador «Sin conexión»): si la
  // petición ni siquiera llega, fetch rechaza. Render dormido no rechaza: tarda en responder.
  return fetchImpl(`${BASE_URL}/`, { method: 'GET', cache: 'no-store' }).then(
    () => { useRedStore.setState({ sinRespuesta: false }) },
    () => { useRedStore.setState({ sinRespuesta: true }) },
  )
}

/** Comprueba si ya hay salida a internet (actualiza sinRespuesta por los interceptores). */
export function comprobarConexion(): Promise<void> {
  return apiClient.get('/', { timeout: 10000 }).then(() => undefined, () => undefined)
}

/** Error de axios para una petición que no llegó a salir porque no hay red. */
export const errorSinRed = (config?: InternalAxiosRequestConfig) =>
  new AxiosError('Sin conexión', AxiosError.ERR_NETWORK, config)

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

// ── Request interceptor: sin red no sale nada ─────────────────
// Con navigator.onLine === false no se intenta la red (ni consultas ni envíos de la cola):
// la petición falla al instante como «sin red» y TanStack espera a que vuelva.
apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (navegadorSinRed()) {
    onlineManager.setOnline(false)
    throw errorSinRed(config)
  }
  return config
})

// ── Request interceptor: adjuntar access token ────────────────
apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = localStorage.getItem('access_token')
  if (token && config.headers && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// ── Request interceptor: zona horaria del teléfono ────────────
// El servidor corre en UTC: con esta cabecera calcula «hoy» y «esta semana» como el usuario
// (docs/arquitectura/zona-horaria.md). Sin zona conocida no se envía y el servidor usa
// America/Bogota. warmUpApi usa fetch directamente: sigue siendo una petición simple.
export const CABECERA_ZONA_HORARIA = 'X-Zona-Horaria'

export function zonaHorariaDelTelefono(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
  } catch {
    return undefined
  }
}

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const zona = zonaHorariaDelTelefono()
  if (zona && config.headers) config.headers.set(CABECERA_ZONA_HORARIA, zona)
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
  (response) => {
    if (useRedStore.getState().sinRespuesta) useRedStore.setState({ sinRespuesta: false })
    return response
  },
  async (error: AxiosError) => {
    // Para el indicador «Sin conexión»: sin respuesta y no por timeout (Render despertando).
    if (error.response) useRedStore.setState({ sinRespuesta: false })
    else if (error.code === AxiosError.ERR_NETWORK) useRedStore.setState({ sinRespuesta: true })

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
