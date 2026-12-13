/**
 * Papeleras de Rutinas y del detalle de rutina (docs/arquitectura/perfil.md, 1.1 y 6).
 *
 * Antes borraban con un toque y, con ellos, el historial. Ahora piden confirmación diciendo qué
 * se borra y que el historial de las series se conserva; si se cancela, no se llama a la API.
 * Servidor simulado; datos ficticios.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const RUTINAS = [
  { id: 1, usuario_id: 7, nombre: 'Torso A', dia: 1, completado_hoy: false },
  { id: 2, usuario_id: 7, nombre: 'Pierna', dia: 2, completado_hoy: false },
]
const EJERCICIOS = [
  { id: 10, rutina_id: 1, nombre: 'Press banca', musculo: 'Pectoral', series: 3, descanso: 90, rir_objetivo: [] },
  { id: 11, rutina_id: 1, nombre: 'Remo', musculo: 'Espalda', series: 3, descanso: 90, rir_objetivo: [] },
]

const { borrarEjercicio, borrarRutina } = vi.hoisted(() => ({
  borrarEjercicio: vi.fn(async (_rutina: number, _ejercicio: number) => undefined),
  borrarRutina: vi.fn(async (_id: number) => undefined),
}))

vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return {
    ...real,
    routinesApi: {
      ...real.routinesApi,
      list: vi.fn(async () => RUTINAS), getById: vi.fn(async () => RUTINAS[0]),
      completar: vi.fn(async () => RUTINAS[0]), delete: borrarRutina,
    },
    rutinaEjerciciosApi: { ...real.rutinaEjerciciosApi, list: vi.fn(async () => EJERCICIOS), delete: borrarEjercicio },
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

let confirmar: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  borrarEjercicio.mockClear()
  borrarRutina.mockClear()
})
afterEach(() => confirmar?.mockRestore())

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

const CONSERVA = /el historial de tus series se conserva/i

describe('Borrar pide confirmación y dice que el historial se conserva', () => {
  it('ejercicio: si se cancela, no se borra', async () => {
    confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false)
    abrir('/rutinas/1')
    await screen.findByText('Remo')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar ejercicio' })[1])

    expect(confirmar).toHaveBeenCalledTimes(1)
    const texto = String(confirmar.mock.calls[0][0])
    expect(texto).toContain('Remo')
    expect(texto).toMatch(CONSERVA)
    expect(borrarEjercicio).not.toHaveBeenCalled()
  })

  it('ejercicio: si se acepta, se borra ese ejercicio', async () => {
    confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
    abrir('/rutinas/1')
    await screen.findByText('Remo')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar ejercicio' })[1])
    await waitFor(() => expect(borrarEjercicio).toHaveBeenCalledWith(1, 11))
  })

  it('rutina: si se cancela, no se borra', async () => {
    confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false)
    abrir('/rutinas')
    await screen.findByText('Pierna')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar rutina' })[1])

    expect(confirmar).toHaveBeenCalledTimes(1)
    const texto = String(confirmar.mock.calls[0][0])
    expect(texto).toContain('Pierna')
    expect(texto).toMatch(/sus ejercicios/i)
    expect(texto).toMatch(CONSERVA)
    expect(borrarRutina).not.toHaveBeenCalled()
  })

  it('rutina: si se acepta, se borra esa rutina', async () => {
    confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
    abrir('/rutinas')
    await screen.findByText('Pierna')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar rutina' })[1])
    await waitFor(() => expect(borrarRutina).toHaveBeenCalledWith(2))
  })
})
