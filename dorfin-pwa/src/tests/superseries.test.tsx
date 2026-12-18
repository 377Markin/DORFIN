/**
 * Superseries (#52), PR 1: la foto del ejercicio en curso pasa a v2 sin cambiar la conducta
 * (docs/arquitectura/superseries.md, 4.2, sección 7 y D6/D12/D13). Un ejercicio = una superserie
 * de 1 (`companeros: []`). Datos ficticios.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, join, relative } from 'node:path'
import { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, screen, fireEvent, waitFor, cleanup, act, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import toast from 'react-hot-toast'
import * as foto from '@/lib/ejercicioEnCurso'
import {
  caducado, claveEnCurso, guardarEnCurso, leerEnCurso, serieActual, seriesHechas, CADUCIDAD_EN_CURSO_MS, VERSION_EN_CURSO,
  type EjercicioDeLaFoto, type EjercicioEnCurso,
} from '@/lib/ejercicioEnCurso'
import { ejerciciosDe as ejerciciosDeLaFoto, ejercicioDelTurno as ejercicioDelTurnoDe } from '@/lib/ejercicioEnCurso'
import { useWorkoutStore } from '@/lib/stores/workoutStore'
import apiClient from '@/lib/api/client'
import { createQueryClient } from '@/lib/queryClient'
import { useAuthStore } from '@/lib/stores/authStore'
import { db, sincronizador, useColaStore, cuerpoSerie, type CuerpoSerie } from '@/lib/sync'
import { SincronizadorSeries } from '@/components/shared/SeriesPendientes'
import { ReanudarAlAbrir } from '@/components/shared/EjercicioAMedias'
import { DialogoConfirmacion } from '@/components/shared/DialogoConfirmacion'
import EjercicioPage from '@/pages/EjercicioPage'
import RutinaDetailPage from '@/pages/RutinaDetailPage'
import HomePage from '@/pages/HomePage'
import { avisoAbierto, pulsarEnAviso, sinGuarda } from './ayuda-confirmacion'

const USUARIO = 7
// Funciones nuevas del PR 1, leídas del módulo (así el resto del archivo carga aunque no existan).
const { ejerciciosDe, ejercicioDelTurno, cambiarEjercicio } = foto as unknown as Record<string, (...a: unknown[]) => unknown>

type Foto = Record<string, unknown>

/** Lo que tiene una foto v1, tal cual la escribía la app antes de este PR. */
function fotoV1(cambios: Foto = {}): Foto {
  const ahora = Date.now()
  return {
    version: 1,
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
    series: [1, 2, 3, 4].map((n) => ({
      serieNum: n, peso: 102.5, repeticiones: 5, rir: 2, completada: n === 1, ...(n === 1 ? { idCliente: 'c-1' } : {}),
    })),
    registrando: [{ serieNum: 1, nombre: 'Sentadilla', cuerpo: { ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '102.5', fecha: '2026-12-17', id_cliente: 'c-1' } }],
    descanso: { tipo: 'serie', inicio_en: ahora - 30_000, fin_en: ahora + 60_000 },
    ...cambios,
  }
}

/** Un compañero con forma válida (para probar rangos con companeros.length = 1). */
const companero = (id = 5): Foto => ({
  ejercicio: { id, nombre: 'Remo', musculo: 'Espalda', descripcion: '' },
  total_series: 3, descanso_s: 60, rir_objetivo: [2, 2, 1], iniciado_en: Date.now(),
  ultima_vez: { tipo: 'sin-datos' }, fase: 'workout', aproximacion: 0, peso_sin_dato: true,
  series: [], registrando: [],
})

/** Foto de la versión actual con los campos de superserie que se pasen (o sin ellos). */
const fotoActual = (cambios: Foto = {}) => fotoV1({ version: VERSION_EN_CURSO, ...cambios })

const escribir = (f: Foto | string, usuario = USUARIO) =>
  localStorage.setItem(claveEnCurso(usuario), typeof f === 'string' ? f : JSON.stringify(f))
const guardada = (usuario = USUARIO): Foto | null => {
  const v = localStorage.getItem(claveEnCurso(usuario))
  return v ? JSON.parse(v) : null
}
/** Una foto corrupta: se lee como null, queda borrada y no se rellena. */
function esperaDescartada(f: Foto, motivo: string) {
  escribir(f)
  expect(leerEnCurso(USUARIO), motivo).toBeNull()
  expect(localStorage.getItem(claveEnCurso(USUARIO)), motivo).toBeNull()
}

beforeEach(() => {
  localStorage.clear()
  useWorkoutStore.getState().resetWorkout()
})

