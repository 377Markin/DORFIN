/**
 * Medidas y composición corporal, B1 (docs/arquitectura/mesociclo-ciclo-de-vida.md, 9 y 10; #49).
 *
 * 1. D7: la tarjeta «Cuerpo de DORFIN» de Mesociclo lee solo la última medición de grasa
 *    (getUltimaMedicion: teléfono + servidor), con su fecha; no calcula con las medidas semanales.
 * 2. D6: sin cuello, cintura, abdomen y cadera se puede guardar la semana, pero el aviso es honesto
 *    antes y después; la vista previa no usa las obligatorias de otra semana.
 * 3. M4: si guardar la semana falla, se muestra el mensaje del servidor (incluido el 409).
 * 4. D11: el peso escrito entra en el cálculo y se guarda en la medición; users.peso no se toca.
 *    Desde B2 se escribe solo en la hoja única (Cuerpo de DORFIN es solo para ver); los límites del
 *    peso (antes 4b, en Cuerpo de DORFIN) están en medidas-b2.test.tsx, sección 4.
 * 5. Las medidas previas de la hoja siguen al mesociclo más reciente (antes, setCuerpoForm dentro de
 *    un useMemo las fijaba la primera vez).
 *
 * useGrasaSincronizada es el real (localStorage + API simulada). Datos ficticios.
 */
// Antes de crear cualquier Date: el teléfono está en Colombia (UTC − 5).
process.env.TZ = 'America/Bogota'

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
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
import { calcularGrasaCorporal, type MedidasCorporales } from '@/lib/bodyfat'
import { db, refrescarCola } from '@/lib/sync'
import MesocicloPage from '@/pages/MesocicloPage'

// ── Servidor simulado ─────────────────────────────────────────
type Respuesta = { status: number; data: unknown }
let enviadas: InternalAxiosRequestConfig[] = []
let servidorGrasa: MedicionGrasaApi[] = []
let respuestaMedidas: (c: InternalAxiosRequestConfig) => Respuesta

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

const peticiones = (metodo: string, url: RegExp) =>
  enviadas.filter((c) => c.method === metodo && url.test(c.url ?? ''))

// ── Datos ficticios ───────────────────────────────────────────
const PERFIL = { sexo: 'hombre', altura: 178, peso: 80, fecha_nacimiento: '1995-05-10' }
const HOY = '2026-12-13T17:00:00Z'   // dom 13-12 a las 12:00 en Colombia
const EDAD = 31
const OBLIGATORIAS = { cuello: 38, cintura: 84, abdomen: 86, cadera: 98 }
const CLAVE = claveHistorialGrasa(7)

const MESO: Mesociclo = {
  id: 5, usuario_id: 7, fecha_inicio: '2026-12-01', peso_inicial: 80, medidas: {},
  meta: 'Hipertrofia', duracion_semanas: 12, frecuencia_medidas: 'semanal', historial_medidas: [],
}
const semana = (n: number, medidas: Record<string, number>): MedidaSnapshot =>
  ({ fecha: '2026-12-01', semana: n, mes: 1, medidas }) as MedidaSnapshot

const calcular = (extra: Partial<MedidasCorporales> = {}) => calcularGrasaCorporal({
  sexo: 'hombre', edad: EDAD, altura: 178, peso: 80, ...OBLIGATORIAS, ...extra,
})

const leerHistorial = () => JSON.parse(localStorage.getItem(CLAVE) ?? '[]') as Record<string, unknown>[]

function pintar(ui: () => React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const envolver = () => <QueryClientProvider client={qc}><MemoryRouter>{ui()}</MemoryRouter></QueryClientProvider>
  const r = render(envolver())
  return { ...r, repintar: () => r.rerender(envolver()) }
}

