/**
 * Conservar el ejercicio en curso (docs/arquitectura/ejercicio-en-curso.md, incidencia #20).
 *
 * Con main (cd82ad3) fallan: el ejercicio en curso solo vivía en memoria y el descanso se
 * descontaba de segundo en segundo. Servidor simulado con un adaptador de axios que, como el
 * backend, guarda una sola fila por (usuario, id_cliente); IndexedDB en memoria. Datos ficticios.
 *
 * «Matar la app» = lo que hace iOS: desmontar todo y vaciar la memoria sin ejecutar las limpiezas
 * (la prueba devuelve la copia del teléfono a como estaba antes de desmontar). Antes, la app pasa
 * a segundo plano (visibilitychange → hidden), como en el iPhone.
 * «Suspender» = el reloj avanza (Date) pero el temporizador no corre.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import toast from 'react-hot-toast'

import apiClient from '@/lib/api/client'
import { createQueryClient } from '@/lib/queryClient'
import { useAuthStore } from '@/lib/stores/authStore'
import { useWorkoutStore } from '@/lib/stores/workoutStore'
import { db, sincronizador, useColaStore, cuerpoSerie, type CuerpoSerie, type SeriePendiente } from '@/lib/sync'
import { claveEnCurso, CADUCIDAD_EN_CURSO_MS, VERSION_EN_CURSO, type EjercicioEnCurso } from '@/lib/ejercicioEnCurso'
import { cerrarSesionLocal } from '@/lib/hooks'
import { SincronizadorSeries } from '@/components/shared/SeriesPendientes'
import { ReanudarAlAbrir } from '@/components/shared/EjercicioAMedias'
import { DialogoConfirmacion } from '@/components/shared/DialogoConfirmacion'
import { Avisos } from '@/components/shared/Avisos'
import EjercicioPage from '@/pages/EjercicioPage'
import RutinaDetailPage from '@/pages/RutinaDetailPage'
import HomePage from '@/pages/HomePage'
import { avisoAbierto, pulsarEnAviso, sinGuarda } from './ayuda-confirmacion'

// ── Servidor simulado ─────────────────────────────────────────
const USUARIO = 7
const RUTINA = { id: 1, usuario_id: USUARIO, nombre: 'Pierna pesada', dia: 1, completado_hoy: false }
const SENTADILLA = { id: 3, rutina_id: 1, nombre: 'Sentadilla', musculo: 'Pierna', series: 4, descanso: 90, rir_objetivo: [2, 2, 1, 1] }
const ZANCADA = { id: 4, rutina_id: 1, nombre: 'Zancada', musculo: 'Pierna', series: 3, descanso: 60, rir_objetivo: [] }
/** La sesión anterior: 102.5 kg × 5. */
const ANTERIOR = { fecha: '2026-12-10', peso: 102.5, repeticiones: 5, rir: 2, series: 1 }

type Fila = CuerpoSerie & { id: number; usuario_id: number }
let bd: Fila[]
let posts: CuerpoSerie[]
let conRed: boolean

const ok = (config: InternalAxiosRequestConfig, data: unknown, status = 200): Promise<AxiosResponse> =>
  Promise.resolve({ data, status, statusText: 'OK', headers: {}, config })
const sinRed = (config: InternalAxiosRequestConfig) => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)

function servidor() {
  apiClient.defaults.adapter = (config) => {
    if (!conRed) return Promise.reject(sinRed(config))
    const url = config.url ?? ''
    if (config.method === 'post' && url === '/training-logs/') {
      const cuerpo = JSON.parse(config.data) as CuerpoSerie
      posts.push(cuerpo)
      const existente = bd.find((f) => f.id_cliente === cuerpo.id_cliente)
      if (existente) return ok(config, existente, 200)
      const fila = { ...cuerpo, id: bd.length + 1, usuario_id: USUARIO }
      bd.push(fila)
      return ok(config, fila, 201)
    }
    // El historial incluye lo que llega hoy: la última fila sería la de hoy.
    const hoy = bd.map((f) => ({ fecha: f.fecha, peso: parseFloat(String(f.anotaciones)), repeticiones: parseInt(f.repeticiones), rir: f.rir, series: 1 }))
    if (url.includes('/historial/semanal')) return ok(config, [])
    if (url.includes('/historial')) return ok(config, { ejercicio_nombre: 'Sentadilla', logs: [ANTERIOR, ...hoy] })
    if (url.startsWith('/training-logs/ultimo/')) {
      const u = bd[bd.length - 1]
      return ok(config, u ?? { id: 1, usuario_id: USUARIO, ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '102.5', fecha: ANTERIOR.fecha })
    }
    if (url === '/rutinas/') return ok(config, [RUTINA])
    if (url === '/rutinas/1') return ok(config, RUTINA)
    if (url === '/rutinas/1/ejercicios/') return ok(config, [SENTADILLA, ZANCADA])
    if (url === '/training-logs/streak') return ok(config, { racha: 5, dias_entrenados: 12, dias_completados: [] })
    return ok(config, [])
  }
}