describe('Superseries, PR 1: foto v2', () => {
  it('1. Una foto v1 se lee como v2 (companeros [], turno 0, ronda 1) con lo mismo dentro y queda reescrita como v2', () => {
    const v1 = fotoV1()
    escribir(v1)
    const f = leerEnCurso(USUARIO) as unknown as Foto | null
    expect(f).not.toBeNull()
    expect(f).toMatchObject({ version: 2, companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [] })
    // Lo de v1 no cambia: mismas series, registrando y descanso.
    const { version: _v, ...restoV1 } = v1
    expect(f).toMatchObject(restoV1)
    // Reescrita en el teléfono como v2 (la próxima lectura ya no migra).
    expect(guardada()).toEqual(f)
  })

  it('1b. Migrar no toca actualizado_en ni iniciado_en: la caducidad de 3 h no se alarga', () => {
    const ahora = Date.now()
    // A 1 min de caducar y ya caducada: la migración no debe cambiar ninguna de las dos.
    for (const hace of [CADUCIDAD_EN_CURSO_MS - 60_000, CADUCIDAD_EN_CURSO_MS + 60_000]) {
      for (const version of [1, 2]) {
        const v = fotoV1({ version, actualizado_en: ahora - hace, iniciado_en: ahora - hace - 30 * 60_000 })
        const antes = caducado(v as unknown as EjercicioEnCurso, ahora)
        escribir(v)
        const f = leerEnCurso(USUARIO)!
        expect(f.actualizado_en, `v${version}, hace ${hace} ms`).toBe(v.actualizado_en)
        expect(f.iniciado_en).toBe(v.iniciado_en)
        expect(guardada()).toMatchObject({ actualizado_en: v.actualizado_en, iniciado_en: v.iniciado_en })
        expect(caducado(f, ahora)).toBe(antes)
      }
    }
  })

  it('2. Una foto version 2 sin los campos nuevos se completa, no se borra', () => {
    escribir(fotoV1({ version: 2 }))
    const f = leerEnCurso(USUARIO) as unknown as Foto | null
    expect(f).toMatchObject({ version: 2, companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [] })
    expect(guardada()).toMatchObject({ version: 2, companeros: [] })
  })

  it('3. Una foto de otra versión, ilegible o (v1) de otro usuario se sigue borrando', () => {
    for (const [malo, motivo] of [
      [JSON.stringify(fotoV1({ version: 99 })), 'versión 99'],
      [JSON.stringify(fotoV1({ version: 0 })), 'versión 0'],
      ['{no es json', 'ilegible'],
      [JSON.stringify(fotoV1({ usuario_id: 8 })), 'v1 de otro usuario'],
    ] as const) {
      escribir(malo)
      expect(leerEnCurso(USUARIO), motivo).toBeNull()
      expect(localStorage.getItem(claveEnCurso(USUARIO)), motivo).toBeNull()
    }
  })

  it('4. Con companeros [], completar una serie arranca el descanso como hoy y el turno no cambia', () => {
    const st = useWorkoutStore.getState()
    st.empezar({
      usuarioId: USUARIO, rutinaId: 1, ejercicio: { id: 3, nombre: 'Sentadilla', musculo: 'Pierna', descripcion: '' },
      totalSeries: 4, descansoS: 90, rirObjetivo: [2, 2, 1, 1], ultimaVez: { tipo: 'dato', peso: 100, reps: 5, rir: 2, origen: 'servidor' },
    })
    st.pasarAEfectivas()
    const antes = useWorkoutStore.getState().enCurso as unknown as Foto
    const cuerpo = { ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '100', fecha: '2026-12-17', id_cliente: 'c-1' }
    useWorkoutStore.getState().marcarSerie(1, cuerpo as never, 'Sentadilla')
    const despues = useWorkoutStore.getState().enCurso!
    expect(despues.descanso?.tipo).toBe('serie')
    expect(despues.descanso!.fin_en - despues.descanso!.inicio_en).toBe(90_000)
    expect(despues.series[0]).toMatchObject({ completada: true, idCliente: 'c-1' })
    expect(despues.registrando.map((r) => r.cuerpo.id_cliente)).toEqual(['c-1'])
    const d = despues as unknown as Foto
    for (const campo of ['companeros', 'turno', 'ronda', 'hicieron', 'saltaron']) expect(d[campo], campo).toEqual(antes[campo])
    // Lo escrito en el teléfono es lo mismo que hay en memoria.
    expect(guardada()).toEqual(JSON.parse(JSON.stringify(despues)))
  })

  it('5. Ida y vuelta: v1 → v2; guardar y volver a leer da la misma foto; una tercera lectura no la cambia', () => {
    escribir(fotoV1())
    const primera = leerEnCurso(USUARIO)
    expect(primera).not.toBeNull()
    expect((primera as unknown as Foto).version).toBe(2)
    guardarEnCurso(primera!)
    const segunda = leerEnCurso(USUARIO)
    expect(segunda).toEqual(primera)
    const texto = localStorage.getItem(claveEnCurso(USUARIO))
    expect(leerEnCurso(USUARIO)).toEqual(primera)
    expect(localStorage.getItem(claveEnCurso(USUARIO))).toBe(texto)
  })

  it('5b. leerEnCurso reescribe solo si algo cambió, y una sola vez', () => {
    const escrituras: string[] = []
    // Espía que deja pasar la escritura real y cuenta las de la foto.
    const real = Storage.prototype.setItem
    const contar = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === claveEnCurso(USUARIO)) escrituras.push(v)
      return real.call(this, k, v)
    })
    try {
      localStorage.removeItem(claveEnCurso(USUARIO))
      real.call(localStorage, claveEnCurso(USUARIO), JSON.stringify(fotoV1()))
      leerEnCurso(USUARIO)
      expect(escrituras).toHaveLength(1) // la migración, una vez
      leerEnCurso(USUARIO)
      leerEnCurso(USUARIO)
      expect(escrituras).toHaveLength(1) // segunda y tercera lectura: cero
      // Una v2 completa no se reescribe nunca.
      escrituras.length = 0
      const completa = fotoActual({ companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [] })
      real.call(localStorage, claveEnCurso(USUARIO), JSON.stringify(completa))
      leerEnCurso(USUARIO)
      leerEnCurso(USUARIO)
      expect(escrituras).toHaveLength(0)
    } finally {
      contar.mockRestore()
    }
  })

  it('6. companeros presente pero inválido → la foto se descarta, no se rellena', () => {
    for (const malo of [{}, 'x', null, 3, [{}], [{ ...companero(), ejercicio: { id: '5' } }], [{ ...companero(), ejercicio: null }],
      [{ ...companero(), series: {} }], [{ ...companero(), registrando: 'x' }]]) {
      esperaDescartada(fotoActual({ companeros: malo }), `companeros = ${JSON.stringify(malo)}`)
    }
  })

  it('7. turno fuera de rango o no entero → la foto se descarta', () => {
    for (const [companeros, turno] of [[[], -1], [[], 1], [[], 1.5], [[], '0'], [[], null], [[companero()], 2], [[companero()], -1]] as const) {
      esperaDescartada(fotoActual({ companeros, turno }), `turno = ${JSON.stringify(turno)} con ${companeros.length} compañeros`)
    }
    // En rango, con un compañero: se lee tal cual.
    escribir(fotoActual({ companeros: [companero()], turno: 1, ronda: 1, hicieron: [0], saltaron: [] }))
    expect(leerEnCurso(USUARIO)).toMatchObject({ turno: 1, hicieron: [0] })
  })

  it('8. ronda < 1 o no entera, hicieron/saltaron no listas o fuera de rango → se descarta; ausentes → se rellenan', () => {
    for (const ronda of [0, -1, 1.5, '1', null]) {
      esperaDescartada(fotoActual({ companeros: [], turno: 0, ronda, hicieron: [], saltaron: [] }), `ronda = ${JSON.stringify(ronda)}`)
    }
    for (const campo of ['hicieron', 'saltaron']) {
      for (const malo of [{}, 'x', null, 0, [1], [-1], [0.5], ['0']]) {
        esperaDescartada(fotoActual({ companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [], [campo]: malo }),
          `${campo} = ${JSON.stringify(malo)}`)
      }
      // Con un compañero, el índice 1 sí es válido.
      escribir(fotoActual({ companeros: [companero()], turno: 0, ronda: 2, hicieron: [], saltaron: [], [campo]: [1] }))
      expect(leerEnCurso(USUARIO), `${campo} = [1] con un compañero`).toMatchObject({ ronda: 2, [campo]: [1] })
    }
    // Contraste con lo anterior: la misma foto con esos campos ausentes se rellena.
    escribir(fotoActual({ companeros: [], turno: 0 }))
    expect(leerEnCurso(USUARIO)).toMatchObject({ ronda: 1, hicieron: [], saltaron: [] })
    escribir(fotoActual())
    expect(leerEnCurso(USUARIO)).toMatchObject({ companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [] })
  })

  it('9a. Acceso solo por funciones: fuera de lib/ejercicioEnCurso.ts (y de las pruebas) nadie nombra companeros', () => {
    const SRC = resolve(__dirname, '..')
    const archivos: string[] = []
    const recorrer = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const ruta = join(dir, n)
        if (statSync(ruta).isDirectory()) recorrer(ruta)
        else if (/\.(ts|tsx|js|jsx)$/.test(n)) archivos.push(relative(SRC, ruta).split('\\').join('/'))
      }
    }
    recorrer(SRC)
    expect(archivos).toContain('lib/ejercicioEnCurso.ts')
    const infractores = archivos
      .filter((a) => a !== 'lib/ejercicioEnCurso.ts' && !a.startsWith('tests/'))
      .filter((a) => readFileSync(join(SRC, a), 'utf8').includes('companeros'))
    expect(infractores).toEqual([])
  })

  it('9b. ejerciciosDe, ejercicioDelTurno y cambiarEjercicio esconden la forma de la foto', () => {
    expect(typeof ejerciciosDe).toBe('function')
    expect(typeof ejercicioDelTurno).toBe('function')
    expect(typeof cambiarEjercicio).toBe('function')
    escribir(fotoV1())
    const f = leerEnCurso(USUARIO) as unknown as Foto
    // Superserie de 1: la lista es la propia foto y le toca al ejercicio del primer nivel.
    expect(ejerciciosDe(f)).toEqual([f])
    expect(ejercicioDelTurno(f)).toBe(f)
    // Con un compañero: el orden es [primer nivel, compañeros…] y turno 1 = el compañero.
    const b = companero()
    const par = { ...f, companeros: [b], turno: 1 }
    expect(ejerciciosDe(par)).toEqual([par, b])
    expect(ejercicioDelTurno(par)).toEqual(b)
    // Escribir: el 0 cambia el primer nivel; el 1, solo el compañero. Nunca muta la original.
    const c0 = cambiarEjercicio(par, 0, { aproximacion: 2 }) as Foto
    expect(c0).toMatchObject({ aproximacion: 2, companeros: [b], turno: 1 })
    const c1 = cambiarEjercicio(par, 1, { aproximacion: 3 }) as Foto
    expect(c1).toMatchObject({ aproximacion: 0, companeros: [{ ...b, aproximacion: 3 }] })
    expect(par).toMatchObject({ aproximacion: 0, companeros: [b] })
    expect(() => cambiarEjercicio(par, 2, {})).toThrow()
  })
})

