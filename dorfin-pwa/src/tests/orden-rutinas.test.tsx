/**
 * Posición en el ciclo (docs/arquitectura/ciclo-entrenamiento.md, sección 4).
 *
 * Se muestra «Día x de N» con la posición que calcula el servidor (orden por dia e id), no el
 * número `dia` guardado, que puede estar repetido. Caso real: Pierna y Descanso con dia = 3.
 * Servidor simulado; datos ficticios.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { Routine } from '@/types'

const CICLO: Routine[] = [
  { id: 1, usuario_id: 7, nombre: 'Empuje', dia: 1, posicion: 1, n: 7 },
  { id: 5, usuario_id: 7, nombre: 'Jale', dia: 2, posicion: 2, n: 7 },
  { id: 7, usuario_id: 7, nombre: 'Pierna', dia: 3, posicion: 3, n: 7 },
  { id: 25, usuario_id: 7, nombre: 'Descanso', dia: 3, posicion: 4, n: 7 },
  { id: 9, usuario_id: 7, nombre: 'Pecho y espalda', dia: 4, posicion: 5, n: 7 },
  { id: 11, usuario_id: 7, nombre: 'Brazo', dia: 5, posicion: 6, n: 7 },
  { id: 19, usuario_id: 7, nombre: 'Descanso', dia: 6, posicion: 7, n: 7 },
].map((r) => ({ ...r, completado_hoy: false }))

let rutinas: Routine[] = CICLO

vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return {
    ...real,
    routinesApi: {
      ...real.routinesApi,
      list: vi.fn(async () => rutinas),
      getById: vi.fn(async (id: number) => rutinas.find((r) => r.id === id)),
    },
    rutinaEjerciciosApi: { ...real.rutinaEjerciciosApi, list: vi.fn(async () => []) },
    // GET /ciclo sin vuelta (si saliera a la red, la app pasaría a «sin conexión»).
    cicloApi: { ...real.cicloApi, get: vi.fn(async () => null) },
  }
})

import RutinaDetailPage from '@/pages/RutinaDetailPage'
import RutinasPage from '@/pages/RutinasPage'

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

beforeEach(() => { rutinas = CICLO })

function abrir(ruta: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/rutinas" element={<RutinasPage />} />
          <Route path="/rutinas/:id" element={<RutinaDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** Texto «Día …» de cada tarjeta de Rutinas, en orden. */
const etiquetasDia = () =>
  [...document.querySelectorAll('div.border-2.cursor-pointer')].map(
    (t) => t.querySelector('span.uppercase')?.textContent?.replace(/\s+/g, ' ').trim(),
  )

describe('Posición en el ciclo', () => {
  it('Rutinas: Pierna y Descanso con dia = 3 salen como «Día 3 de 7» y «Día 4 de 7»', async () => {
    abrir('/rutinas')
    await screen.findByText('Pecho y espalda')
    expect(etiquetasDia()).toEqual([
      'Día 1 de 7', 'Día 2 de 7', 'Día 3 de 7', 'Día 4 de 7', 'Día 5 de 7', 'Día 6 de 7', 'Día 7 de 7',
    ])
  })

  it('detalle: el Descanso de la posición 4 sale como «Día 4 de 7»', async () => {
    abrir('/rutinas/25')
    expect(await screen.findByText('Día 4 de 7')).toBeTruthy()
  })

  it('sin posición (backend anterior o copia guardada antigua) se sigue viendo «Día {dia}»', async () => {
    rutinas = CICLO.map(({ posicion: _p, n: _n, ...r }) => r)
    abrir('/rutinas')
    await screen.findByText('Pecho y espalda')
    expect(etiquetasDia()).toEqual(['Día 1', 'Día 2', 'Día 3', 'Día 3', 'Día 4', 'Día 5', 'Día 6'])
  })

  it('«Agregar día» propone la posición siguiente a la última (N + 1), no la 1', async () => {
    abrir('/rutinas')
    fireEvent.click(await screen.findByRole('button', { name: /Agregar día/ }))
    await screen.findByText('Nuevo día')
    const campo = document.querySelector<HTMLInputElement>('input[type="number"]')!
    expect(campo.value).toBe('8')
    expect(campo.max).toBe('8')
  })
})