function ahora(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

/** Abre la hoja de la semana `n` del mes actual tocando su círculo. */
function abrirSemana(n: number): HTMLElement {
  const circulo = screen.getAllByText('SEMANA').map((e) => e.closest('button')!)
    .find((b) => within(b).queryByText(String(n)))!
  fireEvent.click(circulo)
  return screen.getByRole('dialog', { name: 'Registrar medidas' })
}

/** El campo de la fila cuyo texto es `etiqueta` (las entradas no tienen etiqueta accesible). */
function campo(dentro: HTMLElement, etiqueta: string): HTMLInputElement {
  return within(dentro).getByText(etiqueta).closest('.rounded-xl')!.querySelector('input')!
}

function escribir(dentro: HTMLElement, valores: Record<string, number>) {
  for (const [etiqueta, v] of Object.entries(valores)) {
    fireEvent.change(campo(dentro, etiqueta), { target: { value: String(v) } })
  }
}

const OBLIG_HOJA = { Cuello: 38, Cintura: 84, Abdomen: 86, Cadera: 98 }

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

beforeEach(async () => {
  localStorage.clear()
  await db.medidas_pendientes.clear()
  await refrescarCola()   // la cola en memoria, también vacía (si no, una semana sale «Pendiente de subir»)
  estado.meso = MESO
  servidorGrasa = []
  respuestaMedidas = (c) => ({ status: 200, data: { ...MESO, historial_medidas: [JSON.parse(c.data as string)] } })
  useAuthStore.setState({
    user: { id: 7, nombre: 'Atleta', email: 'atleta@example.com', meta: 'Hipertrofia', ...PERFIL } as never,
    isAuthenticated: true,
  })
  simularApi()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  toast.remove()
})

// ══════════════════════════════════════════════════════════════
describe('1. D7: la tarjeta lee la última medición de grasa', () => {
  const medicion = {
    fecha: '2026-12-13', peso: 80, grasa: 18.4, porcentaje: 18.4, margenError: 3.1, confianza: 72,
    categoria: 'En forma', masaMuscular: 55.5, masaGrasa: 14.7, masaLibreGrasa: 65.3,
    medidas: OBLIGATORIAS, id_cliente: '0f1e2d3c-4b5a-4968-8776-655443322110',
    creada_en: '2026-12-14T00:45:37.000Z',
  }
  const tarjeta = () => screen.getByText('CUERPO DE DORFIN').closest('.card') as HTMLElement
  const conTexto = (t: string) => (_: string, el: Element | null) => el?.textContent === t

  it('tu caso: guardada con «Iniciar» y el mesociclo sin semanas → muestra el % y su fecha', async () => {
    ahora(HOY)
    localStorage.setItem(CLAVE, JSON.stringify([medicion]))
    pintar(() => <MesocicloPage />)
    expect(within(tarjeta()).getByText(conTexto('18.4%'))).toBeInTheDocument()
    expect(within(tarjeta()).getByText('Medido el 13 dic')).toBeInTheDocument()
    expect(within(tarjeta()).getByText('En forma')).toBeInTheDocument()
    expect(within(tarjeta()).queryByText('Sin medidas registradas')).not.toBeInTheDocument()
  })

  it('una medición que solo está en el servidor (otro teléfono) también se muestra', async () => {
    ahora(HOY)
    servidorGrasa = [{
      id_cliente: '11111111-2222-4333-8444-555555555555', fecha: '2026-12-10', fecha_original: '2026-12-10',
      peso: 79, grasa: 19.2, margen_error: 3, confianza: 70, categoria: 'Promedio',
      masa_muscular: 54, masa_grasa: 15.2, masa_libre_grasa: 63.8, medidas: OBLIGATORIAS, creada_en: null,
    }]
    pintar(() => <MesocicloPage />)
    expect(await within(tarjeta()).findByText(conTexto('19.2%'))).toBeInTheDocument()
    expect(within(tarjeta()).getByText('Medido el 10 dic')).toBeInTheDocument()
  })

  it('una sola fuente: una semana con las 4 obligatorias, sin medición de grasa → «Aún no hay % de grasa»', () => {
    ahora(HOY)
    estado.meso = { ...MESO, historial_medidas: [semana(1, OBLIGATORIAS)] }
    pintar(() => <MesocicloPage />)
    expect(within(tarjeta()).getByText('Aún no hay % de grasa')).toBeInTheDocument()
    expect(within(tarjeta()).queryByText(conTexto(`${calcular().porcentaje}%`))).not.toBeInTheDocument()
    expect(within(tarjeta()).getByRole('button', { name: /registrar medidas/i })).toBeInTheDocument()
  })
})

// ══════════════════════════════════════════════════════════════
describe('2. D6: aviso honesto sin las 4 obligatorias', () => {
  const AVISO = 'Sin cuello, cintura, abdomen y cadera no se calcula tu % de grasa'

  it('antes: lo dice y el botón avisa; después: se guarda la semana, sin medición de grasa, y lo vuelve a decir', async () => {
    ahora(HOY)
    const exito = vi.spyOn(toast, 'success')
    pintar(() => <MesocicloPage />)
    const hoja = abrirSemana(2)
    escribir(hoja, { Cintura: 84, Peso: 79 })

    expect(within(hoja).getByText(new RegExp(AVISO))).toBeInTheDocument()
    fireEvent.click(within(hoja).getByRole('button', { name: /guardar sin análisis de grasa/i }))

    await waitFor(() => expect(peticiones('post', /\/mesociclos\/5\/medidas$/)).toHaveLength(1))
    expect(JSON.parse(peticiones('post', /\/medidas$/)[0].data).medidas).toEqual({ cintura: 84, peso_kg: 79 })
    await waitFor(() => expect(exito).toHaveBeenCalledWith(expect.stringContaining(AVISO), expect.anything()))
    expect(leerHistorial()).toHaveLength(0)
  })

  it('la vista previa no usa las obligatorias de la semana anterior: guardar no calcularía con ellas', () => {
    ahora(HOY)
    estado.meso = { ...MESO, historial_medidas: [semana(1, OBLIGATORIAS)] }
    pintar(() => <MesocicloPage />)
    const hoja = abrirSemana(2)
    escribir(hoja, { Peso: 79 })
    expect(within(hoja).queryByText('Vista previa')).not.toBeInTheDocument()
    expect(within(hoja).getByText(new RegExp(AVISO))).toBeInTheDocument()
  })

  it('con las 4 pero sin altura en el perfil, también lo dice', () => {
    ahora(HOY)
    useAuthStore.setState({ user: { ...useAuthStore.getState().user!, altura: undefined } as never })
    pintar(() => <MesocicloPage />)
    const hoja = abrirSemana(2)
    escribir(hoja, OBLIG_HOJA)
    expect(within(hoja).getByText(/Sin tu altura en el perfil no se calcula tu % de grasa/)).toBeInTheDocument()
    expect(within(hoja).getByRole('button', { name: /guardar sin análisis de grasa/i })).toBeInTheDocument()
  })

  it('con todo, el botón es el de siempre y se guarda la medición de grasa', async () => {
    ahora(HOY)
    pintar(() => <MesocicloPage />)
    const hoja = abrirSemana(2)
    escribir(hoja, OBLIG_HOJA)
    expect(within(hoja).queryByText(new RegExp(AVISO))).not.toBeInTheDocument()
    fireEvent.click(within(hoja).getByRole('button', { name: /guardar medidas de la semana/i }))
    await waitFor(() => expect(leerHistorial()).toHaveLength(1))
    expect(leerHistorial()[0].grasa).toBe(calcular().porcentaje)
  })
})

// ══════════════════════════════════════════════════════════════
describe('3. M4: mensaje del servidor al fallar', () => {
  it('409 (el servidor da el ciclo por terminado): se muestra su mensaje; la medición de grasa se conserva', async () => {
    ahora(HOY)
    const MENSAJE = 'Este mesociclo terminó el 11-08-2026: ya no se pueden registrar semanas.'
    respuestaMedidas = () => ({ status: 409, data: { detail: MENSAJE } })
    const error = vi.spyOn(toast, 'error')
    pintar(() => <MesocicloPage />)
    const hoja = abrirSemana(2)
    escribir(hoja, OBLIG_HOJA)
    fireEvent.click(within(hoja).getByRole('button', { name: /guardar medidas de la semana/i }))
    await waitFor(() => expect(error).toHaveBeenCalledWith(MENSAJE, expect.anything()))
    // Desde B2 (D9) la medición se guarda primero en el teléfono y la semana va a la cola: el 409 la
    // aparta, pero la medición de grasa es válida y se conserva (antes se perdía con el 409).
    expect(leerHistorial()).toHaveLength(1)
  })
})

// ══════════════════════════════════════════════════════════════
describe('4. D11: el peso escrito va en la medición, no en users.peso', () => {
  it('hoja semanal, perfil sin peso: el escrito basta para calcular y se guarda en la medición', async () => {
    ahora(HOY)
    useAuthStore.setState({ user: { ...useAuthStore.getState().user!, peso: undefined } as never })
    pintar(() => <MesocicloPage />)
    const hoja = abrirSemana(2)
    escribir(hoja, { ...OBLIG_HOJA, Peso: 82.5 })
    fireEvent.click(within(hoja).getByRole('button', { name: /guardar medidas de la semana/i }))

    await waitFor(() => expect(leerHistorial()).toHaveLength(1))
    // La semana sube desde la cola, después de guardar en el teléfono (D9).
    await waitFor(() => expect(peticiones('post', /\/medidas$/)).toHaveLength(1))
    expect(JSON.parse(peticiones('post', /\/medidas$/)[0].data).medidas.peso_kg).toBe(82.5)
    expect(leerHistorial()[0]).toMatchObject({ peso: 82.5, grasa: calcular({ peso: 82.5 }).porcentaje })
    await waitFor(() => expect(servidorGrasa.map((m) => m.peso)).toEqual([82.5]))
    expect(useAuthStore.getState().user!.peso).toBeUndefined()
    expect(enviadas.filter((c) => /\/users|\/auth\/me/.test(c.url ?? '') && c.method !== 'get')).toHaveLength(0)
  })

  it('un peso escrito distinto del perfil entra en el cálculo y en la medición', async () => {
    ahora(HOY)
    // Precondición: el peso cambia el resultado.
    expect(calcular({ peso: 82.5 }).porcentaje).not.toBe(calcular().porcentaje)
    pintar(() => <MesocicloPage />)
    const hoja = abrirSemana(2)
    escribir(hoja, { Peso: 82.5, ...OBLIG_HOJA })
    fireEvent.click(within(hoja).getByRole('button', { name: /guardar medidas de la semana/i }))

    await waitFor(() => expect(leerHistorial()).toHaveLength(1))
    expect(leerHistorial()[0]).toMatchObject({ peso: 82.5, grasa: calcular({ peso: 82.5 }).porcentaje })
    await waitFor(() => expect(servidorGrasa.map((m) => m.peso)).toEqual([82.5]))
    expect(useAuthStore.getState().user!.peso).toBe(80)
    expect(enviadas.filter((c) => /\/users|\/auth\/me/.test(c.url ?? '') && c.method !== 'get')).toHaveLength(0)
  })
})

// ══════════════════════════════════════════════════════════════
describe('5. Medidas previas de la hoja: siguen al mesociclo (sin setCuerpoForm en un useMemo)', () => {
  it('pintado con una copia vieja y luego con la del servidor, la vista previa usa la más reciente', () => {
    ahora(HOY)
    const inicio = '2026-11-24'   // día 20: semana 3
    // Precondición: hombros cambia la confianza.
    expect(calcular({ hombros: 118 }).confianza).not.toBe(calcular().confianza)

    estado.meso = { ...MESO, fecha_inicio: inicio, historial_medidas: [semana(1, OBLIGATORIAS)] }
    const { repintar } = pintar(() => <MesocicloPage />)
    // Llega la respuesta del servidor: la semana 2, con hombros, registrada desde otro teléfono.
    estado.meso = { ...MESO, fecha_inicio: inicio,
      historial_medidas: [semana(1, OBLIGATORIAS), semana(2, { ...OBLIGATORIAS, hombros: 118 })] }
    repintar()

    const hoja = abrirSemana(3)
    escribir(hoja, OBLIG_HOJA)
    expect(within(hoja).getByText(`Confianza ${calcular({ hombros: 118 }).confianza}%`)).toBeInTheDocument()
  })
})
