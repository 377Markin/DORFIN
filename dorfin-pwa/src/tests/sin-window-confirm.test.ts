/**
 * Guarda (docs/arquitectura/dialogos-confirmacion.md, 6.2): ninguna pantalla usa
 * window.confirm. En el iPhone sale la alerta gris del sistema con «OK», que no parece de
 * DORFIN ni dice qué va a pasar; se usa confirmar() de src/lib/confirmacion.ts.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const SRC = resolve(__dirname, '..')

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const ruta = join(dir, f)
    if (statSync(ruta).isDirectory()) return ruta === __dirname ? [] : archivos(ruta)
    return /\.(ts|tsx)$/.test(f) ? [ruta] : []
  })
}

describe('Sin window.confirm', () => {
  it('ningún archivo de src/ (salvo las pruebas) llama a confirm()', () => {
    const usos = archivos(SRC).flatMap((ruta) =>
      readFileSync(ruta, 'utf8').split('\n')
        .map((linea, i) => ({ linea, n: i + 1 }))
        // window.confirm(, globalThis.confirm( o confirm( suelto; no confirmar( ni otras palabras.
        .filter(({ linea }) => /(^|[^\w])confirm\s*\(/.test(linea))
        .map(({ n, linea }) => `${relative(SRC, ruta)}:${n}: ${linea.trim()}`),
    )
    expect(usos).toEqual([])
  })
})
