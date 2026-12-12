/**
 * Base de datos local del teléfono (IndexedDB, con Dexie).
 *
 * - series_pendientes: cola de series (docs/arquitectura/registro-offline.md).
 * - cache_consultas: última copia de las consultas al servidor, una fila por usuario
 *   (docs/arquitectura/lectura-offline.md).
 *
 * Versión 2 solo AÑADE cache_consultas: Dexie conserva las filas de series_pendientes.
 */
import Dexie, { type Table } from 'dexie'
import type { PersistedClient } from '@tanstack/react-query-persist-client'
import type { SeriePendiente } from '@/lib/sync/cola'

export interface CacheConsultas {
  clave: string          // rq-u{usuario_id}
  usuario_id: number
  cliente: PersistedClient
}

export class DorfinDB extends Dexie {
  series_pendientes!: Table<SeriePendiente, string>
  cache_consultas!: Table<CacheConsultas, string>
  constructor() {
    super('dorfin')
    this.version(1).stores({ series_pendientes: '&id_cliente, usuario_id, creada_en' })
    this.version(2).stores({
      series_pendientes: '&id_cliente, usuario_id, creada_en',
      cache_consultas: '&clave, usuario_id',
    })
  }
}

export const db = new DorfinDB()
