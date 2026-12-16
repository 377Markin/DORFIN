/**
 * Círculos de semana del mesociclo: el estado se lee con texto
 * (docs/arquitectura/mesociclo-semana-registrada.md). Solo presentación: las reglas de estado
 * de #49 no cambian.
 *
 * 1. D-S1: la etiqueta de estado va debajo del círculo, dentro del mismo botón.
 * 2. D-S2: «Registrada» en las semanas con medidas; ningún texto de estado mide menos de 11 px
 *    ni usa whitespace-nowrap (se parte en dos líneas según el ancho).
 * 3. D-S4: en la semana actual registrada el número es oscuro sobre verde (antes, verde sobre
 *    verde: invisible) y la insignia del Check lleva borde del color de la tarjeta.
 * Datos ficticios.
 */
// Antes de crear cualquier Date: el teléfono está en Colombia (UTC − 5, sin horario de verano).
process.env.TZ = 'America/Bogota'

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { AxiosResponse } from 'axios'
import type { Mesociclo } from '@/types'

const estado = vi.hoisted(() => ({ meso: null as unknown }))

vi.mock('@/lib/hooks', async (original) => {
  const real = await original<typeof import('@/lib/hooks')>()
  return {
    ...real,
    useMesocicloActivo: () => ({ data: estado.meso, isLoading: false }),
    useGrasaSincronizada: () => ({ getHistorial: () => [], saveHistorial: () => undefined, saveMedidas: () => undefined, getUltimaMedicion: () => null }),
    useStats: () => ({ data: undefined, isLoading: false }),
  }
})

import { apiClient } from '@/lib/api/client'
import { useAuthStore } from '@/lib/stores/authStore'
import MesocicloPage from '@/pages/MesocicloPage'

const semana = (n: number) => ({ fecha: '2026-12-01', semana: n, mes: 1, medidas: { cintura: 80 } })

// Inicio mar 01-12; hoy dom 13-12 a las 12:00 en Colombia (día 12 → semana 2 de 12).
const HOY = '2026-12-13T17:00:00Z'
const MESO: Mesociclo = {
  id: 5, usuario_id: 7, fecha_inicio: '2026-12-01', peso_inicial: 80, medidas: {},
  meta: 'Hipertrofia', duracion_semanas: 12, frecuencia_medidas: 'semanal', historial_medidas: [],
}

function pintar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={qc}><MemoryRouter><MesocicloPage /></MemoryRouter></QueryClientProvider>)
}

/** El botón (columna entera) de la semana `n` del mes actual. */
function botonSemana(n: number): HTMLElement {
  return screen.getAllByText('SEMANA').map((e) => e.closest('button')!)
    .find((b) => within(b).queryByText(String(n)))!
}

/** El círculo de la semana `n`: el elemento redondo que contiene «SEMANA» y el número. */
function circuloSemana(n: number): HTMLElement {
  return within(botonSemana(n)).getByText('SEMANA').closest('.rounded-full') as HTMLElement
}

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

beforeEach(() => {
  estado.meso = null
  useAuthStore.setState({
    user: { id: 7, nombre: 'Atleta', email: 'atleta@example.com', meta: 'Hipertrofia' } as never,
    isAuthenticated: true,
  })
  apiClient.defaults.adapter = (config) =>
    Promise.resolve({ data: {}, status: 200, statusText: '', headers: {}, config } as AxiosResponse)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(HOY))
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('1 y 2. Etiqueta de estado debajo del círculo', () => {
  it('una semana registrada dice «Registrada» dentro de su botón y fuera del círculo', () => {
    estado.meso = { ...MESO, historial_medidas: [semana(1)] }
    pintar()
    const boton = botonSemana(1)
    expect(boton).toHaveAccessibleName(/Registrada/)
    const etiqueta = within(boton).getByText('Registrada')
    expect(circuloSemana(1)).not.toContainElement(etiqueta)
  })

  it('«Sin registrar» y «En Nd» van fuera del círculo', () => {
    estado.meso = { ...MESO, fecha_inicio: '2026-11-29' } // día 15 → semana 3: la 1 y la 2 atrasadas
    pintar()
    const sin = within(botonSemana(1)).getByText('Sin registrar')
    expect(circuloSemana(1)).not.toContainElement(sin)
    const futura = within(botonSemana(4)).getByText(/^En \d+d$/)
    expect(circuloSemana(4)).not.toContainElement(futura)
  })

  it('ningún texto de estado mide menos de 11 px ni impide partir la línea', () => {
    estado.meso = { ...MESO, fecha_inicio: '2026-11-29', historial_medidas: [semana(2)] }
    pintar()
    const etiquetas = [
      ...screen.getAllByText('Sin registrar'),
      ...screen.getAllByText('Registrada'),
      ...screen.getAllByText(/^En \d+d$/),
    ]
    expect(etiquetas.length).toBeGreaterThanOrEqual(3)
    for (const e of etiquetas) {
      expect(e.className).toContain('text-[11px]')
      expect(e.className).not.toMatch(/text-\[(8|9|10)px\]/)
      expect(e.className).not.toContain('whitespace-nowrap')
      expect(e.className).not.toContain('truncate')
    }
  })
})

describe('1b. Etiquetas alineadas', () => {
  // jsdom no calcula posiciones: se comprueba la estructura. La geometría (círculos en el mismo
  // sitio, etiquetas a la misma altura) se mide con Playwright a 320, 375 y 393 px.
  it('todos los círculos van en un contenedor de 72 px alineado arriba, y la etiqueta fuera de él', () => {
    estado.meso = { ...MESO, historial_medidas: [semana(1), semana(2)] } // la 2 es la actual (72 px)
    pintar()
    for (const n of [1, 2, 3, 4]) {
      const contenedor = circuloSemana(n).parentElement!
      expect(contenedor.className).toContain('h-[72px]')
      expect(contenedor.className).toContain('items-start')
      expect(contenedor.className).not.toContain('items-center')
      expect(contenedor.parentElement).toBe(botonSemana(n))
      const etiqueta = botonSemana(n).lastElementChild!
      expect(contenedor).not.toContainElement(etiqueta as HTMLElement)
    }
  })
})

describe('3. Semana actual registrada', () => {
  it('el número es oscuro sobre verde, no verde sobre verde', () => {
    estado.meso = { ...MESO, historial_medidas: [semana(1), semana(2)] }
    pintar()
    expect(circuloSemana(2).className).toContain('bg-dorfin-green')
    const numero = within(circuloSemana(2)).getByText('2')
    expect(numero.className).toContain('text-dorfin-bg')
    expect(numero.className).not.toContain('text-dorfin-green')
    expect(botonSemana(2)).toHaveAccessibleName(/Registrada/)
  })

  it('la insignia del Check lleva borde del color de la tarjeta', () => {
    estado.meso = { ...MESO, historial_medidas: [semana(1), semana(2)] }
    pintar()
    const insignia = circuloSemana(2).querySelector('svg.lucide-check')!.parentElement!
    expect(insignia.className).toContain('border-2')
    expect(insignia.className).toContain('border-dorfin-card')
  })
})
