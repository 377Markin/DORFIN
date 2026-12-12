/**
 * Arranque en frío del backend (Render se duerme y tarda ~40 s en despertar).
 * Medido: con la configuración anterior (retry: 1, timeout 15 s) la app se rendía a los
 * ~31 s y la pantalla quedaba vacía hasta recargar. Servidor simulado; sin red real.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import apiClient, { warmUpApi } from '@/lib/api/client'
import { createQueryClient, isTransient, shouldRetryQuery, REQUEST_TIMEOUT_MS } from '@/lib/queryClient'
import { useAuthStore } from '@/lib/stores/authStore'
import EjercicioPage from '@/pages/EjercicioPage'

const ok = (config: InternalAxiosRequestConfig, data: unknown) =>
  Promise.resolve({ data, status: 200, statusText: 'OK', headers: {}, config })
const httpError = (config: InternalAxiosRequestConfig, status: number) =>
  new AxiosError('HTTP ' + status, String(status), config, {}, { data: {}, status, statusText: '', headers: {}, config })

/** Servidor dormido hasta `despiertaEn` ms: cada petición antes de eso agota el timeout. */
function servidorDormido(despiertaEn: number) {
  const t0 = Date.now()
  apiClient.defaults.adapter = (config) => {
    const restante = despiertaEn - (Date.now() - t0)
    if (restante <= 0) return ok(config, [{ id: 1, nombre: 'Pierna' }])
    // Render retiene la conexión mientras arranca: responde al despertar o corta el timeout del cliente.
    return new Promise((resolve, reject) => {
      if (restante < REQUEST_TIMEOUT_MS) setTimeout(() => resolve(ok(config, [{ id: 1, nombre: 'Pierna' }])), restante)
      else setTimeout(() => reject(new AxiosError('timeout', AxiosError.ECONNABORTED, config)), REQUEST_TIMEOUT_MS)
    })
  }
}

describe('Qué errores se reintentan', () => {
  const cfg = {} as InternalAxiosRequestConfig
  it.each([
    ['sin red', new AxiosError('Network Error', AxiosError.ERR_NETWORK, cfg), true],
    ['timeout', new AxiosError('timeout', AxiosError.ECONNABORTED, cfg), true],
    ['502 (Render arrancando)', httpError(cfg, 502), true],
    ['503', httpError(cfg, 503), true],
    ['429', httpError(cfg, 429), true],
    ['404', httpError(cfg, 404), false],
    ['403', httpError(cfg, 403), false],
    ['422', httpError(cfg, 422), false],
  ])('%s → reintentar: %s', (_, err, esperado) => {
    expect(isTransient(err)).toBe(esperado)
    expect(shouldRetryQuery(0, err)).toBe(esperado)
  })
})

describe('Servidor dormido 40 s', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }))
  afterEach(() => vi.useRealTimers())

  const pedir = (qc: QueryClient) => qc.fetchQuery({ queryKey: ['rutinas'], queryFn: async () => (await apiClient.get('/rutinas/')).data })

  it('control: la configuración anterior (retry: 1) se rendía antes de que despertara', async () => {
    servidorDormido(40000)
    const anterior = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })
    const p = pedir(anterior).then(() => 'ok', () => 'falló')
    await vi.advanceTimersByTimeAsync(60000)
    expect(await p).toBe('falló')
  })

  it.each([40000, 75000, 110000])('la nueva configuración espera a que despierte (%i ms)', async (ms) => {
    servidorDormido(ms)
    const p = pedir(createQueryClient())
    await vi.advanceTimersByTimeAsync(ms + 20000)
    await expect(p).resolves.toEqual([{ id: 1, nombre: 'Pierna' }])
  })

  it('un 404 no se reintenta (no hace esperar al usuario)', async () => {
    let llamadas = 0
    apiClient.defaults.adapter = (config) => { llamadas++; return Promise.reject(httpError(config, 404)) }
    const p = pedir(createQueryClient()).catch((e) => e)
    await vi.advanceTimersByTimeAsync(60000)
    expect((await p).response.status).toBe(404)
    expect(llamadas).toBe(1)
  })
})

describe('Despertar la API al abrir la app', () => {
  it('hace GET / sin cabeceras propias (sin preflight CORS) y nunca lanza error', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(warmUpApi(fetchMock as unknown as typeof fetch)).resolves.toBeUndefined()
    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/$/)
    expect(init.method).toBe('GET')
    expect(init.headers).toBeUndefined()
  })
})

describe('Pantalla del ejercicio', () => {
  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().setAuth({ id: 7, nombre: 'Atleta', email: 'a@example.com' } as any, 'tok', 'ref')
  })

  it('si el historial falla, deja registrar la primera serie igualmente', async () => {
    apiClient.defaults.adapter = (config) => {
      if (config.url?.includes('/historial')) return Promise.reject(httpError(config, 500))
      if (config.url?.startsWith('/training-logs/ultimo/')) return Promise.reject(httpError(config, 404))
      return Promise.reject(httpError(config, 404))
    }
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const exercise = { id: 3, nombre: 'Sentadilla', musculo: 'Pierna' }
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[{ pathname: '/ejercicio/3', state: { exercise, series: 4, rutinaId: 1 } }]}>
          <Routes><Route path="/ejercicio/:id" element={<EjercicioPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByText('Saltar aproximación'))
    // Los controles de peso/reps solo aparecen cuando el ejercicio se ha inicializado.
    expect(await screen.findByText('Peso (KG)', {}, { timeout: 3000 })).toBeInTheDocument()
  })
})
