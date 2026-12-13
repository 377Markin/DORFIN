/**
 * Cerrar sesión con series en la cola (docs/arquitectura/dialogos-confirmacion.md, sitio 3).
 *
 * Con series sin sincronizar, Perfil pregunta antes de cerrar sesión con el aviso propio (no
 * window.confirm); la acción no es destructiva (la cola se conserva), así que el botón es verde.
 * Sin cola, cierra sin preguntar. Datos ficticios.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const { cerrar } = vi.hoisted(() => ({ cerrar: vi.fn() }))

vi.mock('@/lib/hooks', async (original) => {
  const real = await original<typeof import('@/lib/hooks')>()
  return {
    ...real,
    useStats: () => ({ data: undefined, isLoading: false }),
    useMesocicloActivo: () => ({ data: null }),
    useLogout: () => ({ mutate: cerrar, isPending: false }),
  }
})

import { useAuthStore } from '@/lib/stores/authStore'
import { useColaStore, type SeriePendiente } from '@/lib/sync'
import PerfilPage from '@/pages/PerfilPage'
import { DialogoConfirmacion } from '@/components/shared/DialogoConfirmacion'
import { VERDE } from '@/components/shared/Avisos'
import { avisoAbierto, pulsarEnAviso, sinGuarda } from './ayuda-confirmacion'

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

const serie = (id: string): SeriePendiente => ({
  id_cliente: id, usuario_id: 7, nombre: 'Press banca',
  cuerpo: { ejercicio_id: 1, series: 1, repeticiones: '8', rir: 2, descanso: '90', anotaciones: '80', fecha: '2026-12-12', id_cliente: id },
  creada_en: Date.now(), intentos: 0, estado: 'pendiente',
})

beforeEach(() => {
  cerrar.mockClear()
  sinGuarda()
  useAuthStore.setState({ user: { id: 7, nombre: 'Atleta', email: 'atleta@example.com' } as never, isAuthenticated: true })
})
afterEach(() => {
  useColaStore.setState({ pendientes: [], completados: [] })
  vi.restoreAllMocks()
})

function abrir(enCola: number) {
  useColaStore.setState({ pendientes: Array.from({ length: enCola }, (_, i) => serie(`id-ficticio-${i}`)), completados: [] })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PerfilPage />
        <DialogoConfirmacion />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const botonPerfil = () => screen.getByRole('button', { name: 'Cerrar sesión' })

describe('Cerrar sesión con series en la cola', () => {
  it('pregunta con el número de series; Cancelar no cierra la sesión', async () => {
    abrir(2)
    fireEvent.click(botonPerfil())
    const aviso = await avisoAbierto()
    expect(aviso).toHaveTextContent('CERRAR SESIÓN')
    expect(aviso).toHaveTextContent('Tienes 2 series sin sincronizar. Se enviarán cuando vuelvas a entrar.')
    expect(within(aviso).getByRole('button', { name: 'Cerrar sesión' }).style.backgroundColor).not.toBe('')
    await pulsarEnAviso('Cancelar')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(cerrar).not.toHaveBeenCalled()
  })

  it('«Cerrar sesión» (verde) cierra la sesión', async () => {
    abrir(1)
    fireEvent.click(botonPerfil())
    const aviso = await avisoAbierto()
    expect(aviso).toHaveTextContent('Tienes 1 serie sin sincronizar.')
    const accion = within(aviso).getByRole('button', { name: 'Cerrar sesión' })
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(VERDE.slice(i, i + 2), 16))
    expect(accion.style.backgroundColor).toBe(`rgb(${r}, ${g}, ${b})`)
    fireEvent.click(accion)
    await waitFor(() => expect(cerrar).toHaveBeenCalledTimes(1))
  })

  it('sin series en la cola, cierra sin preguntar', async () => {
    abrir(0)
    fireEvent.click(botonPerfil())
    await waitFor(() => expect(cerrar).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})
