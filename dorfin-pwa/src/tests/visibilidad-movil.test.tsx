/**
 * Visibilidad en el iPhone instalado (docs/arquitectura/visibilidad-movil.md).
 *
 * jsdom no evalúa env() ni dibuja: estas pruebas comprueban colores, estilos y clases. La
 * geometría real (dónde cae cada cosa con la isla y el indicador de inicio) la comprueban
 * las capturas «antes/después» hechas con Playwright fuera del repositorio.
 */
import { describe, it, expect } from 'vitest'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { COLORES } from '@/lib/colores'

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
