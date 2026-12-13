/**
 * Registro de series sin conexión (docs/arquitectura/registro-offline.md).
 *
 * Son las pruebas del diagnóstico, invertidas: con el código anterior (8bb448a) fallan
 * y con la cola local pasan. Servidor simulado con un adaptador de axios que, como el
 * backend nuevo, guarda una sola fila por (usuario, id_cliente). Sin red ni datos reales.
 *
 *  1. Render dormido      → el descanso arranca, la serie queda en cola y llega una vez al despertar.
 *  2. Guardado fantasma   → el reintento reutiliza el id_cliente: una sola fila.
 *  3. Modo avión + iOS cierra la app → la serie sigue en IndexedDB y se envía al reabrir.
 *  4. Wifi sin salida     → pendiente; al volver la red (evento online) se sincroniza.
 *  5. Fecha local         → 21:00 en Colombia (UTC−5) queda con la fecha de ese día.
 *  6. Fallo total         → error capturado, la serie no se marca como hecha.
 *  7. Rechazo 4xx         → se marca como error, no bloquea a las siguientes ni se borra.
 *  8. Otro usuario        → sus series en cola no se envían con mi sesión.
 */
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Dexie from 'dexie'

import apiClient from '@/lib/api/client'
import { createQueryClient } from '@/lib/queryClient'
import { useAuthStore } from '@/lib/stores/authStore'
import { useWorkoutStore } from '@/lib/stores/workoutStore'
import { db, fechaLocal, sincronizador, useColaStore, type CuerpoSerie, type SeriePendiente } from '@/lib/sync'
import { SincronizadorSeries } from '@/components/shared/SeriesPendientes'
import EjercicioPage from '@/pages/EjercicioPage'

// ── Servidor simulado ─────────────────────────────────────────
type Fila = CuerpoSerie & { id: number; usuario_id: number }
let bd: Fila[]
let posts: CuerpoSerie[]
let postHandler: (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>

const ok = (config: InternalAxiosRequestConfig, data: unknown, status = 200): Promise<AxiosResponse> =>
  Promise.resolve({ data, status, statusText: 'OK', headers: {}, config })
const httpError = (config: InternalAxiosRequestConfig, status: number, detail = 'x') =>
  new AxiosError('HTTP ' + status, String(status), config, {}, { data: { detail }, status, statusText: '', headers: {}, config })
const timeout = (config: InternalAxiosRequestConfig) => new AxiosError('timeout of 15000ms exceeded', AxiosError.ECONNABORTED, config)
const sinRed = (config: InternalAxiosRequestConfig) => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)

/** Como create_log nuevo: una fila por (usuario, id_cliente); el reintento devuelve la existente. */
const guardar = (config: InternalAxiosRequestConfig, usuarioId = 7) => {
  const cuerpo = JSON.parse(config.data) as CuerpoSerie
  const existente = bd.find((f) => f.usuario_id === usuarioId && cuerpo.id_cliente && f.id_cliente === cuerpo.id_cliente)
  if (existente) return { fila: existente, status: 200 }
  const fila = { ...cuerpo, id: bd.length + 1, usuario_id: usuarioId }
  bd.push(fila)
  return { fila, status: 201 }
}
const responder = (config: InternalAxiosRequestConfig) => {
  const { fila, status } = guardar(config)
  return ok(config, fila, status)
}

beforeEach(async () => {
  localStorage.clear()
  await db.series_pendientes.clear()
  useColaStore.setState({ pendientes: [], sincronizadas: [], requiereSesion: false, sincronizando: false })
  bd = []
  posts = []
  sincronizador.intervaloMs = 40
  postHandler = responder
  apiClient.defaults.adapter = (config) => {
    if (config.method === 'post' && config.url === '/training-logs/') {
      posts.push(JSON.parse(config.data))
      return postHandler(config)
    }
    if (config.url?.includes('/historial')) return ok(config, { ejercicio_nombre: 'Sentadilla', logs: [] })
    return Promise.reject(httpError(config, 404)) // /training-logs/ultimo/3 → sin registro previo
  }
  useAuthStore.getState().setAuth({ id: 7, nombre: 'Atleta', email: 'a@example.com' } as any, 'tok', 'ref')
  useWorkoutStore.getState().resetWorkout()
})

