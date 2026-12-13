/**
 * Descartar una serie o un día rechazados de la cola (docs/arquitectura/dialogos-confirmacion.md,
 * sitios 4 y 5).
 *
 * El desplegable de la píldora de pendientes pregunta con el aviso propio (no window.confirm),
 * con los datos de lo que se descarta. Cancelar lo deja en la cola. Datos ficticios.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import { useAuthStore } from '@/lib/stores/authStore'
import { db, refrescarCola, useColaStore, type SeriePendiente, type CompletadoPendiente } from '@/lib/sync'
import { IndicadorPendientes } from '@/components/shared/SeriesPendientes'
import { DialogoConfirmacion } from '@/components/shared/DialogoConfirmacion'
import { Avisos } from '@/components/shared/Avisos'
import { avisoAbierto, pulsarEnAviso, sinGuarda } from './ayuda-confirmacion'

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

const SERIE: SeriePendiente = {
  id_cliente: 'serie-ficticia-1', usuario_id: 7, nombre: 'Press banca',
  cuerpo: {
    ejercicio_id: 1, series: 1, repeticiones: '8', rir: 2, descanso: '90', anotaciones: '80',
    fecha: '2026-12-12', id_cliente: 'serie-ficticia-1',
  },
  creada_en: Date.now(), intentos: 3, estado: 'rechazada', ultimo_error: 'Dato no válido',
}
const DIA: CompletadoPendiente = {
  id_cliente: 'dia-ficticio-1', usuario_id: 7, rutina_id: 1, nombre: 'Torso A', tipo: 'entreno',
  fecha: '2026-12-10', momento: '2026-12-10T18:00:00-05:00', creada_en: Date.now(), intentos: 3,
  estado: 'rechazada', ultimo_error: 'Rutina no encontrada',
}

beforeEach(async () => {
  sinGuarda()
  useAuthStore.setState({ user: { id: 7, nombre: 'Atleta', email: 'atleta@example.com' } as never, isAuthenticated: true })
  await db.series_pendientes.clear()
  await db.completados_pendientes.clear()
  await db.series_pendientes.add(SERIE)
  await db.completados_pendientes.add(DIA)
  await refrescarCola()
})
afterEach(async () => {
  vi.restoreAllMocks()
  await db.series_pendientes.clear()
  await db.completados_pendientes.clear()
  useColaStore.setState({ pendientes: [], completados: [] })
})

async function abrirLista() {
  render(
    <MemoryRouter>
      <IndicadorPendientes />
      <DialogoConfirmacion />
      <Avisos />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: /no se pudieron guardar/ }))
  return screen.getAllByRole('button', { name: 'Descartar' })
}

const cerrado = () => waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())

describe('Descartar lo rechazado de la cola', () => {
  it('serie: el aviso dice cuál es; Cancelar la deja en la cola', async () => {
    const [descartarSerie] = await abrirLista()
    fireEvent.click(descartarSerie)
    const aviso = await avisoAbierto()
    expect(aviso).toHaveTextContent('DESCARTAR SERIE')
    expect(aviso).toHaveTextContent('Press banca')
    expect(aviso).toHaveTextContent('80 kg × 8 · RIR 2 · 2026-12-12')
    expect(aviso).toHaveTextContent('No se podrá recuperar.')
    await pulsarEnAviso('Cancelar')
    await cerrado()
    expect(await db.series_pendientes.get(SERIE.id_cliente)).toBeDefined()
  })

  it('serie: «Descartar serie» la quita de la cola', async () => {
    const [descartarSerie] = await abrirLista()
    fireEvent.click(descartarSerie)
    await pulsarEnAviso('Descartar serie')
    await waitFor(async () => expect(await db.series_pendientes.get(SERIE.id_cliente)).toBeUndefined())
    expect(await db.completados_pendientes.get(DIA.id_cliente)).toBeDefined()
  })

  it('día: el aviso dice cuál es; Cancelar lo deja en la cola', async () => {
    const [, descartarDia] = await abrirLista()
    fireEvent.click(descartarDia)
    const aviso = await avisoAbierto()
    expect(aviso).toHaveTextContent('DESCARTAR DÍA')
    expect(aviso).toHaveTextContent('¿Descartar «Torso A» del 2026-12-10? No se podrá recuperar.')
    await pulsarEnAviso('Cancelar')
    await cerrado()
    expect(await db.completados_pendientes.get(DIA.id_cliente)).toBeDefined()
  })

  it('día: «Descartar día» lo quita de la cola', async () => {
    const [, descartarDia] = await abrirLista()
    fireEvent.click(descartarDia)
    await pulsarEnAviso('Descartar día')
    await waitFor(async () => expect(await db.completados_pendientes.get(DIA.id_cliente)).toBeUndefined())
    await act(async () => {})
    expect(await db.series_pendientes.get(SERIE.id_cliente)).toBeDefined()
  })
})

describe('Si descartar falla (IndexedDB), se avisa', () => {
  it('serie', async () => {
    vi.spyOn(db.series_pendientes, 'delete').mockRejectedValueOnce(new Error('IndexedDB no disponible'))
    const [descartarSerie] = await abrirLista()
    fireEvent.click(descartarSerie)
    await pulsarEnAviso('Descartar serie')
    expect(await screen.findByText('No se pudo descartar')).toBeInTheDocument()
  })

  it('día', async () => {
    vi.spyOn(db.completados_pendientes, 'delete').mockRejectedValueOnce(new Error('IndexedDB no disponible'))
    const [, descartarDia] = await abrirLista()
    fireEvent.click(descartarDia)
    await pulsarEnAviso('Descartar día')
    expect(await screen.findByText('No se pudo descartar')).toBeInTheDocument()
  })
})
