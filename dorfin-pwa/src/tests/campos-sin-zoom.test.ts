/**
 * Campos sin zoom de iOS (docs/arquitectura/zoom-campos-ios.md). iOS amplía la página al enfocar
 * un input, select o textarea con letra menor de 16 px; el arreglo es declarar 16 px o más en cada
 * campo, no bloquear el zoom en el viewport. Prueba estática: lee el código fuente, porque jsdom no
 * aplica el CSS de Tailwind. No sustituye la comprobación en el iPhone.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, join, relative } from 'node:path'

const SRC = resolve(__dirname, '..')
const RAIZ_PWA = resolve(SRC, '..')

/** Tamaños de Tailwind 3 (theme por defecto; tailwind.config.js no los cambia) en px. */
const TAMANOS: Record<string, number> = {
  xs: 12, sm: 14, base: 16, lg: 18, xl: 20, '2xl': 24, '3xl': 30, '4xl': 36,
  '5xl': 48, '6xl': 60, '7xl': 72, '8xl': 96, '9xl': 128,
}
/** Campos que no son de texto: no se enfocan para escribir y no provocan zoom. */
const TIPOS_SIN_TEXTO = new Set(['hidden', 'radio', 'checkbox', 'file'])

/** Cada etiqueta <input, <select o <textarea del código, completa (puede ocupar varias líneas). */
function etiquetasDeCampo(codigo: string): { etiqueta: string; linea: number }[] {
  const res: { etiqueta: string; linea: number }[] = []
  const inicio = /<(input|select|textarea)\b/g
  let m: RegExpExecArray | null
  while ((m = inicio.exec(codigo))) {
    // Hasta el primer «>» fuera de llaves y de comillas de atributo: `=>` dentro de {…} no cuenta.
    let llaves = 0
    let comilla: string | null = null
    let i = m.index + m[0].length
    for (; i < codigo.length; i++) {
      const c = codigo[i]
      if (comilla) { if (c === comilla) comilla = null; continue }
      if (llaves === 0 && (c === '"' || c === "'")) { comilla = c; continue }
      if (c === '{') llaves++
      else if (c === '}') llaves--
      else if (c === '>' && llaves === 0) break
    }
    res.push({ etiqueta: codigo.slice(m.index, i + 1), linea: codigo.slice(0, m.index).split('\n').length })
  }
  return res
}