afterEach(() => {
  cleanup()
  useWorkoutStore.getState().resetWorkout()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function abrirApp({ conSincronizador = true } = {}) {
  const exercise = { id: 3, nombre: 'Sentadilla', musculo: 'Pierna' }
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[{ pathname: '/ejercicio/3', state: { exercise, series: 4, rutinaId: 1, descanso: 90 } }]}>
        {conSincronizador && <SincronizadorSeries />}
        <Routes><Route path="/ejercicio/:id" element={<EjercicioPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function completarPrimeraSerie() {
  fireEvent.click(await screen.findByText('Saltar aproximación'))
  fireEvent.click(await screen.findByText('Completar serie', {}, { timeout: 3000 }))
}

/** El onClick de «Completar serie» no debe dejar promesas rechazadas sin manejar. */
function vigilarRechazosSinManejar() {
  const rechazos: unknown[] = []
  const handler = (e: unknown) => { rechazos.push(e) }
  process.on('unhandledRejection', handler)
  return { rechazos, soltar: () => process.off('unhandledRejection', handler) }
}

/** Lee IndexedDB con una conexión nueva, sin pasar por el módulo de la app. */
async function leerIndexedDBDesdeCero(): Promise<SeriePendiente[]> {
  const otra = new Dexie('dorfin')
  await otra.open()
  try {
    return await otra.table('series_pendientes').toArray()
  } finally {
    otra.close()
  }
}

// ── 1. Render dormido ─────────────────────────────────────────
describe('1. Render dormido al completar una serie', () => {
  it('el descanso arranca, la serie queda pendiente y llega una sola vez cuando despierta', async () => {
    let dormido = true
    postHandler = (c) => (dormido ? Promise.reject(timeout(c)) : responder(c))
    const { rechazos, soltar } = vigilarRechazosSinManejar()
    try {
      abrirApp()
      await completarPrimeraSerie()

      await waitFor(() => expect(useWorkoutStore.getState().enCurso?.descanso != null).toBe(true))
      expect(useWorkoutStore.getState().enCurso?.series[0].completada).toBe(true)
      expect(await screen.findByText('S1 ⏳ pendiente')).toBeInTheDocument()
      await waitFor(() => expect(posts.length).toBeGreaterThanOrEqual(2)) // sigue reintentando
      expect(bd).toHaveLength(0)

      dormido = false
      expect(await screen.findByText('S1 ✓ sincronizada')).toBeInTheDocument()
      expect(bd).toHaveLength(1)
      expect(await db.series_pendientes.count()).toBe(0)
      expect(new Set(posts.map((p) => p.id_cliente)).size).toBe(1) // todos los intentos, la misma serie
      expect(rechazos).toHaveLength(0)
    } finally {
      soltar()
    }
  })

  it('pasa a la serie siguiente sin esperar al servidor', async () => {
    postHandler = (c) => Promise.reject(timeout(c))
    abrirApp()
    await completarPrimeraSerie()
    await waitFor(() => expect(screen.getByText('de 4').parentElement).toHaveTextContent('2 de 4'), { timeout: 3000 })
    // El botón vuelve enseguida (sin spinner infinito) para la serie 2.
    expect(screen.getByText('Completar serie')).toBeInTheDocument()
  })
})

// ── 2. Guardado fantasma ──────────────────────────────────────
describe('2. El servidor guarda pero la respuesta llega tarde (timeout)', () => {
  it('el reintento automático reutiliza el id_cliente: una sola fila', async () => {
    // 1.er POST: Render despierta y guarda, pero el cliente ya cortó a los 15 s.
    postHandler = (c) => {
      if (posts.length === 1) { guardar(c); return Promise.reject(timeout(c)) }
      return responder(c)
    }
    abrirApp()
    await completarPrimeraSerie()

    expect(await screen.findByText('S1 ✓ sincronizada')).toBeInTheDocument()
    expect(posts).toHaveLength(2)
    expect(posts[0].id_cliente).toBe(posts[1].id_cliente)
    expect(bd).toHaveLength(1)
  })
})

// ── 3. Modo avión y la app se cierra ──────────────────────────
describe('3. Modo avión e iOS cierra la app', () => {
  it('la serie sigue en IndexedDB y se envía al reabrir con red', async () => {
    postHandler = (c) => Promise.reject(sinRed(c))
    const app = abrirApp()
    await completarPrimeraSerie()
    await screen.findByText('S1 ⏳ pendiente')

    app.unmount() // iOS mata la PWA: se pierde todo lo que estaba en memoria
    useColaStore.setState({ pendientes: [], sincronizadas: [] })
    const enDisco = await leerIndexedDBDesdeCero()
    expect(enDisco).toHaveLength(1)
    expect(enDisco[0].cuerpo).toMatchObject({ ejercicio_id: 3, series: 1, repeticiones: '10', anotaciones: '0' })

    postHandler = responder // vuelve la red
    abrirApp()
    await waitFor(() => expect(bd).toHaveLength(1))
    expect(bd[0].id_cliente).toBe(enDisco[0].id_cliente)
    await waitFor(async () => expect(await db.series_pendientes.count()).toBe(0))
  })
})

// ── 4. Wifi sin salida ────────────────────────────────────────
describe('4. Wifi sin salida / sin cobertura', () => {
  it('queda pendiente sin mensaje de error y se sincroniza con el evento online', async () => {
    sincronizador.intervaloMs = 60 * 60 * 1000 // solo el evento puede dispararla
    let hayRed = false
    postHandler = (c) => (hayRed ? responder(c) : Promise.reject(sinRed(c)))
    abrirApp()
    await completarPrimeraSerie()
    expect(await screen.findByText('S1 ⏳ pendiente')).toBeInTheDocument()

    hayRed = true
    window.dispatchEvent(new Event('online'))
    expect(await screen.findByText('S1 ✓ sincronizada')).toBeInTheDocument()
    expect(bd).toHaveLength(1)
  })
})

// ── 5. Fecha local (Colombia, UTC−5) ──────────────────────────
describe('5. Fecha del entrenamiento', () => {
  let tzAnterior: string | undefined
  beforeAll(() => { tzAnterior = process.env.TZ; process.env.TZ = 'America/Bogota' })
  afterAll(() => { if (tzAnterior === undefined) delete process.env.TZ; else process.env.TZ = tzAnterior })

  it('una serie a las 21:00 hora de Colombia queda con la fecha de ese día', async () => {
    // 12-12-2026 21:00 en Bogotá = 13-12-2026 02:00 UTC: en UTC ya sería el día siguiente.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-13T02:00:00Z'))
    expect(new Date().getHours()).toBe(21) // la zona horaria de la prueba es la de Colombia

    abrirApp()
    await completarPrimeraSerie()
    await waitFor(() => expect(posts.length).toBeGreaterThanOrEqual(1))
    expect(posts[0].fecha).toBe('2026-12-12')
    await waitFor(() => expect(bd[0]?.fecha).toBe('2026-12-12'))
  })

  it('fechaLocal usa la zona del teléfono, no UTC', () => {
    const d = new Date('2026-12-13T02:00:00Z')
    expect(d.toISOString().slice(0, 10)).toBe('2026-12-13')
    expect(fechaLocal(d)).toBe('2026-12-12')
  })
})

// ── 6. Ni el teléfono ni el servidor pueden guardarla ─────────
describe('6. Fallo total al guardar', () => {
  it('el error se captura y la serie no se marca como hecha', async () => {
    vi.spyOn(db.series_pendientes, 'add').mockRejectedValue(new Error('QuotaExceededError'))
    postHandler = (c) => Promise.reject(sinRed(c))
    const { rechazos, soltar } = vigilarRechazosSinManejar()
    try {
      abrirApp()
      await completarPrimeraSerie()
      await waitFor(() => expect(posts).toHaveLength(1)) // intentó el envío directo
      await screen.findByText('Completar serie')
      expect(useWorkoutStore.getState().enCurso?.series[0].completada).toBe(false)
      expect(useWorkoutStore.getState().enCurso?.descanso != null).toBe(false)
      await new Promise((r) => setTimeout(r, 50))
      expect(rechazos).toHaveLength(0)
    } finally {
      soltar()
    }
  })

  it('si IndexedDB falla pero hay servidor, se envía directamente y queda sincronizada', async () => {
    vi.spyOn(db.series_pendientes, 'add').mockRejectedValue(new Error('UnknownError'))
    abrirApp()
    await completarPrimeraSerie()
    expect(await screen.findByText('S1 ✓ sincronizada')).toBeInTheDocument()
    expect(bd).toHaveLength(1)
    expect(bd[0].id_cliente).toBeTruthy()
  })
})

// ── 7. Rechazo del servidor ───────────────────────────────────
describe('7. El servidor rechaza una serie (4xx)', () => {
  it('se marca como error, no se borra y no bloquea a las siguientes', async () => {
    postHandler = (c) => (posts.length === 1 ? Promise.reject(httpError(c, 422, 'Dato no válido')) : responder(c))
    abrirApp()
    await completarPrimeraSerie()
    expect(await screen.findByText('S1 ⚠ error')).toBeInTheDocument()

    await waitFor(() => expect(screen.getByText('de 4').parentElement).toHaveTextContent('2 de 4'), { timeout: 3000 })
    fireEvent.click(screen.getByText('Completar serie'))
    expect(await screen.findByText('S2 ✓ sincronizada')).toBeInTheDocument()

    const [rechazada] = await db.series_pendientes.toArray()
    expect(rechazada).toMatchObject({ estado: 'rechazada', ultimo_error: 'Dato no válido' })
    expect(bd).toHaveLength(1)
  })
})

// ── 8. Series de otro usuario ─────────────────────────────────
describe('8. Varias cuentas en el mismo teléfono', () => {
  it('las series en cola de otro usuario no se envían con mi sesión', async () => {
    await db.series_pendientes.add({
      id_cliente: '11111111-1111-4111-8111-111111111111', usuario_id: 8, nombre: 'Press', creada_en: Date.now(),
      intentos: 0, estado: 'pendiente',
      cuerpo: { ejercicio_id: 5, series: 1, repeticiones: '5', rir: 1, descanso: '90s', anotaciones: '60',
                fecha: '2026-12-11', id_cliente: '11111111-1111-4111-8111-111111111111' },
    })
    abrirApp()
    await completarPrimeraSerie()
    expect(await screen.findByText('S1 ✓ sincronizada')).toBeInTheDocument()
    expect(posts.map((p) => p.ejercicio_id)).toEqual([3])
    expect(await db.series_pendientes.count()).toBe(1) // la ajena sigue esperando a su dueño
  })
})

// ── Qué se guarda en el teléfono ──────────────────────────────
describe('Datos locales durante un entrenamiento', () => {
  it('localStorage solo guarda credenciales y la copia del ejercicio en curso; la serie vive en IndexedDB hasta que el servidor confirma', async () => {
    postHandler = (c) => Promise.reject(sinRed(c))
    abrirApp()
    await completarPrimeraSerie()
    await screen.findByText('S1 ⏳ pendiente')

    // La copia del ejercicio en curso (docs/arquitectura/ejercicio-en-curso.md, D1) es estado de
    // pantalla: la serie que se envía es la de la cola.
    expect(Object.keys(localStorage).sort()).toEqual(['access_token', 'dorfin-auth', 'dorfin-ejercicio-en-curso-u7', 'refresh_token'])
    expect(await db.series_pendientes.count()).toBe(1)
  })
})