// ═════════════════════════════════════════════════════════════
// PR 2: pantalla de superserie y «Saltar turno» (superseries.md, secciones 6 y 6.1; pruebas 10-25).
// Servidor simulado (una fila por usuario e id_cliente, como el backend) e IndexedDB en memoria.
// ═════════════════════════════════════════════════════════════
const RUTINA = { id: 1, usuario_id: USUARIO, nombre: 'Pierna pesada', dia: 1, completado_hoy: false }
const SENTADILLA = { id: 3, rutina_id: 1, nombre: 'Sentadilla', musculo: 'Pierna', series: 4, descanso: 90, rir_objetivo: [2, 2, 1, 1] }
const ZANCADA = { id: 4, rutina_id: 1, nombre: 'Zancada', musculo: 'Pierna', series: 3, descanso: 60, rir_objetivo: [] as number[] }
/** B del par: descanso mayor que el de A, para distinguir el de la ronda (D5) del de A. */
const REMO = { id: 5, rutina_id: 1, nombre: 'Remo', musculo: 'Espalda', series: 3, descanso: 120, rir_objetivo: [] as number[] }
const ANTERIOR = { fecha: '2026-12-10', peso: 102.5, repeticiones: 5, rir: 2, series: 1 }

type Fila = CuerpoSerie & { id: number; usuario_id: number }
let bd: Fila[]
let conRed: boolean
let ejerciciosRutina: (typeof SENTADILLA)[]

