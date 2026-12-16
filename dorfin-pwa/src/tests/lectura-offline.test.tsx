/**
 * Lectura sin conexión (docs/arquitectura/lectura-offline.md).
 *
 * Son las pruebas del diagnóstico, invertidas: con el código anterior (14ba70f) fallan y con
 * la caché guardada en el teléfono pasan. Servidor simulado con un adaptador de axios e
 * IndexedDB en memoria (fake-indexeddb); sin red ni datos reales.
 *
 * «Cerrar la app» = desmontar todo, tirar el QueryClient y el estado en memoria (lo que hace
 * iOS al matar la PWA). Quedan localStorage e IndexedDB. «Reabrir» = QueryClient nuevo.
 * Dos formas de no tener red:
 *   A. navigator dice «online» pero no hay salida (abrir ya sin red en iOS, wifi sin internet):
 *      cada petición falla con «Network Error».
 *   B. navigator.onLine === false (modo avión): no debe salir ninguna petición.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import type { PersistedClient } from '@tanstack/react-query-persist-client'
import { focusManager, onlineManager, QueryClient as ClienteConsultas, type Query, type QueryClient } from '@tanstack/react-query'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Dexie from 'dexie'

import apiClient, { warmUpApi } from '@/lib/api/client'
import { trainingLogsApi, mesociclosApi } from '@/lib/api'
import { createQueryClient } from '@/lib/queryClient'
import { useAuthStore } from '@/lib/stores/authStore'
import { useWorkoutStore } from '@/lib/stores/workoutStore'
import { db } from '@/lib/db'
import { sincronizador, useColaStore, iniciarSincronizador, refrescarCola, type SeriePendiente } from '@/lib/sync'
import { iniciarEstadoDeRed, useRedStore } from '@/lib/red'
import {
  HUELLA_API, MAX_EDAD_CACHE_MS, VERSION_CACHE, claveCache, crearPersister, debePersistir, persistencia, vaciarGuardados,
} from '@/lib/cacheConsultas'
import { cerrarSesionLocal } from '@/lib/hooks'
import { ProveedorConsultas } from '@/components/shared/ProveedorConsultas'
import { IndicadorSinConexion, textoSinConexion } from '@/components/shared/IndicadorSinConexion'
import { SincronizadorSeries } from '@/components/shared/SeriesPendientes'
import { PrecargaSinConexion } from '@/components/shared/PrecargaSinConexion'
import { aplicarPrecarga } from '@/lib/precarga'
import RutinasPage from '@/pages/RutinasPage'
import RutinaDetailPage from '@/pages/RutinaDetailPage'
import EjercicioPage from '@/pages/EjercicioPage'
import HomePage from '@/pages/HomePage'

// ── Servidor simulado ─────────────────────────────────────────
const RUTINAS = [{ id: 1, usuario_id: 7, nombre: 'Pierna pesada', dia: 1, completado_hoy: false }]
const EJERCICIOS = [{ id: 3, rutina_id: 1, nombre: 'Sentadilla', musculo: 'Pierna', series: 4, descanso: 90, rir_objetivo: [2, 2, 1, 1] }]
const HISTORIAL = { ejercicio_nombre: 'Sentadilla', logs: [{ fecha: '2026-12-10', peso: 102.5, repeticiones: 5, rir: 2, series: 1 }] }
const ULTIMO = { id: 9, usuario_id: 7, ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '102.5', fecha: '2026-12-10' }

// GET /rutinas/precarga: lo mismo, en una respuesta (sección 13.2).
const PRECARGA = {
  rutinas: [{ rutina: RUTINAS[0], ejercicios: EJERCICIOS }],
  ultimo_por_ejercicio: { 3: ULTIMO },
  ultimo_por_nombre: { Sentadilla: HISTORIAL.logs[HISTORIAL.logs.length - 1] },
}

const ok = (config: InternalAxiosRequestConfig, data: unknown, status = 200): Promise<AxiosResponse> =>
  Promise.resolve({ data, status, statusText: 'OK', headers: {}, config })
const sinRed = (config: InternalAxiosRequestConfig) => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
const http = (config: InternalAxiosRequestConfig, status: number) =>
  new AxiosError('HTTP ' + status, String(status), config, {}, { data: {}, status, statusText: '', headers: {}, config })

let peticiones: string[]
let posts: unknown[]
let navegadorEnLinea: boolean

function servidorConRed() {
  peticiones = []
  apiClient.defaults.adapter = (config) => {
    peticiones.push(`${config.method?.toUpperCase()} ${config.url}`)
    const url = config.url ?? ''
    if (config.method === 'post' && url === '/training-logs/') {
      const cuerpo = JSON.parse(config.data)
      posts.push(cuerpo)
      return ok(config, { ...cuerpo, id: 100 + posts.length, usuario_id: 7 }, 201)
    }
    if (url === '/rutinas/') return ok(config, RUTINAS)
    if (url === '/rutinas/precarga') return ok(config, PRECARGA)
    if (url === '/rutinas/1') return ok(config, RUTINAS[0])
    if (url === '/rutinas/1/ejercicios/') return ok(config, EJERCICIOS)
    if (url.includes('/historial/semanal')) return ok(config, [])
    if (url.includes('/historial')) return ok(config, HISTORIAL)
    if (url === '/training-logs/ultimo/3') return ok(config, ULTIMO)
    if (url === '/training-logs/streak') return ok(config, { racha: 5, dias_entrenados: 12, dias_completados: [] })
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

/** Modo avión: navigator.onLine === false y, como en main.tsx, se alinea TanStack al abrir. */
function modoAvion() {
  navegadorEnLinea = false
  iniciarEstadoDeRed()
}

// ── La app ────────────────────────────────────────────────────
type Entrada = string | { pathname: string; state: unknown }

/** QueryClient creados en la prueba en curso (para comprobar que no queda nada vivo al acabar). */
let clientes: QueryClient[] = []

function abrirApp(entrada: Entrada, { conSincronizador = false, sinReintentos = false } = {}): QueryClient {
  const qc = createQueryClient()
  clientes.push(qc)
  // sinReintentos: como si ya se hubieran agotado los ~39 s de reintentos (wifi sin salida).
  if (sinReintentos) qc.setDefaultOptions({ queries: { ...qc.getDefaultOptions().queries, retry: false } })
  render(
    <ProveedorConsultas client={qc}>
      <MemoryRouter initialEntries={[entrada]}>
        <IndicadorSinConexion />
        {conSincronizador && <SincronizadorSeries />}
        <PrecargaSinConexion />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/rutinas" element={<RutinasPage />} />
          <Route path="/rutinas/:id" element={<RutinaDetailPage />} />
          <Route path="/ejercicio/:id" element={<EjercicioPage />} />
        </Routes>
      </MemoryRouter>
    </ProveedorConsultas>,
  )
  return qc
}

