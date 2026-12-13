/**
 * Ciclo por vueltas en la PWA (docs/arquitectura/ciclo-entrenamiento.md, secciones 3, 7 y 8).
 *
 * - Completar un día (y registrar un descanso) va a una cola en IndexedDB, con la fecha del
 *   teléfono y un id_cliente, como las series (#18): sin red o con Render dormido no se pierde.
 * - Rutinas y el detalle muestran la vuelta del servidor más lo pendiente de la cola.
 * - Las marcas por ejercicio se guardan por vuelta, no por fecha; manda el servidor.
 * - El reinicio a las 5 horas desaparece.
 * Servidor simulado con un adaptador de axios; datos ficticios.
 */
import { describe, it, expect, beforeEach, afterEach, beforeAll, vi } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import apiClient from '@/lib/api/client'
import { createQueryClient } from '@/lib/queryClient'
import { useAuthStore } from '@/lib/stores/authStore'
import { cerrarSesionLocal } from '@/lib/hooks'
import { useRedStore } from '@/lib/red'
import { aplicarPrecarga } from '@/lib/precarga'
import {
  db, fechaLocal, sincronizador, useColaStore, registrarCompletado, sincronizarAhora, type CompletadoPendiente,
} from '@/lib/sync'
import { combinarCiclo, migrarMarcasLocales, claveMarcas } from '@/lib/ciclo'
import type { Ciclo, Routine } from '@/types'
import { SincronizadorSeries } from '@/components/shared/SeriesPendientes'
import RutinasPage from '@/pages/RutinasPage'
import RutinaDetailPage from '@/pages/RutinaDetailPage'
import { DialogoConfirmacion } from '@/components/shared/DialogoConfirmacion'
import { avisoAbierto, pulsarEnAviso, sinGuarda } from './ayuda-confirmacion'

// ── Datos: ciclo de 3 (Empuje, Pierna, Descanso) ──────────────
const U = 7
const RUTINAS: Routine[] = [
  { id: 1, usuario_id: U, nombre: 'Empuje', dia: 1, posicion: 1, n: 3, completado_hoy: false },
  { id: 2, usuario_id: U, nombre: 'Pierna', dia: 2, posicion: 2, n: 3, completado_hoy: false },
  { id: 3, usuario_id: U, nombre: 'Descanso', dia: 3, posicion: 3, n: 3, completado_hoy: false },
]
const EJERCICIOS = [
  { id: 11, rutina_id: 1, nombre: 'Press banca', musculo: 'Pecho', series: 3, descanso: 90, rir_objetivo: [] },
  { id: 12, rutina_id: 1, nombre: 'Fondos', musculo: 'Pecho', series: 3, descanso: 90, rir_objetivo: [] },
]
const tipo = (id: number) => (id === 3 ? 'descanso' : 'entreno')

/** Vuelta del servidor: `hechas` = {rutina_id: [fecha, id_cliente]}. */
function cicloSrv(p: Partial<Ciclo> & { hechas?: Record<number, [string, string]> } = {}): Ciclo {
  const hechas = p.hechas ?? {}
  const vacia = Object.keys(hechas).length === 0
  return {
    numero: vacia ? null : 1, inicio: vacia ? null : Object.values(hechas)[0][0], fin: null, cerrada_por: null,
    n: 3, hechos: Object.keys(hechas).length, retraso: 0, siguiente: null, dias: [], anterior: null,
    rutinas: RUTINAS.map((r) => ({
      rutina_id: r.id, nombre: r.nombre, posicion: r.posicion!, tipo: tipo(r.id),
      estado: hechas[r.id] ? 'hecha' : 'pendiente',
      fecha_hecha: hechas[r.id]?.[0] ?? null, id_cliente: hechas[r.id]?.[1] ?? null,
    })),
    ...p,
  } as Ciclo
}

