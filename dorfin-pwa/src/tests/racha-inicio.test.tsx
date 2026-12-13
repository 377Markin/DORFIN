/**
 * Racha en Inicio (12-12-2026, tras publicar el PR #11).
 *
 * 1. Volver a la app vuelve a pedir lo vencido. Antes solo se volvía a pedir lo que había
 *    fallado: una racha de 0 que llegó del backend anterior se quedaba en pantalla al volver a la
 *    app (iOS la deja suspendida; no se vuelve a montar nada), aunque Render ya tuviera el
 *    backend nuevo. Lo que no ha vencido no se pide otra vez (Render en plan gratuito).
 * Datos ficticios.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { focusManager, QueryObserver } from '@tanstack/react-query'
import { createQueryClient } from '@/lib/queryClient'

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