/** Lo que iOS borra al matar la PWA: todo lo que está en memoria. */
function cerrarApp(qc: QueryClient) {
  cleanup()
  qc.clear()
  useWorkoutStore.getState().resetWorkout()
  useColaStore.setState({ pendientes: [], sincronizadas: [], cargada: false, requiereSesion: false, sincronizando: false })
  useRedStore.setState({ sinRespuesta: false })
  onlineManager.setOnline(true) // TanStack arranca siempre en «online»
}

async function cacheGuardada(usuarioId = 7): Promise<string> {
  const fila = await db.cache_consultas.get(claveCache(usuarioId))
  return fila ? JSON.stringify(fila.cliente) : ''
}

/**
 * Espera por condición, no por tiempo (docs/arquitectura/pruebas-estables.md, sección 6): la app
 * abierta queda quieta, sin consultas en curso ni sincronización, y con la copia del teléfono ya
 * escrita. No sirve con consultas que siguen reintentando (navigator «online» sin salida).
 */
async function enReposo(qc: QueryClient) {
  await waitFor(() => expect(qc.isFetching()).toBe(0))
  await waitFor(() => expect(useColaStore.getState().sincronizando).toBe(false))
  await vaciarGuardados()
}

/** Sesión con red: Rutinas → Pierna pesada → Sentadilla (como con el dedo). Luego se cierra. */
async function entrenarConRedYCerrar() {
  servidorConRed()
  const qc = abrirApp('/rutinas')
  fireEvent.click(await screen.findByText('Pierna pesada'))
  fireEvent.click(await screen.findByText('Sentadilla'))
  expect(await screen.findByText('La última vez')).toBeInTheDocument()
  await waitFor(async () => {
    const c = await cacheGuardada()
    expect(c).toContain('Pierna pesada')
    expect(c).toContain('Sentadilla')
    expect(c).toContain('102.5')
  })
  cerrarApp(qc)
}

const ejercicioDesdeRutina = {
  pathname: '/ejercicio/3',
  state: { exercise: { id: 3, nombre: 'Sentadilla', musculo: 'Pierna', descripcion: '' }, series: 4, rutinaId: '1', descanso: 90, rir_objetivo: [2, 2, 1, 1] },
}

beforeEach(async () => {
  localStorage.clear()
  if (!db.isOpen()) await db.open()
  await db.series_pendientes.clear()
  await db.cache_consultas.clear()
  peticiones = []
  posts = []
  navegadorEnLinea = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => navegadorEnLinea)
  onlineManager.setOnline(true)
  useRedStore.setState({ sinRespuesta: false })
  useColaStore.setState({ pendientes: [], sincronizadas: [], cargada: false, requiereSesion: false, sincronizando: false })
  persistencia.esperaMs = 5
  sincronizador.intervaloMs = 40
  useAuthStore.getState().setAuth({ id: 7, nombre: 'Atleta', email: 'atleta@example.com' } as any, 'tok', 'ref')
  useWorkoutStore.getState().resetWorkout()
})

/**
 * Deja todo en reposo al acabar cada prueba, en este orden: desmontar (ya no se programan
 * guardados), clear() de cada QueryClient de la prueba (destruye sus consultas y cancela sus
 * reintentos), esperar a que no haya sincronización en curso y escribir ya los guardados
 * programados de la copia del teléfono.
 */
async function dejarEnReposo() {
  cleanup()
  for (const qc of clientes) qc.clear()
  await waitFor(() => expect(useColaStore.getState().sincronizando).toBe(false))
  await vaciarGuardados()
}

/**
 * Ninguna prueba deja trabajo vivo que llegue a la siguiente (docs/arquitectura/pruebas-estables.md,
 * secciones 3, 4 y 6): consultas en curso, en pausa o reintentando, peticiones al servidor
 * simulado o escrituras de la copia del teléfono. Tras el reposo, se observa una ventana corta
 * (unos cuantos guardados) en la que no debe llegar nada.
 */
async function comprobarReposo() {
  const prueba = expect.getState().currentTestName
  const fugas: string[] = []
  for (const qc of clientes) {
    for (const q of qc.getQueryCache().getAll()) {
      if (q.state.fetchStatus !== 'idle') fugas.push(`consulta ${JSON.stringify(q.queryKey)} (${q.state.fetchStatus})`)
    }
  }
  apiClient.defaults.adapter = (config) => {
    fugas.push(`petición ${config.method?.toUpperCase()} ${config.url}`)
    return Promise.reject(sinRed(config))
  }
  const alEscribir = () => { fugas.push('escritura en cache_consultas') }
  db.cache_consultas.hook('creating', alEscribir)
  db.cache_consultas.hook('updating', alEscribir)
  try {
    await new Promise((r) => setTimeout(r, persistencia.esperaMs * 4))
  } finally {
    db.cache_consultas.hook('creating').unsubscribe(alEscribir)
    db.cache_consultas.hook('updating').unsubscribe(alEscribir)
    clientes = []
  }
  expect(fugas, `«${prueba}» deja trabajo vivo que llegaría a la prueba siguiente`).toEqual([])
}

afterEach(async () => {
  await dejarEnReposo()
  onlineManager.setOnline(true)
  useWorkoutStore.getState().resetWorkout()
  vi.useRealTimers()
  vi.restoreAllMocks()
  await comprobarReposo()
})

