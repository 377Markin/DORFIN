/**
 * Base de datos local del teléfono (IndexedDB, con Dexie).
 *
 * - series_pendientes: cola de series (docs/arquitectura/registro-offline.md).
 * - cache_consultas: última copia de las consultas al servidor, una fila por usuario
 *   (docs/arquitectura/lectura-offline.md).
 *
 * - completados_pendientes: cola de días completados (docs/arquitectura/ciclo-entrenamiento.md, 7.1).
 * - medidas_pendientes: cola de medidas del mesociclo (docs/arquitectura/mesociclo-ciclo-de-vida.md, D9).
 *
 * Las versiones 2, 3 y 4 solo AÑADEN tablas: Dexie conserva las filas de las anteriores.
 */
import Dexie, { type Table } from 'dexie'
import type { PersistedClient } from '@tanstack/react-query-persist-client'
import type { SeriePendiente } from '@/lib/sync/cola'
import type { CompletadoPendiente } from '@/lib/sync/completados'
import type { MedidaPendiente } from '@/lib/sync/medidas'

export interface CacheConsultas {
  clave: string          // rq-u{usuario_id}
  usuario_id: number
  cliente: PersistedClient
}

export class DorfinDB extends Dexie {
  series_pendientes!: Table<SeriePendiente, string>
  cache_consultas!: Table<CacheConsultas, string>
  completados_pendientes!: Table<CompletadoPendiente, string>
  medidas_pendientes!: Table<MedidaPendiente, string>
  constructor() {
    super('dorfin')
    this.version(1).stores({ series_pendientes: '&id_cliente, usuario_id, creada_en' })
    this.version(2).stores({
      series_pendientes: '&id_cliente, usuario_id, creada_en',
      cache_consultas: '&clave, usuario_id',
    })
    // Días completados pendientes de subir (docs/arquitectura/ciclo-entrenamiento.md, 7.1).
    this.version(3).stores({
      series_pendientes: '&id_cliente, usuario_id, creada_en',
      cache_consultas: '&clave, usuario_id',
      completados_pendientes: '&id_cliente, usuario_id, creada_en',
    })
    // Medidas del mesociclo pendientes de subir (mesociclo-ciclo-de-vida.md, D9).
    this.version(4).stores({
      series_pendientes: '&id_cliente, usuario_id, creada_en',
      cache_consultas: '&clave, usuario_id',
      completados_pendientes: '&id_cliente, usuario_id, creada_en',
      medidas_pendientes: '&id_cliente, usuario_id, creada_en',
    })
  }
}

export const db = new DorfinDB()
