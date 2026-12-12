/**
 * Lectura sin conexión — DIAGNÓSTICO (docs/arquitectura/lectura-offline.md, fase 1).
 *
 * Estas pruebas describen el comportamiento DE HOY: pasan porque el problema existe.
 * En la fase 2 se invertirán para que fallen con este código y pasen con el nuevo.
 *
 * «Cerrar la app» = desmontar todo y crear un QueryClient nuevo (lo que hace iOS al matar
 * la PWA: se pierde la memoria; quedan localStorage e IndexedDB).
 * «Reabrir sin red» tiene dos variantes, porque TanStack Query v5 no lee navigator.onLine
 * al arrancar (parte de «online» y solo cambia con los eventos online/offline):
 *   A. iOS en modo avión sin evento `offline` (lo habitual al abrir la app ya sin red):
 *      cada consulta lo intenta, falla con «Network Error» y reintenta ~40 s.
 *   B. Con evento `offline` (se pierde la red con la app abierta): las consultas quedan
 *      en pausa y no hacen nada.
 * Servidor simulado con un adaptador de axios; sin red ni datos reales.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { QueryClientProvider, onlineManager, type QueryClient } from '@tanstack/react-query'
import { render, screen, cleanup, act } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import apiClient, { warmUpApi } from '@/lib/api/client'
import { createQueryClient } from '@/lib/queryClient'
import { useAuthStore } from '@/lib/stores/authStore'
import { useWorkoutStore } from '@/lib/stores/workoutStore'
import RutinasPage from '@/pages/RutinasPage'
import RutinaDetailPage from '@/pages/RutinaDetailPage'
import EjercicioPage from '@/pages/EjercicioPage'
import HomePage from '@/pages/HomePage'

// ── Servidor simulado ─────────────────────────────────────────
const RUTINAS = [{ id: 1, usuario_id: 7, nombre: 'Pierna pesada', dia: 1, completado_hoy: false }]
const EJERCICIOS = [{ id: 3, rutina_id: 1, nombre: 'Sentadilla', musculo: 'Pierna', series: 4, descanso: 90, rir_objetivo: [2, 2, 1, 1] }]
const HISTORIAL = { ejercicio_nombre: 'Sentadilla', logs: [{ fecha: '2026-12-10', peso: 102.5, repeticiones: 5, rir: 2, series: 1 }] }
const ULTIMO = { id: 9, usuario_id: 7, ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '102.5', fecha: '2026-12-10' }

const ok = (config: InternalAxiosRequestConfig, data: unknown): Promise<AxiosResponse> =>
  Promise.resolve({ data, status: 200, statusText: 'OK', headers: {}, config })
const sinRed = (config: InternalAxiosRequestConfig) => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)

let peticiones: string[]

function servidorConRed() {
  apiClient.defaults.adapter = (config) => {
    peticiones.push(`${config.method?.toUpperCase()} ${config.url}`)
    const url = config.url ?? ''
    if (url === '/rutinas/') return ok(config, RUTINAS)
    if (url === '/rutinas/1') return ok(config, RUTINAS[0])
    if (url === '/rutinas/1/ejercicios/') return ok(config, EJERCICIOS)
    if (url.includes('/historial/semanal')) return ok(config, [])
    if (url.includes('/historial')) return ok(config, HISTORIAL)
    if (url === '/training-logs/ultimo/3') return ok(config, ULTIMO)
    if (url === '/training-logs/streak') return ok(config, { racha: 5, dias_entrenados: 12 })
    return ok(config, [])
  }
}

function servidorSinRed() {
  peticiones = []
  apiClient.defaults.adapter = (config) => {
    peticiones.push(`${config.method?.toUpperCase()} ${config.url}`)
    return Promise.reject(sinRed(config))
  }
}

/** La pantalla tal como la monta App, con el QueryClient que se le pase. */
function abrir(qc: QueryClient, entrada: string | { pathname: string; state: unknown }) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entrada]}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/rutinas" element={<RutinasPage />} />
          <Route path="/rutinas/:id" element={<RutinaDetailPage />} />
          <Route path="/ejercicio/:id" element={<EjercicioPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** Carga con red y «cierra» la app: desmonta y tira el QueryClient. */
async function cargarConRedYCerrar(entrada: Parameters<typeof abrir>[1], textoEsperado: string | RegExp) {
  servidorConRed()
  const qc = createQueryClient()
  abrir(qc, entrada)
  expect((await screen.findAllByText(textoEsperado)).length).toBeGreaterThan(0)
  cleanup()
  qc.clear()
  useWorkoutStore.getState().resetWorkout()
}

const ejercicioDesdeRutina = {
  pathname: '/ejercicio/3',
  state: { exercise: { id: 3, nombre: 'Sentadilla', musculo: 'Pierna', descripcion: '' }, series: 4, rutinaId: '1', descanso: 90, rir_objetivo: [2, 2, 1, 1] },
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('dorfin-consent', JSON.stringify({ state: { acceptedTerms: true, acceptedPrivacy: true, acceptedAt: '2026-12-01T00:00:00Z' }, version: 0 }))
  peticiones = []
  onlineManager.setOnline(true)
  useAuthStore.getState().setAuth({ id: 7, nombre: 'Atleta', email: 'atleta@example.com' } as any, 'tok', 'ref')
  useWorkoutStore.getState().resetWorkout()
})

