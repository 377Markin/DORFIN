/**
 * Aviso de confirmación con «Reducir movimiento» (docs/arquitectura/dialogos-confirmacion.md, 2).
 *
 * Archivo propio: framer-motion lee la preferencia una sola vez por proceso.
 * Con la preferencia activada y ProveedorMovimiento, la hoja aparece sin subir.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ProveedorMovimiento } from '@/components/shared/ProveedorMovimiento'
import { DialogoConfirmacion } from '@/components/shared/DialogoConfirmacion'
import { confirmar } from '@/lib/confirmacion'

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: q.includes('prefers-reduced-motion'), media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('Aviso de confirmación con «Reducir movimiento»', () => {
  it('la hoja no se desplaza al aparecer', async () => {
    render(
      <ProveedorMovimiento>
        <MemoryRouter><DialogoConfirmacion /></MemoryRouter>
      </ProveedorMovimiento>,
    )
    act(() => { void confirmar({ titulo: 'DESMARCAR DÍA', texto: '¿Desmarcar «Empuje»?', accion: 'Desmarcar día', tono: 'peligro' }) })
    await esperar(150)
    expect(screen.getByRole('alertdialog').style.transform).toMatch(/^(none|translateY\(0(px|%)?\))?$/)
  })
})
