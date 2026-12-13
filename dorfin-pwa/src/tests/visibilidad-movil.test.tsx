/**
 * Visibilidad en el iPhone instalado (docs/arquitectura/visibilidad-movil.md).
 *
 * jsdom no evalúa env() ni dibuja: estas pruebas comprueban colores, estilos y clases. La
 * geometría real (dónde cae cada cosa con la isla y el indicador de inicio) la comprueban
 * las capturas «antes/después» hechas con Playwright fuera del repositorio.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { pathToFileURL } from 'node:url'
import { COLORES } from '@/lib/colores'
import { BottomNav } from '@/components/shared/BottomNav'
import { FondoBarraEstado } from '@/components/shared/FondoBarraEstado'

const SRC = resolve(__dirname, '..')
const leer = (ruta: string) => readFileSync(join(SRC, ruta), 'utf8')
const css = leer('index.css')
/** Regla de una clase de index.css (sin anidar). */
function regla(clase: string): string {
  const m = css.match(new RegExp(`\\.${clase}\\s*\\{([^}]*)\\}`))
  return m ? m[1] : ''
}

// ── Contraste WCAG 2.x ────────────────────────────────────────
function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

async function paleta(): Promise<Record<string, string>> {
  const url = pathToFileURL(resolve(__dirname, '../../tailwind.config.js')).href
  const config = (await import(/* @vite-ignore */ url)).default
  return config.theme.extend.colors.dorfin
}

describe('1. Contraste de los grises (sección 3.5)', () => {
  it('los grises de texto pasan AA (4,5:1) sobre el fondo y las tarjetas', async () => {
    const c = await paleta()
    for (const texto of ['text', 'muted', 'faint']) {
      for (const fondo of ['bg', 'card']) {
        expect(contraste(c[texto], c[fondo]), `${texto} sobre ${fondo}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    // Sobre surface (listas dentro de tarjetas, avisos) el texto secundario es muted.
    expect(contraste(c.muted, c.surface)).toBeGreaterThanOrEqual(4.5)
  })

  it('los límites de componentes (morado) se distinguen del fondo (≥ 3:1)', async () => {
    const c = await paleta()
    expect(contraste(c.purple, c.bg)).toBeGreaterThanOrEqual(3)
  })

  it('lo que no es texto conserva los valores apagados anteriores, en un token aparte', async () => {
    const c = await paleta()
    expect(c.apagado).toBe('#4A4468')
    expect(c.tenue).toBe('#8B84A8')
  })

  it('los colores usados en estilos en línea y SVG coinciden con Tailwind', async () => {
    const c = await paleta()
    for (const k of Object.keys(COLORES) as (keyof typeof COLORES)[]) {
      expect(COLORES[k].toUpperCase(), k).toBe(c[k].toUpperCase())
    }
  })
})

describe('2. Zonas seguras (sección 3.1 y 3.4)', () => {
  it('safe-area-pb existe y da a la barra inferior el margen del indicador de inicio', () => {
    expect(regla('safe-area-pb')).toMatch(/padding-bottom:\s*env\(safe-area-inset-bottom\)/)
    render(<MemoryRouter><BottomNav /></MemoryRouter>)
    expect(screen.getByRole('navigation')).toHaveClass('safe-area-pb')
  })

  it('las cabeceras empiezan por debajo de la barra de estado y de la barra de avisos', () => {
    for (const clase of ['pt-cabecera', 'pt-cabecera-compacta']) {
      const r = regla(clase)
      expect(r, clase).toMatch(/env\(safe-area-inset-top\)/)
      expect(r, clase).toMatch(/var\(--alto-barra-avisos/)
    }
    for (const clase of ['pb-nav', 'pb-nav-alto']) {
      expect(regla(clase), clase).toMatch(/env\(safe-area-inset-bottom\)/)
    }
  })

  it('ninguna página usa los rellenos fijos de antes (pt-12/pt-14 arriba, pb-24/pb-28 abajo, bottom-20)', () => {
    const paginas = readdirSync(join(SRC, 'pages')).filter((f) => f.endsWith('.tsx'))
    for (const f of paginas) {
      const codigo = leer(join('pages', f))
      expect(codigo, f).not.toMatch(/\b(pt-1[24]|pb-2[48]|bottom-20)\b/)
    }
  })

  it('la banda bajo la barra de estado es opaca, del color del fondo y mide la zona segura', () => {
    render(<FondoBarraEstado />)
    const banda = screen.getByTestId('fondo-barra-estado')
    expect(banda).toHaveClass('fixed', 'top-0', 'bg-dorfin-bg', 'h-[env(safe-area-inset-top)]')
    expect(banda.className).not.toMatch(/bg-dorfin-bg\/|backdrop/)
  })
})
