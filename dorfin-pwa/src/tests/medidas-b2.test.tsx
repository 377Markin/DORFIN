/**
 * Medidas, B2 (docs/arquitectura/mesociclo-ciclo-de-vida.md, 9 y 10; #49).
 *
 * 1. D8: una sola hoja «Registrar medidas» (círculo, cabecera, tarjeta y Cuerpo de DORFIN); Cuerpo de
 *    DORFIN queda solo para ver. Una medición = un id_cliente para la grasa y para la semana.
 * 2. D10: si la semana ya está registrada, la medición cuenta solo como medición de grasa.
 * 3. D9: cola sin conexión para la semana, idempotente por id_cliente; la semana y la fecha son las
 *    del teléfono en el momento de la medición, no las de la subida.
 * 4. 11.3: el peso de la hoja valida 0 < peso ≤ 400 con la función compartida (antes, 450 se
 *    subía como 0 en mediciones_grasa.peso).
 *
 * useGrasaSincronizada es el real (localStorage + API simulada); la cola, IndexedDB en memoria.
 * Datos ficticios.
 */
// Antes de crear cualquier Date: el teléfono está en Colombia (UTC − 5).
process.env.TZ = 'America/Bogota'

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import toast from 'react-hot-toast'
import type { Mesociclo, MedicionGrasaApi, MedidaSnapshot } from '@/types'

const estado = vi.hoisted(() => ({ meso: null as unknown }))

vi.mock('@/lib/hooks', async (original) => {
  const real = await original<typeof import('@/lib/hooks')>()
  return { ...real, useMesocicloActivo: () => ({ data: estado.meso, isLoading: false }) }
})

import { apiClient } from '@/lib/api/client'
import { useAuthStore } from '@/lib/stores/authStore'
import { claveHistorialGrasa } from '@/lib/grasaServidor'
import { calcularGrasaCorporal } from '@/lib/bodyfat'
import { db, sincronizarAhora, refrescarCola, useColaStore } from '@/lib/sync'
import { validarPeso, MENSAJE_PESO } from '@/lib/peso'
import { IndicadorPendientes } from '@/components/shared/SeriesPendientes'
import MesocicloPage from '@/pages/MesocicloPage'
import CuerpoDorfinPage from '@/pages/CuerpoDorfinPage'

// ── Servidor simulado ─────────────────────────────────────────
type Respuesta = { status: number; data: unknown }
let enviadas: InternalAxiosRequestConfig[] = []
let servidorGrasa: MedicionGrasaApi[] = []
let respuestaMedidas: (c: InternalAxiosRequestConfig) => Respuesta
let navegadorEnLinea = true

function simularApi() {
  enviadas = []
  apiClient.defaults.adapter = (config) => {
    enviadas.push(config)
    const cuerpo = config.data ? JSON.parse(config.data as string) : undefined
    let r: Respuesta = { status: 200, data: cuerpo ?? {} }
    if (config.url === '/mediciones-grasa') {
      if (config.method === 'post') servidorGrasa = [...servidorGrasa, ...cuerpo.mediciones]
      r = { status: 200, data: servidorGrasa }
    } else if (/\/mesociclos\/\d+\/medidas$/.test(config.url ?? '')) {
      r = respuestaMedidas(config)
    }
    const resp = { data: r.data, status: r.status, statusText: '', headers: {}, config } as AxiosResponse
    if (r.status >= 400) return Promise.reject(new AxiosError(`Error ${r.status}`, 'ERR_BAD_REQUEST', config, null, resp))
    return Promise.resolve(resp)
  }
}

const subidasDeMedidas = () => enviadas
  .filter((c) => c.method === 'post' && /\/mesociclos\/\d+\/medidas$/.test(c.url ?? ''))
  .map((c) => JSON.parse(c.data as string))

// ── Datos ficticios ───────────────────────────────────────────
const PERFIL = { sexo: 'hombre', altura: 178, peso: 80, fecha_nacimiento: '1995-05-10' }
const HOY = '2026-12-13T17:00:00Z'      // dom 13-12 a las 12:00 en Colombia
const MANANA = '2026-12-14T17:00:00Z'
const OBLIGATORIAS = { cuello: 38, cintura: 84, abdomen: 86, cadera: 98 }
const OBLIG_HOJA = { Cuello: 38, Cintura: 84, Abdomen: 86, Cadera: 98 }
const CLAVE = claveHistorialGrasa(7)

