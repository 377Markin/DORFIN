/**
 * Aviso de confirmación propio (docs/arquitectura/dialogos-confirmacion.md, 2–4 y 6.2).
 *
 * Sustituye a window.confirm: hoja de borde a borde con el estilo de DORFIN, título corto,
 * botón con el nombre de la acción (rojo si destruye, verde si no), «Cancelar» como opción
 * segura con el foco, Escape o tocar fuera cancelan, y nada queda por encima.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'

import { confirmar, ajustesConfirmacion, type OpcionesConfirmacion } from '@/lib/confirmacion'
import { DialogoConfirmacion } from '@/components/shared/DialogoConfirmacion'
import { ROJO, VERDE } from '@/components/shared/Avisos'
import { COLORES } from '@/lib/colores'

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

const BORRAR: OpcionesConfirmacion = {
  titulo: 'BORRAR RUTINA',
  texto: '¿Borrar la rutina «Pierna»? Se borran la rutina y sus ejercicios.',
  accion: 'Borrar rutina',
  tono: 'peligro',
  conservaHistorial: true,
}
const REPETIR: OpcionesConfirmacion = {
  titulo: 'REPETIR HOY',
  texto: '¿Completar «Empuje» otra vez hoy?',
  accion: 'Repetir hoy',
  tono: 'normal',
}

beforeEach(() => { ajustesConfirmacion.guardaMs = 0 })
afterEach(() => { vi.restoreAllMocks() })

function Ir() {
  const navigate = useNavigate()
  return <button onClick={() => navigate('/otra')}>Ir a otra pantalla</button>
}

function montar() {
  return render(
    <MemoryRouter initialEntries={['/rutinas']}>
      <Ir />
      <DialogoConfirmacion />
    </MemoryRouter>,
  )
}

/** Abre el aviso y devuelve la promesa de la respuesta. */
function abrir(op: OpcionesConfirmacion = BORRAR): Promise<boolean> {
  let p!: Promise<boolean>
  act(() => { p = confirmar(op) })
  return p
}

const aviso = () => screen.getByRole('alertdialog')
const boton = (nombre: string | RegExp) => within(aviso()).getByRole('button', { name: nombre })
const velo = () => screen.getByTestId('velo-confirmacion')
const cerrado = () => waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())

