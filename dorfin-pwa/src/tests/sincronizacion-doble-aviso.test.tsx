/**
 * Dos disparadores de la sincronización a la vez (incidencia #33,
 * docs/arquitectura/pruebas-estables.md, sección 2).
 *
 * El evento online, visibilitychange, el intervalo, el montaje y cada serie registrada llaman a
 * sincronizarAhora. Si una llega mientras otra está en curso, la serie no se envía dos veces
 * (sincronizarSeries), pero cada llamada avisaba a los oyentes con las mismas series: dos avisos
 * «✓ 1 serie sincronizada», todas las consultas y la precarga pedidas dos veces, y el id_cliente
 * repetido en useColaStore.sincronizadas. Servidor simulado con un adaptador de axios; sin red
 * ni datos reales.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, cleanup, act } from '@testing-library/react'
import toast from 'react-hot-toast'

import apiClient from '@/lib/api/client'
import { useAuthStore } from '@/lib/stores/authStore'
import { db, alSincronizar, sincronizarAhora, useColaStore, type CuerpoSerie, type ResultadoEnvio, type SeriePendiente } from '@/lib/sync'
import { SincronizadorSeries } from '@/components/shared/SeriesPendientes'

let posts: CuerpoSerie[]
/** Si está, el POST espera a que se resuelva (para solapar llamadas de forma determinista). */
let retenerPost: Promise<void> | null
/** Si está, el servidor rechaza la credencial de cada POST con este código. */
let rechazarCredencial: number | null

const ok = (config: InternalAxiosRequestConfig, data: unknown, status = 201): Promise<AxiosResponse> =>
  Promise.resolve({ data, status, statusText: 'OK', headers: {}, config })

function serie(id: string, creadaHaceMs = 60_000): SeriePendiente {
  return {
    id_cliente: id, usuario_id: 7, nombre: 'Sentadilla', creada_en: Date.now() - creadaHaceMs, intentos: 0, estado: 'pendiente',
    cuerpo: { ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '100', fecha: '2026-12-12', id_cliente: id },
  }
}

/** Avisos recibidos por un oyente: un array de id_cliente por aviso. */
function escuchar() {
  const avisos: string[][] = []
  const quitar = alSincronizar((r: ResultadoEnvio) => avisos.push(r.enviadas.map((s) => s.id_cliente)))
  return { avisos, quitar }
}

beforeEach(async () => {
  await db.series_pendientes.clear()
  await db.completados_pendientes.clear()
  useColaStore.setState({ pendientes: [], completados: [], sincronizadas: [], requiereSesion: false, sincronizando: false })
  posts = []
  retenerPost = null
  rechazarCredencial = null
  apiClient.defaults.adapter = async (config) => {
    if (config.method === 'post' && config.url === '/training-logs/') {
      const cuerpo = JSON.parse(config.data) as CuerpoSerie
      posts.push(cuerpo)
      if (rechazarCredencial) {
        const status = rechazarCredencial
        throw new AxiosError('HTTP ' + status, String(status), config, {}, { data: {}, status, statusText: '', headers: {}, config })
      }
      if (retenerPost) await retenerPost
      return ok(config, { ...cuerpo, id: posts.length, usuario_id: 7 })
    }
    return ok(config, [], 200)
  }
  useAuthStore.getState().setAuth({ id: 7, nombre: 'Atleta', email: 'atleta@example.com' } as any, 'tok', 'ref')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Dos sincronizaciones a la vez', () => {
  it('avisan una sola vez de la serie enviada (y se envía una vez)', async () => {
    await db.series_pendientes.add(serie('id-ficticio-1'))
    const { avisos, quitar } = escuchar()

    // p. ej. el evento online y el intervalo (o visibilitychange) a la vez.
    await Promise.all([sincronizarAhora(), sincronizarAhora()])
    quitar()

    expect(posts.map((p) => p.id_cliente)).toEqual(['id-ficticio-1'])
    expect(avisos).toEqual([['id-ficticio-1']])
    expect(await db.series_pendientes.count()).toBe(0)
  })

  it('con la app abierta: un solo «✓ 1 serie sincronizada» y la precarga y las rutinas se piden una vez', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    const exito = vi.spyOn(toast, 'success')
    render(<QueryClientProvider client={qc}><SincronizadorSeries /></QueryClientProvider>)
    // Lo que sincroniza el propio montaje termina antes de empezar (la cola está vacía).
    await act(async () => { await sincronizarAhora() })
    invalidar.mockClear()

    await db.series_pendientes.add(serie('id-ficticio-2'))
    await act(async () => { await Promise.all([sincronizarAhora(), sincronizarAhora()]) })

    expect(exito.mock.calls.map((c) => c[0])).toEqual(['✓ 1 serie sincronizada'])
    const claves = invalidar.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey?: unknown })?.queryKey))
    expect(claves.filter((k) => k === '["precarga"]')).toHaveLength(1)
    expect(claves.filter((k) => k === '["routines"]')).toHaveLength(1)
  })

  it('una serie que llega a la cola durante un envío se envía después y cada una se avisa una vez', async () => {
    let soltar: () => void = () => {}
    retenerPost = new Promise((r) => { soltar = r })
    await db.series_pendientes.add(serie('id-ficticio-3'))
    const { avisos, quitar } = escuchar()

    const primera = sincronizarAhora()
    await vi.waitFor(() => expect(posts).toHaveLength(1)) // el POST de la primera está en curso
    await db.series_pendientes.add(serie('id-ficticio-4'))
    const segunda = sincronizarAhora() // p. ej. registrarSerie de la serie nueva
    retenerPost = null
    soltar()
    await Promise.all([primera, segunda])
    quitar()

    expect(posts.map((p) => p.id_cliente)).toEqual(['id-ficticio-3', 'id-ficticio-4'])
    expect(avisos.flat().sort()).toEqual(['id-ficticio-3', 'id-ficticio-4'])
    expect(await db.series_pendientes.count()).toBe(0)
  })
})

describe('Sesión caducada', () => {
  it('dos disparadores a la vez dan una sola pasada (no se reintenta con la credencial rechazada)', async () => {
    // 403: el servidor rechaza la credencial (detenida = 'sesion') sin pasar por la renovación,
    // que con un 401 cerraría la sesión y ocultaría la segunda pasada.
    rechazarCredencial = 403
    await db.series_pendientes.add(serie('id-ficticio-7'))

    const [a, b] = await Promise.all([sincronizarAhora(), sincronizarAhora()])

    expect(posts.map((p) => p.id_cliente)).toEqual(['id-ficticio-7'])
    expect(a?.detenida).toBe('sesion')
    expect(b?.detenida).toBe('sesion')
    expect(useColaStore.getState().requiereSesion).toBe(true)
    expect((await db.series_pendientes.get('id-ficticio-7'))?.intentos).toBe(1)
  })
})

describe('useColaStore.sincronizadas', () => {
  it('no repite un id_cliente con dos sincronizaciones a la vez', async () => {
    await db.series_pendientes.add(serie('id-ficticio-5'))
    await Promise.all([sincronizarAhora(), sincronizarAhora()])
    expect(useColaStore.getState().sincronizadas).toEqual(['id-ficticio-5'])
  })

  it('no repite un id_cliente que el servidor vuelve a confirmar (reenvío con el mismo id)', async () => {
    useColaStore.setState({ sincronizadas: ['id-ficticio-6'] })
    await db.series_pendientes.add(serie('id-ficticio-6'))
    await sincronizarAhora()
    expect(useColaStore.getState().sincronizadas).toEqual(['id-ficticio-6'])
  })
})