// ── Servidor simulado ─────────────────────────────────────────
let ciclo: Ciclo
let rutinas: Routine[]
let posts: { url: string; body: any }[]
let deletes: string[]
let gets: string[]
let postCompletado: (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>
let navegadorEnLinea: boolean

const ok = (config: InternalAxiosRequestConfig, data: unknown, status = 200): Promise<AxiosResponse> =>
  Promise.resolve({ data, status, statusText: 'OK', headers: {}, config })
const httpError = (config: InternalAxiosRequestConfig, status: number) =>
  new AxiosError('HTTP ' + status, String(status), config, {}, { data: { detail: 'x' }, status, statusText: '', headers: {}, config })
const timeout = (config: InternalAxiosRequestConfig) => new AxiosError('timeout of 15000ms exceeded', AxiosError.ECONNABORTED, config)
const guardado = (config: InternalAxiosRequestConfig) => {
  const b = JSON.parse(config.data)
  return ok(config, { ...b, nombre_rutina: 'x', tipo: tipo(b.rutina_id), vuelta: 1, desmarcado: false }, 201)
}

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

beforeEach(async () => {
  localStorage.clear()
  await db.series_pendientes.clear()
  await db.completados_pendientes.clear()
  useColaStore.setState({ pendientes: [], completados: [], sincronizadas: [], requiereSesion: false, sincronizando: false })
  ciclo = cicloSrv()
  rutinas = RUTINAS
  posts = []; deletes = []; gets = []
  postCompletado = guardado
  sincronizador.intervaloMs = 40
  navegadorEnLinea = true
  sinGuarda()
  // Una prueba sin red deja onlineManager en «sin conexión» (interceptor de axios): se reinicia.
  onlineManager.setOnline(true)
  useRedStore.setState({ sinRespuesta: false })
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => navegadorEnLinea)
  apiClient.defaults.adapter = (config) => {
    const url = config.url ?? ''
    if (config.method === 'get') gets.push(url)
    if (config.method === 'post') {
      posts.push({ url, body: config.data ? JSON.parse(config.data) : null })
      if (url === '/ciclo/completados') return postCompletado(config)
      return Promise.reject(httpError(config, 404))
    }
    if (config.method === 'delete') { deletes.push(url); return ok(config, {}) }
    if (url === '/ciclo') return ok(config, ciclo)
    if (url === '/rutinas/') return ok(config, rutinas)
    if (url === '/rutinas/1') return ok(config, rutinas[0])
    if (url === '/rutinas/1/ejercicios/') return ok(config, EJERCICIOS)
    return Promise.reject(httpError(config, 404))
  }
  useAuthStore.getState().setAuth({ id: U, nombre: 'Atleta', email: 'a@example.com' } as any, 'tok', 'ref')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** qc con la copia del teléfono ya restaurada (como al abrir sin red). */
function qcConCopia() {
  const qc = createQueryClient()
  qc.setQueryData(['routines'], rutinas)
  qc.setQueryData(['routine', '1'], rutinas[0])
  qc.setQueryData(['rutina-ejercicios', '1'], EJERCICIOS)
  qc.setQueryData(['ciclo'], ciclo)
  return qc
}

function abrir(ruta: string, qc: QueryClient = createQueryClient(), { conSincronizador = false } = {}) {
  render(
    <QueryClientProvider client={qc}>
      {conSincronizador && <SincronizadorSeries />}
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/rutinas" element={<RutinasPage />} />
          <Route path="/rutinas/:id" element={<RutinaDetailPage />} />
        </Routes>
        <DialogoConfirmacion />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return qc
}

const botonesMarcar = () => [...document.querySelectorAll<HTMLButtonElement>('[data-testid^="marcar-ejercicio-"]')]
const tarjetaRutina = (id: number) => document.querySelector<HTMLElement>(`[data-testid="rutina-${id}"]`)
const tarjetaEjercicio = (id: number) => document.querySelector<HTMLElement>(`[data-testid="ejercicio-${id}"]`)
const cola = () => db.completados_pendientes.toArray()

// ── 1. Completar sin red y con Render dormido (#18) ───────────
describe('Completar un día va a la cola del teléfono', () => {
  it('en modo avión: queda en completados_pendientes con la fecha local y un id_cliente; no sale nada', async () => {
    navegadorEnLinea = false
    abrir('/rutinas/1', qcConCopia())
    await screen.findByText('Press banca')
    for (const b of botonesMarcar()) fireEvent.click(b)
    await waitFor(async () => expect(await cola()).toHaveLength(1))
    const [c] = await cola()
    expect(c).toMatchObject({ usuario_id: U, rutina_id: 1, fecha: fechaLocal(), estado: 'pendiente' })
    expect(c.id_cliente).toMatch(/^[0-9a-f-]{36}$/)
    expect(c.momento).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/)
    expect(posts).toHaveLength(0)
    expect(await screen.findByText(/Se guardará al volver la conexión/)).toBeInTheDocument()
  })

  it('con Render dormido (timeout): sigue en la cola y se reenvía con el mismo id_cliente', async () => {
    let intentos = 0
    postCompletado = (config) => (++intentos === 1 ? Promise.reject(timeout(config)) : guardado(config))
    abrir('/rutinas/1', qcConCopia(), { conSincronizador: true })
    await screen.findByText('Press banca')
    for (const b of botonesMarcar()) fireEvent.click(b)
    const enviados = () => posts.filter((p) => p.url === '/ciclo/completados')
    await waitFor(() => expect(enviados().length).toBeGreaterThanOrEqual(2), { timeout: 3000 })
    await waitFor(async () => expect(await cola()).toHaveLength(0))
    expect(new Set(enviados().map((p) => p.body.id_cliente)).size).toBe(1)
  })

  it('desmarcar y volver a marcar el último ejercicio: una sola entrada en la cola', async () => {
    navegadorEnLinea = false
    abrir('/rutinas/1', qcConCopia())
    await screen.findByText('Press banca')
    const [a, b] = botonesMarcar()
    fireEvent.click(a); fireEvent.click(b)
    await waitFor(async () => expect(await cola()).toHaveLength(1))
    fireEvent.click(b); fireEvent.click(b)
    await new Promise((r) => setTimeout(r, 50))
    expect(await cola()).toHaveLength(1)
  })

  it('tras un envío correcto se vuelven a pedir la vuelta y las rutinas', async () => {
    const qc = abrir('/rutinas/1', qcConCopia(), { conSincronizador: true })
    await screen.findByText('Press banca')
    const inval = vi.spyOn(qc, 'invalidateQueries')
    await act(async () => { await registrarCompletado(RUTINAS[1]) })
    await waitFor(async () => expect(await cola()).toHaveLength(0))
    await waitFor(() => {
      const claves = inval.mock.calls.map((c) => JSON.stringify((c[0] as any)?.queryKey))
      expect(claves).toContain('["ciclo"]')
      expect(claves).toContain('["routines"]')
    })
  })

  it('cerrar sesión no borra los completados pendientes', async () => {
    navegadorEnLinea = false
    await registrarCompletado(RUTINAS[0])
    cerrarSesionLocal(new QueryClient())
    expect(await cola()).toHaveLength(1)
  })
})

// ── 2. Lo que se ve ───────────────────────────────────────────
describe('Rutinas y detalle muestran la vuelta', () => {
  it('sin red, un completado pendiente pone la tarjeta en verde con «pendiente de subir»', async () => {
    navegadorEnLinea = false
    await registrarCompletado(RUTINAS[1])
    abrir('/rutinas', qcConCopia())
    await screen.findByText('Pierna')
    await waitFor(() => expect(tarjetaRutina(2)?.dataset.estado).toBe('hecha'))
    expect(tarjetaRutina(2)?.textContent).toMatch(/pendiente de subir/)
    expect(tarjetaRutina(1)?.dataset.estado).toBe('pendiente')
  })

  it('una rutina hecha en la vuelta sigue en verde otro día (no solo «hoy»)', async () => {
    ciclo = cicloSrv({ hechas: { 1: ['2026-12-01', 'id-ficticio-1'] }, siguiente: 2, retraso: 1 })
    abrir('/rutinas')
    await waitFor(() => expect(tarjetaRutina(1)?.dataset.estado).toBe('hecha'))
    expect(screen.getByText(/1 día de retraso/)).toBeInTheDocument()
    expect(tarjetaRutina(2)?.textContent).toMatch(/Siguiente/)
  })

  it('manda el servidor: rutina hecha sin marcas locales → todos sus ejercicios hechos', async () => {
    ciclo = cicloSrv({ hechas: { 1: ['2026-12-01', 'id-ficticio-1'] } })
    abrir('/rutinas/1')
    await screen.findByText('Press banca')
    await waitFor(() => expect(tarjetaEjercicio(11)?.dataset.hecho).toBe('true'))
    expect(tarjetaEjercicio(12)?.dataset.hecho).toBe('true')
  })

  it('las marcas a medias de ayer siguen hoy dentro de la misma vuelta', async () => {
    ciclo = cicloSrv({ hechas: { 2: ['2026-12-01', 'id-ficticio-2'] } })
    localStorage.setItem(claveMarcas(U, 1, 1), JSON.stringify([11]))
    abrir('/rutinas/1')
    await screen.findByText('Press banca')
    await waitFor(() => expect(tarjetaEjercicio(11)?.dataset.hecho).toBe('true'))
    expect(tarjetaEjercicio(12)?.dataset.hecho).toBe('false')
  })

  it('el reinicio a las 5 horas ya no existe', async () => {
    rutinas = RUTINAS.map((r) => ({ ...r, completado_hoy: true }))
    localStorage.setItem(`dorfin-ciclo-completado-u${U}`, String(Date.now() - 6 * 3600_000))
    abrir('/rutinas')
    await screen.findByText('Pierna')
    await new Promise((r) => setTimeout(r, 100))
    expect(posts.map((p) => p.url)).not.toContain('/rutinas/reset-ciclo')
  })

  it('un descanso ya hecho sigue ofreciendo «Registrar descanso de hoy», también sin red, y sigue verde', async () => {
    ciclo = cicloSrv({ hechas: { 3: ['2026-12-01', 'id-ficticio-3'] } })
    const qc = qcConCopia()
    navegadorEnLinea = false
    abrir('/rutinas', qc)
    await waitFor(() => expect(tarjetaRutina(3)?.dataset.estado).toBe('hecha'))
    fireEvent.click(screen.getByRole('button', { name: /Registrar descanso de hoy/ }))
    await waitFor(async () => expect(await cola()).toHaveLength(1))
    expect((await cola())[0]).toMatchObject({ rutina_id: 3, tipo: 'descanso', fecha: fechaLocal() })
    expect(tarjetaRutina(3)?.dataset.estado).toBe('hecha')
    expect(await screen.findByText(/Descanso registrado hoy/)).toBeInTheDocument()
  })
})

// ── 3. Desmarcar ──────────────────────────────────────────────
describe('Desmarcar un día', () => {
  it('pide confirmación; cancelar no cambia nada; aceptar quita lo pendiente de la cola', async () => {
    navegadorEnLinea = false
    await registrarCompletado(RUTINAS[0])
    abrir('/rutinas/1', qcConCopia())
    const boton = await screen.findByRole('button', { name: /Desmarcar día/ })
    fireEvent.click(boton)
    const aviso = await avisoAbierto()
    expect(aviso).toHaveTextContent('DESMARCAR DÍA')
    expect(aviso).toHaveTextContent('¿Desmarcar «Empuje»? Volverá a estar pendiente en esta vuelta.')
    await pulsarEnAviso('Cancelar')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(await cola()).toHaveLength(1)
    fireEvent.click(boton)
    await pulsarEnAviso('Desmarcar día')
    await waitFor(async () => expect(await cola()).toHaveLength(0))
    expect(deletes).toHaveLength(0)
  })

  it('lo ya subido: con red llama a DELETE; sin red no sale nada', async () => {
    ciclo = cicloSrv({ hechas: { 1: ['2026-12-01', 'id-ficticio-9'] } })
    abrir('/rutinas/1')
    fireEvent.click(await screen.findByRole('button', { name: /Desmarcar día/ }))
    await pulsarEnAviso('Desmarcar día')
    await waitFor(() => expect(deletes).toEqual(['/ciclo/completados/id-ficticio-9']))

    cleanup(); deletes = []
    navegadorEnLinea = false
    abrir('/rutinas/1', qcConCopia())
    fireEvent.click(await screen.findByRole('button', { name: /Desmarcar día/ }))
    await pulsarEnAviso('Desmarcar día')
    await new Promise((r) => setTimeout(r, 50))
    expect(deletes).toHaveLength(0)
  })

  it('si el día se sube mientras el aviso está abierto, al confirmar se desmarca en el servidor', async () => {
    // Con window.confirm la app se congelaba; con el aviso propio la cola puede subirse antes de
    // confirmar (docs/arquitectura/dialogos-confirmacion.md, 4.2).
    navegadorEnLinea = false
    const c = (await registrarCompletado(RUTINAS[0]))!
    abrir('/rutinas/1', qcConCopia())
    fireEvent.click(await screen.findByRole('button', { name: /Desmarcar día/ }))
    await avisoAbierto()

    navegadorEnLinea = true
    onlineManager.setOnline(true)
    ciclo = cicloSrv({ hechas: { 1: [fechaLocal(), c.id_cliente] } })
    await act(async () => { await sincronizarAhora() })
    expect(await cola()).toHaveLength(0)

    await pulsarEnAviso('Desmarcar día')
    await waitFor(() => expect(deletes).toEqual([`/ciclo/completados/${c.id_cliente}`]))
  })
})

// ── 3b. Repetir hoy ───────────────────────────────────────────
describe('Repetir hoy', () => {
  it('pide confirmación nombrando lo que queda sin hacer; cancelar no completa nada', async () => {
    ciclo = cicloSrv({ hechas: { 1: ['2026-12-01', 'id-ficticio-9'] } })
    abrir('/rutinas/1')
    fireEvent.click(await screen.findByRole('button', { name: 'Repetir hoy' }))
    const aviso = await avisoAbierto()
    expect(aviso).toHaveTextContent('REPETIR HOY')
    expect(aviso).toHaveTextContent('¿Completar «Empuje» otra vez hoy?')
    expect(aviso).toHaveTextContent('Quedarán sin hacer: Pierna, Descanso')
    await pulsarEnAviso('Cancelar')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    await new Promise((r) => setTimeout(r, 50))
    expect(posts).toHaveLength(0)
    expect(await cola()).toHaveLength(0)
  })

  it('al confirmar, completa el día otra vez', async () => {
    ciclo = cicloSrv({ hechas: { 1: ['2026-12-01', 'id-ficticio-9'] } })
    abrir('/rutinas/1')
    fireEvent.click(await screen.findByRole('button', { name: 'Repetir hoy' }))
    await pulsarEnAviso('Repetir hoy')
    await waitFor(() => expect(posts.map((p) => [p.url, p.body?.rutina_id])).toContainEqual(['/ciclo/completados', 1]))
  })
})

// ── 4. Marcas locales por vuelta (decisión 9) ─────────────────
describe('Migración de las marcas guardadas', () => {
  it('la clave de hoy pasa a la vuelta; las de otros días y la del reinicio de 5 h se borran; otra cuenta no se toca', () => {
    const hoy = new Date(2026, 11, 13, 10)
    const ayer = new Date(2026, 11, 12, 10)
    localStorage.setItem(`dorfin-completados-u${U}-r1-${hoy.toDateString()}`, JSON.stringify([11]))
    localStorage.setItem(`dorfin-completados-u${U}-r2-${ayer.toDateString()}`, JSON.stringify([21]))
    localStorage.setItem(`dorfin-completados-u99-r1-${ayer.toDateString()}`, JSON.stringify([5]))
    localStorage.setItem(`dorfin-ciclo-completado-u${U}`, '123')
    localStorage.setItem(claveMarcas(U, 1, 4), JSON.stringify([12]))

    migrarMarcasLocales(U, 4, hoy)

    expect(JSON.parse(localStorage.getItem(claveMarcas(U, 1, 4))!).sort()).toEqual([11, 12])
    expect(localStorage.getItem(`dorfin-completados-u${U}-r1-${hoy.toDateString()}`)).toBeNull()
    expect(localStorage.getItem(`dorfin-completados-u${U}-r2-${ayer.toDateString()}`)).toBeNull()
    expect(localStorage.getItem(`dorfin-ciclo-completado-u${U}`)).toBeNull()
    expect(localStorage.getItem(`dorfin-completados-u99-r1-${ayer.toDateString()}`)).not.toBeNull()
  })

  it('al cambiar de vuelta se borran las marcas de vueltas anteriores', () => {
    localStorage.setItem(claveMarcas(U, 1, 3), JSON.stringify([11]))
    localStorage.setItem(claveMarcas(U, 1, 4), JSON.stringify([12]))
    migrarMarcasLocales(U, 4)
    expect(localStorage.getItem(claveMarcas(U, 1, 3))).toBeNull()
    expect(localStorage.getItem(claveMarcas(U, 1, 4))).not.toBeNull()
  })
})

// ── 5. Servidor + cola con las mismas reglas (sección 3.1) ────
const pendiente = (rutina_id: number, fecha: string, hora = '10:00:00'): CompletadoPendiente => ({
  id_cliente: `p-${rutina_id}-${fecha}-${hora}`, usuario_id: U, rutina_id, nombre: 'x', tipo: tipo(rutina_id),
  fecha, momento: `${fecha}T${hora}-05:00`, creada_en: 0, intentos: 0, estado: 'pendiente',
})

describe('combinarCiclo', () => {
  it('lo pendiente cuenta como hecho y se marca «pendiente de subir»', () => {
    const v = combinarCiclo(cicloSrv({ hechas: { 1: ['2026-12-14', 'a'] } }), RUTINAS, [pendiente(2, '2026-12-15')], '2026-12-15')
    expect(v.rutinas.find((r) => r.rutina_id === 2)).toMatchObject({ estado: 'hecha', pendienteDeSubir: true })
    expect(v.hechos).toBe(2)
    expect(v.numero).toBe(1)
    expect(v.siguiente).toBe(3)
  })

  it('repetir un entreno en otra fecha abre la vuelta siguiente', () => {
    const v = combinarCiclo(cicloSrv({ hechas: { 1: ['2026-12-14', 'a'] } }), RUTINAS, [pendiente(1, '2026-12-16')], '2026-12-16')
    expect(v.numero).toBe(2)
    expect(v.rutinas.map((r) => r.estado)).toEqual(['hecha', 'pendiente', 'pendiente'])
    expect(v.inicio).toBe('2026-12-16')
  })

  it('un descanso de más no abre otra vuelta ni resta retraso', () => {
    const srv = cicloSrv({ hechas: { 1: ['2026-12-14', 'a'], 3: ['2026-12-15', 'b'] } })
    const v = combinarCiclo(srv, RUTINAS, [pendiente(3, '2026-12-16')], '2026-12-16')
    expect(v.numero).toBe(1)
    expect(v.hechos).toBe(2)
    expect(v.retraso).toBe(1) // 14, 15, 16 transcurridos; 2 hechas
    expect(v.rutinas.find((r) => r.rutina_id === 3)?.registradoHoy).toBe(true)
  })

  it('completar la última cierra la vuelta (completa) y se ve así ese día; al siguiente, vuelta nueva', () => {
    const srv = cicloSrv({ hechas: { 1: ['2026-12-14', 'a'], 2: ['2026-12-15', 'b'] } })
    const hoy = combinarCiclo(srv, RUTINAS, [pendiente(3, '2026-12-16')], '2026-12-16')
    expect(hoy.numero).toBe(1)
    expect(hoy.cerrada_por).toBe('completa')
    expect(hoy.rutinas.every((r) => r.estado === 'hecha')).toBe(true)
    const manana = combinarCiclo(srv, RUTINAS, [pendiente(3, '2026-12-16')], '2026-12-17')
    expect(manana.numero).toBe(2)
    expect(manana.rutinas.every((r) => r.estado === 'pendiente')).toBe(true)
  })

  it('sin vuelta en el servidor, el primer pendiente abre la vuelta 1', () => {
    const v = combinarCiclo(cicloSrv(), RUTINAS, [pendiente(2, '2026-12-14')], '2026-12-14')
    expect(v.numero).toBe(1)
    expect(v.rutinas.find((r) => r.rutina_id === 2)?.estado).toBe('hecha')
  })

  it('sin datos del servidor ni pendientes: vuelta vacía con número 0', () => {
    const v = combinarCiclo(undefined, RUTINAS, [], '2026-12-14')
    expect(v.numero).toBe(0)
    expect(v.rutinas.every((r) => r.estado === 'pendiente')).toBe(true)
  })
})

describe('Precarga', () => {
  it('coloca el ciclo en ["ciclo"] para tenerlo sin red', () => {
    const qc = new QueryClient()
    const c = cicloSrv({ hechas: { 1: ['2026-12-14', 'a'] } })
    aplicarPrecarga(qc, { rutinas: [], ultimo_por_ejercicio: {}, ultimo_por_nombre: {}, ciclo: c }, Date.now())
    expect(qc.getQueryData(['ciclo'])).toEqual(c)
  })
})