// Contraste WCAG a partir de colores hexadecimales.
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contraste = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`

describe('Aviso de confirmación: estructura y accesibilidad', () => {
  it('alertdialog modal, con título y texto enlazados', () => {
    montar()
    void abrir()
    const a = aviso()
    expect(a).toHaveAttribute('aria-modal', 'true')
    const titulo = document.getElementById(a.getAttribute('aria-labelledby')!)
    expect(titulo).toHaveTextContent('BORRAR RUTINA')
    expect(titulo?.className).toMatch(/font-display/)
    const descrito = a.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent).join(' ')
    expect(descrito).toContain('¿Borrar la rutina «Pierna»?')
    expect(descrito).toMatch(/El historial de tus series se conserva/)
  })

  it('el botón dice la acción; no hay «OK» ni «Aceptar»', () => {
    montar()
    void abrir()
    expect(boton('Borrar rutina')).toBeInTheDocument()
    expect(within(aviso()).queryByRole('button', { name: /^(OK|Aceptar)$/i })).not.toBeInTheDocument()
  })

  it('peligro: relleno rojo con texto oscuro; normal: verde. Ambos ≥ 4,5:1', async () => {
    montar()
    const p = abrir(BORRAR)
    expect(boton('Borrar rutina').style.backgroundColor).toBe(rgb(ROJO))
    expect(boton('Borrar rutina').style.color).toBe(rgb(COLORES.bg))
    expect(contraste(ROJO, COLORES.bg)).toBeGreaterThanOrEqual(4.5)
    fireEvent.click(boton('Cancelar'))
    await p
    await cerrado()

    void abrir(REPETIR)
    expect(boton('Repetir hoy').style.backgroundColor).toBe(rgb(VERDE))
    expect(boton('Repetir hoy').style.color).toBe(rgb(COLORES.bg))
    expect(contraste(VERDE, COLORES.bg)).toBeGreaterThanOrEqual(4.5)
  })

  it('conservaHistorial: nota verde con un check decorativo', () => {
    montar()
    void abrir()
    const nota = screen.getByText(/El historial de tus series se conserva/)
    const contenedor = nota.closest('[data-nota-historial]') as HTMLElement
    expect(contenedor.className).toMatch(/text-dorfin-green/)
    expect(contenedor.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('sin conservaHistorial no hay nota', () => {
    montar()
    void abrir(REPETIR)
    expect(screen.queryByText(/El historial de tus series se conserva/)).not.toBeInTheDocument()
  })

  it('botones de al menos 44 px (h-12)', () => {
    montar()
    void abrir()
    for (const b of within(aviso()).getAllByRole('button')) expect(b.className).toMatch(/\bh-12\b/)
  })
})

describe('Aviso de confirmación: respuestas', () => {
  it('la acción devuelve true y cierra', async () => {
    montar()
    const p = abrir()
    fireEvent.click(boton('Borrar rutina'))
    expect(await p).toBe(true)
    await cerrado()
  })

  it.each([
    ['Cancelar', () => fireEvent.click(boton('Cancelar'))],
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['tocar fuera', () => fireEvent.click(velo())],
  ])('%s devuelve false y cierra', async (_n, hacer) => {
    montar()
    const p = abrir()
    hacer()
    expect(await p).toBe(false)
    await cerrado()
  })

  it('doble toque: en los primeros 300 ms se ignoran los toques', async () => {
    ajustesConfirmacion.guardaMs = 300
    let ahora = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => ahora)
    montar()
    let respuesta: boolean | undefined
    void abrir().then((r) => { respuesta = r })
    ahora += 100
    fireEvent.click(velo())
    fireEvent.click(boton('Borrar rutina'))
    await act(async () => {})
    expect(respuesta).toBeUndefined()
    expect(aviso()).toBeInTheDocument()
    ahora += 250
    fireEvent.click(boton('Borrar rutina'))
    await waitFor(() => expect(respuesta).toBe(true))
  })

  it('dos a la vez: gana el primero; el segundo devuelve false sin cambiar lo que se ve', async () => {
    montar()
    const primero = abrir(BORRAR)
    const segundo = abrir(REPETIR)
    expect(await segundo).toBe(false)
    expect(aviso()).toHaveTextContent('BORRAR RUTINA')
    expect(aviso()).not.toHaveTextContent('REPETIR HOY')
    fireEvent.click(boton('Borrar rutina'))
    expect(await primero).toBe(true)
  })

  it('cambiar de pantalla con el aviso abierto lo cancela', async () => {
    montar()
    const p = abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Ir a otra pantalla' }))
    expect(await p).toBe(false)
    await cerrado()
  })

  it('sin el aviso montado, confirmar() devuelve false', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await confirmar(BORRAR)).toBe(false)
    expect(error).toHaveBeenCalled()
  })
})

describe('Aviso de confirmación: foco', () => {
  it('Cancelar tiene el foco al abrir', async () => {
    montar()
    void abrir()
    await waitFor(() => expect(boton('Cancelar')).toHaveFocus())
  })

  it('Tab y Mayús+Tab no salen del aviso', async () => {
    montar()
    void abrir()
    await waitFor(() => expect(boton('Cancelar')).toHaveFocus())
    fireEvent.keyDown(boton('Cancelar'), { key: 'Tab' })
    expect(boton('Borrar rutina')).toHaveFocus()
    fireEvent.keyDown(boton('Borrar rutina'), { key: 'Tab', shiftKey: true })
    expect(boton('Cancelar')).toHaveFocus()
    fireEvent.keyDown(boton('Cancelar'), { key: 'Tab', shiftKey: true })
    expect(boton('Borrar rutina')).toHaveFocus()
  })

  it('al cerrar, el foco vuelve al botón que lo abrió', async () => {
    montar()
    const origen = screen.getByRole('button', { name: 'Ir a otra pantalla' })
    origen.focus()
    void abrir()
    await waitFor(() => expect(boton('Cancelar')).toHaveFocus())
    fireEvent.click(boton('Cancelar'))
    await cerrado()
    expect(origen).toHaveFocus()
  })
})

describe('Aviso de confirmación: zonas seguras, capas y fondo', () => {
  const css = readFileSync(resolve(__dirname, '../index.css'), 'utf8')

  it('hoja de borde a borde que respeta las zonas seguras', () => {
    montar()
    void abrir()
    const c = aviso().className
    expect(c).toMatch(/\binset-x-0\b/)
    expect(c).toMatch(/\bbottom-0\b/)
    expect(c).toMatch(/\brounded-t-3xl\b/)
    expect(c).toMatch(/\bbg-dorfin-card\b/)
    expect(c).toMatch(/\bborder-dorfin-border\b/)
    expect(c).toMatch(/\bpb-hoja\b/)
    expect(c).toMatch(/\bmax-h-hoja\b/)
    expect(css).toMatch(/\.pb-hoja\s*\{[^}]*padding-bottom:\s*calc\([^;]*env\(safe-area-inset-bottom\)/)
    expect(css).toMatch(/\.max-h-hoja\s*\{[^}]*max-height:\s*calc\([^;]*var\(--alto-zona-superior\)/)
    expect(velo().className).toMatch(/backdrop-blur/)
  })

  it('velo y hoja por encima de todo lo demás, avisos (toasts) incluidos', () => {
    // Todas las capas con z-index de páginas y componentes, y el Toaster (9999 por defecto).
    const archivos: string[] = []
    const recorrer = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const ruta = join(dir, f)
        if (statSync(ruta).isDirectory()) recorrer(ruta)
        else if (/\.tsx?$/.test(f) && !f.startsWith('DialogoConfirmacion')) archivos.push(ruta)
      }
    }
    recorrer(resolve(__dirname, '../components'))
    recorrer(resolve(__dirname, '../pages'))
    const capas = [9999]
    for (const a of archivos) {
      const texto = readFileSync(a, 'utf8')
      for (const m of texto.matchAll(/\bz-(?:\[(\d+)\]|(\d+))/g)) capas.push(Number(m[1] ?? m[2]))
      for (const m of texto.matchAll(/zIndex:\s*(\d+)/g)) capas.push(Number(m[1]))
    }
    const maximo = Math.max(...capas)

    montar()
    void abrir()
    const z = (el: HTMLElement) => Number(/\bz-\[(\d+)\]/.exec(el.className)?.[1] ?? NaN)
    expect(z(velo())).toBeGreaterThan(maximo)
    expect(z(aviso())).toBeGreaterThan(z(velo()))
  })

  it('bloquea el desplazamiento del fondo mientras está abierto', async () => {
    montar()
    const p = abrir()
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(velo().className).toMatch(/overscroll-contain/)
    fireEvent.click(boton('Cancelar'))
    await p
    await cerrado()
    expect(document.documentElement.style.overflow).toBe('')
  })
})