const responder = (config: InternalAxiosRequestConfig, data: unknown, status = 200): Promise<AxiosResponse> =>
  Promise.resolve({ data, status, statusText: 'OK', headers: {}, config })

function servidor() {
  apiClient.defaults.adapter = (config) => {
    if (!conRed) return Promise.reject(new AxiosError('Network Error', AxiosError.ERR_NETWORK, config))
    const url = config.url ?? ''
    if (config.method === 'post' && url === '/training-logs/') {
      const cuerpo = JSON.parse(config.data) as CuerpoSerie
      const existente = bd.find((f) => f.id_cliente === cuerpo.id_cliente)
      if (existente) return responder(config, existente, 200)
      const fila = { ...cuerpo, id: bd.length + 1, usuario_id: USUARIO }
      bd.push(fila)
      return responder(config, fila, 201)
    }
    if (url.includes('/historial/semanal')) return responder(config, [])
    if (url.includes('/historial')) return responder(config, { ejercicio_nombre: 'x', logs: [ANTERIOR] })
    if (url.startsWith('/training-logs/ultimo/')) {
      return responder(config, { id: 1, usuario_id: USUARIO, ejercicio_id: Number(url.split('/').pop()), series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '102.5', fecha: ANTERIOR.fecha })
    }
    if (url === '/rutinas/') return responder(config, [RUTINA])
    if (url === '/rutinas/1') return responder(config, RUTINA)
    if (url === '/rutinas/1/ejercicios/') return responder(config, ejerciciosRutina)
    if (url === '/training-logs/streak') return responder(config, { racha: 5, dias_entrenados: 12, dias_completados: [] })
    return responder(config, [])
  }
}

const estadoDe = (ej: typeof SENTADILLA) => ({
  exercise: { id: ej.id, nombre: ej.nombre, musculo: ej.musculo, descripcion: '' },
  series: ej.series, rutinaId: '1', descanso: ej.descanso, rir_objetivo: ej.rir_objetivo,
})
/** Sentadilla + Remo en superserie, como la abre el detalle de la rutina. */
const PAR = { pathname: '/ejercicio/3', state: { ...estadoDe(SENTADILLA), superserie: [estadoDe(REMO)] } }

let ruta = ''
function Ruta() {
  ruta = useLocation().pathname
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
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/rutinas/:id" element={<RutinaDetailPage />} />
          <Route path="/ejercicio/:id" element={<EjercicioPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** iOS mata la app: sin limpiezas de React (la foto queda como estaba) y sin memoria. */
async function matarApp() {
  const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pagehide'))
  })
  vis.mockRestore()
  const copia = localStorage.getItem(claveEnCurso(USUARIO))
  cleanup()
  for (const qc of clientes) qc.clear()
  clientes = []
  if (copia === null) localStorage.removeItem(claveEnCurso(USUARIO))
  else localStorage.setItem(claveEnCurso(USUARIO), copia)
  useWorkoutStore.getState().resetWorkout()
  useColaStore.setState({ pendientes: [], sincronizadas: [], cargada: false, requiereSesion: false, sincronizando: false })
}

const fotoGuardada = () => guardada() as unknown as EjercicioEnCurso | null
const enMemoria = () => useWorkoutStore.getState().enCurso!
const deLaFoto = (f: EjercicioEnCurso | null, i: number) => ejerciciosDeLaFoto(f!)[i]
const filaDe = (id: number) => screen.getByTestId(`superserie-${id}`)
const titulo = () => screen.getByRole('heading', { level: 1 }).textContent

/** Aproximaciones de A y luego de B (D7), saltadas. */
async function saltarAproximaciones() {
  fireEvent.click(await screen.findByText('Saltar aproximación'))
  await waitFor(() => expect(titulo()).toBe('REMO'))
  fireEvent.click(await screen.findByText('Saltar aproximación'))
  await screen.findByText('Completar serie')
  await waitFor(() => expect(titulo()).toBe('SENTADILLA'))
}

/** Completa la serie del ejercicio del turno y espera a que la cola la confirme. */
async function completar() {
  const antes = ejerciciosDeLaFoto(enMemoria()).reduce((n, e) => n + seriesHechas(e), 0)
  fireEvent.click(await screen.findByText('Completar serie', {}, { timeout: 3000 }))
  await waitFor(() => {
    const f = enMemoria()
    expect(ejerciciosDeLaFoto(f).reduce((n, e) => n + seriesHechas(e), 0)).toBe(antes + 1)
    expect(ejerciciosDeLaFoto(f).every((e) => e.registrando.length === 0)).toBe(true)
  })
}

const temporizador = () => screen.queryByText(/^\d+:\d\d$/)

/** Foto v2 escrita a mano: Sentadilla + Remo, en series efectivas. */
function fotoPar(cambios: Partial<EjercicioEnCurso> = {}, remo: Partial<EjercicioDeLaFoto> = {}): EjercicioEnCurso {
  const ahora = Date.now()
  const ultima = { tipo: 'dato', peso: 102.5, reps: 5, rir: 2, origen: 'servidor' } as const
  const series = (n: number) => Array.from({ length: n }, (_, i) => ({ serieNum: i + 1, peso: 102.5, repeticiones: 5, rir: 2 as const, completada: false }))
  return {
    version: VERSION_EN_CURSO, usuario_id: USUARIO, rutina_id: '1',
    ejercicio: { id: 3, nombre: 'Sentadilla', musculo: 'Pierna', descripcion: '' },
    total_series: 4, descanso_s: 90, rir_objetivo: [2, 2, 1, 1], iniciado_en: ahora - 10 * 60_000, ultima_vez: ultima,
    actualizado_en: ahora - 60_000, en_pantalla: false, tocado: true, fase: 'workout', aproximacion: 0, peso_sin_dato: false,
    series: series(4), registrando: [], descanso: null,
    companeros: [{
      ejercicio: { id: 5, nombre: 'Remo', musculo: 'Espalda', descripcion: '' },
      total_series: 3, descanso_s: 120, rir_objetivo: [], iniciado_en: ahora - 10 * 60_000, ultima_vez: ultima,
      fase: 'workout', aproximacion: 0, peso_sin_dato: false, series: series(3), registrando: [], ...remo,
    }],
    turno: 0, ronda: 1, hicieron: [], saltaron: [],
    ...cambios,
  } as EjercicioEnCurso
}
const hecha = (s: EjercicioDeLaFoto['series'][number], id: string) => ({ ...s, completada: true, idCliente: id })