/** Tamaños de letra declarados en la etiqueta (clases y style en línea), en px. */
function tamanosDeclarados(etiqueta: string): number[] {
  const px: number[] = []
  if (/\binput-field\b/.test(etiqueta)) px.push(16) // .input-field aplica text-base (ver prueba abajo)
  for (const m of etiqueta.matchAll(/(?<![\w-])text-(xs|sm|base|lg|[2-9]?xl)(?![\w-])/g)) px.push(TAMANOS[m[1]])
  for (const m of etiqueta.matchAll(/(?<![\w-])text-\[(\d*\.?\d+)(px|rem|em)\]/g)) {
    px.push(m[2] === 'px' ? Number(m[1]) : Number(m[1]) * 16)
  }
  for (const m of etiqueta.matchAll(/fontSize\s*:\s*['"]?(\d*\.?\d+)(px|rem|em)?/g)) {
    px.push(!m[2] || m[2] === 'px' ? Number(m[1]) : Number(m[1]) * 16)
  }
  return px
}

/** null si el campo está bien; si no, el motivo. */
function problemaDeCampo(etiqueta: string): string | null {
  const tipo = etiqueta.match(/\btype\s*=\s*["']([\w-]+)["']/)?.[1]
  if (tipo && TIPOS_SIN_TEXTO.has(tipo)) return null
  const px = tamanosDeclarados(etiqueta)
  if (px.length === 0) return 'no declara tamaño de letra'
  const menor = Math.min(...px)
  return menor < 16 ? `letra de ${menor} px (< 16)` : null
}

function archivosTsx(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = join(dir, e.name)
    if (e.isDirectory()) return e.name === 'tests' ? [] : archivosTsx(ruta)
    return /\.tsx$/.test(e.name) ? [ruta] : []
  })
}

describe('Campos sin zoom de iOS: letra de 16 px o más', () => {
  it('ningún input, select o textarea de texto de la app baja de 16 px ni deja el tamaño sin declarar', () => {
    const malos: string[] = []
    let campos = 0
    for (const archivo of archivosTsx(SRC)) {
      for (const { etiqueta, linea } of etiquetasDeCampo(readFileSync(archivo, 'utf8'))) {
        campos++
        const problema = problemaDeCampo(etiqueta)
        if (problema) malos.push(`${relative(SRC, archivo)}:${linea}: ${problema}`)
      }
    }
    expect(campos).toBeGreaterThanOrEqual(25) // la búsqueda encuentra los campos de verdad
    expect(malos).toEqual([])
  })

  it('.input-field aplica text-base (16 px)', () => {
    const css = readFileSync(join(SRC, 'index.css'), 'utf8')
    const regla = css.match(/\.input-field\s*\{([^}]*)\}/)
    expect(regla).not.toBeNull()
    expect(regla![1]).toMatch(/\btext-base\b/)
    expect(regla![1]).not.toMatch(/\btext-(xs|sm)\b/)
  })

  it('el viewport no bloquea el zoom de accesibilidad (sin maximum-scale ni user-scalable)', () => {
    const html = readFileSync(join(RAIZ_PWA, 'index.html'), 'utf8')
    const viewport = html.match(/<meta[^>]*name="viewport"[^>]*>/)![0]
    expect(viewport).toMatch(/width=device-width/)
    expect(viewport).not.toMatch(/maximum-scale|user-scalable/)
  })
})

describe('Detector de la prueba estática', () => {
  const casos: [string, string | null][] = [
    ['<input className="input-field" />', null],
    ['<input className="input-field text-2xl" />', null],
    ['<input className="w-full text-5xl" />', null],
    ['<input className="text-base py-1.5" style={{ width: 64 }} />', null],
    ['<input type="hidden" {...register("email")} />', null],
    ['<input type="checkbox" className="sr-only" />', null],
    ['<input className="text-center text-sm" />', 'letra de 14 px (< 16)'],
    ['<input className="text-xs" />', 'letra de 12 px (< 16)'],
    ['<input className="w-16 text-[14px]" />', 'letra de 14 px (< 16)'],
    ['<input className="text-[0.8rem]" />', 'letra de 12.8 px (< 16)'],
    ['<input className="w-16" style={{ fontSize: 14 }} />', 'letra de 14 px (< 16)'],
    ['<input style={{ fontSize: \'13px\' }} />', 'letra de 13 px (< 16)'],
    ['<input className="w-16 text-center" />', 'no declara tamaño de letra'],
    ['<select value={v} onChange={(e) => f(e)}>', 'no declara tamaño de letra'],
    ['<textarea className="text-sm"></textarea>', 'letra de 14 px (< 16)'],
    ['<input className={`text-center ${ok ? \'text-sm\' : \'\'}`} />', 'letra de 14 px (< 16)'],
  ]
  it.each(casos)('%s → %s', (codigo, esperado) => {
    const [campo] = etiquetasDeCampo(codigo)
    expect(problemaDeCampo(campo.etiqueta)).toBe(esperado)
  })

  it('una etiqueta de varias líneas con => dentro de llaves se lee completa', () => {
    const codigo = '<input\n  onChange={e => f(e.target.value)}\n  className="text-sm"\n/>\n<p className="text-xs">x</p>'
    const campos = etiquetasDeCampo(codigo)
    expect(campos).toHaveLength(1)
    expect(campos[0].etiqueta).toContain('className="text-sm"')
    expect(campos[0].etiqueta).not.toContain('<p')
  })

  it('text-dorfin-text o text-center no cuentan como tamaño', () => {
    expect(tamanosDeclarados('<input className="text-dorfin-text text-center text-sm-x" />')).toEqual([])
  })
})