afterEach(() => {
  cleanup()
  onlineManager.setOnline(true)
  useWorkoutStore.getState().resetWorkout()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Avanza el reloj falso lo bastante para que se agoten los 7 reintentos (~39 s) y algo más. */
async function esperarReintentos(ms = 120000) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
}

// ─────────────────────────────────────────────────────────────
describe('Hoy: reabrir sin red tras cargar con red (variante A, sin evento offline)', () => {
  it('A1. Rutinas: la lista queda vacía; ni rutinas ni «Sin rutinas aún»', async () => {
    await cargarConRedYCerrar('/rutinas', 'Pierna pesada')

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    servidorSinRed()
    abrir(createQueryClient(), '/rutinas')
    await esperarReintentos()

    expect(screen.queryByText('Pierna pesada')).not.toBeInTheDocument()
    expect(screen.queryByText('Sin rutinas aún')).not.toBeInTheDocument() // ni siquiera dice por qué
    // 1 intento + 7 reintentos de GET /rutinas/, todos contra una red que no existe.
    expect(peticiones.filter((p) => p === 'GET /rutinas/')).toHaveLength(8)
    // Nada de lo cargado antes se guardó en el teléfono.
    expect(JSON.stringify({ ...localStorage })).not.toContain('Pierna pesada')
  })

  it('A2. Detalle de rutina: no aparecen sus ejercicios', async () => {
    await cargarConRedYCerrar('/rutinas/1', 'Sentadilla')

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    servidorSinRed()
    abrir(createQueryClient(), '/rutinas/1')
    await esperarReintentos()

    expect(screen.queryByText('Sentadilla')).not.toBeInTheDocument()
  })

  it('A3. Inicio: la racha aparece como 0 en vez de 5', async () => {
    await cargarConRedYCerrar('/', '5')

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    servidorSinRed()
    abrir(createQueryClient(), '/')
    await esperarReintentos()

    expect(screen.queryAllByText('5')).toHaveLength(0)
    expect(screen.getAllByText('0').length).toBeGreaterThan(0)
  })

  it('A4. Ejercicio: dice «Sin registro previo», sugiere 0 kg y tarda ~40 s en dejar registrar', async () => {
    await cargarConRedYCerrar(ejercicioDesdeRutina, 'La última vez')

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    servidorSinRed()
    abrir(createQueryClient(), ejercicioDesdeRutina)

    // A los 10 s el ejercicio aún no se ha inicializado (sin él, «Completar serie» no hace
    // nada): el historial sigue reintentando contra una red que no existe.
    await esperarReintentos(10000)
    expect(useWorkoutStore.getState().activeExercise).toBeNull()

    await esperarReintentos(60000)
    expect(useWorkoutStore.getState().activeExercise?.sets[0]).toMatchObject({ peso: 0, repeticiones: 10 })
    expect(screen.queryByText('La última vez')).not.toBeInTheDocument()
    // Mensaje engañoso: sí hay registro previo, solo que no se pudo leer.
    expect(screen.getByText(/Sin registro previo — primer intento/)).toBeInTheDocument()
    // 1 intento + 7 reintentos del historial; «último log» se rinde a la primera (getUltimo devuelve null).
    expect(peticiones.filter((p) => p.includes('/historial'))).toHaveLength(8)
    expect(peticiones.filter((p) => p.includes('/ultimo/'))).toHaveLength(1)
  })
})

describe('Hoy: reabrir sin red con evento offline (variante B, consultas en pausa)', () => {
  it('B1. Rutinas: no se hace ninguna petición y la pantalla queda vacía para siempre', async () => {
    await cargarConRedYCerrar('/rutinas', 'Pierna pesada')

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    servidorSinRed()
    onlineManager.setOnline(false)
    peticiones = []
    abrir(createQueryClient(), '/rutinas')
    await esperarReintentos()

    expect(peticiones).toEqual([])
    expect(screen.queryByText('Pierna pesada')).not.toBeInTheDocument()
    expect(screen.queryByText('Sin rutinas aún')).not.toBeInTheDocument()
  })

  it('B2. Ejercicio: nunca se inicializa: no se puede registrar ninguna serie', async () => {
    await cargarConRedYCerrar(ejercicioDesdeRutina, 'La última vez')

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    servidorSinRed()
    onlineManager.setOnline(false)
    abrir(createQueryClient(), ejercicioDesdeRutina)
    await esperarReintentos(300000)

    // El botón «Completar serie» se ve, pero sin ejercicio inicializado no registra nada.
    expect(useWorkoutStore.getState().activeExercise).toBeNull()
  })
})

describe('Hoy: qué peticiones salen al abrir sin red', () => {
  it('warmUpApi siempre intenta GET / aunque navigator.onLine sea false', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Load failed'))
    await warmUpApi(fetchMock as unknown as typeof fetch)
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('las consultas no miran navigator.onLine: con onLine=false igualmente salen a la red', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    servidorSinRed()
    abrir(createQueryClient(), '/rutinas')
    await esperarReintentos()
    expect(peticiones.filter((p) => p.startsWith('GET ')).length).toBeGreaterThan(0)
  })

  it('sin respuesta no se intenta renovar la sesión ni se cierra (la renovación solo sale tras un 401)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    servidorSinRed()
    abrir(createQueryClient(), '/rutinas')
    await esperarReintentos()
    expect(peticiones.some((p) => p.includes('/auth/refresh'))).toBe(false)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('getUltimo convierte un fallo de red en «sin registro previo» (null): no se distingue de un 404', async () => {
    servidorSinRed()
    const { trainingLogsApi } = await import('@/lib/api')
    await expect(trainingLogsApi.getUltimo(3)).resolves.toBeNull()
  })
})
