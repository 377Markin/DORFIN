/**
 * Visibilidad en el iPhone instalado (docs/arquitectura/visibilidad-movil.md).
 *
 * jsdom no evalúa env() ni dibuja: estas pruebas comprueban colores, estilos y clases. La
 * geometría real (dónde cae cada cosa con la isla y el indicador de inicio) la comprueban
 * las capturas «antes/después» hechas con Playwright fuera del repositorio.
 */
import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { render, screen, act, cleanup, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { MemoryRouter } from 'react-router-dom'
import { pathToFileURL } from 'node:url'
import { COLORES } from '@/lib/colores'
import { BottomNav } from '@/components/shared/BottomNav'
import { FondoBarraEstado } from '@/components/shared/FondoBarraEstado'
import { Avisos, ESTILO_CONTENEDOR_AVISOS } from '@/components/shared/Avisos'
import { TemporizadorDescanso, VARIABLE_ALTO_TEMPORIZADOR } from '@/components/shared/TemporizadorDescanso'
import { BarraAvisos } from '@/components/shared/BarraAvisos'
import { useRedStore } from '@/lib/red'
import { db } from '@/lib/db'
import { refrescarCola, useColaStore } from '@/lib/sync'

// jsdom no trae matchMedia (react-hot-toast y framer-motion lo consultan para «Reducir movimiento»).
let reducirMovimiento = false
beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: q.includes('prefers-reduced-motion') ? reducirMovimiento : false,
    media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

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
      // --alto-zona-superior = zona segura + holgura (sección 10)
      expect(r, clase).toMatch(/var\(--alto-zona-superior\)/)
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

  it('la banda bajo la barra de estado es opaca, del color del fondo y cubre zona segura + holgura', () => {
    render(<FondoBarraEstado />)
    const banda = screen.getByTestId('fondo-barra-estado')
    expect(banda).toHaveClass('fixed', 'top-0', 'bg-dorfin-bg', 'h-[var(--alto-zona-superior)]')
    expect(banda.className).not.toMatch(/bg-dorfin-bg\/|backdrop/)
  })
})

