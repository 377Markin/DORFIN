/**
 * Gráfica de volumen de Perfil (docs/arquitectura/perfil.md, 9.2 y 10).
 *
 * El % compara las dos últimas semanas completas: la actual va a medias y siempre parecería
 * una bajada. Antes comparaba la primera barra con la última (con una semana vacía al
 * principio salían porcentajes absurdos). Servidor simulado; datos ficticios.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { UserStats, WeeklyVolume } from '@/types'

const { estado } = vi.hoisted(() => ({ estado: { stats: undefined as unknown } }))

vi.mock('@/lib/hooks', async (original) => {
  const real = await original<typeof import('@/lib/hooks')>()
  return {
    ...real,
    useStats: () => ({ data: estado.stats, isLoading: false }),
    useMesocicloActivo: () => ({ data: null }),
    useLogout: () => ({ mutate: () => undefined, isPending: false }),
  }
})

import { cambioSemanal } from '@/lib/estadisticas'
import { useAuthStore } from '@/lib/stores/authStore'
import PerfilPage from '@/pages/PerfilPage'

const semana = (s: string, volumen: number, en_curso = false): WeeklyVolume => ({ semana: s, volumen, en_curso })
const SEMANAS = [
  semana('9 nov', 0), semana('16 nov', 250), semana('23 nov', 600), semana('30 nov', 900),
  semana('7 dic', 350, true),
]

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

describe('cambioSemanal', () => {
  it('compara la última semana completa con la anterior, no la que va en curso', () => {
    expect(cambioSemanal(SEMANAS)).toBe(50) // 600 → 900
  })
  it('si la anterior es 0, no hay %', () => {
    expect(cambioSemanal([semana('23 nov', 0), semana('30 nov', 900), semana('7 dic', 10, true)])).toBeNull()
  })
  it('con menos de dos semanas completas, no hay %', () => {
    expect(cambioSemanal([semana('30 nov', 900), semana('7 dic', 10, true)])).toBeNull()
    expect(cambioSemanal([])).toBeNull()
  })
  it('una bajada sale negativa y redondeada', () => {
    expect(cambioSemanal([semana('23 nov', 900), semana('30 nov', 600), semana('7 dic', 0, true)])).toBe(-33)
  })
})

describe('Perfil', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: { id: 7, nombre: 'Atleta', email: 'atleta@example.com' } as never, isAuthenticated: true })
  })

  function abrir(volumen_semanal: WeeklyVolume[]) {
    estado.stats = {
      entrenos_mes: 3, kg_totales_mes: 1250, prs_nuevos: 0, volumen_semanal, personal_records: [],
    } satisfies UserStats
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><PerfilPage /></MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it('muestra el % entre las dos últimas semanas completas y marca la semana en curso', () => {
    abrir(SEMANAS)
    expect(screen.getByText('+50%')).toBeInTheDocument()
    expect(screen.getByText('7 dic')).toBeInTheDocument()
    expect(screen.getByTestId('semana-en-curso')).toBeInTheDocument()
  })

  it('sin semana anterior con volumen no muestra ningún %', () => {
    abrir([semana('9 nov', 0), semana('16 nov', 0), semana('23 nov', 0), semana('30 nov', 900), semana('7 dic', 0, true)])
    expect(screen.queryByText(/^[+-]?\d+%$/)).toBeNull()
  })

  it('si todas las semanas están a 0, no se muestra la gráfica', () => {
    abrir(['9 nov', '16 nov', '23 nov', '30 nov'].map((s) => semana(s, 0)).concat(semana('7 dic', 0, true)))
    expect(screen.queryByText('Volumen mensual')).toBeNull()
  })
})
