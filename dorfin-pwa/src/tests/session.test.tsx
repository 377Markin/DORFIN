/**
 * Sesión persistente. Servidor simulado con un adaptador de axios: no hay red ni datos reales.
 *
 *  1. El acceso vence y se renueva            → la petición se reintenta y la sesión sigue.
 *  2. Internet se cae durante la renovación   → la sesión NO se cierra (antes sí).
 *  3. La credencial de renovación caducó      → se cierra la sesión, los datos del usuario se conservan.
 *  4. Cerrar sesión voluntariamente           → sigue funcionando, incluso sin red.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { renderHook, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'

import apiClient from '@/lib/api/client'
import { useAuthStore } from '@/lib/stores/authStore'
import { useLogout } from '@/lib/hooks'

const USER = { id: 7, nombre: 'Atleta Prueba', email: 'atleta@example.com' } as any
const HISTORIAL_KEY = 'dorfin-grasa-u7-historial'

type Handler = (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>
let routes: Record<string, Handler>
let calls: string[]

const ok = (config: InternalAxiosRequestConfig, data: unknown): Promise<AxiosResponse> =>
  Promise.resolve({ data, status: 200, statusText: 'OK', headers: {}, config })

const fail = (config: InternalAxiosRequestConfig, status: number): Promise<AxiosResponse> =>
  Promise.reject(new AxiosError('HTTP ' + status, String(status), config, {}, {
    data: { detail: 'x' }, status, statusText: '', headers: {}, config,
  }))

const networkDown = (config: InternalAxiosRequestConfig): Promise<AxiosResponse> =>
  Promise.reject(new AxiosError('Network Error', AxiosError.ERR_NETWORK, config, {}))

const bearer = (c: InternalAxiosRequestConfig) => AxiosHeaders.from(c.headers).get('Authorization')

/** /rutinas solo responde 200 con el token "nuevo". */
const rutinasRequiereTokenNuevo: Handler = (c) =>
  bearer(c) === 'Bearer access-nuevo' ? ok(c, [{ id: 1, nombre: 'Pierna' }]) : fail(c, 401)

beforeEach(() => {
  localStorage.clear()
  calls = []
  routes = {}
  apiClient.defaults.adapter = (config) => {
    const key = `${config.method?.toUpperCase()} ${config.url}`
    calls.push(key)
    const h = routes[key]
    return h ? h(config) : fail(config, 404)
  }
  useAuthStore.getState().setAuth(USER, 'access-vencido', 'refresh-valido')
  localStorage.setItem(HISTORIAL_KEY, JSON.stringify([{ fecha: '2026-12-01', grasa: 15 }]))
})

describe('Escenario 1: el acceso vence y se renueva', () => {
  it('renueva una sola vez, reintenta y mantiene la sesión', async () => {
    routes['GET /rutinas/'] = rutinasRequiereTokenNuevo
    routes['POST /auth/refresh'] = (c) =>
      ok(c, { user: USER, access_token: 'access-nuevo', refresh_token: 'refresh-nuevo', token_type: 'bearer' })

    // Dos peticiones simultáneas con el token vencido → una sola renovación.
    const [a, b] = await Promise.all([apiClient.get('/rutinas/'), apiClient.get('/rutinas/')])

    expect(a.data).toEqual([{ id: 1, nombre: 'Pierna' }])
    expect(b.status).toBe(200)
    expect(calls.filter((c) => c === 'POST /auth/refresh')).toHaveLength(1)
    expect(localStorage.getItem('access_token')).toBe('access-nuevo')
    expect(localStorage.getItem('refresh_token')).toBe('refresh-nuevo')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(useAuthStore.getState().refreshToken).toBe('refresh-nuevo')
  })
})