// ── La app ────────────────────────────────────────────────────
const estadoDe = (ej: typeof SENTADILLA) => ({
  exercise: { id: ej.id, nombre: ej.nombre, musculo: ej.musculo, descripcion: '' },
  series: ej.series, rutinaId: '1', descanso: ej.descanso, rir_objetivo: ej.rir_objetivo,
})
const SENTADILLA_DESDE_RUTINA = { pathname: '/ejercicio/3', state: estadoDe(SENTADILLA) }

let ruta = ''
function Ruta() {
  const l = useLocation()
  ruta = l.pathname
  return null
}

let clientes: QueryClient[] = []
function abrirApp(entrada: string | { pathname: string; state: unknown }) {
  const qc = createQueryClient()
  clientes.push(qc)
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entrada]}>
        <Ruta />
        <SincronizadorSeries />
        <ReanudarAlAbrir />
        <DialogoConfirmacion />
        <Avisos />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/rutinas/:id" element={<RutinaDetailPage />} />
          <Route path="/ejercicio/:id" element={<EjercicioPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return qc
}

const leerFoto = (usuario = USUARIO): EjercicioEnCurso | null => {
  const v = localStorage.getItem(claveEnCurso(usuario))
  return v ? JSON.parse(v) : null
}

/** Segundo plano: iOS avisa (visibilitychange → hidden, pagehide) antes de suspender o matar la app. */
function aSegundoPlano() {
  const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pagehide'))
  })
  vis.mockRestore()
}

function aPrimerPlano() {
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pageshow'))
  })
}

/** iOS mata la app: sin limpiezas de React (la copia queda como estaba) y sin memoria. */
async function matarApp() {
  aSegundoPlano()
  const copia = localStorage.getItem(claveEnCurso(USUARIO))
  cleanup()
  for (const qc of clientes) qc.clear()
  clientes = []
  if (copia === null) localStorage.removeItem(claveEnCurso(USUARIO))
  else localStorage.setItem(claveEnCurso(USUARIO), copia)
  useWorkoutStore.getState().resetWorkout()
  useColaStore.setState({ pendientes: [], sincronizadas: [], cargada: false, requiereSesion: false, sincronizando: false })
}

async function saltarAproximacion() {
  fireEvent.click(await screen.findByText('Saltar aproximación'))
}

async function completarSerie() {
  fireEvent.click(await screen.findByText('Completar serie', {}, { timeout: 3000 }))
}

/** Toca el número del peso y escribe uno nuevo (como en el teléfono). */
async function ponerPeso(actual: string, nuevo: string) {
  fireEvent.click(await screen.findByText(actual, { selector: 'span' }))
  const campo = await screen.findByRole('spinbutton')
  fireEvent.change(campo, { target: { value: nuevo } })
  fireEvent.keyDown(campo, { key: 'Enter' })
}

const serieEnPantalla = () => screen.findByText((_, el) => el?.tagName === 'P' && /^\d+ de \d+$/.test(el.textContent?.trim() ?? ''))

/** Una foto escrita a mano (para caducidad, versión, usuario y cierres a mitad). */
function fotoDe(cambios: Partial<EjercicioEnCurso> = {}): EjercicioEnCurso {
  const ahora = Date.now()
  return {
    version: VERSION_EN_CURSO,
    usuario_id: USUARIO,
    rutina_id: '1',
    ejercicio: { id: 3, nombre: 'Sentadilla', musculo: 'Pierna', descripcion: '' },
    total_series: 4,
    descanso_s: 90,
    rir_objetivo: [2, 2, 1, 1],
    iniciado_en: ahora - 10 * 60_000,
    ultima_vez: { tipo: 'dato', peso: 102.5, reps: 5, rir: 2, origen: 'servidor' },
    actualizado_en: ahora - 60_000,
    en_pantalla: false,
    tocado: true,
    fase: 'workout',
    aproximacion: 0,
    peso_sin_dato: false,
    series: [1, 2, 3, 4].map((n) => ({ serieNum: n, peso: 102.5, repeticiones: 5, rir: 2 as const, completada: false })),
    registrando: [],
    descanso: null,
    ...cambios,
  } as EjercicioEnCurso
}