const MESO: Mesociclo = {
  id: 5, usuario_id: 7, fecha_inicio: '2026-12-01', peso_inicial: 80, medidas: {},
  meta: 'Hipertrofia', duracion_semanas: 12, frecuencia_medidas: 'semanal', historial_medidas: [],
}   // el 13-12 va por la semana 2
const semana = (n: number, medidas: Record<string, number>): MedidaSnapshot =>
  ({ fecha: '2026-12-08', semana: n, mes: 1, medidas }) as MedidaSnapshot

const leerHistorial = () => JSON.parse(localStorage.getItem(CLAVE) ?? '[]') as Record<string, unknown>[]
const cola = () => db.medidas_pendientes.toArray()

function pintar(ui: () => React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui()}</MemoryRouter></QueryClientProvider>)
}

function ahora(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

function sinRed() {
  navegadorEnLinea = false
  onlineManager.setOnline(false)
}
function conRed() {
  navegadorEnLinea = true
  onlineManager.setOnline(true)
}

const hoja = () => screen.getByRole('dialog', { name: 'Registrar medidas' })

/** Abre la hoja tocando el círculo de la semana `n`. */
function abrirSemana(n: number): HTMLElement {
  const circulo = screen.getAllByText('SEMANA').map((e) => e.closest('button')!)
    .find((b) => within(b).queryByText(String(n)))!
  fireEvent.click(circulo)
  return hoja()
}

/** Abre la hoja con el botón general de la cabecera del mesociclo. */
function abrirDesdeCabecera(): HTMLElement {
  const cabecera = screen.getByText('Mesociclo Activo').closest('.card') as HTMLElement
  fireEvent.click(within(cabecera).getByRole('button', { name: 'Registrar medidas' }))
  return hoja()
}

function campo(dentro: HTMLElement, etiqueta: string): HTMLInputElement {
  return within(dentro).getByText(etiqueta).closest('.rounded-xl')!.querySelector('input')!
}

function escribir(dentro: HTMLElement, valores: Record<string, number | string>) {
  for (const [etiqueta, v] of Object.entries(valores)) {
    fireEvent.change(campo(dentro, etiqueta), { target: { value: String(v) } })
  }
}

const guardar = (h: HTMLElement) => fireEvent.click(within(h).getByRole('button', { name: /^guardar/i }))

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

beforeEach(async () => {
  localStorage.clear()
  await db.medidas_pendientes.clear()
  await db.series_pendientes.clear()
  await db.completados_pendientes.clear()
  estado.meso = MESO
  servidorGrasa = []
  respuestaMedidas = (c) => ({ status: 200, data: { ...MESO, historial_medidas: [JSON.parse(c.data as string)] } })
  useAuthStore.setState({
    user: { id: 7, nombre: 'Atleta', email: 'atleta@example.com', meta: 'Hipertrofia', ...PERFIL } as never,
    isAuthenticated: true,
  })
  conRed()
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => navegadorEnLinea)
  simularApi()
  await refrescarCola()
})

afterEach(() => {
  conRed()
  vi.useRealTimers()
  vi.restoreAllMocks()
  toast.remove()
})