// ── Ayudas para las pruebas del store (sin pantalla) ──
const ULTIMA = { tipo: 'dato', peso: 100, reps: 5, rir: 2, origen: 'servidor' } as const
const ejercicioDe = (ej: typeof SENTADILLA) => ({ id: ej.id, nombre: ej.nombre, musculo: ej.musculo, descripcion: '' })
function empezarPar(a: typeof SENTADILLA, b: typeof SENTADILLA) {
  const st = useWorkoutStore.getState()
  ;(st.empezar as (e: unknown) => void)({
    usuarioId: USUARIO, rutinaId: 1, ejercicio: ejercicioDe(a), totalSeries: a.series, descansoS: a.descanso, rirObjetivo: a.rir_objetivo, ultimaVez: ULTIMA,
    superserie: [{ ejercicio: ejercicioDe(b), totalSeries: b.series, descansoS: b.descanso, rirObjetivo: b.rir_objetivo, ultimaVez: ULTIMA }],
  })
  // D7: aproximaciones de A y luego de B, saltadas.
  useWorkoutStore.getState().pasarAEfectivas()
  useWorkoutStore.getState().pasarAEfectivas()
}
/** Completa (en el store) la serie del ejercicio del turno. Devuelve su nombre. */
function marcarTurno(): string {
  const f = enMemoria()
  const ej = ejercicioDelTurnoDe(f)
  const n = serieActual(ej)
  const cuerpo = cuerpoSerie({ ejercicio_id: ej.ejercicio.id, series: 1, repeticiones: '5', rir: 2, descanso: `${ej.descanso_s}s`, anotaciones: '100' })
  useWorkoutStore.getState().marcarSerie(n, cuerpo, ej.ejercicio.nombre)
  useWorkoutStore.getState().confirmarRegistro(cuerpo.id_cliente)
  return `${ej.ejercicio.nombre}${n}`
}
const saltar = () => (useWorkoutStore.getState() as unknown as { saltarTurno: () => void }).saltarTurno()
const duracionDescanso = () => { const d = enMemoria().descanso; return d ? (d.fin_en - d.inicio_en) / 1000 : null }
const nombreDelTurno = () => ejercicioDelTurnoDe(enMemoria()).ejercicio.nombre

