/**
 * Textos legibles: ningún texto se apaga con opacidad (docs/arquitectura/visibilidad-movil.md,
 * sección 10.2). La opacidad sobre un gris de texto lo saca de AA aunque el token pase:
 * «toca el cuerpo para ver medidas» (faint al 50 %) daba 2,16:1. Servidor simulado; datos
 * ficticios.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { COLORES } from '@/lib/colores'

const RUTINAS = [
  { id: 1, usuario_id: 7, nombre: 'Torso A', dia: 1, completado_hoy: false },
  { id: 3, usuario_id: 7, nombre: 'Descanso', dia: 3, completado_hoy: false },
]

vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return {
    ...real,
    routinesApi: { ...real.routinesApi, list: vi.fn(async () => RUTINAS) },
    cicloApi: { ...real.cicloApi, get: vi.fn(async () => null) },
  }
})

import RutinasPage from '@/pages/RutinasPage'

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

const SRC = resolve(__dirname, '..')
const leer = (ruta: string) => readFileSync(join(SRC, ruta), 'utf8')

// ── Contraste WCAG 2.x, mezclando la transparencia sobre el fondo ──
type RGB = [number, number, number]
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB
const mezclar = (a: RGB, b: RGB, alfa: number): RGB => a.map((v, i) => v * alfa + b[i] * (1 - alfa)) as RGB
const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contraste = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }

/**
 * Únicos usos de opacity-NN permitidos: estados no disponibles (WCAG 1.4.3 no exige contraste a
 * componentes inactivos) e imágenes decorativas. Cualquier otro apaga texto.
 */
const PERMITIDOS: { archivo: string; fragmento: RegExp; motivo: string }[] = [
  { archivo: 'pages/MesocicloPage.tsx', fragmento: /border-dorfin-border\/30 bg-dorfin-surface\/30 opacity-50/, motivo: 'semana bloqueada: botón desactivado' },
]
const esPermitido = (archivo: string, linea: string) =>
  /disabled:opacity-\d+/.test(linea)               // botón desactivado
  || /sinConexion \? 'opacity-\d+'/.test(linea)    // acción no disponible sin conexión
  || /<img\b/.test(linea)                          // imagen decorativa
  || PERMITIDOS.some((p) => p.archivo === archivo && p.fragmento.test(linea))

function archivosTsx(dir: string): string[] {
  return readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? archivosTsx(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : [])
}

describe('Ningún texto se apaga con opacidad', () => {
  it('opacity-NN solo en estados desactivados o no disponibles e imágenes', () => {
    const malos: string[] = []
    for (const archivo of [...archivosTsx('pages'), ...archivosTsx('components')]) {
      leer(archivo).split('\n').forEach((linea, i) => {
        const sinDisabled = linea.replace(/disabled:opacity-\d+/g, '')
        if (/\bopacity-\d+\b/.test(sinDisabled) && !esPermitido(archivo, linea)) malos.push(`${archivo}:${i + 1}: ${linea.trim()}`)
      })
    }
    expect(malos).toEqual([])
  })

  it('«toca el cuerpo para ver medidas» pasa AA (antes faint al 50 %: 2,16:1)', () => {
    const codigo = leer('pages/CuerpoDorfinPage.tsx')
    const clases = codigo.match(/className="([^"]*)"[^>]*>\s*toca el cuerpo para ver medidas/)![1]
    expect(clases).toMatch(/\btext-dorfin-faint\b/)
    expect(clases).not.toMatch(/opacity-/)
    expect(Number(clases.match(/text-\[(\d+)px\]/)![1])).toBeGreaterThanOrEqual(11)
    expect(contraste(rgb(COLORES.faint), rgb(COLORES.bg))).toBeGreaterThanOrEqual(4.5)
  })

  it('la etiqueta de cada zona del cuerpo pasa AA sobre su fondo teñido (antes al 70 %: 3,77:1 en morado)', () => {
    const codigo = leer('pages/CuerpoDorfinPage.tsx')
    const paleta = codigo.match(/const C = \{([^}]*)\}/)![1]
    const colores = [...paleta.matchAll(/'(#[0-9a-fA-F]{6})'/g)].map((m) => m[1])
    expect(colores.length).toBeGreaterThanOrEqual(7)
    // Fondo de la etiqueta: `${color}18` (alfa 0x18) sobre la página.
    for (const c of colores) {
      const fondo = mezclar(rgb(c), rgb(COLORES.bg), 0x18 / 255)
      expect(contraste(rgb(c), fondo), c).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('aproximación: las series hechas se marcan con check y tachado, no apagándolas', () => {
    const codigo = leer('pages/EjercicioPage.tsx')
    const inicio = codigo.indexOf('Plan completo')
    expect(inicio).toBeGreaterThan(0)
    const plan = codigo.slice(inicio, inicio + 2000)
    expect(plan).not.toMatch(/opacity-\d+/)
    expect(plan).toMatch(/line-through/)
    expect(plan).toMatch(/<Check\b/)
  })
})

describe('Tarjeta de descanso en Rutinas', () => {
  function abrir() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/rutinas']}>
          <Routes><Route path="/rutinas" element={<RutinasPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }
  /** Clases de opacidad del elemento y sus ancestros (jsdom no aplica Tailwind). */
  const opacidades = (e: HTMLElement | null) => {
    const r: string[] = []
    for (let n = e; n; n = n.parentElement) r.push(...(n.className?.toString().match(/\bopacity-\d+\b/g) ?? []))
    return r
  }

  it('«✓ Registrar descanso de hoy» es texto claro sobre fondo oscuro (antes ≈ 1,05:1)', async () => {
    abrir()
    const boton = await screen.findByRole('button', { name: /Registrar descanso de hoy/ })
    expect(boton).toHaveClass('text-dorfin-text', 'bg-dorfin-surface')
    expect(boton.className).not.toMatch(/text-dorfin-bg/)
    expect(opacidades(boton)).toEqual([])
    expect(contraste(rgb(COLORES.text), rgb(COLORES.surface))).toBeGreaterThanOrEqual(4.5)
  })

  it('la tarjeta no se apaga con opacidad: «Día 3» pasa AA (antes 3,91:1)', async () => {
    abrir()
    const dia = await screen.findByText('Día 3')
    expect(opacidades(dia)).toEqual([])
    expect(dia).toHaveClass('text-dorfin-muted')
  })
})