const guardarFoto = (f: EjercicioEnCurso) => localStorage.setItem(claveEnCurso(f.usuario_id), JSON.stringify(f))

beforeAll(() => {
  // El aviso de confirmación y los avisos miran prefers-reduced-motion.
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

beforeEach(async () => {
  localStorage.clear()
  if (!db.isOpen()) await db.open()
  await db.series_pendientes.clear()
  bd = []
  posts = []
  conRed = true
  ruta = ''
  sincronizador.intervaloMs = 40
  sinGuarda()
  servidor()
  useColaStore.setState({ pendientes: [], sincronizadas: [], cargada: false, requiereSesion: false, sincronizando: false })
  useAuthStore.getState().setAuth({ id: USUARIO, nombre: 'Atleta', email: 'atleta@example.com' } as any, 'tok', 'ref')
  useWorkoutStore.getState().resetWorkout()
})

afterEach(async () => {
  cleanup()
  toast.remove() // los avisos viven en un almacén global: no pasan a la prueba siguiente
  for (const qc of clientes) qc.clear()
  clientes = []
  await waitFor(() => expect(useColaStore.getState().sincronizando).toBe(false))
  useWorkoutStore.getState().resetWorkout()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// ─────────────────────────────────────────────────────────────
describe('1-2. El progreso sobrevive', () => {
  it('1. iOS mata la app tras la serie 1 y un peso cambiado: se retoma en la serie 2 con todo', async () => {
    abrirApp(SENTADILLA_DESDE_RUTINA)
    await saltarAproximacion()
    await completarSerie()
    await waitFor(() => expect(useWorkoutStore.getState().enCurso?.series[0].completada).toBe(true))
    const id1 = useWorkoutStore.getState().enCurso!.series[0].idCliente
    expect(id1).toBeTruthy()
    fireEvent.click(await screen.findByText('Saltar'))  // corta el descanso
    await ponerPeso('102.5', '107.5')
    await matarApp()

    abrirApp(SENTADILLA_DESDE_RUTINA)
    expect((await serieEnPantalla()).textContent).toMatch(/^2 de 4/)
    expect(screen.getByText('💪 Series efectivas')).toBeInTheDocument()
    expect(screen.getByText('107.5', { selector: 'span' })).toBeInTheDocument()
    const s = useWorkoutStore.getState().enCurso!.series
    expect(s[0]).toMatchObject({ completada: true, idCliente: id1 })
    expect(s[1]).toMatchObject({ completada: false, peso: 107.5 })
  })

  it('2. «Volver» y entrar otra vez (sin que iOS haga nada) conserva el progreso', async () => {
    abrirApp(SENTADILLA_DESDE_RUTINA)
    await saltarAproximacion()
    await completarSerie()
    fireEvent.click(await screen.findByText('Saltar'))
    fireEvent.click(await screen.findByText('Volver'))
    await waitFor(() => expect(ruta).toBe('/rutinas/1'))
    expect(leerFoto()?.en_pantalla).toBe(false)

    fireEvent.click(await screen.findByText('Sentadilla', { selector: 'h3' }))
    await waitFor(() => expect(ruta).toBe('/ejercicio/3'))
    expect((await serieEnPantalla()).textContent).toMatch(/^2 de 4/)
    expect(useWorkoutStore.getState().enCurso!.series[0].completada).toBe(true)
  })
})

describe('3-5. Descanso por hora de fin', () => {
  it('3. Suspendida 60 s en un descanso de 90 s: al volver marca 0:30', async () => {
    abrirApp(SENTADILLA_DESDE_RUTINA)
    await saltarAproximacion()
    await completarSerie()
    expect(await screen.findByText(/^1:(29|30)$/)).toBeInTheDocument()

    vi.useFakeTimers({ toFake: ['Date'] })
    aSegundoPlano()
    vi.setSystemTime(Date.now() + 60_000) // el reloj avanza; el temporizador de la página, no
    aPrimerPlano()
    expect(await screen.findByText(/^0:(29|30)$/)).toBeInTheDocument()
  })

  it('4. El último descanso termina con la app cerrada: al volver, a la rutina con la marca escrita', async () => {
    const hace = Date.now() - 2 * 60_000
    const series = [1, 2, 3, 4].map((n) => ({
      serieNum: n, peso: 102.5, repeticiones: 5, rir: 2 as const, completada: true, idCliente: `00000000-0000-4000-8000-00000000000${n}`,
    }))
    guardarFoto(fotoDe({ series, en_pantalla: true, descanso: { tipo: 'serie', inicio_en: hace, fin_en: hace + 90_000 } }))

    abrirApp('/')
    await waitFor(() => expect(ruta).toBe('/rutinas/1'))
    await waitFor(() => {
      const marcas = Object.keys(localStorage).filter((k) => k.startsWith(`dorfin-completados-u${USUARIO}-r1-`))
      expect(marcas.some((k) => JSON.parse(localStorage.getItem(k)!).includes(3))).toBe(true)
    })
    await waitFor(() => expect(leerFoto()).toBeNull())
  })

  it('5. Descanso de aproximación terminado con la app cerrada: sigue en la aproximación siguiente', async () => {
    abrirApp(SENTADILLA_DESDE_RUTINA)
    fireEvent.click(await screen.findByText('Listo — siguiente aproximación'))
    expect(await screen.findByText('Descanso aproximación')).toBeInTheDocument()
    await matarApp()

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 61_000)
    abrirApp(SENTADILLA_DESDE_RUTINA)
    expect(await screen.findByText(/Serie 2 de 4 — 50% del peso/)).toBeInTheDocument()
    // Sin descanso en marcha (el temporizador puede tardar lo que dura su animación de salida).
    expect(useWorkoutStore.getState().enCurso?.descanso).toBeNull()
    await waitFor(() => expect(screen.queryByText('Descanso aproximación')).not.toBeInTheDocument())
  })
})

describe('6-8. Reanudar, caducidad y usuario', () => {
  it('6a. Abrir en Inicio estando en el ejercicio cuando iOS cerró la app: directo a él', async () => {
    abrirApp(SENTADILLA_DESDE_RUTINA)
    await saltarAproximacion()
    await completarSerie()
    await matarApp()
    expect(leerFoto()?.en_pantalla).toBe(true)

    abrirApp('/')
    await waitFor(() => expect(ruta).toBe('/ejercicio/3'))
    expect(await screen.findByText(/Retomando Sentadilla · serie 2 de 4/)).toBeInTheDocument()
    expect((await serieEnPantalla()).textContent).toMatch(/^2 de 4/)
  })

  it('6b. Si saliste tú, Inicio no te mueve y ofrece «Continuar»', async () => {
    guardarFoto(fotoDe({ en_pantalla: false, series: fotoDe().series.map((s, i) => (i === 0 ? { ...s, completada: true, idCliente: 'a' } : s)) }))
    abrirApp('/')
    expect(await screen.findByText(/Sentadilla a medias · 1 de 4 series/)).toBeInTheDocument()
    expect(ruta).toBe('/')
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    await waitFor(() => expect(ruta).toBe('/ejercicio/3'))
    expect((await serieEnPantalla()).textContent).toMatch(/^2 de 4/)
  })

  it('7a. D4: empezada a las 23:30 y reabierta a las 00:10 se retoma (no caduca al cambiar de día)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 13, 23, 30))
    guardarFoto(fotoDe({ en_pantalla: true, iniciado_en: Date.now(), actualizado_en: Date.now(),
      series: fotoDe().series.map((s, i) => (i === 0 ? { ...s, completada: true, idCliente: 'a' } : s)) }))
    vi.setSystemTime(new Date(2026, 11, 14, 0, 10))
    abrirApp('/')
    await waitFor(() => expect(ruta).toBe('/ejercicio/3'))
    expect((await serieEnPantalla()).textContent).toMatch(/^2 de 4/)
  })

  it('7b. Más de 3 h sin tocar nada: se borra con el aviso de «a medias» y no se retoma', async () => {
    const viejo = Date.now() - CADUCIDAD_EN_CURSO_MS - 60_000
    guardarFoto(fotoDe({ en_pantalla: true, actualizado_en: viejo,
      series: fotoDe().series.map((s, i) => (i < 2 ? { ...s, completada: true, idCliente: `id${i}` } : s)) }))
    abrirApp('/')
    expect(await screen.findByText(/Sentadilla quedó a medias \(2 de 4 series guardadas\)/)).toBeInTheDocument()
    expect(ruta).toBe('/')
    expect(leerFoto()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Continuar' })).not.toBeInTheDocument()
  })

  it('8. La foto es por usuario; cerrar sesión la borra y no toca la cola de series', async () => {
    guardarFoto(fotoDe({ usuario_id: 8 }))
    abrirApp('/')
    await screen.findByText('Racha')
    expect(screen.queryByText(/a medias/)).not.toBeInTheDocument()
    cleanup()

    abrirApp(SENTADILLA_DESDE_RUTINA)
    expect(await screen.findByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
    conRed = false // la serie se queda en la cola
    await saltarAproximacion()
    await completarSerie()
    await waitFor(async () => expect(await db.series_pendientes.count()).toBe(1))
    expect(leerFoto()).not.toBeNull()

    cerrarSesionLocal(clientes[clientes.length - 1])
    expect(leerFoto()).toBeNull()
    expect(useWorkoutStore.getState().enCurso).toBeNull()
    expect(localStorage.getItem(claveEnCurso(8))).not.toBeNull() // la de otra cuenta no se toca
    expect(await db.series_pendientes.count()).toBe(1)
  })
})

describe('9-13. Coherencia con la cola y «la última vez»', () => {
  it('9. Restaurar no envía nada ni cambia la cola', async () => {
    abrirApp(SENTADILLA_DESDE_RUTINA)
    await saltarAproximacion()
    await completarSerie()
    await waitFor(() => expect(bd).toHaveLength(1))
    await matarApp()
    const antes = posts.length

    abrirApp(SENTADILLA_DESDE_RUTINA)
    expect((await serieEnPantalla()).textContent).toMatch(/^2 de 4/)
    await new Promise((r) => setTimeout(r, 150))
    expect(posts.length).toBe(antes)
    expect(bd).toHaveLength(1)
    expect(await db.series_pendientes.count()).toBe(0)
  })

  it('10. Condición 1: la foto con la serie ya está escrita cuando la serie llega a IndexedDB', async () => {
    const vistoAlEncolar: (EjercicioEnCurso | null)[] = []
    const alCrear = (_clave: unknown, serie: SeriePendiente) => {
      const f = leerFoto()
      vistoAlEncolar.push(f && f.series.some((s) => s.completada && s.idCliente === serie.id_cliente) ? f : null)
    }
    db.series_pendientes.hook('creating', alCrear)
    try {
      abrirApp(SENTADILLA_DESDE_RUTINA)
      await saltarAproximacion()
      await completarSerie()
      await waitFor(() => expect(vistoAlEncolar).toHaveLength(1))
    } finally {
      db.series_pendientes.hook('creating').unsubscribe(alCrear)
    }
    expect(vistoAlEncolar[0]).not.toBeNull()
    // Confirmada la cola, sale de «registrando».
    await waitFor(() => expect(leerFoto()?.registrando).toEqual([]))
  })

  it('11. Cierre entre la foto y la cola: al restaurar se encola con el mismo id_cliente, una sola fila', async () => {
    const cuerpo = cuerpoSerie({ ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '102.5' })
    // El servidor ya la tenía (llegó y salió de la cola), pero la foto no se enteró.
    bd.push({ ...cuerpo, id: 1, usuario_id: USUARIO })
    const series = fotoDe().series.map((s, i) => (i === 0 ? { ...s, completada: true, idCliente: cuerpo.id_cliente } : s))
    guardarFoto(fotoDe({ series, registrando: [{ serieNum: 1, nombre: 'Sentadilla', cuerpo }] }))
    // Y otra que nunca llegó a la cola.
    const cuerpo2 = cuerpoSerie({ ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '102.5' })
    const f = leerFoto()!
    f.series[1] = { ...f.series[1], completada: true, idCliente: cuerpo2.id_cliente }
    f.registrando.push({ serieNum: 2, nombre: 'Sentadilla', cuerpo: cuerpo2 })
    guardarFoto(f)

    abrirApp(SENTADILLA_DESDE_RUTINA)
    expect((await serieEnPantalla()).textContent).toMatch(/^3 de 4/)
    await waitFor(() => expect(leerFoto()?.registrando).toEqual([]))
    await waitFor(async () => expect(await db.series_pendientes.count()).toBe(0))
    expect(bd.filter((x) => x.id_cliente === cuerpo.id_cliente)).toHaveLength(1)
    expect(bd.filter((x) => x.id_cliente === cuerpo2.id_cliente)).toHaveLength(1)
    expect(bd).toHaveLength(2)
  })

  it('12. Red de seguridad: una serie en la cola que la foto no tiene se adopta', async () => {
    conRed = false
    const inicio = Date.now() - 5 * 60_000
    guardarFoto(fotoDe({ iniciado_en: inicio }))
    const cuerpo = cuerpoSerie({ ejercicio_id: 3, series: 1, repeticiones: '6', rir: 1, descanso: '90s', anotaciones: '105' })
    await db.series_pendientes.add({
      id_cliente: cuerpo.id_cliente, usuario_id: USUARIO, nombre: 'Sentadilla', cuerpo,
      creada_en: inicio + 60_000, intentos: 0, estado: 'pendiente',
    })
    // Una de antes de empezar este ejercicio no se adopta.
    const vieja = cuerpoSerie({ ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '100' })
    await db.series_pendientes.add({
      id_cliente: vieja.id_cliente, usuario_id: USUARIO, nombre: 'Sentadilla', cuerpo: vieja,
      creada_en: inicio - 60 * 60_000, intentos: 0, estado: 'pendiente',
    })

    abrirApp(SENTADILLA_DESDE_RUTINA)
    // El cruce con la cola es asíncrono (lee IndexedDB).
    await waitFor(() => expect(useWorkoutStore.getState().enCurso?.series[0].completada).toBe(true))
    expect((await serieEnPantalla()).textContent).toMatch(/^2 de 4/)
    expect(useWorkoutStore.getState().enCurso!.series[0]).toMatchObject({
      completada: true, idCliente: cuerpo.id_cliente, peso: 105, repeticiones: 6, rir: 1,
    })
    expect(await db.series_pendientes.count()).toBe(2) // no se envía ni se añade nada
  })

  it('13. Condición 2: al reanudar, «la última vez» y el peso salen de la sesión anterior', async () => {
    abrirApp(SENTADILLA_DESDE_RUTINA)
    expect(await screen.findByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
    await saltarAproximacion()
    // Serie 1 a 110 kg, llega al servidor.
    await ponerPeso('102.5', '110')
    await completarSerie()
    await waitFor(() => expect(bd).toHaveLength(1))
    fireEvent.click(await screen.findByText('Saltar'))
    // Serie 2 a 110 kg, sin red: se queda en la cola.
    conRed = false
    await ponerPeso('102.5', '110')
    await completarSerie()
    await waitFor(async () => expect(await db.series_pendientes.count()).toBe(1))
    await matarApp()

    conRed = true // el servidor ya devuelve 110 kg de hoy como última serie
    abrirApp(SENTADILLA_DESDE_RUTINA)
    expect((await serieEnPantalla()).textContent).toMatch(/^3 de 4/)
    await waitFor(() => expect(bd).toHaveLength(2))
    await new Promise((r) => setTimeout(r, 100)) // las consultas ya trajeron lo de hoy
    expect(screen.getByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
    expect(screen.queryByText(/110KG/)).not.toBeInTheDocument()
    expect(screen.getByText('102.5', { selector: 'span' })).toBeInTheDocument() // peso de la serie 3
    expect(useWorkoutStore.getState().enCurso!.series[2].peso).toBe(102.5)
  })

  it('13b. Condición 2 en aproximación: el peso de las aproximaciones sale de la sesión anterior', async () => {
    // Hoy ya hay una serie de 120 kg en el servidor (de este ejercicio, tras empezar).
    guardarFoto(fotoDe({ fase: 'warmup', aproximacion: 1 }))
    bd.push({ ...cuerpoSerie({ ejercicio_id: 3, series: 1, repeticiones: '3', rir: 0, descanso: '90s', anotaciones: '120' }), id: 1, usuario_id: USUARIO })
    abrirApp(SENTADILLA_DESDE_RUTINA)
    // 50 % de 102.5 = 51.25 → 52.5 (múltiplo de 2.5); con 120 serían 60.
    expect(await screen.findByText(/Serie 2 de 4 — 50% del peso/)).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 100))
    expect(screen.getAllByText('52.5').length).toBeGreaterThan(0)
    expect(screen.queryByText('60')).not.toBeInTheDocument()
    expect(screen.getByText('102.5KG / 5 REPS / RIR 2')).toBeInTheDocument()
  })
})

describe('14-16. Escrituras, copias inválidas y otro ejercicio', () => {
  it('14. Abrir sin tocar nada no escribe; mantener pulsado «+» escribe como mucho 2 veces; segundo plano escribe lo pendiente', async () => {
    const escrituras: string[] = []
    const original = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === claveEnCurso(USUARIO)) escrituras.push(v)
      return original.call(this, k, v)
    })
    abrirApp(SENTADILLA_DESDE_RUTINA)
    await screen.findByText('Saltar aproximación')
    await new Promise((r) => setTimeout(r, 100))
    expect(escrituras).toHaveLength(0)

    await saltarAproximacion()
    await screen.findByText('Completar serie')
    escrituras.length = 0
    const mas = await screen.findByRole('button', { name: 'Subir Repeticiones' })
    fireEvent.pointerDown(mas)
    await new Promise((r) => setTimeout(r, 1000))
    fireEvent.pointerUp(mas)
    expect(escrituras.length).toBeLessThanOrEqual(1)
    aSegundoPlano()
    expect(escrituras.length).toBeGreaterThanOrEqual(1)
    expect(escrituras.length).toBeLessThanOrEqual(2)
    // Mantener pulsado 1 s sube varios pasos (#41: antes solo subía uno, a 6).
    expect(JSON.parse(escrituras[escrituras.length - 1]).series[0].repeticiones).toBeGreaterThanOrEqual(10)
  })

  it('15. Copia corrupta, de otra versión o de otro usuario en la clave: se ignora y se borra', async () => {
    for (const malo of ['{no es json', JSON.stringify({ ...fotoDe(), version: 99 }), JSON.stringify({ ...fotoDe(), usuario_id: 8 })]) {
      localStorage.setItem(claveEnCurso(USUARIO), malo)
      abrirApp(SENTADILLA_DESDE_RUTINA)
      expect(await screen.findByText('Saltar aproximación')).toBeInTheDocument()
      expect(screen.getByText('🔥 Aproximación')).toBeInTheDocument()
      await waitFor(() => expect(localStorage.getItem(claveEnCurso(USUARIO))).toBeNull())
      cleanup()
      useWorkoutStore.getState().resetWorkout()
    }
  })

  it('16. D5: con series hechas, entrar en otro ejercicio pregunta; sin series hechas, no', async () => {
    const conSerie = fotoDe({ series: fotoDe().series.map((s, i) => (i === 0 ? { ...s, completada: true, idCliente: 'a' } : s)) })
    guardarFoto(conSerie)
    abrirApp('/rutinas/1')
    fireEvent.click(await screen.findByText('Zancada', { selector: 'h3' }))
    expect(await avisoAbierto()).toHaveTextContent(/Sentadilla a medias \(1 de 4\)/)
    await pulsarEnAviso('Cancelar')
    await new Promise((r) => setTimeout(r, 50))
    expect(ruta).toBe('/rutinas/1')
    expect(leerFoto()).not.toBeNull()

    fireEvent.click(await screen.findByText('Zancada', { selector: 'h3' }))
    await pulsarEnAviso('Empezar Zancada')
    await waitFor(() => expect(ruta).toBe('/ejercicio/4'))
    await waitFor(() => expect(leerFoto()).toBeNull())
    cleanup()

    // Sin series efectivas hechas: no pregunta.
    useWorkoutStore.getState().resetWorkout()
    guardarFoto(fotoDe({ fase: 'warmup', aproximacion: 2 }))
    abrirApp('/rutinas/1')
    fireEvent.click(await screen.findByText('Zancada', { selector: 'h3' }))
    await waitFor(() => expect(ruta).toBe('/ejercicio/4'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('17. El ejercicio ya no está en la rutina: al saberlo, la copia se descarta (las series no se tocan)', async () => {
    guardarFoto(fotoDe({ ejercicio: { id: 99, nombre: 'Prensa', musculo: 'Pierna', descripcion: '' } as any }))
    abrirApp('/rutinas/1')
    expect(await screen.findByText('Zancada', { selector: 'h3' })).toBeInTheDocument()
    await waitFor(() => expect(leerFoto()).toBeNull())
    expect(screen.queryByText(/Prensa a medias/)).not.toBeInTheDocument()
  })
})

// ── Mantener pulsado «+» / «−» (incidencia #41) ────────────────
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Apunta cada valor que toma la serie 1 (peso o repeticiones) en el ejercicio en curso. */
function anotarValores(campo: 'peso' | 'repeticiones') {
  const valores: number[] = []
  const quitar = useWorkoutStore.subscribe((s) => {
    const v = s.enCurso?.series[0][campo]
    if (v !== undefined) valores.push(v)
  })
  return { valores, quitar, cambios: () => valores.length }
}

const serie1 = () => useWorkoutStore.getState().enCurso!.series[0]
const dosDecimales = (v: number) => Math.round(v * 100) / 100 === v

async function enSerie1() {
  abrirApp(SENTADILLA_DESDE_RUTINA)
  await saltarAproximacion()
  await screen.findByText('Completar serie')
}

describe('18-25. Mantener pulsado «+» o «−» (#41)', () => {
  it('18. Peso: mantener «+» 1 s sube varios pasos de 2,5 kg', async () => {
    await enSerie1()
    const { valores, quitar } = anotarValores('peso')
    const mas = await screen.findByRole('button', { name: 'Subir Peso (KG)' })
    fireEvent.pointerDown(mas)
    await esperar(1000)
    fireEvent.pointerUp(mas)
    quitar()
    expect(serie1().peso).toBeGreaterThanOrEqual(102.5 + 5 * 2.5)
    for (const v of valores) expect(((v - 102.5) / 2.5) % 1).toBe(0)
  })

  it('19. Repeticiones: mantener «−» 1 s baja hasta el mínimo (1) y nunca por debajo', async () => {
    await enSerie1()
    const { valores, quitar } = anotarValores('repeticiones')
    const menos = await screen.findByRole('button', { name: 'Bajar Repeticiones' })
    fireEvent.pointerDown(menos)
    await esperar(1000)
    fireEvent.pointerUp(menos)
    quitar()
    expect(serie1().repeticiones).toBe(1)
    expect(Math.min(...valores)).toBe(1)
  })

  it('20. Al soltar se detiene', async () => {
    await enSerie1()
    const mas = await screen.findByRole('button', { name: 'Subir Repeticiones' })
    fireEvent.pointerDown(mas)
    await esperar(600)
    fireEvent.pointerUp(mas)
    const alSoltar = serie1().repeticiones
    expect(alSoltar).toBeGreaterThanOrEqual(8)
    const { cambios, quitar } = anotarValores('repeticiones')
    await esperar(500)
    quitar()
    expect(cambios()).toBe(0)
    expect(serie1().repeticiones).toBe(alSoltar)
  })

  it('21. iOS interrumpe el toque (pointercancel): se detiene', async () => {
    await enSerie1()
    const mas = await screen.findByRole('button', { name: 'Subir Repeticiones' })
    fireEvent.pointerDown(mas)
    await esperar(600)
    fireEvent.pointerCancel(mas)
    expect(serie1().repeticiones).toBeGreaterThanOrEqual(8)
    const { cambios, quitar } = anotarValores('repeticiones')
    await esperar(500)
    quitar()
    expect(cambios()).toBe(0)
  })

  it('22. La app pasa a segundo plano con el dedo puesto: se detiene', async () => {
    await enSerie1()
    const mas = await screen.findByRole('button', { name: 'Subir Repeticiones' })
    fireEvent.pointerDown(mas)
    await esperar(600)
    aSegundoPlano()
    expect(serie1().repeticiones).toBeGreaterThanOrEqual(8)
    const { cambios, quitar } = anotarValores('repeticiones')
    await esperar(500)
    quitar()
    expect(cambios()).toBe(0)
  })

  it('23. La pantalla se cierra con el dedo puesto: no sigue cambiando el ejercicio', async () => {
    await enSerie1()
    const mas = await screen.findByRole('button', { name: 'Subir Repeticiones' })
    fireEvent.pointerDown(mas)
    await esperar(600)
    expect(serie1().repeticiones).toBeGreaterThanOrEqual(8)
    cleanup()
    const { cambios, quitar } = anotarValores('repeticiones')
    await esperar(500)
    quitar()
    expect(cambios()).toBe(0)
  })

  it('24. Peso escrito a mano (33,3): mantener «−» o «+» nunca da más de 2 decimales', async () => {
    await enSerie1()
    await ponerPeso('102.5', '33.3')
    await screen.findByText('33.3', { selector: 'span' })
    const { valores, quitar } = anotarValores('peso')
    // En coma flotante, 33,3 − 2,5 = 30.799999999999997.
    const menos = await screen.findByRole('button', { name: 'Bajar Peso (KG)' })
    fireEvent.pointerDown(menos)
    await esperar(1000)
    fireEvent.pointerUp(menos)
    expect(serie1().peso).toBeLessThanOrEqual(33.3 - 5 * 2.5)
    const abajo = serie1().peso
    const mas = await screen.findByRole('button', { name: 'Subir Peso (KG)' })
    fireEvent.pointerDown(mas)
    await esperar(1000)
    fireEvent.pointerUp(mas)
    expect(serie1().peso).toBeGreaterThanOrEqual(abajo + 5 * 2.5)
    quitar()
    expect(valores.length).toBeGreaterThan(0)
    for (const v of valores) expect(dosDecimales(v), `valor ${v}`).toBe(true)
  })

  it('25. Sin peso conocido: mantener «+» pone el valor final en todas las series que faltan', async () => {
    conRed = false
    const series = fotoDe().series.map((s) => ({ ...s, peso: 0 }))
    guardarFoto(fotoDe({ en_pantalla: true, peso_sin_dato: true, ultima_vez: { tipo: 'sin-datos' } as any, series }))
    abrirApp('/')
    await waitFor(() => expect(ruta).toBe('/ejercicio/3'))
    const mas = await screen.findByRole('button', { name: 'Subir Peso (KG)' })
    fireEvent.pointerDown(mas)
    await esperar(1000)
    fireEvent.pointerUp(mas)
    const pesos = useWorkoutStore.getState().enCurso!.series.map((s) => s.peso)
    expect(pesos[0]).toBeGreaterThanOrEqual(5 * 2.5)
    expect(new Set(pesos).size).toBe(1)
  })
})
