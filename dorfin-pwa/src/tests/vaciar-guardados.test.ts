/**
 * vaciarGuardados (docs/arquitectura/pruebas-estables.md, sección 6, PR 2).
 *
 * El persister agrupa los guardados de la copia del teléfono: cada cambio programa uno para
 * dentro de `persistencia.esperaMs`. Al desmontar la app ese guardado seguía programado y se
 * escribía ya dentro de la prueba siguiente (incidencia #10, E1). vaciarGuardados ejecuta ya los
 * guardados programados y espera a que terminen: lo usan las pruebas para empezar cada una sin
 * nada pendiente. IndexedDB en memoria (fake-indexeddb); datos ficticios.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { PersistedClient } from '@tanstack/react-query-persist-client'
import { db } from '@/lib/db'
import { useAuthStore } from '@/lib/stores/authStore'
import { VERSION_CACHE, claveCache, crearPersister, persistencia, vaciarGuardados } from '@/lib/cacheConsultas'

const copia = (rutinas: string[]): PersistedClient =>
  ({
    buster: String(VERSION_CACHE),
    timestamp: Date.now(),
    clientState: {
      mutations: [],
      queries: [{
        queryKey: ['routines'], queryHash: '["routines"]',
        state: {
          data: rutinas, dataUpdatedAt: Date.now(), status: 'success', fetchStatus: 'idle', error: null, errorUpdatedAt: 0,
          fetchFailureCount: 0, fetchFailureReason: null, dataUpdateCount: 1, errorUpdateCount: 0, isInvalidated: false, fetchMeta: null,
        },
      }],
    },
  }) as unknown as PersistedClient

async function guardado(usuarioId = 7) {
  const fila = await db.cache_consultas.get(claveCache(usuarioId))
  return fila?.cliente.clientState.queries[0]?.state.data
}

const esperaOriginal = persistencia.esperaMs

beforeEach(async () => {
  if (!db.isOpen()) await db.open()
  await db.cache_consultas.clear()
  useAuthStore.getState().setAuth({ id: 7, nombre: 'Atleta', email: 'atleta@example.com' } as any, 'tok', 'ref')
  // Tan largo que, sin vaciarGuardados, nada se escribiría durante la prueba.
  persistencia.esperaMs = 60_000
})

afterEach(async () => {
  await vaciarGuardados()
  persistencia.esperaMs = esperaOriginal
})

describe('vaciarGuardados', () => {
  it('escribe ya lo programado y espera a que esté en IndexedDB', async () => {
    crearPersister(7).persistClient(copia(['Pierna pesada']))
    expect(await guardado()).toBeUndefined()
    await vaciarGuardados()
    expect(await guardado()).toEqual(['Pierna pesada'])
  })

  it('después no queda nada programado: un borrado posterior no se ve deshecho', async () => {
    persistencia.esperaMs = 5
    crearPersister(7).persistClient(copia(['Pierna pesada']))
    await vaciarGuardados()
    await db.cache_consultas.clear() // como el beforeEach de la prueba siguiente
    await new Promise((r) => setTimeout(r, persistencia.esperaMs * 4)) // ventana: no llega ninguna escritura
    expect(await guardado()).toBeUndefined()
  })

  it('vacía todos los persisters, con el último dato de cada uno', async () => {
    const a = crearPersister(7)
    a.persistClient(copia(['vieja']))
    a.persistClient(copia(['nueva']))
    useAuthStore.getState().setAuth({ id: 8, nombre: 'Otra', email: 'otra@example.com' } as any, 'tok2', 'ref2')
    crearPersister(8).persistClient(copia(['de 8']))
    await vaciarGuardados()
    expect(await guardado(8)).toEqual(['de 8'])
    // El 7 ya no tiene sesión: su guardado se descarta (la protección de la app sigue igual).
    expect(await guardado(7)).toBeUndefined()
  })

  it('respeta removeClient: lo cancelado no se escribe', async () => {
    const p = crearPersister(7)
    p.persistClient(copia(['Pierna pesada']))
    await p.removeClient()
    await vaciarGuardados()
    expect(await guardado()).toBeUndefined()
  })

  it('espera también a una escritura encadenada tras otra que ya terminó', async () => {
    // Cada transacción espera a que la soltemos: así se ve el momento en que la primera ha
    // terminado y la segunda sigue en la fila del persister.
    const sueltas: Array<() => void> = []
    const original = db.transaction.bind(db) as (...a: unknown[]) => Promise<unknown>
    vi.spyOn(db, 'transaction').mockImplementation(((...a: unknown[]) =>
      new Promise<void>((r) => sueltas.push(r)).then(() => original(...a))) as never)
    try {
      persistencia.esperaMs = 1
      const p = crearPersister(7)
      p.persistClient(copia(['primera']))
      await vi.waitFor(() => expect(sueltas).toHaveLength(1)) // 1.ª escritura en curso
      p.persistClient(copia(['segunda']))
      await new Promise((r) => setTimeout(r, 20)) // su temporizador la pone en la fila
      sueltas[0]()
      await vi.waitFor(() => expect(sueltas).toHaveLength(2)) // 1.ª terminada, 2.ª en curso

      let terminado = false
      const vaciado = vaciarGuardados().then(() => { terminado = true })
      await new Promise((r) => setTimeout(r, 20))
      expect(terminado, 'vaciarGuardados terminó con una escritura aún en curso').toBe(false)
      sueltas[1]()
      await vaciado
      expect(await guardado()).toEqual(['segunda'])
    } finally {
      sueltas.forEach((s) => s())
      vi.restoreAllMocks()
    }
  })

  it('dice cuántos persisters tenían algo pendiente (0 si no había nada)', async () => {
    crearPersister(7).persistClient(copia(['Pierna pesada']))
    expect(await vaciarGuardados()).toBe(1)
    expect(await vaciarGuardados()).toBe(0)
  })
})