describe('Escenario 2: internet se cae durante la renovación', () => {
  it('no cierra la sesión ni borra los tokens', async () => {
    routes['GET /rutinas/'] = rutinasRequiereTokenNuevo
    routes['POST /auth/refresh'] = networkDown

    await expect(apiClient.get('/rutinas/')).rejects.toMatchObject({ code: AxiosError.ERR_NETWORK })

    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(localStorage.getItem('refresh_token')).toBe('refresh-valido')
    expect(window.location.pathname).not.toBe('/auth')
  })

  it('al volver la conexión, renueva y continúa sin pedir contraseña', async () => {
    routes['GET /rutinas/'] = rutinasRequiereTokenNuevo
    routes['POST /auth/refresh'] = networkDown
    await expect(apiClient.get('/rutinas/')).rejects.toBeTruthy()

    routes['POST /auth/refresh'] = (c) =>
      ok(c, { user: USER, access_token: 'access-nuevo', refresh_token: 'refresh-nuevo', token_type: 'bearer' })
    const r = await apiClient.get('/rutinas/')
    expect(r.status).toBe(200)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it.each([500, 502, 503, 429])('un %i en la renovación tampoco cierra la sesión', async (status) => {
    routes['GET /rutinas/'] = rutinasRequiereTokenNuevo
    routes['POST /auth/refresh'] = (c) => fail(c, status)
    await expect(apiClient.get('/rutinas/')).rejects.toBeTruthy()
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(localStorage.getItem('refresh_token')).toBe('refresh-valido')
  })
})

describe('Escenario 3: la credencial de renovación caducó de verdad', () => {
  it('cierra la sesión pero conserva historial y datos del usuario', async () => {
    routes['GET /rutinas/'] = rutinasRequiereTokenNuevo
    routes['POST /auth/refresh'] = (c) => fail(c, 401)

    await expect(apiClient.get('/rutinas/')).rejects.toBeTruthy()

    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(localStorage.getItem('access_token')).toBeNull()
    expect(localStorage.getItem('refresh_token')).toBeNull()
    expect(localStorage.getItem(HISTORIAL_KEY)).not.toBeNull()
  })
})

describe('Credenciales incorrectas en el login', () => {
  it('un 401 en /auth/login no intenta renovar ni redirige', async () => {
    useAuthStore.getState().clearAuth()
    routes['POST /auth/login'] = (c) => fail(c, 401)
    await expect(apiClient.post('/auth/login', { email: 'x@example.com', contrasena: 'mal' }))
      .rejects.toMatchObject({ response: { status: 401 } })
    expect(calls).toEqual(['POST /auth/login'])
  })
})

describe('Cerrar sesión mientras hay una renovación en curso', () => {
  it('la respuesta tardía de /auth/refresh no vuelve a iniciar la sesión', async () => {
    routes['GET /rutinas/'] = rutinasRequiereTokenNuevo
    let responderRefresh!: () => void
    routes['POST /auth/refresh'] = (c) => new Promise((resolve) => {
      responderRefresh = () => resolve({
        data: { user: USER, access_token: 'access-nuevo', refresh_token: 'refresh-nuevo', token_type: 'bearer' },
        status: 200, statusText: 'OK', headers: {}, config: c,
      })
    })

    const peticion = apiClient.get('/rutinas/').then(() => 'ok', () => 'rechazada')
    await waitFor(() => expect(calls).toContain('POST /auth/refresh'))

    // El usuario pulsa «Cerrar sesión» antes de que llegue la respuesta.
    useAuthStore.getState().clearAuth()
    responderRefresh()

    expect(await peticion).toBe('rechazada')
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(useAuthStore.getState().user).toBeNull()
    expect(localStorage.getItem('access_token')).toBeNull()
    expect(localStorage.getItem('refresh_token')).toBeNull()
    expect(calls.filter((c) => c === 'GET /rutinas/')).toHaveLength(1) // no se reintenta
  })
})

describe('Escenario 4: cerrar sesión voluntariamente', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  )

  it.each([
    ['con red', (c: InternalAxiosRequestConfig) => ok(c, { message: 'Sesión cerrada' })],
    ['sin red', networkDown],
  ])('borra la sesión %s y conserva los datos', async (_, handler) => {
    routes['POST /auth/logout'] = handler
    const { result } = renderHook(() => useLogout(), { wrapper })

    act(() => result.current.mutate())

    await waitFor(() => expect(useAuthStore.getState().isAuthenticated).toBe(false))
    expect(localStorage.getItem('access_token')).toBeNull()
    expect(localStorage.getItem('refresh_token')).toBeNull()
    expect(localStorage.getItem(HISTORIAL_KEY)).not.toBeNull()
  })
})