// ── Franja que iOS 27 difumina bajo la barra de estado (sección 10) ──────────
// Evalúa una expresión CSS de index.css con una zona segura dada: env(), var(), calc(),
// min(), max(), rem y px. Suficiente para las reglas de este archivo.
function evaluarCss(expr: string, insetTop: number, vars: Record<string, string> = {}, insetBottom = 0): number {
  const raiz = (css.match(/:root\s*\{([^}]*)\}/) ?? ['', ''])[1]
  const definidas: Record<string, string> = { '--alto-barra-avisos': '0px', '--alto-temporizador': '0px', ...vars }
  for (const [, k, v] of raiz.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) if (!(k in vars)) definidas[k] = v.trim()
  let e = expr
  for (let i = 0; i < 10 && /var\(/.test(e); i++) {
    e = e.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, k, porDefecto) => `(${definidas[k] ?? porDefecto ?? 'NaN'})`)
  }
  e = e.replace(/env\(safe-area-inset-top\)/g, String(insetTop))
    .replace(/env\(safe-area-inset-bottom\)/g, String(insetBottom))
    .replace(/([\d.]+)rem/g, (_, n) => String(Number(n) * 16))
    .replace(/([\d.]+)px/g, '$1')
    .replace(/calc\(/g, '(').replace(/\bmin\(/g, 'Math.min(').replace(/\bmax\(/g, 'Math.max(')
  expect(e.replace(/Math\.(min|max)/g, ''), `expresión no soportada: ${expr}`).toMatch(/^[\d\s.+\-*/(),]+$/)
  return Function(`return (${e})`)() as number
}
/** Fin de la franja borrosa medido en las capturas del iPhone 15 Pro (iOS 27.2.1, zona segura 59 px). */
const FIN_FRANJA_BORROSA = 81

describe('6. Holgura bajo la zona segura: ningún texto en la franja que difumina iOS (sección 10)', () => {
  const padding = (clase: string) => regla(clase).match(/padding-top:\s*([^;]+);/)![1]

  it('con la zona segura del iPhone 15 Pro (59 px), las cabeceras empiezan por debajo de la franja', () => {
    for (const clase of ['pt-cabecera', 'pt-cabecera-compacta']) {
      expect(evaluarCss(padding(clase), 59), clase).toBeGreaterThanOrEqual(FIN_FRANJA_BORROSA + 4)
    }
  })

  it('la banda opaca cubre toda la franja, para que iOS solo difumine el color de fondo', () => {
    expect(evaluarCss('var(--alto-zona-superior)', 59)).toBeGreaterThanOrEqual(FIN_FRANJA_BORROSA)
  })

  it('sin zona segura (navegador, Android) no se añade nada: las cabeceras quedan como antes', () => {
    expect(evaluarCss('var(--alto-zona-superior)', 0)).toBe(0)
    expect(evaluarCss(padding('pt-cabecera'), 0)).toBe(56)
    expect(evaluarCss(padding('pt-cabecera-compacta'), 0)).toBe(48)
  })

  it('la barra de avisos empieza bajo la banda, no dentro de la franja', () => {
    useColaStore.setState({ pendientes: [] })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <BarraAvisos conSinConexion={false} />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('barra-avisos')).toHaveClass('top-[var(--alto-zona-superior)]')
    cleanup()
  })
})

describe('3. Avisos (sección 3.2)', () => {
  /** Opaco: rgb(...) o #rrggbb, nunca rgba con alfa < 1 ni transparent. */
  const esOpaco = (color: string) => /^(#[0-9a-f]{6}|rgb\(\d+, \d+, \d+\))$/i.test(color)

  async function mostrar(tipo: 'success' | 'error' | 'blank', texto: string) {
    render(<Avisos />)
    act(() => { if (tipo === 'blank') toast(texto); else toast[tipo](texto) })
    const mensaje = await screen.findByText(texto)
    return mensaje.parentElement as HTMLElement // la «barra» del aviso, con su estilo
  }

  it('los avisos salen abajo, encima de la barra inferior y del temporizador (sección 10.3)', async () => {
    // Arriba tapaban «‹ Volver» y el título, y caían en la franja que difumina iOS.
    expect(ESTILO_CONTENEDOR_AVISOS.bottom)
      .toBe('calc(5rem + env(safe-area-inset-bottom) + var(--alto-temporizador, 0px) + 8px)')
    expect(ESTILO_CONTENEDOR_AVISOS.top).toBeUndefined()
    render(<Avisos />)
    act(() => { toast('aviso abajo') })
    const mensaje = await screen.findByText('aviso abajo')
    const contenedor = document.querySelector('[data-rht-toaster]') as HTMLElement
    // react-hot-toast ancla cada aviso al borde inferior del contenedor en «bottom-center».
    const envoltorio = [...contenedor.children].find((e) => e.contains(mensaje)) as HTMLElement
    expect(envoltorio.style.bottom).toBe('0px')
    expect(envoltorio.style.top).toBe('')
    // Por encima de la banda de la barra de estado, la barra de avisos y la barra inferior.
    expect(Number(contenedor.style.zIndex)).toBeGreaterThan(56)
    cleanup()
    act(() => toast.remove())
  })

  it('con el iPhone 15 Pro, el aviso queda por encima de la barra inferior y del temporizador', () => {
    const NAV = 76 + 34          // alto medido de la barra inferior + indicador de inicio
    const TEMPORIZADOR = 82      // alto medido del temporizador de descanso
    const fondoTemporizador = 80 + 34 // bottom: calc(5rem + env(safe-area-inset-bottom))
    const sinTemporizador = evaluarCss(ESTILO_CONTENEDOR_AVISOS.bottom as string, 59, {}, 34)
    expect(sinTemporizador).toBeGreaterThan(NAV)
    const conTemporizador = evaluarCss(ESTILO_CONTENEDOR_AVISOS.bottom as string, 59, { '--alto-temporizador': `${TEMPORIZADOR}px` }, 34)
    expect(conTemporizador).toBeGreaterThanOrEqual(fondoTemporizador + TEMPORIZADOR + 8)
  })

  it('el temporizador de descanso publica su alto y lo devuelve a 0 al cerrarse', () => {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 82 })
    const raiz = document.documentElement
    const { unmount } = render(<TemporizadorDescanso seconds={90} onStop={() => {}} />)
    expect(screen.getByText('1:30')).toBeInTheDocument()
    expect(raiz.style.getPropertyValue(VARIABLE_ALTO_TEMPORIZADOR)).toBe('82px')
    unmount()
    expect(raiz.style.getPropertyValue(VARIABLE_ALTO_TEMPORIZADOR)).toBe('0px')
    delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight
  })

  for (const [tipo, borde] of [['success', 'rgb(57, 255, 20)'], ['error', 'rgb(255, 68, 68)'], ['blank', 'rgb(124, 92, 191)']] as const) {
    it(`aviso «${tipo}»: fondo opaco, texto claro, borde visible y sin blur`, async () => {
      const barra = await mostrar(tipo, `aviso ${tipo}`)
      expect(esOpaco(barra.style.background), barra.style.background).toBe(true)
      expect(barra.style.background).toBe('rgb(36, 30, 58)')
      expect(barra.style.color).toBe('rgb(240, 238, 248)')
      expect(barra.style.border).toBe(`1px solid ${borde}`)
      expect(barra.style.backdropFilter ?? '').toBe('')
      expect(contraste('#F0EEF8', COLORES.surface)).toBeGreaterThanOrEqual(4.5)
      cleanup()
      act(() => toast.remove())
    })
  }
})

