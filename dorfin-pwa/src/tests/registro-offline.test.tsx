/**
 * Diagnóstico del registro de series sin conexión (docs/arquitectura/registro-offline.md).
 *
 * Estas pruebas describen el comportamiento de HOY (main, 8bb448a), no el deseado:
 * pasan porque el problema existe. En la fase 2 se invertirán para comprobar la corrección.
 * Servidor simulado con un adaptador de axios: sin red ni datos reales.
 *
 *  1. Servidor dormido ~60 s  → el POST se corta a los 15 s, no se reintenta y la serie se pierde.
 *  2. Timeout con guardado "fantasma" → el servidor sí guardó, la app dice error y al
 *     repetir se duplica la serie.
 *  3. Modo avión con evento `offline` → la mutación queda en pausa solo en memoria:
 *     si iOS cierra la app, la serie desaparece.
 *  4. Sin red sin evento `offline` (wifi del gimnasio sin salida) → error inmediato, sin reintento.
 *  5. Nada de la serie ni del entrenamiento en curso se guarda en el teléfono.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { render, screen, fireEvent, renderHook, act, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'

import apiClient from '@/lib/api/client'
import { createQueryClient, REQUEST_TIMEOUT_MS } from '@/lib/queryClient'
import { useAuthStore } from '@/lib/stores/authStore'
import { useWorkoutStore } from '@/lib/stores/workoutStore'
import { useCreateLog } from '@/lib/hooks'
import EjercicioPage from '@/pages/EjercicioPage'
import type { TrainingLogCreate } from '@/types'

// ── Servidor simulado ─────────────────────────────────────────
type Fila = TrainingLogCreate & { id: number }
let bd: Fila[]
let posts: number
let postHandler: (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>

const ok = (config: InternalAxiosRequestConfig, data: unknown, status = 200): Promise<AxiosResponse> =>
  Promise.resolve({ data, status, statusText: 'OK', headers: {}, config })
const notFound = (config: InternalAxiosRequestConfig) =>
  Promise.reject(new AxiosError('HTTP 404', '404', config, {}, { data: {}, status: 404, statusText: '', headers: {}, config }))
const timeout = (config: InternalAxiosRequestConfig) => new AxiosError('timeout of 15000ms exceeded', AxiosError.ECONNABORTED, config)
const sinRed = (config: InternalAxiosRequestConfig) => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)

/** Guarda la fila en la "BD" como lo haría create_log (sin comprobar duplicados). */
const guardar = (config: InternalAxiosRequestConfig) => {
  const fila = { ...(JSON.parse(config.data) as TrainingLogCreate), id: bd.length + 1 }
  bd.push(fila)
  return fila
}

const SERIE: TrainingLogCreate = {
  ejercicio_id: 3, series: 1, repeticiones: '8', rir: 2, descanso: '90s', anotaciones: '100',
}

beforeEach(() => {
  localStorage.clear()
  bd = []
  posts = 0
  postHandler = (c) => ok(c, guardar(c), 201)
  apiClient.defaults.adapter = (config) => {
    if (config.method === 'post' && config.url === '/training-logs/') { posts++; return postHandler(config) }
    if (config.url?.includes('/historial')) return ok(config, { ejercicio_nombre: 'Sentadilla', logs: [] })
    return notFound(config) // /training-logs/ultimo/3 → sin registro previo
  }
  useAuthStore.getState().setAuth({ id: 7, nombre: 'Atleta', email: 'a@example.com' } as any, 'tok', 'ref')
  useWorkoutStore.getState().resetWorkout()
})