// ─────────────────────────────────────────────────────────────
describe('A. Reabrir sin salida a internet (navigator dice «online»)', () => {
  it('A1. Rutinas: se ven las guardadas, con «Sin conexión · datos de hace…»', async () => {
    await entrenarConRedYCerrar()
    servidorSinRed()
    // Como main.tsx: warmUpApi falla sin llegar al servidor → se sabe que no hay salida.
    await warmUpApi(vi.fn().mockRejectedValue(new TypeError('Load failed')) as unknown as typeof fetch)
    abrirApp('/rutinas')

    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()
    expect(await screen.findByText(/Sin conexión · datos de hace/)).toBeInTheDocument()
    expect(screen.queryByText('Sin rutinas aún')).not.toBeInTheDocument()
  })

  it('A2. Detalle de rutina: se ven sus ejercicios', async () => {
    await entrenarConRedYCerrar()
    servidorSinRed()
    abrirApp('/rutinas/1')
    expect(await screen.findByText('Sentadilla')).toBeInTheDocument()
  })

  it('A3. Inicio: la racha guardada (5), no 0', async () => {
    servidorConRed()
    const qc = abrirApp('/')
    expect((await screen.findAllByText('5')).length).toBeGreaterThan(0)
    await waitFor(async () => expect(await cacheGuardada()).toContain('"racha":5'))
    cerrarApp(qc)

    servidorSinRed()
    abrirApp('/')
    expect((await screen.findAllByText('5')).length).toBeGreaterThan(0)
    expect(screen.queryAllByText('0')).toHaveLength(0)
  })

  it('A4. Ejercicio: «La última vez» y peso sugerido de la caché, al instante; el fallo de red no los borra', async () => {
    await entrenarConRedYCerrar()
    servidorSinRed()
    abrirApp(ejercicioDesdeRutina)

    expect(await screen.findByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
    // Antes: ~39 s de reintentos y luego 0 kg. Ahora se inicializa enseguida con lo guardado.
    await waitFor(() => expect(useWorkoutStore.getState().enCurso?.series[0]).toMatchObject({ peso: 102.5, repeticiones: 5 }))
    // Las consultas sí lo intentaron y fallaron, pero no sobrescribieron el dato.
    await waitFor(() => expect(peticiones.some((p) => p.includes('/historial'))).toBe(true))
    await waitFor(() => expect(peticiones.some((p) => p.includes('/ultimo/3'))).toBe(true))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
    expect(screen.queryByText(/Sin registro previo/)).not.toBeInTheDocument()
    await vaciarGuardados()
    expect(await cacheGuardada()).toContain('102.5')
  })
})

describe('B. Reabrir en modo avión (navigator.onLine === false)', () => {
  it('B1. Rutinas: ninguna petición y se ven las guardadas', async () => {
    await entrenarConRedYCerrar()
    servidorSinRed()
    modoAvion()
    const qc = abrirApp('/rutinas')

    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()
    expect(screen.getByText(/Sin conexión · datos de hace/)).toBeInTheDocument()
    await enReposo(qc)
    await new Promise((r) => setTimeout(r, 100))
    expect(peticiones).toEqual([])
  })

  it('B2. Abrir sin red y completar una serie de una rutina cargada antes; al volver la red se envía una vez', async () => {
    await entrenarConRedYCerrar()
    servidorConRed() // el servidor existe, pero el teléfono no tiene red
    peticiones = []
    modoAvion()
    const qc = abrirApp('/rutinas', { conSincronizador: true })

    fireEvent.click(await screen.findByText('Pierna pesada'))
    fireEvent.click(await screen.findByText('Sentadilla'))
    expect(await screen.findByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
    fireEvent.click(await screen.findByText('Saltar aproximación'))
    await waitFor(() => expect(useWorkoutStore.getState().enCurso).not.toBeNull())
    fireEvent.click(await screen.findByText('Completar serie'))

    await waitFor(async () => expect(await db.series_pendientes.count()).toBe(1))
    const [serie] = await db.series_pendientes.toArray()
    expect(serie.cuerpo).toMatchObject({ ejercicio_id: 3, anotaciones: '102.5', repeticiones: '5' })
    await waitFor(() => expect(useWorkoutStore.getState().enCurso?.descanso != null).toBe(true))
    await enReposo(qc)
    await new Promise((r) => setTimeout(r, 150)) // varios intervalos del sincronizador
    expect(peticiones).toEqual([]) // nada salió a la red

    navegadorEnLinea = true
    window.dispatchEvent(new Event('online'))
    await waitFor(async () => expect(await db.series_pendientes.count()).toBe(0))
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ id_cliente: serie.id_cliente, anotaciones: '102.5' })
  })

  it('B3. warmUpApi no sale sin red; despierta la API cuando vuelve', async () => {
    navegadorEnLinea = false
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}'))
    await warmUpApi(fetchMock as unknown as typeof fetch)
    expect(fetchMock).not.toHaveBeenCalled()

    navegadorEnLinea = true
    window.dispatchEvent(new Event('online'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
  })

  it('B4. Las consultas no salen a la red con navigator.onLine === false', async () => {
    servidorSinRed()
    modoAvion()
    const qc = abrirApp('/rutinas')
    await enReposo(qc)
    await new Promise((r) => setTimeout(r, 100))
    expect(peticiones).toEqual([])
  })

  it('B6. Al volver la red, lo que no estaba guardado se pide solo', async () => {
    servidorConRed()
    peticiones = []
    modoAvion()
    abrirApp('/rutinas')
    await waitFor(() => expect(screen.getByText('Abre DORFIN una vez con internet para tener tus rutinas en el teléfono.')).toBeInTheDocument())
    expect(peticiones).toEqual([])

    navegadorEnLinea = true
    window.dispatchEvent(new Event('online'))
    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(/Sin conexión/)).not.toBeInTheDocument())
  })

  it('B5. La cola no intenta enviar con navigator.onLine === false', async () => {
    servidorConRed()
    peticiones = []
    const serie: SeriePendiente = {
      id_cliente: 'id-ficticio-1', usuario_id: 7, nombre: 'Sentadilla', creada_en: Date.now(), intentos: 0, estado: 'pendiente',
      cuerpo: { ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '100', fecha: '2026-12-12', id_cliente: 'id-ficticio-1' },
    }
    await db.series_pendientes.add(serie)
    navegadorEnLinea = false
    const parar = iniciarSincronizador()
    await new Promise((r) => setTimeout(r, 150))
    expect(peticiones).toEqual([])
    expect(await db.series_pendientes.count()).toBe(1)

    navegadorEnLinea = true
    window.dispatchEvent(new Event('online'))
    await waitFor(async () => expect(await db.series_pendientes.count()).toBe(0))
    expect(posts).toHaveLength(1)
    parar()
  })
})

