/**
 * Papeleras de Rutinas y del detalle de rutina (docs/arquitectura/perfil.md, 1.1 y 6).
 *
 * Antes borraban con un toque y, con ellos, el historial. Ahora piden confirmación diciendo qué
 * se borra y que el historial de las series se conserva; si se cancela, no se llama a la API.
 * La confirmación es el aviso propio de DORFIN, no window.confirm
 * (docs/arquitectura/dialogos-confirmacion.md): si la red se cae con el aviso abierto, no se
 * llama a la API.
 * Servidor simulado; datos ficticios.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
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
import { DialogoConfirmacion } from '@/components/shared/DialogoConfirmacion'
import { Avisos } from '@/components/shared/Avisos'
import { MENSAJE_SIN_CONEXION } from '@/lib/red'
import { avisoAbierto, pulsarEnAviso, sinGuarda } from './ayuda-confirmacion'

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

beforeEach(() => {
  borrarEjercicio.mockClear()
  borrarRutina.mockClear()
  sinGuarda()
})
afterEach(() => vi.restoreAllMocks())

function abrir(ruta: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/rutinas" element={<RutinasPage />} />
          <Route path="/rutinas/:id" element={<RutinaDetailPage />} />
        </Routes>
        <DialogoConfirmacion />
        <Avisos />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const CONSERVA = /el historial de tus series se conserva/i

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('Borrar pide confirmación y dice que el historial se conserva', () => {
  it('ejercicio: el aviso nombra el ejercicio y, si se cancela, no se borra', async () => {
    abrir('/rutinas/1')
    await screen.findByText('Remo')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar ejercicio' })[1])

    const aviso = await avisoAbierto()
    expect(aviso).toHaveTextContent('QUITAR EJERCICIO')
    expect(aviso).toHaveTextContent('Remo')
    expect(aviso).toHaveTextContent(CONSERVA)
    expect(within(aviso).getByRole('button', { name: 'Quitar ejercicio' })).toBeInTheDocument()
    await pulsarEnAviso('Cancelar')
    await esperar(20)
    expect(borrarEjercicio).not.toHaveBeenCalled()
  })

  it('ejercicio: si se acepta, se borra ese ejercicio', async () => {
    abrir('/rutinas/1')
    await screen.findByText('Remo')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar ejercicio' })[1])
    await pulsarEnAviso('Quitar ejercicio')
    await waitFor(() => expect(borrarEjercicio).toHaveBeenCalledWith(1, 11))
  })

  it('rutina: el aviso nombra la rutina y sus ejercicios y, si se cancela, no se borra', async () => {
    abrir('/rutinas')
    await screen.findByText('Pierna')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar rutina' })[1])

    const aviso = await avisoAbierto()
    expect(aviso).toHaveTextContent('BORRAR RUTINA')
    expect(aviso).toHaveTextContent('Pierna')
    expect(aviso).toHaveTextContent(/sus ejercicios/i)
    expect(aviso).toHaveTextContent(CONSERVA)
    await pulsarEnAviso('Cancelar')
    await esperar(20)
    expect(borrarRutina).not.toHaveBeenCalled()
  })

  it('rutina: si se acepta, se borra esa rutina', async () => {
    abrir('/rutinas')
    await screen.findByText('Pierna')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar rutina' })[1])
    await pulsarEnAviso('Borrar rutina')
    await waitFor(() => expect(borrarRutina).toHaveBeenCalledWith(2))
  })
})

describe('Si la red se cae con el aviso abierto, no se llama a la API', () => {
  it('rutina', async () => {
    abrir('/rutinas')
    await screen.findByText('Pierna')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar rutina' })[1])
    await avisoAbierto()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await pulsarEnAviso('Borrar rutina')
    expect(await screen.findByText(MENSAJE_SIN_CONEXION)).toBeInTheDocument()
    expect(borrarRutina).not.toHaveBeenCalled()
  })

  it('ejercicio', async () => {
    abrir('/rutinas/1')
    await screen.findByText('Remo')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar ejercicio' })[1])
    await avisoAbierto()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await pulsarEnAviso('Quitar ejercicio')
    expect(await screen.findByText(MENSAJE_SIN_CONEXION)).toBeInTheDocument()
    expect(borrarEjercicio).not.toHaveBeenCalled()
  })
})

describe('Si el borrado falla después de confirmar, se avisa', () => {
  it('rutina', async () => {
    borrarRutina.mockRejectedValueOnce(new Error('HTTP 500'))
    abrir('/rutinas')
    await screen.findByText('Pierna')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar rutina' })[1])
    await pulsarEnAviso('Borrar rutina')
    expect(await screen.findByText('No se pudo borrar la rutina')).toBeInTheDocument()
  })

  it('ejercicio', async () => {
    borrarEjercicio.mockRejectedValueOnce(new Error('HTTP 500'))
    abrir('/rutinas/1')
    await screen.findByText('Remo')
    fireEvent.click(screen.getAllByRole('button', { name: 'Borrar ejercicio' })[1])
    await pulsarEnAviso('Quitar ejercicio')
    expect(await screen.findByText('No se pudo quitar el ejercicio')).toBeInTheDocument()
  })
})
