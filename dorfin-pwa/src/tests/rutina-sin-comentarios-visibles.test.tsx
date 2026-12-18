/**
 * Ningún comentario de código se ve en el detalle de la rutina. En JSX, `// …` entre etiquetas es
 * texto: el PR #61 dejó así las 4 líneas «// Sin desplazamiento horizontal ni transition-all…»
 * (visibilidad-movil.md, 2.4) dentro del <div> de cada ejercicio, y se pintaban encima de cada
 * uno. Servidor simulado; datos ficticios.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const RUTINA = { id: 1, usuario_id: 7, nombre: 'Torso A', dia: 1, completado_hoy: false }
const EJERCICIOS = ['Press banca', 'Remo', 'Curl'].map((nombre, i) => ({
  id: 10 + i, rutina_id: 1, nombre, musculo: 'Pectoral', series: 3, descanso: 90, rir_objetivo: [],
}))

vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return {
    ...real,
    routinesApi: { ...real.routinesApi, list: vi.fn(async () => [RUTINA]), getById: vi.fn(async () => RUTINA) },
    rutinaEjerciciosApi: { ...real.rutinaEjerciciosApi, list: vi.fn(async () => EJERCICIOS) },
    // GET /ciclo sin vuelta (si saliera a la red, la app pasaría a «sin conexión»).
    cicloApi: { ...real.cicloApi, get: vi.fn(async () => null) },
  }
})

import RutinaDetailPage from '@/pages/RutinaDetailPage'

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

/** Todos los textos que se pintan (nodos de texto con algo más que espacios). */
function textosVisibles(): string[] {
  const textos: string[] = []
  const recorrido = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = recorrido.nextNode(); n; n = recorrido.nextNode()) {
    const t = n.textContent?.trim()
    if (t) textos.push(t)
  }
  return textos
}

describe('Detalle de la rutina sin comentarios de código visibles', () => {
  it('con ejercicios, ningún texto contiene «Sin desplazamiento horizontal» ni empieza por «//»', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/rutinas/1']}>
          <Routes>
            <Route path="/rutinas/:id" element={<RutinaDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    for (const e of EJERCICIOS) expect(await screen.findByText(e.nombre, { selector: 'h3' })).toBeInTheDocument()

    const textos = textosVisibles()
    expect(textos.filter((t) => t.includes('Sin desplazamiento horizontal'))).toEqual([])
    expect(textos.filter((t) => t.startsWith('//'))).toEqual([])
  })
})
