/**
 * Grasa corporal en el servidor (docs/arquitectura/perfil.md, 9.3, 9.4 y 10).
 * Servidor simulado con un adaptador de axios: no hay red ni datos reales.
 */
process.env.TZ = 'America/Bogota'

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { renderHook, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import apiClient from '@/lib/api/client'
import { useAuthStore } from '@/lib/stores/authStore'
import { useGrasaSincronizada } from '@/lib/hooks'
import {
  aMedicionApi, asegurarIds, claveHistorialGrasa, fechaDeMedicion, idDeterminista,
  sincronizarGrasa, unirHistorial,
} from '@/lib/grasaServidor'
import type { MedicionGrasaApi } from '@/types'
import { dehydrate, type Query } from '@tanstack/react-query'
import { db } from '@/lib/db'
import {
  CLAVES_PERSISTIDAS, VERSION_CACHE, debePersistir, guardarCombinando, restaurarCache,
} from '@/lib/cacheConsultas'

const USER = { id: 7, nombre: 'Atleta Prueba', email: 'atleta@example.com', peso: 75 } as never
const CLAVE = claveHistorialGrasa(7)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const antigua = (cambios: Record<string, unknown> = {}) => ({
  fecha: '2026-11-01', peso: 75, grasa: 18.5, margenError: 3, confianza: 70, categoria: 'Promedio',
  masaMuscular: 52, masaGrasa: 13.9, masaLibreGrasa: 61.1, cintura: 82,
  medidas: { cintura: 82, cuello: 38 }, ...cambios,
})

const leerLocal = () => JSON.parse(localStorage.getItem(CLAVE) ?? '[]') as Record<string, unknown>[]
const guardarLocal = (h: unknown[]) => localStorage.setItem(CLAVE, JSON.stringify(h))

// ── Servidor simulado ─────────────────────────────────────────
let servidor: MedicionGrasaApi[]
let peticiones: { metodo: string; url: string; cuerpo?: { mediciones: MedicionGrasaApi[] } }[]
let respuestaGet: number | null

const responder = (config: InternalAxiosRequestConfig, data: unknown, status = 200): Promise<AxiosResponse> =>
  status < 400
    ? Promise.resolve({ data, status, statusText: '', headers: {}, config })
    : Promise.reject(new AxiosError('HTTP ' + status, String(status), config, {}, {
      data: { detail: 'x' }, status, statusText: '', headers: {}, config,
    }))

function instalarServidor() {
  servidor = []
  peticiones = []
  respuestaGet = null
  apiClient.defaults.adapter = (config) => {
    const metodo = config.method!.toUpperCase()
    const cuerpo = config.data ? JSON.parse(config.data as string) : undefined
    peticiones.push({ metodo, url: config.url!, cuerpo })
    if (config.url !== '/mediciones-grasa') return responder(config, {}, 404)
    if (metodo === 'GET') return respuestaGet ? responder(config, {}, respuestaGet) : responder(config, servidor)
    for (const m of cuerpo.mediciones as MedicionGrasaApi[]) {
      if (!servidor.some((s) => s.id_cliente === m.id_cliente)) servidor.push({ ...m, id: servidor.length + 1 })
    }
    return responder(config, servidor)
  }
}

const posts = () => peticiones.filter((p) => p.metodo === 'POST')

function envoltorio() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

beforeEach(() => {
  localStorage.clear()
  instalarServidor()
  useAuthStore.getState().setAuth(USER, 'tok', 'ref')
  onlineManager.setOnline(true)
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

afterEach(() => {
  onlineManager.setOnline(true)
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

// ── 1. id de cada medición ────────────────────────────────────
describe('id determinista de las mediciones antiguas', () => {
  it('la misma entrada da siempre el mismo id, con forma de UUID', async () => {
    const a = await idDeterminista(antigua(), 1)
    const b = await idDeterminista(JSON.parse(JSON.stringify(antigua())), 1)
    expect(a).toBe(b)
    expect(a).toMatch(UUID)
  })

  it('el orden de las claves no cambia el id', async () => {
    const e = antigua()
    const alReves = Object.fromEntries(Object.entries(e).reverse())
    expect(await idDeterminista(alReves, 1)).toBe(await idDeterminista(e, 1))
  })

  it('una entrada con «porcentaje» (las primeras) y su forma normalizada dan el mismo id', async () => {
    const vieja = { fecha: '2026-06-15T23:10:00.000Z', porcentaje: 20, peso: 75 }
    const normalizada = { fecha: '2026-06-15T23:10:00.000Z', grasa: 20, porcentaje: 20, peso: 75, medidas: {} }
    expect(await idDeterminista(vieja, 1)).toBe(await idDeterminista(normalizada, 1))
  })

  it('mismos valores en momentos distintos (ISO completa distinta) → ids distintos', async () => {
    const manana = antigua({ fecha: '2026-06-15T13:10:00.000Z' })
    const noche = antigua({ fecha: '2026-06-15T23:10:00.000Z' })
    expect(await idDeterminista(manana, 1)).not.toBe(await idDeterminista(noche, 1))
  })

  it('dos entradas idénticas (solo con día) se distinguen por su número de aparición', async () => {
    guardarLocal([antigua(), antigua(), antigua({ grasa: 19 })])
    await asegurarIds(7)
    const ids = leerLocal().map((e) => e.id_cliente as string)
    expect(new Set(ids).size).toBe(3)
    ids.forEach((id) => expect(id).toMatch(UUID))
    expect(ids[0]).toBe(await idDeterminista(antigua(), 1))
    expect(ids[1]).toBe(await idDeterminista(antigua(), 2))
  })

  it('el id se escribe en el localStorage y no cambia al repetirlo; no se toca nada más', async () => {
    const original = [antigua({ fecha: 'Sin fecha' }), antigua()]
    guardarLocal(original)
    await asegurarIds(7)
    const primera = leerLocal()
    await asegurarIds(7)
    expect(leerLocal()).toEqual(primera)
    primera.forEach((e, i) => {
      const { id_cliente, ...resto } = e
      expect(id_cliente).toMatch(UUID)
      expect(resto).toEqual(original[i])
    })
  })

  it('una entrada que ya tiene id lo conserva', async () => {
    guardarLocal([antigua({ id_cliente: 'id-ya-puesto-1234' })])
    await asegurarIds(7)
    expect(leerLocal()[0].id_cliente).toBe('id-ya-puesto-1234')
  })
})

describe('mediciones nuevas', () => {
  it('llevan id aleatorio y creada_en con fecha, hora y zona; mismos valores → ids distintos', () => {
    const { result } = renderHook(() => useGrasaSincronizada(), { wrapper: envoltorio() })
    const resultado = { porcentaje: 20, margenError: 3, confianza: 80, categoria: 'En forma', masaMuscular: 50, masaGrasa: 15, masaLibreGrasa: 60 }
    act(() => {
      result.current.saveHistorial(resultado as never, { cintura: 85 }, 75)
      result.current.saveHistorial(resultado as never, { cintura: 85 }, 75)
    })
    const [a, b] = leerLocal()
    expect(a.id_cliente).toMatch(UUID)
    expect(b.id_cliente).toMatch(UUID)
    expect(a.id_cliente).not.toBe(b.id_cliente)
    expect(a.creada_en).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    expect(aMedicionApi(a)!.creada_en).toBe(a.creada_en)
  })

  it('guardar una medición conserva los ids de las anteriores', async () => {
    guardarLocal([antigua()])
    await asegurarIds(7)
    const id = leerLocal()[0].id_cliente
    const { result } = renderHook(() => useGrasaSincronizada(), { wrapper: envoltorio() })
    act(() => { result.current.saveHistorial({ porcentaje: 20 } as never, { cintura: 85 }, 75) })
    expect(leerLocal()[0].id_cliente).toBe(id)
  })
})

// ── 2. Fechas y forma de lo que se envía ─────────────────────
describe('fechas viejas', () => {
  it('YYYY-MM-DD se queda igual', () => {
    expect(fechaDeMedicion('2026-11-01')).toBe('2026-11-01')
  })

  it('una ISO con hora de las 23:30 en Bogotá queda como ese día, no el siguiente (UTC)', () => {
    expect(fechaDeMedicion('2026-12-13T04:30:00.000Z')).toBe('2026-12-12')
  })

  it('«Sin fecha» → null, sin perder el original', () => {
    expect(fechaDeMedicion('Sin fecha')).toBeNull()
    const m = aMedicionApi({ ...antigua({ fecha: 'Sin fecha' }), id_cliente: 'id-de-prueba-1' })!
    expect(m.fecha).toBeNull()
    expect(m.fecha_original).toBe('Sin fecha')
  })

  it('la ISO original se envía entera en fecha_original', () => {
    const m = aMedicionApi({ ...antigua({ fecha: '2026-12-13T04:30:00.000Z' }), id_cliente: 'id-de-prueba-1' })!
    expect(m.fecha).toBe('2026-12-12')
    expect(m.fecha_original).toBe('2026-12-13T04:30:00.000Z')
  })
})

describe('lo que se envía cumple la validación del servidor', () => {
  it('una entrada sin grasa válida no se envía (el servidor rechazaría todo el lote)', () => {
    expect(aMedicionApi({ fecha: '2026-11-01', grasa: 0, id_cliente: 'id-de-prueba-1' })).toBeNull()
    expect(aMedicionApi({ fecha: '2026-11-01', id_cliente: 'id-de-prueba-1' })).toBeNull()
  })

  it('las medidas fuera de rango se quitan y las de campos sueltos se incluyen', () => {
    const m = aMedicionApi({ ...antigua({ medidas: { cuello: 38, rara: 900, texto: 'x' }, cadera: 95 }), id_cliente: 'id-de-prueba-1' })!
    expect(m.medidas).toEqual({ cuello: 38, cintura: 82, cadera: 95 })
  })

  it('sin peso se envía 0 y «porcentaje» se envía como grasa', () => {
    const m = aMedicionApi({ fecha: '2026-11-01', porcentaje: 21, id_cliente: 'id-de-prueba-1' })!
    expect(m.peso).toBe(0)
    expect(m.grasa).toBe(21)
    expect(m.creada_en).toBeNull()
  })
})

// ── 3. Subida sin duplicar ────────────────────────────────────
describe('sincronización', () => {
  it('la primera vez sube todo el historial local; la segunda no envía nada', async () => {
    guardarLocal([antigua(), antigua({ fecha: '2026-11-08' }), antigua({ fecha: 'Sin fecha' })])

    await sincronizarGrasa(7)
    expect(posts()).toHaveLength(1)
    expect(posts()[0].cuerpo!.mediciones).toHaveLength(3)
    expect(servidor).toHaveLength(3)

    peticiones = []
    await sincronizarGrasa(7)
    expect(peticiones.map((p) => p.metodo)).toEqual(['GET'])
    expect(servidor).toHaveLength(3)
  })

  it('una subida cortada a medias, al repetirse, envía solo lo que falta', async () => {
    guardarLocal([antigua(), antigua({ fecha: '2026-11-08' }), antigua({ fecha: '2026-11-15' })])
    await asegurarIds(7)
    const [a, b, c] = leerLocal()
    servidor = [{ ...aMedicionApi(a)!, id: 1 }, { ...aMedicionApi(b)!, id: 2 }]

    await sincronizarGrasa(7)

    expect(posts()).toHaveLength(1)
    expect(posts()[0].cuerpo!.mediciones.map((m) => m.id_cliente)).toEqual([c.id_cliente])
    expect(servidor).toHaveLength(3)
  })

  it('un backend sin el endpoint (404) no rompe nada ni recibe envíos', async () => {
    guardarLocal([antigua()])
    respuestaGet = 404
    expect(await sincronizarGrasa(7)).toBeNull()
    expect(posts()).toHaveLength(0)
  })

  it('sin conexión no hay petición y el historial se ve con lo local', async () => {
    guardarLocal([antigua(), antigua({ fecha: '2026-11-08' })])
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    onlineManager.setOnline(false)

    const { result } = renderHook(() => useGrasaSincronizada(), { wrapper: envoltorio() })
    await new Promise((r) => setTimeout(r, 50))

    expect(peticiones).toHaveLength(0)
    expect(result.current.getHistorial()).toHaveLength(2)
    expect(await sincronizarGrasa(7)).toBeNull()
    expect(peticiones).toHaveLength(0)
  })

  it('al abrir la pantalla sincroniza y muestra la unión, sin duplicados', async () => {
    guardarLocal([antigua(), antigua({ fecha: '2026-11-15' })])
    // Una medición hecha en otro teléfono, ya en el servidor.
    servidor = [{
      ...aMedicionApi({ ...antigua({ fecha: '2026-11-08', grasa: 17 }), id_cliente: 'otro-telefono-1' })!, id: 1,
    }]

    const { result } = renderHook(() => useGrasaSincronizada(), { wrapper: envoltorio() })

    await waitFor(() => expect(result.current.getHistorial()).toHaveLength(3))
    expect(result.current.getHistorial().map((h) => h.fecha)).toEqual(['2026-11-01', '2026-11-08', '2026-11-15'])
    expect(result.current.getHistorial()[1].grasa).toBe(17)
    expect(servidor).toHaveLength(3)
    // El localStorage no se borra nunca y no recibe las del otro teléfono.
    expect(leerLocal()).toHaveLength(2)
  })

  it('guardar una medición la sube', async () => {
    const { result } = renderHook(() => useGrasaSincronizada(), { wrapper: envoltorio() })
    await waitFor(() => expect(peticiones.some((p) => p.metodo === 'GET')).toBe(true))

    act(() => { result.current.saveHistorial({ porcentaje: 20, margenError: 3, confianza: 80 } as never, { cintura: 85 }, 75) })

    await waitFor(() => expect(servidor).toHaveLength(1))
    expect(servidor[0].id_cliente).toBe(leerLocal()[0].id_cliente)
    expect(servidor[0].creada_en).toBe(leerLocal()[0].creada_en)
  })
})

describe('unión del historial', () => {
  it('una medición que está en el teléfono y en el servidor sale una vez', () => {
    const local = [{ ...antigua(), id_cliente: 'id-comun-1234' }]
    const remoto = [{ ...aMedicionApi(local[0])!, id: 1 }]
    expect(unirHistorial(local as never, remoto)).toHaveLength(1)
  })
})

describe('pantallas', () => {
  it('Cuerpo de DORFIN y Mesociclo usan el historial sincronizado, no solo el del teléfono', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    for (const pagina of ['CuerpoDorfinPage.tsx', 'MesocicloPage.tsx']) {
      const texto = readFileSync(resolve(__dirname, '../pages', pagina), 'utf8')
      expect(texto, pagina).toContain('useGrasaSincronizada()')
      expect(texto, pagina).not.toContain('useGrasaCorporal()')
    }
  })
})

// ── 4. Lectura sin conexión (cacheConsultas) ─────────────────
describe('la consulta se guarda en el teléfono para leerla sin conexión', () => {
  const otroTelefono = () => ({
    ...aMedicionApi({ ...antigua({ fecha: '2026-11-08', grasa: 17 }), id_cliente: 'otro-telefono-1' })!, id: 1,
  })

  it("['mediciones-grasa', id] está en la lista de consultas persistidas", () => {
    expect(CLAVES_PERSISTIDAS.has('mediciones-grasa')).toBe(true)
    const q = { queryKey: ['mediciones-grasa', 7], state: { status: 'success', data: [], dataUpdatedAt: Date.now() } }
    expect(debePersistir(q as unknown as Query)).toBe(true)
  })

  it('se guarda en IndexedDB y, al reabrir sin conexión, el historial incluye las del servidor', async () => {
    await db.cache_consultas.clear()
    servidor = [otroTelefono()]

    // Con red: sincroniza y se guarda la copia, como hace ProveedorConsultas.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const conRed = renderHook(() => useGrasaSincronizada(), {
      wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    })
    await waitFor(() => expect(conRed.result.current.getHistorial()).toHaveLength(1))
    conRed.unmount()
    await guardarCombinando(7, {
      timestamp: Date.now(), buster: String(VERSION_CACHE),
      clientState: dehydrate(qc, { shouldDehydrateQuery: debePersistir }),
    })

    // Se reabre en modo avión con un teléfono cuyo localStorage no tiene esa medición.
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    onlineManager.setOnline(false)
    peticiones = []
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    expect(await restaurarCache(qc2, 7)).toBe('restaurada')
    const sinRed = renderHook(() => useGrasaSincronizada(), {
      wrapper: ({ children }) => <QueryClientProvider client={qc2}>{children}</QueryClientProvider>,
    })

    expect(sinRed.result.current.getHistorial().map((h) => h.id_cliente)).toEqual(['otro-telefono-1'])
    expect(peticiones).toHaveLength(0)
  })

  it('un 404 después de una sincronización buena no borra ni envejece la copia, y no se reintenta', async () => {
    servidor = [otroTelefono()]
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderHook(() => useGrasaSincronizada(), {
      wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    })
    await waitFor(() => expect(result.current.getHistorial()).toHaveLength(1))
    const antes = qc.getQueryState(['mediciones-grasa', 7])!.dataUpdatedAt

    respuestaGet = 404
    peticiones = []
    await act(() => qc.refetchQueries({ queryKey: ['mediciones-grasa', 7] }))
    await new Promise((r) => setTimeout(r, 50))

    const estado = qc.getQueryState(['mediciones-grasa', 7])!
    expect(estado.data).toEqual(servidor)
    expect(estado.dataUpdatedAt).toBe(antes)
    expect(peticiones.filter((p) => p.metodo === 'GET')).toHaveLength(1)
    expect(result.current.getHistorial()).toHaveLength(1)
  })
})
