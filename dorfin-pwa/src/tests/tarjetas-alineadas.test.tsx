/**
 * Tarjetas del detalle de rutina y de Rutinas (docs/arquitectura/visibilidad-movil.md, 2.4).
 *
 * Con `initial={{ x: -20 }}`, retraso por tarjeta y `transition-all`, las tarjetas entraban
 * en escalera: medidas a mitad de animación con desplazamientos de −1,7 a −17,2 px y bordes
 * derechos a alturas distintas (parecían de anchos distintos). Ahora ninguna empieza
 * desplazada en horizontal ni lleva transition-all. Servidor simulado; datos ficticios.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const RUTINAS = [
  { id: 1, usuario_id: 7, nombre: 'Torso A', dia: 1, completado_hoy: false },
  { id: 2, usuario_id: 7, nombre: 'Pierna', dia: 2, completado_hoy: false },
]
const EJERCICIOS = ['Press banca', 'Press inclinado con mancuernas en banco a 30 grados', 'Remo', 'Curl'].map((nombre, i) => ({
  id: 10 + i, rutina_id: 1, nombre, musculo: 'Pectoral', series: 3, descanso: 90, rir_objetivo: [],
}))

vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return {
    ...real,
    routinesApi: { ...real.routinesApi, list: vi.fn(async () => RUTINAS), getById: vi.fn(async () => RUTINAS[0]), completar: vi.fn(async () => RUTINAS[0]) },
    rutinaEjerciciosApi: { ...real.rutinaEjerciciosApi, list: vi.fn(async () => EJERCICIOS) },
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

// Selectores que existen antes y después del cambio (las clases de la tarjeta).
const tarjetasEjercicio = () => [...document.querySelectorAll<HTMLElement>('div.card.border-2.p-4')]
const tarjetasRutina = () => [...document.querySelectorAll<HTMLElement>('div.border-2.cursor-pointer')]

/** Lo que fija la entrada: el estilo inicial que framer-motion escribe al montar. */
function comprobarTarjetas(tarjetas: HTMLElement[], n: number) {
  expect(tarjetas).toHaveLength(n)
  for (const t of tarjetas) {
    expect(t.className, 'transition-all anima también el transform de framer-motion').not.toMatch(/\btransition-all\b/)
    expect(t.style.transform, 'sin desplazamiento horizontal al entrar').not.toMatch(/translateX/)
  }
}

describe('Tarjetas alineadas al entrar', () => {
  it('detalle de rutina: ninguna tarjeta de ejercicio entra desplazada en horizontal ni con transition-all', async () => {
    abrir('/rutinas/1')
    await screen.findByText('Curl')
    comprobarTarjetas(tarjetasEjercicio(), EJERCICIOS.length)
  })

  it('detalle de rutina: el borde de las tarjetas se distingue del fondo (purple/60)', async () => {
    abrir('/rutinas/1')
    await screen.findByText('Curl')
    const ts = tarjetasEjercicio()
    expect(ts).toHaveLength(EJERCICIOS.length)
    for (const t of ts) expect(t).toHaveClass('border-dorfin-purple/60')
  })

  it('Rutinas: las tarjetas de los días tampoco', async () => {
    abrir('/rutinas')
    await screen.findByText('Pierna')
    comprobarTarjetas(tarjetasRutina(), RUTINAS.length)
  })
})
