/**
 * Racha en Inicio (12-12-2026, tras publicar el PR #11).
 *
 * 1. Volver a la app vuelve a pedir lo vencido. Antes solo se volvía a pedir lo que había
 *    fallado: una racha de 0 que llegó del backend anterior se quedaba en pantalla al volver a la
 *    app (iOS la deja suspendida; no se vuelve a montar nada), aunque Render ya tuviera el
 *    backend nuevo. Lo que no ha vencido no se pide otra vez (Render en plan gratuito).
 * 2. El número de la racha aparece una sola vez. Antes también iba dentro del fuego (oscuro
 *    sobre el contorno verde del icono, parecía un «0»). Datos ficticios.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { focusManager, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { createQueryClient } from '@/lib/queryClient'

vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return {
    ...real,
    trainingLogsApi: {
      ...real.trainingLogsApi,
      getStreak: vi.fn(async () => ({
        racha: 3,
        dias_completados: ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((dia, i) => ({ dia, completado: i >= 3 && i <= 5 })),
      })),
    },
  }
})

import HomePage from '@/pages/HomePage'

const CINCO_MIN = 1000 * 60 * 5

/** Simula que la PWA pasa a segundo plano y vuelve. */
function volverALaApp() {
  focusManager.setFocused(false)
  focusManager.setFocused(true)
}

afterEach(() => {
  focusManager.setFocused(undefined)
  vi.useRealTimers()
})

describe('Volver a la app', () => {
  async function racha(respuestas: Array<() => Promise<number>>) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-12T21:39:00-05:00'))
    let n = 0
    const queryFn = vi.fn(() => respuestas[Math.min(n++, respuestas.length - 1)]())
    const qc = createQueryClient()
    qc.mount() // como QueryClientProvider: así escucha el foco
    const obs = new QueryObserver(qc, { queryKey: ['streak'], queryFn, staleTime: CINCO_MIN, retry: false })
    const quitar = obs.subscribe(() => {})
    const parar = () => { quitar(); qc.unmount() }
    await vi.waitFor(() => expect(obs.getCurrentResult().fetchStatus).toBe('idle'))
    const esperar = () => vi.waitFor(() => expect(obs.getCurrentResult().fetchStatus).toBe('idle'))
    return { queryFn, obs, parar, esperar }
  }

  it('pide otra vez la racha vencida (el 0 del backend anterior se reemplaza)', async () => {
    const { queryFn, obs, parar, esperar } = await racha([async () => 0, async () => 1])
    expect(obs.getCurrentResult().data).toBe(0)

    vi.setSystemTime(new Date('2026-12-12T21:45:00-05:00')) // 6 min después: vencida
    volverALaApp()
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2))
    await esperar()
    expect(obs.getCurrentResult().data).toBe(1)
    parar()
  })

  it('control: lo que aún no ha vencido no se vuelve a pedir', async () => {
    const { queryFn, parar } = await racha([async () => 1])
    vi.setSystemTime(new Date('2026-12-12T21:40:00-05:00')) // 1 min después
    volverALaApp()
    await new Promise((r) => setTimeout(r, 30))
    expect(queryFn).toHaveBeenCalledTimes(1)
    parar()
  })

  it('control: lo que falló se sigue pidiendo otra vez', async () => {
    const { queryFn, obs, parar, esperar } = await racha([async () => { throw new Error('Render dormido') }, async () => 1])
    expect(obs.getCurrentResult().status).toBe('error')
    volverALaApp()
    await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2))
    await esperar()
    expect(obs.getCurrentResult().data).toBe(1)
    parar()
  })
})

describe('Tarjeta de racha en Inicio', () => {
  beforeAll(() => {
    window.matchMedia = ((q: string) => ({
      matches: false, media: q, onchange: null,
      addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
  })

  it('el número de la racha aparece una sola vez (no dentro del fuego)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><HomePage /></MemoryRouter>
      </QueryClientProvider>,
    )
    const tarjeta = (await screen.findByText('Racha')).closest('.card') as HTMLElement
    await within(tarjeta).findByText('días')
    expect(within(tarjeta).getAllByText('3')).toHaveLength(1)
  })
})
