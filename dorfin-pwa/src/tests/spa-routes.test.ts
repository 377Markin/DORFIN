/**
 * 404 al abrir o recargar /auth y /rutinas en Vercel.
 * Vercel sirve primero los archivos reales (assets, sw.js, iconos) y solo después
 * aplica las rewrites; sin una rewrite a index.html, cualquier ruta de React Router da 404.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const VERCEL_JSON = resolve(__dirname, '../../vercel.json')
const APP_TSX = resolve(__dirname, '../App.tsx')

type Rewrite = { source: string; destination: string }

/** Subconjunto de la sintaxis de Vercel usada aquí: grupos regex como "/(.*)". */
const matches = (source: string, path: string) => new RegExp(`^${source}$`).test(path)

const rewriteFor = (rewrites: Rewrite[], path: string) =>
  rewrites.find((r) => matches(r.source, path))?.destination

describe('Rutas SPA en Vercel', () => {
  it('existe vercel.json', () => {
    expect(existsSync(VERCEL_JSON)).toBe(true)
  })

  // Rutas declaradas en App.tsx, con parámetros sustituidos por valores de ejemplo.
  const appRoutes = [...readFileSync(APP_TSX, 'utf8').matchAll(/<Route path="([^"*]+)"/g)]
    .map((m) => m[1].replace(/:[a-z]+/gi, '12'))

  it('App.tsx declara /auth y /rutinas', () => {
    expect(appRoutes).toEqual(expect.arrayContaining(['/auth', '/rutinas', '/rutinas/12']))
  })

  it.each(['/auth', '/rutinas', '/rutinas/12', '/ejercicio/3', '/perfil'])(
    '%s se sirve con index.html',
    (path) => {
      const { rewrites = [] } = JSON.parse(readFileSync(VERCEL_JSON, 'utf8')) as { rewrites?: Rewrite[] }
      expect(rewriteFor(rewrites, path)).toBe('/index.html')
    },
  )

  it('todas las rutas de App.tsx están cubiertas', () => {
    const { rewrites = [] } = JSON.parse(readFileSync(VERCEL_JSON, 'utf8')) as { rewrites?: Rewrite[] }
    for (const path of appRoutes) expect(rewriteFor(rewrites, path), path).toBe('/index.html')
  })
})