afterEach(() => {
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

const conProveedor = (qc: QueryClient) => ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={qc}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
)

function abrirEjercicio(qc: QueryClient) {
  const exercise = { id: 3, nombre: 'Sentadilla', musculo: 'Pierna' }
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[{ pathname: '/ejercicio/3', state: { exercise, series: 4, rutinaId: 1, descanso: 90 } }]}>
        <Routes><Route path="/ejercicio/:id" element={<EjercicioPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/**
 * handleCompleteSet hace `await mutateAsync()` sin try/catch: cuando el guardado falla,
 * la promesa del onClick se rechaza sin que nadie la capture. Se recoge aquí para que no
 * tumbe la suite y para dejar constancia de que ocurre.
 */
function capturarRechazosSinManejar() {
  const rechazos: unknown[] = []
  const handler = (e: unknown) => { rechazos.push(e) }
  process.on('unhandledRejection', handler)
  return { rechazos, soltar: () => process.off('unhandledRejection', handler) }
}

// ── 1. Servidor dormido ───────────────────────────────────────
describe('1. Render dormido ~60 s al completar una serie', () => {
  it('HOY: un solo intento cortado a los 15 s, sin reintento; la serie no llega a la BD', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    const t0 = Date.now()
    postHandler = (c) => new Promise((resolve, reject) => {
      const despierta = 60000 - (Date.now() - t0)
      if (despierta < REQUEST_TIMEOUT_MS) setTimeout(() => resolve(ok(c, guardar(c), 201)), Math.max(despierta, 0))
      else setTimeout(() => reject(timeout(c)), REQUEST_TIMEOUT_MS)
    })

    const qc = createQueryClient() // la misma configuración que producción
    const { result } = renderHook(() => useCreateLog(), { wrapper: conProveedor(qc) })
    act(() => { result.current.mutate(SERIE) })

    await act(() => vi.advanceTimersByTimeAsync(180000)) // 3 min: el servidor ya despertó hace rato
    expect(result.current.isError).toBe(true)
    expect(posts).toBe(1)   // las queries reintentan 7 veces; las mutaciones, 0
    expect(bd).toHaveLength(0)
  })

  it('HOY: la pantalla marca la serie como hecha aunque no se guardó, y no avanza', async () => {
    postHandler = (c) => Promise.reject(timeout(c))
    const { rechazos, soltar } = capturarRechazosSinManejar()
    try {
      abrirEjercicio(createQueryClient())
      fireEvent.click(await screen.findByText('Saltar aproximación'))
      fireEvent.click(await screen.findByText('Completar serie', {}, { timeout: 3000 }))

      await waitFor(() => expect(posts).toBe(1))
      await screen.findByText('Completar serie') // el botón vuelve a estar disponible
      const estado = useWorkoutStore.getState()
      expect(estado.activeExercise?.sets[0].completada).toBe(true) // barra de progreso: 1 de 4
      expect(bd).toHaveLength(0)                                    // servidor: 0
      expect(estado.restTimerActive).toBe(false)                    // no arranca el descanso ni pasa a la serie 2
      await waitFor(() => expect(rechazos).toHaveLength(1))
    } finally {
      soltar()
    }
  })
})

// ── 2. Guardado fantasma y duplicados ─────────────────────────
describe('2. El servidor guarda pero la respuesta llega tarde (timeout)', () => {
  it('HOY: la app dice "error", el usuario repite y la serie queda duplicada', async () => {
    // 1.er POST: Render despierta, create_log hace commit, pero el cliente ya cortó a los 15 s.
    postHandler = (c) => {
      if (posts === 1) { guardar(c); return Promise.reject(timeout(c)) }
      return ok(c, guardar(c), 201)
    }
    const { soltar } = capturarRechazosSinManejar()
    try {
      abrirEjercicio(createQueryClient())
      fireEvent.click(await screen.findByText('Saltar aproximación'))
      fireEvent.click(await screen.findByText('Completar serie', {}, { timeout: 3000 }))
      await waitFor(() => expect(posts).toBe(1))
      fireEvent.click(await screen.findByText('Completar serie')) // lo natural tras ver el error

      await waitFor(() => expect(posts).toBe(2))
      await waitFor(() => expect(bd).toHaveLength(2))
      const sinId = bd.map(({ id: _id, ...resto }) => resto)
      expect(sinId[0]).toEqual(sinId[1]) // la misma serie, dos filas: nada las distingue
    } finally {
      soltar()
    }
  })
})

// ── 3. Modo avión (el navegador avisa con el evento offline) ──
describe('3. Modo avión con evento offline', () => {
  it('HOY: la mutación queda en pausa (spinner sin fin), solo en memoria', async () => {
    onlineManager.setOnline(false)
    const qc = createQueryClient()
    const { result } = renderHook(() => useCreateLog(), { wrapper: conProveedor(qc) })
    act(() => { result.current.mutate(SERIE) })

    await waitFor(() => expect(result.current.isPaused).toBe(true))
    expect(result.current.isPending).toBe(true) // el botón muestra el spinner y está desactivado
    expect(posts).toBe(0)
    // Nada en el teléfono: ninguna clave de localStorage contiene la serie.
    const todo = Object.keys(localStorage).map((k) => localStorage.getItem(k)).join('\n')
    expect(todo).not.toContain('"repeticiones"')

    // iOS cierra la PWA en segundo plano → al reabrir, un QueryClient nuevo no sabe nada de ella.
    const reabierta = createQueryClient()
    expect(reabierta.getMutationCache().getAll()).toHaveLength(0)
  })

  it('HOY: si la app sigue abierta y vuelve la red, se envía una vez', async () => {
    onlineManager.setOnline(false)
    const qc = createQueryClient()
    const { result } = renderHook(() => useCreateLog(), { wrapper: conProveedor(qc) })
    act(() => { result.current.mutate(SERIE) })
    await waitFor(() => expect(result.current.isPaused).toBe(true))

    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(posts).toBe(1)
    expect(bd).toHaveLength(1)
  })
})

// ── 4. Sin red, pero el navegador cree que hay conexión ───────
describe('4. Wifi sin salida / sin cobertura (navigator sigue "online")', () => {
  it('HOY: error inmediato y ningún reintento', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    postHandler = (c) => Promise.reject(sinRed(c))
    const qc = createQueryClient()
    const { result } = renderHook(() => useCreateLog(), { wrapper: conProveedor(qc) })
    act(() => { result.current.mutate(SERIE) })

    await act(() => vi.advanceTimersByTimeAsync(120000))
    expect(result.current.isError).toBe(true)
    expect(posts).toBe(1)
    expect(bd).toHaveLength(0)
  })
})

// ── 5. Qué se guarda en el teléfono ───────────────────────────
describe('5. Datos en localStorage durante un entrenamiento', () => {
  it('HOY: tras completar una serie con éxito solo hay credenciales; nada de series ni progreso', async () => {
    abrirEjercicio(createQueryClient())
    fireEvent.click(await screen.findByText('Saltar aproximación'))
    fireEvent.click(await screen.findByText('Completar serie', {}, { timeout: 3000 }))
    await waitFor(() => expect(bd).toHaveLength(1))

    expect(Object.keys(localStorage).sort()).toEqual(['access_token', 'dorfin-auth', 'refresh_token'])
    // workoutStore no usa persist: ejercicio activo, series y descanso viven solo en memoria.
    expect(localStorage.getItem('dorfin-auth')).not.toContain('activeExercise')
  })
})