describe('Superseries, PR 2: pantalla y «Saltar turno»', () => {
  beforeAll(() => {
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
    conRed = true
    ruta = ''
    ejerciciosRutina = [SENTADILLA, ZANCADA, REMO]
    sincronizador.intervaloMs = 40
    sinGuarda()
    servidor()
    useColaStore.setState({ pendientes: [], sincronizadas: [], cargada: false, requiereSesion: false, sincronizando: false })
    useAuthStore.getState().setAuth({ id: USUARIO, nombre: 'Atleta', email: 'atleta@example.com' } as never, 'tok', 'ref')
    useWorkoutStore.getState().resetWorkout()
  })

  afterEach(async () => {
    cleanup()
    toast.remove()
    for (const qc of clientes) qc.clear()
    clientes = []
    await waitFor(() => expect(useColaStore.getState().sincronizando).toBe(false))
    useWorkoutStore.getState().resetWorkout()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('10. Completar A1 no arranca descanso y le toca a B; completar B1 arranca el descanso de la ronda con el mayor descanso_s', async () => {
    abrirApp(PAR)
    await saltarAproximaciones()
    await completar()
    expect(enMemoria().descanso).toBeNull()
    expect(temporizador()).toBeNull()
    await waitFor(() => expect(titulo()).toBe('REMO'))
    expect(filaDe(5)).toHaveTextContent('le toca')
    expect(filaDe(3)).toHaveTextContent('en espera')

    await completar()
    expect(duracionDescanso()).toBe(120) // max(90, 120)
    expect(await screen.findByText(/^(1:59|2:00)$/)).toBeInTheDocument()
    expect(enMemoria()).toMatchObject({ ronda: 2, turno: 0, hicieron: [], saltaron: [] })
  })

  it('10b. «Superserie con…» desde la rutina: se elige el segundo y se abre el par (A, luego B)', async () => {
    abrirApp('/rutinas/1')
    fireEvent.click(await screen.findByRole('button', { name: 'Superserie con… (Sentadilla)' }))
    const panel = await screen.findByTestId('elegir-superserie')
    expect(panel).toHaveTextContent('Superserie: Sentadilla con…')
    // Solo los que no están hechos y no son él mismo.
    expect(within(panel).queryByRole('button', { name: 'Sentadilla' })).not.toBeInTheDocument()
    fireEvent.click(within(panel).getByRole('button', { name: 'Remo' }))
    await waitFor(() => expect(ruta).toBe('/ejercicio/3'))
    await waitFor(() => expect(useWorkoutStore.getState().enCurso).not.toBeNull())
    expect(ejerciciosDeLaFoto(enMemoria()).map((e) => [e.ejercicio.nombre, e.total_series, e.descanso_s])).toEqual([['Sentadilla', 4, 90], ['Remo', 3, 120]])
    expect(screen.getByTestId('superserie')).toHaveTextContent('Superserie · aproximaciones')
    await saltarAproximaciones()
    expect(screen.getByTestId('superserie')).toHaveTextContent('Ronda 1')
  })

  it('11. Cada serie de A y de B se encola con un id_cliente distinto, igual al de la foto', async () => {
    abrirApp(PAR)
    await saltarAproximaciones()
    await completar()
    await completar()
    await waitFor(() => expect(bd).toHaveLength(2))
    const f = fotoGuardada()!
    const idA = deLaFoto(f, 0).series[0].idCliente
    const idB = deLaFoto(f, 1).series[0].idCliente
    expect(idA).toBeTruthy()
    expect(idB).toBeTruthy()
    expect(idA).not.toBe(idB)
    expect(bd.map((x) => [x.ejercicio_id, x.id_cliente])).toEqual([[3, idA], [5, idB]])
    // D9: cada serie lleva el descanso de su ejercicio.
    expect(bd.map((x) => x.descanso)).toEqual(['90s', '120s'])
  })

  it('12. Cierre entre la foto y la cola en la serie de B: al restaurar se encola con el mismo id_cliente, una sola fila', async () => {
    const cuerpoA = cuerpoSerie({ ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '102.5' })
    bd.push({ ...cuerpoA, id: 1, usuario_id: USUARIO }) // A1 ya llegó
    const cuerpoB = cuerpoSerie({ ejercicio_id: 5, series: 1, repeticiones: '5', rir: 2, descanso: '120s', anotaciones: '102.5' })
    const base = fotoPar()
    escribir(fotoPar({
      series: base.series.map((s, i) => (i === 0 ? hecha(s, cuerpoA.id_cliente) : s)),
      turno: 0, ronda: 2, en_pantalla: true,
    }, {
      series: deLaFoto(base, 1).series.map((s, i) => (i === 0 ? hecha(s, cuerpoB.id_cliente) : s)),
      registrando: [{ serieNum: 1, nombre: 'Remo', cuerpo: cuerpoB }],
    }) as unknown as Foto)

    abrirApp(PAR)
    await waitFor(() => expect(deLaFoto(fotoGuardada(), 1).registrando).toEqual([]))
    await waitFor(async () => expect(await db.series_pendientes.count()).toBe(0))
    expect(bd.filter((x) => x.id_cliente === cuerpoB.id_cliente)).toHaveLength(1)
    expect(bd).toHaveLength(2)
  })

  it('13. cruzarConLaCola: una serie de B en la cola que la foto no tiene se adopta en B, no en A', async () => {
    conRed = false
    const inicio = Date.now() - 5 * 60_000
    escribir(fotoPar({ iniciado_en: inicio }, { iniciado_en: inicio }) as unknown as Foto)
    const cuerpo = cuerpoSerie({ ejercicio_id: 5, series: 1, repeticiones: '8', rir: 1, descanso: '120s', anotaciones: '60' })
    await db.series_pendientes.add({
      id_cliente: cuerpo.id_cliente, usuario_id: USUARIO, nombre: 'Remo', cuerpo,
      creada_en: inicio + 60_000, intentos: 0, estado: 'pendiente',
    })

    abrirApp(PAR)
    await waitFor(() => expect(deLaFoto(enMemoria(), 1).series[0].completada).toBe(true))
    expect(deLaFoto(enMemoria(), 1).series[0]).toMatchObject({ idCliente: cuerpo.id_cliente, peso: 60, repeticiones: 8, rir: 1 })
    expect(enMemoria().series.every((s) => !s.completada)).toBe(true)
    expect(await db.series_pendientes.count()).toBe(1)
  })

  it('14. Series desiguales (A 4, B 3): tras B3, A4 sigue sola con su descanso normal', () => {
    empezarPar(SENTADILLA, REMO)
    const orden: string[] = []
    for (let r = 0; r < 3; r++) {
      orden.push(marcarTurno())
      expect(enMemoria().descanso).toBeNull()
      orden.push(marcarTurno())
      expect(duracionDescanso()).toBe(120)
      useWorkoutStore.getState().finDescanso(4)
    }
    expect(nombreDelTurno()).toBe('Sentadilla')
    orden.push(marcarTurno())
    expect(orden).toEqual(['Sentadilla1', 'Remo1', 'Sentadilla2', 'Remo2', 'Sentadilla3', 'Remo3', 'Sentadilla4'])
    expect(duracionDescanso()).toBe(90) // la de Sentadilla, no el mayor
    expect(ejerciciosDeLaFoto(enMemoria()).every((e) => seriesHechas(e) === e.total_series)).toBe(true)
  })

  it('15. Al terminar el par, la rutina marca los dos ejercicios y se descarta la foto', async () => {
    const hace = Date.now() - 3 * 60_000
    const base = fotoPar()
    escribir(fotoPar({
      series: base.series.map((s, i) => hecha(s, `a-${i}`)), en_pantalla: true, ronda: 5,
      descanso: { tipo: 'serie', inicio_en: hace, fin_en: hace + 120_000 },
    }, { series: deLaFoto(base, 1).series.map((s, i) => hecha(s, `b-${i}`)) }) as unknown as Foto)

    abrirApp('/')
    await waitFor(() => expect(ruta).toBe('/rutinas/1'))
    await waitFor(() => {
      const marcas = Object.keys(localStorage).filter((k) => k.startsWith(`dorfin-completados-u${USUARIO}-r1-`))
      const hechos = marcas.flatMap((k) => JSON.parse(localStorage.getItem(k)!) as number[])
      expect(hechos).toEqual(expect.arrayContaining([3, 5]))
      expect(hechos).not.toContain(4)
    })
    await waitFor(() => expect(fotoGuardada()).toBeNull())
  })

  it('16. Entrar en un tercer ejercicio con la superserie sin terminar: aviso de D5 con el par; «Cancelar» conserva la foto', async () => {
    const base = fotoPar()
    escribir(fotoPar({ series: base.series.map((s, i) => (i === 0 ? hecha(s, 'a') : s)), turno: 1, hicieron: [0] }) as unknown as Foto)
    abrirApp('/rutinas/1')
    fireEvent.click(await screen.findByText('Zancada', { selector: 'h3' }))
    const aviso = await avisoAbierto()
    expect(aviso).toHaveTextContent(/superserie Sentadilla \+ Remo/i)
    expect(aviso).toHaveTextContent(/1 serie hecha/)
    expect(aviso).not.toHaveTextContent(/a medias|pendiente|vuelta/i)
    await pulsarEnAviso('Cancelar')
    await new Promise((r) => setTimeout(r, 50))
    expect(ruta).toBe('/rutinas/1')
    expect(fotoGuardada()).not.toBeNull()

    // Tocar uno de los dos del par no pregunta: retoma la superserie.
    fireEvent.click(await screen.findByText('Remo', { selector: 'h3' }))
    await waitFor(() => expect(ruta).toBe('/ejercicio/3'))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()) // el de antes termina de cerrarse
    await waitFor(() => expect(titulo()).toBe('REMO'))
    expect(ejerciciosDeLaFoto(enMemoria())).toHaveLength(2)
  })

  it('17. Recargar en mitad del descanso de la ronda: lo que queda sale de fin_en', async () => {
    abrirApp(PAR)
    await saltarAproximaciones()
    await completar()
    await completar()
    expect(await screen.findByText(/^(1:59|2:00)$/)).toBeInTheDocument()
    vi.useFakeTimers({ toFake: ['Date'] })
    await matarApp()
    vi.setSystemTime(Date.now() + 60_000)
    abrirApp(PAR)
    expect(await screen.findByText(/^(0:59|1:00)$/)).toBeInTheDocument()
    expect(screen.getByTestId('superserie')).toHaveTextContent('Ronda 2')
    expect(filaDe(3)).toHaveTextContent('le toca')
  })

  it('18. Fechas (D8): A a las 23:59 y B a las 00:01 → cada serie con la fecha de su momento', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 17, 23, 50))
    abrirApp(PAR)
    await saltarAproximaciones()
    vi.setSystemTime(new Date(2026, 11, 17, 23, 59))
    await completar()
    vi.setSystemTime(new Date(2026, 11, 18, 0, 1))
    await completar()
    await waitFor(() => expect(bd).toHaveLength(2))
    expect(bd.map((x) => [x.ejercicio_id, x.fecha])).toEqual([[3, '2026-12-17'], [5, '2026-12-18']])
  })

  it('19. Textos: «en espera», «le toca» y «Ronda N»; nada de «pendiente», «a medias» ni «vuelta», ni opacidad', async () => {
    abrirApp(PAR)
    await saltarAproximaciones()
    const bloque = screen.getByTestId('superserie')
    expect(bloque).toHaveTextContent(/superserie/i)
    expect(bloque).toHaveTextContent('Ronda 1')
    expect(filaDe(3)).toHaveTextContent('le toca')
    expect(filaDe(5)).toHaveTextContent('en espera')
    expect(screen.getByRole('button', { name: /Saltar turno/ })).toBeInTheDocument()
    expect(bloque.textContent).not.toMatch(/pendiente|a medias|vuelta/i)
    for (const el of [bloque, ...bloque.querySelectorAll('*')]) expect(el.className.toString()).not.toMatch(/(^|\s)opacity-\d+/)
    cleanup()

    // La tarjeta de Inicio de una superserie que dejaste tampoco dice «a medias».
    useWorkoutStore.getState().resetWorkout()
    const base = fotoPar()
    escribir(fotoPar({ series: base.series.map((s, i) => (i === 0 ? hecha(s, 'a') : s)), turno: 1, hicieron: [0] }) as unknown as Foto)
    abrirApp('/')
    const tarjeta = await screen.findByTestId('ejercicio-a-medias')
    expect(tarjeta).toHaveTextContent(/superserie Sentadilla \+ Remo/i)
    expect(tarjeta.textContent).not.toMatch(/pendiente|a medias|vuelta/i)
  })

  it('20. Borrar B de la rutina con la superserie en curso: A sigue sola con sus series hechas (y al revés)', async () => {
    const base = fotoPar()
    const conSeries = () => fotoPar(
      { series: base.series.map((s, i) => (i === 0 ? hecha(s, 'a1') : s)), turno: 1, hicieron: [0] },
      { series: deLaFoto(base, 1).series.map((s, i) => (i === 0 ? hecha(s, 'b1') : s)) },
    ) as unknown as Foto
    escribir(conSeries())
    ejerciciosRutina = [SENTADILLA, ZANCADA]
    abrirApp('/rutinas/1')
    await screen.findByText('Zancada', { selector: 'h3' })
    await waitFor(() => expect(ejerciciosDeLaFoto(fotoGuardada()!)).toHaveLength(1))
    const f = fotoGuardada()!
    expect(f.ejercicio.id).toBe(3)
    expect(f.series[0]).toMatchObject({ completada: true, idCliente: 'a1' })
    expect(f).toMatchObject({ turno: 0 })
    cleanup()

    // Borrar A: Remo pasa a ser el ejercicio suelto, con su serie hecha.
    useWorkoutStore.getState().resetWorkout()
    escribir(conSeries())
    ejerciciosRutina = [ZANCADA, REMO]
    abrirApp('/rutinas/1')
    await screen.findByText('Zancada', { selector: 'h3' })
    await waitFor(() => expect(fotoGuardada()?.ejercicio.id).toBe(5))
    const g = fotoGuardada()!
    expect(ejerciciosDeLaFoto(g)).toHaveLength(1)
    expect(g).toMatchObject({ total_series: 3, descanso_s: 120, turno: 0 })
    expect(g.series[0]).toMatchObject({ completada: true, idCliente: 'b1' })
  })

  it('21. «Saltar turno» en A: no se crea ni se marca ninguna serie, A queda en espera, le toca B y la cola no cambia', async () => {
    abrirApp(PAR)
    await saltarAproximaciones()
    fireEvent.click(screen.getByRole('button', { name: /Saltar turno/ }))
    await waitFor(() => expect(titulo()).toBe('REMO'))
    expect(filaDe(3)).toHaveTextContent('en espera')
    expect(filaDe(5)).toHaveTextContent('le toca')
    expect(ejerciciosDeLaFoto(enMemoria()).every((e) => seriesHechas(e) === 0)).toBe(true)
    expect(enMemoria()).toMatchObject({ turno: 1, ronda: 1, hicieron: [], saltaron: [0], descanso: null })
    expect(fotoGuardada()).toMatchObject({ turno: 1, saltaron: [0] }) // escrita al momento
    expect(await db.series_pendientes.count()).toBe(0)
    expect(bd).toHaveLength(0)
  })

  it('22. Ejemplo de 6.1 (A y B de 3, B salta en la ronda 2): rondas 1-3 con descanso, B3 sola al final', () => {
    empezarPar({ ...SENTADILLA, series: 3 }, REMO)
    const orden: string[] = []
    const rondas: number[] = []
    // Ronda 1: A1, B1 → descanso
    orden.push(marcarTurno(), marcarTurno())
    expect(duracionDescanso()).toBe(120)
    rondas.push(enMemoria().ronda)
    useWorkoutStore.getState().finDescanso(4)
    // Ronda 2: A2, B salta → descanso (A completó)
    orden.push(marcarTurno())
    saltar()
    orden.push('salta')
    expect(duracionDescanso()).toBe(90)
    rondas.push(enMemoria().ronda)
    useWorkoutStore.getState().finDescanso(4)
    // Ronda 3: A3, B2 → descanso
    expect(nombreDelTurno()).toBe('Sentadilla')
    orden.push(marcarTurno(), marcarTurno())
    expect(duracionDescanso()).toBe(120)
    rondas.push(enMemoria().ronda)
    useWorkoutStore.getState().finDescanso(4)
    // A terminada: B sigue sola, B3, con su descanso.
    expect(nombreDelTurno()).toBe('Remo')
    orden.push(marcarTurno())
    expect(duracionDescanso()).toBe(120)
    expect(orden).toEqual(['Sentadilla1', 'Remo1', 'Sentadilla2', 'salta', 'Sentadilla3', 'Remo2', 'Remo3'])
    expect(rondas).toEqual([2, 3, 4])
    expect(ejerciciosDeLaFoto(enMemoria()).every((e) => seriesHechas(e) === e.total_series)).toBe(true)
  })

  it('23. Saltan los dos en la misma ronda: sin descanso, la ronda no avanza y vuelve a tocarle a A', () => {
    empezarPar(SENTADILLA, REMO)
    saltar()
    expect(nombreDelTurno()).toBe('Remo')
    saltar()
    expect(enMemoria().descanso).toBeNull()
    expect(enMemoria()).toMatchObject({ ronda: 1, turno: 0, hicieron: [], saltaron: [] })
    expect(nombreDelTurno()).toBe('Sentadilla')
    expect(ejerciciosDeLaFoto(enMemoria()).every((e) => seriesHechas(e) === 0)).toBe(true)
  })

  it('24. «Saltar turno» no aparece si el del turno es el único con series por hacer', async () => {
    const base = fotoPar()
    escribir(fotoPar({ series: base.series.map((s, i) => (i < 3 ? hecha(s, `a${i}`) : s)), en_pantalla: true, ronda: 4 },
      { series: deLaFoto(base, 1).series.map((s, i) => hecha(s, `b${i}`)) }) as unknown as Foto)
    abrirApp(PAR)
    expect(await screen.findByText('Completar serie')).toBeInTheDocument()
    expect(titulo()).toBe('SENTADILLA')
    expect(screen.queryByRole('button', { name: /Saltar turno/ })).not.toBeInTheDocument()
    // Y el store tampoco lo hace (no hay a quién pasar).
    const antes = JSON.stringify(enMemoria())
    saltar()
    expect(JSON.stringify(enMemoria())).toBe(antes)
    cleanup()

    // En cambio, con los dos por hacer sí aparece.
    useWorkoutStore.getState().resetWorkout()
    escribir(fotoPar({ en_pantalla: true }) as unknown as Foto)
    abrirApp(PAR)
    expect(await screen.findByRole('button', { name: /Saltar turno/ })).toBeInTheDocument()
  })

  it('25. Saltar turno y cerrar la app: al reabrir se conservan turno, ronda, hicieron y saltaron', async () => {
    abrirApp(PAR)
    await saltarAproximaciones()
    await completar()
    await completar()
    fireEvent.click(await screen.findByText('Saltar')) // corta el descanso de la ronda
    await waitFor(() => expect(temporizador()).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: /Saltar turno/ }))
    await waitFor(() => expect(titulo()).toBe('REMO'))
    await matarApp()

    abrirApp(PAR)
    await waitFor(() => expect(titulo()).toBe('REMO'))
    expect(enMemoria()).toMatchObject({ turno: 1, ronda: 2, hicieron: [], saltaron: [0] })
    expect(screen.getByTestId('superserie')).toHaveTextContent('Ronda 2')
    expect(filaDe(3)).toHaveTextContent('en espera')
    expect(filaDe(5)).toHaveTextContent('le toca')
  })
})