describe('4. Barra de avisos: «Sin conexión» y series pendientes juntas (sección 3.3)', () => {
  afterEach(async () => {
    cleanup()
    useRedStore.setState({ sinRespuesta: false })
    await db.series_pendientes.clear()
    await refrescarCola()
    delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight
  })

  async function encolar(n: number) {
    for (let i = 0; i < n; i++) {
      const id = `serie-${i}`
      await db.series_pendientes.add({
        id_cliente: id, usuario_id: 7, nombre: 'Press banca', creada_en: Date.now() + i, intentos: 0, estado: 'pendiente',
        cuerpo: { ejercicio_id: 1, nombre_ejercicio: 'Press banca', series: i + 1, repeticiones: 8, rir: 2, anotaciones: '60', fecha: '2026-12-12', id_cliente: id } as never,
      })
    }
  }

  function abrir() {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <BarraAvisos conSinConexion />
      </QueryClientProvider>,
    )
    return screen.getByTestId('barra-avisos')
  }

  it('sin nada que avisar no se ve ni ocupa sitio', async () => {
    const barra = abrir()
    await act(() => refrescarCola())
    expect(barra).not.toBeVisible()
    expect(document.documentElement.style.getPropertyValue('--alto-barra-avisos')).toBe('0px')
  })

  it('franja y píldora van en la misma barra opaca, bajo la barra de estado y sin solaparse', async () => {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 38 })
    await encolar(3)
    useRedStore.setState({ sinRespuesta: true })
    const barra = abrir()

    const pildora = await screen.findByRole('button', { name: /3 series pendientes/ })
    const franja = screen.getByRole('status')
    expect(franja).toHaveTextContent(/Sin conexión/)
    expect(barra).toBeVisible()
    // Las dos dentro de la barra; ninguna fija por su cuenta (antes la píldora tapaba la franja).
    expect(barra).toContainElement(franja)
    expect(barra).toContainElement(pildora)
    expect(franja.closest('.fixed')).toBe(barra)
    expect(pildora.closest('.fixed')).toBe(barra)
    // Justo debajo de la barra de estado y su holgura, opaca y con borde visible frente a la página.
    expect(barra).toHaveClass('fixed', 'top-[var(--alto-zona-superior)]', 'bg-dorfin-surface', 'border-dorfin-purple')
    expect(barra.className).not.toMatch(/bg-[\w-]+\/\d+|backdrop/)
    // Empuja el contenido: publica su alto para .pt-cabecera.
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--alto-barra-avisos')).toBe('38px'))
  })

  it('el texto de la franja y de la píldora pasa AA sobre la barra', () => {
    expect(contraste(COLORES.text, COLORES.surface)).toBeGreaterThanOrEqual(4.5)
    expect(contraste('#FDE047', COLORES.card)).toBeGreaterThanOrEqual(4.5) // yellow-300 sobre la píldora
  })

  it('al dejar de haber avisos, el contenido vuelve a su sitio', async () => {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 38 })
    useRedStore.setState({ sinRespuesta: true })
    const barra = abrir()
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--alto-barra-avisos')).toBe('38px'))
    act(() => useRedStore.setState({ sinRespuesta: false }))
    expect(barra).not.toBeVisible()
    expect(document.documentElement.style.getPropertyValue('--alto-barra-avisos')).toBe('0px')
  })
})

describe('5. Hojas inferiores (sección 7)', () => {
  it('ninguna hoja inferior puede subir hasta la barra de estado (alto máximo ≤ 85vh)', () => {
    const archivos = [
      ...readdirSync(join(SRC, 'pages')).map((f) => join('pages', f)),
      ...readdirSync(join(SRC, 'components/medidas')).map((f) => join('components/medidas', f)),
    ].filter((f) => f.endsWith('.tsx'))
    let hojas = 0
    for (const f of archivos) {
      for (const [clases] of leer(f).matchAll(/className="fixed bottom-0 left-0 right-0[^"]*rounded-t-3xl[^"]*"/g)) {
        hojas++
        const max = clases.match(/max-h-\[(\d+)vh\]/)
        expect(max, `${f}: ${clases}`).not.toBeNull()
        expect(Number(max![1]), f).toBeLessThanOrEqual(85)
      }
    }
    expect(hojas).toBeGreaterThanOrEqual(10)
  })
})
