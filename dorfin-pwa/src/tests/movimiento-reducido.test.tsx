/**
 * «Reducir movimiento» del iPhone (docs/arquitectura/visibilidad-movil.md, 3.6).
 *
 * Archivo propio: framer-motion lee la preferencia una sola vez por proceso y la guarda.
 * Con la preferencia activada y ProveedorMovimiento, un desplazamiento termina al instante;
 * sin el proveedor (como antes en App.tsx) sigue animándose.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, screen } from '@testing-library/react'
import { motion } from 'framer-motion'
import { ProveedorMovimiento } from '@/components/shared/ProveedorMovimiento'

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: q.includes('prefers-reduced-motion'), media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

function Caja() {
  return <motion.div data-testid="caja" initial={{ y: 40 }} animate={{ y: 0 }} transition={{ duration: 5 }} />
}

describe('Reducir movimiento', () => {
  it('con la preferencia activada, los desplazamientos no se animan', async () => {
    render(<ProveedorMovimiento><Caja /></ProveedorMovimiento>)
    await esperar(150)
    expect(screen.getByTestId('caja').style.transform).toMatch(/^(none|translateY\(0px\))?$/)
  })

  it('sin el proveedor seguirían animándose (comprueba que la prueba distingue)', async () => {
    render(<Caja />)
    await esperar(150)
    expect(screen.getAllByTestId('caja').at(-1)!.style.transform).toMatch(/translateY\((?!0px)/)
  })

  it('App.tsx envuelve la app con ProveedorMovimiento', async () => {
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8')
    expect(app).toMatch(/<ProveedorMovimiento>[\s\S]*<BrowserRouter>[\s\S]*<\/ProveedorMovimiento>/)
  })
})