// ══════════════════════════════════════════════════════════════
describe('1. D8: una sola hoja «Registrar medidas»', () => {
  it('desde la cabecera, con la semana actual abierta: cuenta para esa semana', async () => {
    ahora(HOY)
    pintar(() => <MesocicloPage />)
    const h = abrirDesdeCabecera()
    expect(within(h).getByText('Semana 2')).toBeInTheDocument()
    escribir(h, OBLIG_HOJA)
    guardar(h)

    await waitFor(() => expect(subidasDeMedidas()).toHaveLength(1))
    const subida = subidasDeMedidas()[0]
    expect(subida).toMatchObject({ semana: 2, mes: 1, fecha: '2026-12-13', medidas: OBLIGATORIAS })
    // Una medición, un id_cliente: el mismo en la semana y en la medición de grasa.
    expect(leerHistorial()).toHaveLength(1)
    expect(leerHistorial()[0].id_cliente).toBe(subida.id_cliente)
    await waitFor(() => expect(servidorGrasa.map((m) => m.id_cliente)).toEqual([subida.id_cliente]))
    await waitFor(async () => expect(await cola()).toHaveLength(0))
  })

  it('el círculo de una semana atrasada abre la misma hoja, para esa semana', async () => {
    ahora(HOY)
    estado.meso = { ...MESO, fecha_inicio: '2026-11-24' }   // semana 3
    pintar(() => <MesocicloPage />)
    const h = abrirSemana(1)
    expect(within(h).getByText('Semana 1')).toBeInTheDocument()
    escribir(h, OBLIG_HOJA)
    guardar(h)
    await waitFor(() => expect(subidasDeMedidas()).toHaveLength(1))
    expect(subidasDeMedidas()[0]).toMatchObject({ semana: 1, fecha: '2026-12-13' })
  })

  it('«Registrar medidas» de la tarjeta abre la hoja, no Cuerpo de DORFIN', () => {
    ahora(HOY)
    pintar(() => <MesocicloPage />)
    const tarjeta = screen.getByText('CUERPO DE DORFIN').closest('.card') as HTMLElement
    fireEvent.click(within(tarjeta).getByRole('button', { name: /registrar medidas/i }))
    expect(hoja()).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /guardar y registrar/i })).not.toBeInTheDocument()
  })

  it('Cuerpo de DORFIN es solo para ver: su pestaña Medidas no tiene formulario ni guardado', () => {
    ahora(HOY)
    const registrar = vi.fn()
    pintar(() => <CuerpoDorfinPage onClose={() => undefined} onRegistrarMedidas={registrar} />)
    fireEvent.click(screen.getByRole('button', { name: /^medidas$/i }))
    expect(screen.queryByRole('button', { name: /guardar y registrar/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Peso de hoy (kg)')).not.toBeInTheDocument()
    expect(document.querySelectorAll('input')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Registrar medidas' }))
    expect(registrar).toHaveBeenCalledTimes(1)
  })

  it('desde Cuerpo de DORFIN, «Registrar medidas» abre la hoja única de Mesociclo', () => {
    ahora(HOY)
    localStorage.setItem(CLAVE, JSON.stringify([{
      fecha: '2026-12-10', peso: 80, grasa: 18.4, porcentaje: 18.4, margenError: 3, confianza: 70,
      categoria: 'En forma', masaMuscular: 55, masaGrasa: 14.7, masaLibreGrasa: 65.3, medidas: OBLIGATORIAS,
      id_cliente: '0f1e2d3c-4b5a-4968-8776-655443322110',
    }]))
    pintar(() => <MesocicloPage />)
    const tarjeta = screen.getByText('CUERPO DE DORFIN').closest('.card') as HTMLElement
    fireEvent.click(within(tarjeta).getByRole('button', { name: /ver análisis completo/i }))
    fireEvent.click(screen.getByRole('button', { name: /^medidas$/i }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Registrar medidas' }).at(-1)!)
    expect(hoja()).toBeInTheDocument()
  })
})

// ══════════════════════════════════════════════════════════════
describe('2. D10: semana ya registrada → solo medición de grasa', () => {
  it('la cabecera lo dice y al guardar no toca la semana', async () => {
    ahora(HOY)
    estado.meso = { ...MESO, historial_medidas: [semana(1, OBLIGATORIAS), semana(2, OBLIGATORIAS)] }
    pintar(() => <MesocicloPage />)
    const h = abrirDesdeCabecera()
    expect(within(h).getByText(/La semana 2 ya está registrada: cuenta solo como medición de grasa/)).toBeInTheDocument()
    escribir(h, { ...OBLIG_HOJA, Cintura: 83 })
    guardar(h)

    await waitFor(() => expect(leerHistorial()).toHaveLength(1))
    expect(leerHistorial()[0].cintura).toBe(83)
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(subidasDeMedidas()).toHaveLength(0)
    expect(await cola()).toHaveLength(0)
  })

  it('una semana en la cola (sin subir) también cuenta como registrada', async () => {
    ahora(HOY)
    sinRed()
    pintar(() => <MesocicloPage />)
    let h = abrirSemana(2)
    escribir(h, OBLIG_HOJA)
    guardar(h)
    await waitFor(async () => expect(await cola()).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Registrar medidas' })).not.toBeInTheDocument())

    h = abrirDesdeCabecera()
    expect(within(h).getByText(/La semana 2 ya está registrada/)).toBeInTheDocument()
    escribir(h, OBLIG_HOJA)
    guardar(h)
    await waitFor(() => expect(leerHistorial()).toHaveLength(2))
    expect(await cola()).toHaveLength(1)
  })

  it('con el ciclo terminado, la cabecera también registra solo grasa', async () => {
    ahora(HOY)
    estado.meso = { ...MESO, fecha_inicio: '2026-07-15', duracion_semanas: 4 }
    pintar(() => <MesocicloPage />)
    const h = abrirDesdeCabecera()
    expect(within(h).getByText(/El mesociclo terminó: cuenta solo como medición de grasa/)).toBeInTheDocument()
    escribir(h, OBLIG_HOJA)
    guardar(h)
    await waitFor(() => expect(leerHistorial()).toHaveLength(1))
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(subidasDeMedidas()).toHaveLength(0)
  })

  it('solo grasa y sin las 4 obligatorias: no hay nada que guardar y el botón lo dice', async () => {
    ahora(HOY)
    estado.meso = { ...MESO, historial_medidas: [semana(2, OBLIGATORIAS)] }
    pintar(() => <MesocicloPage />)
    const h = abrirDesdeCabecera()
    escribir(h, { Cintura: 84 })
    const boton = within(h).getByRole('button', { name: /^guardar/i })
    expect(boton).toBeDisabled()
    expect(within(h).getByText(/no hay nada que guardar/i)).toBeInTheDocument()
    fireEvent.click(boton)
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(leerHistorial()).toHaveLength(0)
    expect(subidasDeMedidas()).toHaveLength(0)
  })
})

// ══════════════════════════════════════════════════════════════
describe('3. D9: sin conexión, cola de medidas', () => {
  it('sin red se guarda en el teléfono, la semana sale «Pendiente de subir» y la barra lo cuenta', async () => {
    ahora(HOY)
    sinRed()
    pintar(() => <><MesocicloPage /><IndicadorPendientes /></>)
    const h = abrirSemana(2)
    escribir(h, OBLIG_HOJA)
    guardar(h)

    await waitFor(async () => expect(await cola()).toHaveLength(1))
    const [p] = await cola()
    expect(p).toMatchObject({ mesociclo_id: 5, semana: 2, mes: 1, fecha: '2026-12-13', estado: 'pendiente' })
    expect(p.id_cliente).toBe(leerHistorial()[0].id_cliente)
    expect(subidasDeMedidas()).toHaveLength(0)
    expect(await screen.findByText('Pendiente de subir')).toBeInTheDocument()
    expect(screen.getByTestId('indicador-pendientes')).toHaveTextContent('1 medida pendiente')
  })

  it('«Pendiente de subir» va debajo del círculo, a 11 px y en dos líneas si no cabe (docs/arquitectura/mesociclo-semana-registrada.md)', async () => {
    ahora(HOY)
    sinRed()
    pintar(() => <MesocicloPage />)
    const h = abrirSemana(2)
    escribir(h, OBLIG_HOJA)
    guardar(h)

    const etiqueta = await screen.findByText('Pendiente de subir')
    const boton = etiqueta.closest('button')!
    expect(within(boton).getByText('2')).toBeInTheDocument()
    expect(boton).toHaveAccessibleName(/Pendiente de subir/)
    // Fuera del círculo: antes, 8 px sin partir, se salía del borde.
    const circulo = within(boton).getByText('SEMANA').closest('.rounded-full')!
    expect(circulo).not.toContainElement(etiqueta)
    expect(etiqueta.className).toContain('text-[11px]')
    expect(etiqueta.className).not.toContain('whitespace-nowrap')
    // Sustituye a «Registrada» en esa semana.
    expect(within(boton).queryByText('Registrada')).not.toBeInTheDocument()
  })

  it('al volver la red sube una sola vez, con el mismo id_cliente, y la cola queda vacía', async () => {
    ahora(HOY)
    sinRed()
    pintar(() => <MesocicloPage />)
    const h = abrirSemana(2)
    escribir(h, OBLIG_HOJA)
    guardar(h)
    await waitFor(async () => expect(await cola()).toHaveLength(1))
    const [p] = await cola()

    conRed()
    await act(async () => { await sincronizarAhora() })
    await act(async () => { await sincronizarAhora() })
    expect(subidasDeMedidas()).toEqual([
      { semana: 2, mes: 1, fecha: '2026-12-13', id_cliente: p.id_cliente, medidas: OBLIGATORIAS },
    ])
    expect(await cola()).toHaveLength(0)
    expect(useColaStore.getState().medidas).toHaveLength(0)
  })

  it('el último día del ciclo sin red, subida al día siguiente: viaja con su semana y su fecha', async () => {
    ahora(HOY)
    estado.meso = { ...MESO, fecha_inicio: '2026-11-16', duracion_semanas: 4 }   // último día: 13-12
    sinRed()
    pintar(() => <MesocicloPage />)
    const h = abrirSemana(4)
    escribir(h, OBLIG_HOJA)
    guardar(h)
    await waitFor(async () => expect(await cola()).toHaveLength(1))

    ahora(MANANA)
    conRed()
    await act(async () => { await sincronizarAhora() })
    expect(subidasDeMedidas()).toHaveLength(1)
    expect(subidasDeMedidas()[0]).toMatchObject({ semana: 4, fecha: '2026-12-13' })
  })

  it('un fallo transitorio la deja en la cola; el reintento lleva el mismo id_cliente', async () => {
    ahora(HOY)
    let fallos = 1
    respuestaMedidas = (c) => fallos-- > 0
      ? { status: 503, data: {} }
      : { status: 200, data: { ...MESO, historial_medidas: [JSON.parse(c.data as string)] } }
    pintar(() => <MesocicloPage />)
    const h = abrirSemana(2)
    escribir(h, OBLIG_HOJA)
    guardar(h)
    await waitFor(() => expect(subidasDeMedidas()).toHaveLength(1))
    await waitFor(async () => expect((await cola())[0]?.intentos).toBe(1))

    await act(async () => { await sincronizarAhora() })
    const [a, b] = subidasDeMedidas()
    expect(b.id_cliente).toBe(a.id_cliente)
    expect(await cola()).toHaveLength(0)
  })

  it('409 del servidor: se muestra su mensaje, la semana queda apartada y la grasa se conserva', async () => {
    ahora(HOY)
    const MENSAJE = 'La semana 2 ya está registrada.'
    respuestaMedidas = () => ({ status: 409, data: { detail: MENSAJE } })
    const error = vi.spyOn(toast, 'error')
    pintar(() => <MesocicloPage />)
    const h = abrirSemana(2)
    escribir(h, OBLIG_HOJA)
    guardar(h)
    await waitFor(() => expect(error).toHaveBeenCalledWith(MENSAJE, expect.anything()))
    expect((await cola())[0]).toMatchObject({ estado: 'rechazada', ultimo_error: MENSAJE })
    expect(leerHistorial()).toHaveLength(1)
  })
})

// ══════════════════════════════════════════════════════════════
describe('4. 11.3: el peso de la hoja, 0 < peso ≤ 400 (función compartida)', () => {
  it.each(['0', '-5', '400.5', '450'])('%s kg: aviso, sin vista previa, y no se guarda nada', async (peso) => {
    ahora(HOY)
    pintar(() => <MesocicloPage />)
    const h = abrirSemana(2)
    // El peso primero: una vista previa ya pintada tarda en irse (animación de salida).
    escribir(h, { Peso: peso, ...OBLIG_HOJA })
    expect(within(h).getByText(MENSAJE_PESO)).toBeInTheDocument()
    expect(within(h).queryByText('Vista previa')).not.toBeInTheDocument()
    const boton = within(h).getByRole('button', { name: /^guardar/i })
    expect(boton).toBeDisabled()
    fireEvent.click(boton)
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(leerHistorial()).toHaveLength(0)
    expect(subidasDeMedidas()).toHaveLength(0)
    expect(await cola()).toHaveLength(0)
  })

  it('400 kg es válido: se calcula y se guarda con ese peso', async () => {
    ahora(HOY)
    pintar(() => <MesocicloPage />)
    const h = abrirSemana(2)
    escribir(h, { ...OBLIG_HOJA, Peso: '400' })
    expect(within(h).queryByText(MENSAJE_PESO)).not.toBeInTheDocument()
    guardar(h)
    await waitFor(() => expect(leerHistorial()).toHaveLength(1))
    expect(leerHistorial()[0]).toMatchObject({ peso: 400 })
    expect(leerHistorial()[0].grasa).toBe(calcularGrasaCorporal({
      sexo: 'hombre', edad: 31, altura: 178, peso: 400, ...OBLIGATORIAS,
    }).porcentaje)
    await waitFor(() => expect(subidasDeMedidas()[0]?.medidas.peso_kg).toBe(400))
  })

  it.each([
    ['', { invalido: false, peso: undefined }],
    ['  ', { invalido: false, peso: undefined }],
    ['80', { invalido: false, peso: 80 }],
    ['82,5', { invalido: false, peso: 82.5 }],
    ['400', { invalido: false, peso: 400 }],
    ['0', { invalido: true, peso: undefined }],
    ['-1', { invalido: true, peso: undefined }],
    ['400.1', { invalido: true, peso: undefined }],
    ['abc', { invalido: true, peso: undefined }],
  ])('validarPeso(%j)', (texto, esperado) => {
    expect(validarPeso(texto)).toEqual(esperado)
  })
})