describe('C. Sin red y sin nada guardado: mensajes honestos', () => {
  it('C1. Ejercicio: «sin conexión, no hay datos guardados», peso «—» y se puede entrenar enseguida', async () => {
    servidorSinRed()
    abrirApp(ejercicioDesdeRutina)

    expect(await screen.findByText('Sin conexión · no hay datos guardados de este ejercicio')).toBeInTheDocument()
    expect(screen.queryByText(/Sin registro previo/)).not.toBeInTheDocument()
    // Se inicializa al primer fallo, sin los ~39 s de reintentos.
    await waitFor(() => expect(useWorkoutStore.getState().enCurso).not.toBeNull())

    fireEvent.click(screen.getByText('Saltar aproximación'))
    expect(await screen.findByText('—')).toBeInTheDocument() // no sugiere 0 kg
    // Sin indicar el peso no registra una serie de 0 kg.
    fireEvent.click(screen.getByText('Completar serie'))
    await new Promise((r) => setTimeout(r, 50))
    expect(await db.series_pendientes.count()).toBe(0)
  })

  it('C2. Ejercicio en modo avión: también se inicializa enseguida (antes se quedaba en pausa)', async () => {
    servidorSinRed()
    modoAvion()
    abrirApp(ejercicioDesdeRutina)
    await waitFor(() => expect(useWorkoutStore.getState().enCurso).not.toBeNull())
    expect(screen.getByText('Sin conexión · no hay datos guardados de este ejercicio')).toBeInTheDocument()
  })

  it('C3. Rutinas: dice «Sin conexión» en vez de quedar en blanco', async () => {
    servidorSinRed()
    modoAvion()
    abrirApp('/rutinas')
    await waitFor(() => expect(screen.getByText('Abre DORFIN una vez con internet para tener tus rutinas en el teléfono.')).toBeInTheDocument())
  })

  it('C4. Si el servidor dice que no hay registros, sí es «primer intento»', async () => {
    servidorConRed()
    const base = apiClient.defaults.adapter as (c: InternalAxiosRequestConfig) => Promise<AxiosResponse>
    apiClient.defaults.adapter = (config) => {
      if (config.url?.includes('/historial')) return ok(config, { ejercicio_nombre: 'Sentadilla', logs: [] })
      if (config.url === '/training-logs/ultimo/3') return Promise.reject(http(config, 404))
      return base(config)
    }
    abrirApp(ejercicioDesdeRutina)
    expect(await screen.findByText(/Sin registro previo — primer intento/)).toBeInTheDocument()
  })

  it('C5. Sin conexión, crear una rutina está desactivado', async () => {
    await entrenarConRedYCerrar()
    servidorSinRed()
    modoAvion()
    const qc = abrirApp('/rutinas')
    fireEvent.click(await screen.findByText('Agregar día'))
    await enReposo(qc)
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText('Nueva rutina')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})

describe('API: «no hay datos» frente a «no hay red»', () => {
  it('getUltimo: un fallo de red se relanza; un 404 es «sin registro»', async () => {
    servidorSinRed()
    await expect(trainingLogsApi.getUltimo(3)).rejects.toMatchObject({ code: AxiosError.ERR_NETWORK })
    apiClient.defaults.adapter = (config) => Promise.reject(http(config, 404))
    await expect(trainingLogsApi.getUltimo(3)).resolves.toBeNull()
  })

  it('getActivo: un fallo de red se relanza; un 404 es «sin mesociclo»', async () => {
    servidorSinRed()
    await expect(mesociclosApi.getActivo()).rejects.toMatchObject({ code: AxiosError.ERR_NETWORK })
    apiClient.defaults.adapter = (config) => Promise.reject(http(config, 404))
    await expect(mesociclosApi.getActivo()).resolves.toBeNull()
  })

  it('sin respuesta no se intenta renovar la sesión ni se cierra (la renovación solo sale tras un 401)', async () => {
    servidorSinRed()
    abrirApp('/rutinas')
    await waitFor(() => expect(peticiones.length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 50))
    expect(peticiones.some((p) => p.includes('/auth/refresh'))).toBe(false)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })
})

describe('Caché por usuario, cierre de sesión y versión', () => {
  it('cerrar sesión borra la caché del usuario y conserva la cola de series', async () => {
    await entrenarConRedYCerrar()
    await db.series_pendientes.add({
      id_cliente: 'id-ficticio-2', usuario_id: 7, nombre: 'Sentadilla', creada_en: Date.now(), intentos: 0, estado: 'pendiente',
      cuerpo: { ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '100', fecha: '2026-12-12', id_cliente: 'id-ficticio-2' },
    })
    servidorSinRed()
    const qc = abrirApp('/rutinas')
    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()

    cerrarSesionLocal(qc)
    await waitFor(async () => expect(await db.cache_consultas.get(claveCache(7))).toBeUndefined())
    await vaciarGuardados() // una escritura ya programada no la vuelve a crear
    await new Promise((r) => setTimeout(r, 50))
    expect(await db.cache_consultas.get(claveCache(7))).toBeUndefined()
    expect(await db.series_pendientes.count()).toBe(1)
  })

  it('otro usuario no ve la caché del anterior, y esa caché se borra', async () => {
    await entrenarConRedYCerrar()
    useAuthStore.getState().setAuth({ id: 8, nombre: 'Otra', email: 'otra@example.com' } as any, 'tok2', 'ref2')
    servidorSinRed()
    modoAvion()
    abrirApp('/rutinas')
    await waitFor(() => expect(screen.getByText('Abre DORFIN una vez con internet para tener tus rutinas en el teléfono.')).toBeInTheDocument())
    expect(screen.queryByText('Pierna pesada')).not.toBeInTheDocument()
    await waitFor(async () => expect(await db.cache_consultas.get(claveCache(7))).toBeUndefined())
  })

  it('cambiar de usuario con la app abierta vacía la memoria antes de restaurar', async () => {
    servidorConRed()
    const qc = abrirApp('/rutinas')
    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()
    servidorSinRed()
    modoAvion()
    useAuthStore.getState().setAuth({ id: 8, nombre: 'Otra', email: 'otra@example.com' } as any, 'tok2', 'ref2')
    await waitFor(() => expect(screen.queryByText('Pierna pesada')).not.toBeInTheDocument())
    await enReposo(qc)
    await new Promise((r) => setTimeout(r, 50))
    expect(await cacheGuardada(8)).not.toContain('Pierna pesada')
  })

  it.each([
    ['otra versión de caché', { buster: String(VERSION_CACHE + 1), timestamp: Date.now() }],
    ['más de 30 días', { buster: String(VERSION_CACHE), timestamp: Date.now() - MAX_EDAD_CACHE_MS - 1000 }],
  ])('se descarta una caché con %s', async (_, meta) => {
    await entrenarConRedYCerrar()
    const fila = (await db.cache_consultas.get(claveCache(7)))!
    await db.cache_consultas.put({ ...fila, cliente: { ...fila.cliente, ...meta } })
    servidorSinRed()
    modoAvion()
    const qc = abrirApp('/rutinas')
    await waitFor(() => expect(screen.getByText('Abre DORFIN una vez con internet para tener tus rutinas en el teléfono.')).toBeInTheDocument())
    // Puede quedar una copia nueva (vacía) escrita después; la descartada no vuelve.
    await enReposo(qc)
    await new Promise((r) => setTimeout(r, 50))
    expect(await cacheGuardada()).not.toContain('Pierna pesada')
  })

  it('solo se guardan consultas de la lista y con datos (aunque la última actualización fallara)', () => {
    const q = (key: string, status: string, dataUpdatedAt = Date.now()) =>
      ({ queryKey: [key], state: { status, data: status === 'success' ? [] : undefined, dataUpdatedAt } }) as unknown as Query
    expect(debePersistir(q('routines', 'success'))).toBe(true)
    expect(debePersistir(q('mesociclo-activo', 'success'))).toBe(true)
    expect(debePersistir(q('routines', 'error'))).toBe(false) // error sin datos: no hay nada que guardar
    // Error con datos (falló la actualización): el último dato bueno se guarda.
    const conDatos = { queryKey: ['routines'], state: { status: 'error', data: [], dataUpdatedAt: Date.now() } } as unknown as Query
    expect(debePersistir(conDatos)).toBe(true)
    expect(debePersistir(q('exercises', 'success'))).toBe(false)
    expect(debePersistir(q('routines-all', 'success'))).toBe(false)
    expect(debePersistir(q('routines', 'success', Date.now() - MAX_EDAD_CACHE_MS - 1))).toBe(false)
  })

  it('la base local pasa de la versión 1 a la actual (4) sin perder las series pendientes', async () => {
    db.close()
    await Dexie.delete('dorfin')
    const v1 = new Dexie('dorfin')
    v1.version(1).stores({ series_pendientes: '&id_cliente, usuario_id, creada_en' })
    await v1.open()
    await v1.table('series_pendientes').add({ id_cliente: 'id-v1', usuario_id: 7, creada_en: 1, estado: 'pendiente' })
    v1.close()

    await db.open()
    expect(db.verno).toBe(4)
    expect(await db.series_pendientes.get('id-v1')).toMatchObject({ usuario_id: 7 })
    await db.cache_consultas.put({ clave: 'rq-u7', usuario_id: 7, cliente: { buster: '1', timestamp: 1, clientState: { queries: [], mutations: [] } } })
    expect(await db.cache_consultas.count()).toBe(1)
  })

  it('de la versión 2 a la actual (días completados, ciclo-entrenamiento.md 7.1) no se pierden series ni la copia', async () => {
    db.close()
    await Dexie.delete('dorfin')
    const v2 = new Dexie('dorfin')
    v2.version(2).stores({ series_pendientes: '&id_cliente, usuario_id, creada_en', cache_consultas: '&clave, usuario_id' })
    await v2.open()
    await v2.table('series_pendientes').add({ id_cliente: 'id-v2', usuario_id: 7, creada_en: 1, estado: 'pendiente' })
    await v2.table('cache_consultas').add({ clave: 'rq-u7', usuario_id: 7, cliente: { buster: '1', timestamp: 1, clientState: { queries: [], mutations: [] } } })
    v2.close()

    await db.open()
    expect(db.verno).toBe(4)
    expect(await db.series_pendientes.get('id-v2')).toMatchObject({ usuario_id: 7 })
    expect(await db.cache_consultas.get('rq-u7')).toMatchObject({ usuario_id: 7 })
    expect(await db.completados_pendientes.count()).toBe(0)
  })

  it('de la versión 3 a la 4 (medidas del mesociclo, mesociclo-ciclo-de-vida.md D9) no se pierde ninguna cola', async () => {
    db.close()
    await Dexie.delete('dorfin')
    const v3 = new Dexie('dorfin')
    v3.version(3).stores({
      series_pendientes: '&id_cliente, usuario_id, creada_en',
      cache_consultas: '&clave, usuario_id',
      completados_pendientes: '&id_cliente, usuario_id, creada_en',
    })
    await v3.open()
    await v3.table('series_pendientes').add({ id_cliente: 'id-v3', usuario_id: 7, creada_en: 1, estado: 'pendiente' })
    await v3.table('completados_pendientes').add({ id_cliente: 'dia-v3', usuario_id: 7, creada_en: 1, estado: 'pendiente' })
    v3.close()

    await db.open()
    expect(db.verno).toBe(4)
    expect(await db.series_pendientes.get('id-v3')).toMatchObject({ usuario_id: 7 })
    expect(await db.completados_pendientes.get('dia-v3')).toMatchObject({ usuario_id: 7 })
    expect(await db.medidas_pendientes.count()).toBe(0)
  })
})

describe('Indicador y configuración', () => {
  it('texto del indicador', () => {
    const ahora = Date.now()
    expect(textoSinConexion(null)).toBe('Sin conexión · no hay datos guardados')
    expect(textoSinConexion(ahora - 10_000, ahora)).toBe('Sin conexión · datos de hace un momento')
    expect(textoSinConexion(ahora - 2 * 3600_000 - 60_000)).toMatch(/^Sin conexión · datos de hace .*2 horas$/)
  })

  it('las fuentes se sirven desde la app y el service worker ya no cachea la API', () => {
    const raiz = resolve(__dirname, '../..')
    expect(readFileSync(resolve(raiz, 'src/index.css'), 'utf8')).not.toContain('fonts.googleapis.com')
    expect(readFileSync(resolve(raiz, 'src/main.tsx'), 'utf8')).toContain('@fontsource/dm-sans')
    const vite = readFileSync(resolve(raiz, 'vite.config.ts'), 'utf8')
    expect(vite).not.toContain('api\\.dorfin\\.app')
    expect(vite).not.toContain('NetworkFirst')
  })

  it('huella de la API: si cambian los tipos o las llamadas, decide si subir VERSION_CACHE', () => {
    const raiz = resolve(__dirname, '../..')
    const texto = ['src/types/index.ts', 'src/lib/api/index.ts']
      .map((f) => readFileSync(resolve(raiz, f), 'utf8').replace(/\r\n/g, '\n'))
      .join('\n---\n')
    const huella = createHash('sha256').update(texto).digest('hex').slice(0, 12)
    expect(
      huella,
      'Cambiaron src/types/index.ts o src/lib/api/index.ts. Si cambió la forma de una respuesta ' +
        'que se guarda en el teléfono, sube VERSION_CACHE en src/lib/cacheConsultas.ts. ' +
        `En cualquier caso, actualiza HUELLA_API a '${huella}'.`,
    ).toBe(HUELLA_API)
  })
})

describe('Coherencia con la cola de series', () => {
  it('Inicio avisa de las series en cola que la racha aún no incluye', async () => {
    servidorConRed()
    await db.series_pendientes.add({
      id_cliente: 'id-ficticio-3', usuario_id: 7, nombre: 'Sentadilla', creada_en: Date.now(), intentos: 0, estado: 'pendiente',
      cuerpo: { ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '105', fecha: '2026-12-12', id_cliente: 'id-ficticio-3' },
    })
    await refrescarCola()
    abrirApp('/')
    expect(await screen.findByText('+1 serie sin sincronizar no incluida')).toBeInTheDocument()
  })

  it('«La última vez» muestra una serie de un entreno anterior que sigue en la cola', async () => {
    await entrenarConRedYCerrar()
    await db.series_pendientes.add({
      id_cliente: 'id-ficticio-4', usuario_id: 7, nombre: 'Sentadilla', creada_en: Date.now() - 86400_000, intentos: 0, estado: 'pendiente',
      cuerpo: { ejercicio_id: 3, series: 1, repeticiones: '6', rir: 1, descanso: '90s', anotaciones: '105', fecha: '2026-12-11', id_cliente: 'id-ficticio-4' },
    })
    servidorSinRed()
    modoAvion()
    abrirApp(ejercicioDesdeRutina)
    expect(await screen.findByText('105KG / 6 REPS / RIR 1')).toBeInTheDocument()
    expect(screen.getByText('En el teléfono · sin sincronizar')).toBeInTheDocument()
    await waitFor(() => expect(useWorkoutStore.getState().enCurso?.series[0]).toMatchObject({ peso: 105, repeticiones: 6 }))
  })
})

// ─────────────────────────────────────────────────────────────
// Fallos vistos en el iPhone con el PR #5 (docs/arquitectura/lectura-offline.md, sección 13).
// Invariante: una sesión sin red nunca borra ni empeora la caché guardada.
describe('D. Varias aperturas seguidas sin red', () => {
  const MENSAJE_VACIO = 'Abre DORFIN una vez con internet para tener tus rutinas en el teléfono.'

  /** Lo que se usó con red tiene que seguir en la copia del teléfono. */
  async function cacheIntacta() {
    const c = await cacheGuardada()
    expect(c, 'la copia del teléfono perdió la lista de rutinas').toContain('Pierna pesada')
    expect(c, 'la copia perdió los ejercicios de la rutina').toContain('"rir_objetivo"')
    expect(c, 'la copia perdió «la última vez» por nombre').toContain('"peso":102.5')
    expect(c, 'la copia perdió «la última vez» por id').toContain('"anotaciones":"102.5"')
  }

  it('D1. Fallo 1: la caché sobrevive a la 2.ª y 3.ª apertura en modo avión tras usar la app', async () => {
    await entrenarConRedYCerrar()
    await cacheIntacta()
    // Solo se falsea el reloj (no los temporizadores): entre aperturas pasan 10 minutos, más que
    // el staleTime de cualquier consulta, como al volver al gimnasio otro día.
    vi.useFakeTimers({ toFake: ['Date'] })

    for (const apertura of [1, 2, 3]) {
      vi.setSystemTime(Date.now() + 10 * 60_000)
      servidorSinRed()
      modoAvion()
      const qc = abrirApp('/rutinas', { conSincronizador: true })

      // Al abrir: se ve lo guardado (hoy, en la 2.ª apertura: «Abre DORFIN una vez con internet…»).
      await waitFor(() => {
        if (screen.queryByText('Pierna pesada')) return
        throw new Error(
          `Apertura ${apertura} sin red: no se ven las rutinas guardadas` +
            (screen.queryByText(MENSAJE_VACIO) ? ` (dice «${MENSAJE_VACIO}»)` : ''),
        )
      })
      await cacheIntacta()

      // Navega como con el dedo.
      fireEvent.click(screen.getByText('Pierna pesada'))
      fireEvent.click(await screen.findByText('Sentadilla'))
      expect(await screen.findByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()

      // Completa una serie (va a la cola) y deja pasar varios intervalos de escritura de la caché.
      // Desde la 2.ª apertura se retoma el mismo ejercicio, ya en series efectivas
      // (docs/arquitectura/ejercicio-en-curso.md): no hay aproximación que saltar.
      await waitFor(() => expect(useWorkoutStore.getState().enCurso).not.toBeNull())
      if (apertura === 1) fireEvent.click(await screen.findByText('Saltar aproximación'))
      fireEvent.click(await screen.findByText('Completar serie'))
      await waitFor(async () => expect(await db.series_pendientes.count()).toBe(apertura))
      await enReposo(qc) // lo que esta sesión sin red vaya a guardar, ya guardado

      expect(peticiones).toEqual([]) // nada salió a la red
      cerrarApp(qc)
    }
    await cacheIntacta()
  })


  it('D1-A. Igual con wifi sin salida (navigator «online», «Network Error»), tras agotar los reintentos', async () => {
    await entrenarConRedYCerrar()
    vi.useFakeTimers({ toFake: ['Date'] })
    for (const apertura of [1, 2, 3]) {
      vi.setSystemTime(Date.now() + 10 * 60_000)
      servidorSinRed()
      const qc = abrirApp('/rutinas', { sinReintentos: true })
      await waitFor(() => {
        if (screen.queryByText('Pierna pesada')) return
        throw new Error(`Apertura ${apertura} con wifi sin salida: no se ven las rutinas guardadas`)
      })
      fireEvent.click(screen.getByText('Pierna pesada'))
      fireEvent.click(await screen.findByText('Sentadilla'))
      expect(await screen.findByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
      await waitFor(() => expect(peticiones.some((p) => p.includes('/ultimo/3'))).toBe(true))
      await enReposo(qc)
      await cacheIntacta()
      cerrarApp(qc)
    }
  })


  it('D2. Fallo 2: con red solo la lista de rutinas; sin red, un ejercicio no visitado tiene «la última vez» y peso sugerido', async () => {
    servidorConRed()
    const qc = abrirApp('/rutinas')
    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()
    await waitFor(async () => expect(await cacheGuardada()).toContain('Pierna pesada'))
    await enReposo(qc) // también la precarga en segundo plano, guardada
    cerrarApp(qc)

    servidorSinRed()
    modoAvion()
    abrirApp(ejercicioDesdeRutina)
    await waitFor(() => expect(useWorkoutStore.getState().enCurso).not.toBeNull())
    expect(screen.queryByText('Sin conexión · no hay datos guardados de este ejercicio')).not.toBeInTheDocument()
    expect(screen.getByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
    expect(useWorkoutStore.getState().enCurso?.series[0]).toMatchObject({ peso: 102.5, repeticiones: 5 })
  })

  it('D3. Fallo 2: con red solo la lista de rutinas; sin red se llega al ejercicio desde el detalle de la rutina', async () => {
    servidorConRed()
    const qc = abrirApp('/rutinas')
    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()
    await waitFor(async () => expect(await cacheGuardada()).toContain('Pierna pesada'))
    await enReposo(qc)
    cerrarApp(qc)

    servidorSinRed()
    modoAvion()
    const qcSinRed = abrirApp('/rutinas')
    fireEvent.click(await screen.findByText('Pierna pesada'))
    // Sin red, los ejercicios ya están en el teléfono: se ven sin esperar a nada más.
    await enReposo(qcSinRed)
    fireEvent.click(screen.getByText('Sentadilla'))
    expect(await screen.findByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
  })
})

// ─────────────────────────────────────────────────────────────
describe('E. La copia del teléfono solo mejora (sección 13.1)', () => {
  const hace = (min: number) => Date.now() - min * 60_000
  const consulta = (clave: unknown[], data: unknown, dataUpdatedAt: number) => ({
    queryKey: clave,
    queryHash: JSON.stringify(clave),
    state: {
      data, dataUpdatedAt, status: 'success', fetchStatus: 'idle', error: null, errorUpdatedAt: 0,
      fetchFailureCount: 0, fetchFailureReason: null, dataUpdateCount: 1, errorUpdateCount: 0, isInvalidated: false, fetchMeta: null,
    },
  })
  const cliente = (...queries: ReturnType<typeof consulta>[]): PersistedClient =>
    ({ buster: String(VERSION_CACHE), timestamp: Date.now(), clientState: { queries, mutations: [] } }) as unknown as PersistedClient
  async function guardar(c: PersistedClient) {
    await db.cache_consultas.put({ clave: claveCache(7), usuario_id: 7, cliente: c })
  }
  async function guardado(clave: unknown[]) {
    const fila = await db.cache_consultas.get(claveCache(7))
    return fila?.cliente.clientState.queries.find((q) => q.queryHash === JSON.stringify(clave))?.state.data
  }

  it('E1. Lo guardado que no está en memoria se conserva', async () => {
    await guardar(cliente(consulta(['routines'], ['guardada'], hace(60)), consulta(['streak'], { racha: 5 }, hace(60))))
    crearPersister(7).persistClient(cliente(consulta(['routines'], ['nueva'], hace(1))))
    await vaciarGuardados()
    expect(await guardado(['routines'])).toEqual(['nueva'])
    expect(await guardado(['streak'])).toEqual({ racha: 5 })
  })

  it('E2. Un dato en memoria más viejo que el guardado no lo pisa; uno más nuevo sí', async () => {
    await guardar(cliente(consulta(['streak'], { racha: 5 }, hace(10)), consulta(['stats'], { total: 1 }, hace(10))))
    crearPersister(7).persistClient(cliente(consulta(['streak'], { racha: 2 }, hace(60)), consulta(['stats'], { total: 9 }, hace(1))))
    await vaciarGuardados()
    expect(await guardado(['streak'])).toEqual({ racha: 5 })
    expect(await guardado(['stats'])).toEqual({ total: 9 })
  })

  it('E3. Dos escrituras solapadas (dos pestañas, o el proveedor que se vuelve a montar) no pierden nada', async () => {
    const a = crearPersister(7)
    const b = crearPersister(7)
    a.persistClient(cliente(consulta(['routines'], ['de A'], hace(1))))
    b.persistClient(cliente(consulta(['streak'], { racha: 5 }, hace(1))))
    await vaciarGuardados()
    expect(await guardado(['routines'])).toEqual(['de A'])
    expect(await guardado(['streak'])).toEqual({ racha: 5 })
  })

  it('E4. Se descarta lo de más de 30 días y lo que no está en la lista, aunque esté guardado', async () => {
    await guardar(cliente(consulta(['routines'], ['vieja'], Date.now() - MAX_EDAD_CACHE_MS - 1000), consulta(['exercises', 'wger'], [], hace(1))))
    crearPersister(7).persistClient(cliente(consulta(['streak'], { racha: 5 }, hace(1))))
    await vaciarGuardados()
    expect(await guardado(['routines'])).toBeUndefined()
    expect(await guardado(['exercises', 'wger'])).toBeUndefined()
    expect(await guardado(['streak'])).toEqual({ racha: 5 })
  })

  it('E5. Si no se puede leer IndexedDB al abrir, no se borra nada y la siguiente apertura lo ve', async () => {
    await entrenarConRedYCerrar()
    const lectura = vi.spyOn(db.cache_consultas, 'get').mockRejectedValueOnce(new Error('UnknownError: Safari'))
    servidorSinRed()
    modoAvion()
    let qc = abrirApp('/rutinas')
    await waitFor(() => expect(lectura).toHaveBeenCalled())
    await enReposo(qc)
    expect(await cacheGuardada()).toContain('Pierna pesada')
    cerrarApp(qc)

    modoAvion()
    qc = abrirApp('/rutinas')
    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()
    cerrarApp(qc)
  })

  it('E6. Una copia corrupta se descarta y la app sigue funcionando', async () => {
    await db.cache_consultas.put({ clave: claveCache(7), usuario_id: 7, cliente: { buster: String(VERSION_CACHE), timestamp: Date.now(), clientState: 'basura' } as unknown as PersistedClient })
    servidorConRed()
    abrirApp('/rutinas')
    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()
    await waitFor(async () => expect(await cacheGuardada()).toContain('Pierna pesada'))
  })
})

// ─────────────────────────────────────────────────────────────
describe('F. Precarga de todos los ejercicios (GET /rutinas/precarga, sección 13.2)', () => {
  const precargas = () => peticiones.filter((p) => p === 'GET /rutinas/precarga').length

  /** Con red, solo la lista de rutinas; después se cierra. */
  async function soloListaConRed() {
    const qc = abrirApp('/rutinas')
    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()
    await waitFor(async () => expect(await cacheGuardada()).toContain('Pierna pesada'))
    await enReposo(qc)
    cerrarApp(qc)
  }

  it('F1. Una sola petición al abrir con red; sus piezas se guardan en el teléfono, ella no', async () => {
    servidorConRed()
    await soloListaConRed()
    expect(precargas()).toBe(1)
    const c = JSON.parse(await cacheGuardada()) as PersistedClient
    const claves = c.clientState.queries.map((q) => JSON.stringify(q.queryKey))
    expect(claves).toEqual(expect.arrayContaining([
      '["routine","1"]', '["rutina-ejercicios","1"]', '["ultimo-log",3]', '["ultimo-log-nombre","Sentadilla"]',
    ]))
    expect(claves).not.toContain('["precarga"]')
  })

  /**
   * Servidor con red que aún no tiene GET /rutinas/precarga (frontend publicado antes que Render).
   * El backend anterior responde 422 (lee «precarga» como /rutinas/{routine_id} y no es un entero);
   * se prueba también 404.
   */
  function servidorSinPrecarga(status = 422) {
    servidorConRed()
    const base = apiClient.defaults.adapter as (c: InternalAxiosRequestConfig) => Promise<AxiosResponse>
    apiClient.defaults.adapter = (config) => {
      if (config.url === '/rutinas/precarga') {
        peticiones.push('GET /rutinas/precarga')
        return Promise.reject(http(config, status))
      }
      return base(config)
    }
  }

  it.each([422, 404])('F2. Backend sin el endpoint (%i): una petición, sin reintentos, y con red todo funciona como antes', async (status) => {
    servidorSinPrecarga(status)
    const lista = abrirApp('/rutinas')
    expect(await screen.findByText('Pierna pesada')).toBeInTheDocument()
    await waitFor(() => expect(precargas()).toBe(1))
    // Ni reintentos ni una petición nueva cada vez que la app vuelve al primer plano.
    await enReposo(lista)
    await new Promise((r) => setTimeout(r, 50))
    focusManager.setFocused(false)
    focusManager.setFocused(true)
    await new Promise((r) => setTimeout(r, 50))
    focusManager.setFocused(undefined)
    expect(precargas()).toBe(1)
    await waitFor(async () => expect(await cacheGuardada()).toContain('Pierna pesada'))
    cerrarApp(lista)
    expect(await cacheGuardada()).not.toContain('"ultimo-log"')

    const qc = abrirApp(ejercicioDesdeRutina)
    expect(await screen.findByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    cerrarApp(qc)
  })

  it('F2-b. Backend sin el endpoint: sin red, lo no abierto sigue diciendo la verdad', async () => {
    servidorSinPrecarga()
    await soloListaConRed()
    servidorSinRed()
    modoAvion()
    abrirApp(ejercicioDesdeRutina)
    expect(await screen.findByText('Sin conexión · no hay datos guardados de este ejercicio')).toBeInTheDocument()
  })

  it('F3. No pisa un dato más reciente; sí uno más viejo', () => {
    const qc = new ClienteConsultas()
    const ahora = Date.now()
    qc.setQueryData(['ultimo-log-nombre', 'Sentadilla'], { fecha: '2026-12-12', peso: 110, repeticiones: 3, rir: 0, series: 1 }, { updatedAt: ahora })
    qc.setQueryData(['ultimo-log', 3], { ...ULTIMO, anotaciones: '90' }, { updatedAt: ahora - 60_000 })
    aplicarPrecarga(qc, PRECARGA as any, ahora - 1000)
    expect(qc.getQueryData(['ultimo-log-nombre', 'Sentadilla'])).toMatchObject({ peso: 110 })
    expect(qc.getQueryData(['ultimo-log', 3])).toMatchObject({ anotaciones: '102.5' })
    expect(qc.getQueryState(['ultimo-log', 3])?.dataUpdatedAt).toBe(ahora - 1000)
    expect(qc.getQueryData(['rutina-ejercicios', '1'])).toEqual(EJERCICIOS)
  })

  it('F4. «La última vez» de la cola sigue teniendo prioridad sobre la precarga', async () => {
    servidorConRed()
    await soloListaConRed()
    await db.series_pendientes.add({
      id_cliente: 'id-ficticio-5', usuario_id: 7, nombre: 'Sentadilla', creada_en: Date.now() - 86400_000, intentos: 0, estado: 'pendiente',
      cuerpo: { ejercicio_id: 3, series: 1, repeticiones: '6', rir: 1, descanso: '90s', anotaciones: '105', fecha: '2026-12-11', id_cliente: 'id-ficticio-5' },
    })
    servidorSinRed()
    modoAvion()
    abrirApp(ejercicioDesdeRutina)
    expect(await screen.findByText('105KG / 6 REPS / RIR 1')).toBeInTheDocument()
    expect(screen.getByText('En el teléfono · sin sincronizar')).toBeInTheDocument()
    await waitFor(() => expect(useWorkoutStore.getState().enCurso?.series[0]).toMatchObject({ peso: 105, repeticiones: 6 }))
  })

  it('F5. Se vuelve a pedir después de sincronizar series de la cola', async () => {
    servidorConRed()
    await db.series_pendientes.add({
      id_cliente: 'id-ficticio-6', usuario_id: 7, nombre: 'Sentadilla', creada_en: Date.now(), intentos: 0, estado: 'pendiente',
      cuerpo: { ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '107.5', fecha: '2026-12-12', id_cliente: 'id-ficticio-6' },
    })
    navegadorEnLinea = false
    const qc = abrirApp('/rutinas', { conSincronizador: true })
    // Sin red y sin copia: la pantalla lo dice (ya restaurada y tras intentarlo) y no hay rutinas.
    expect(await screen.findByText('Abre DORFIN una vez con internet para tener tus rutinas en el teléfono.')).toBeInTheDocument()
    await enReposo(qc)
    expect(screen.queryByText('Pierna pesada')).toBeNull()
    navegadorEnLinea = true
    window.dispatchEvent(new Event('online'))
    await waitFor(async () => expect(await db.series_pendientes.count()).toBe(0))
    await waitFor(() => expect(precargas()).toBe(2)) // al abrir con red + tras sincronizar
  })
})
