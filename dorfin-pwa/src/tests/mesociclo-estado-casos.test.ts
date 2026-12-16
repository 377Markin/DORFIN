/**
 * Tabla de casos compartida de la regla de estado del mesociclo (mesociclo-ciclo-de-vida.md, 11.1
 * punto 3): la misma que recorre el servidor (tests/test_mesociclo_estado_casos.py). Si una
 * implementación cambia sin la otra, falla el CI. Datos ficticios.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { estadoMesociclo } from '@/lib/mesociclo'
import type { Mesociclo } from '@/types'

interface Caso {
  nombre: string
  inicio: string
  duracion: number | null
  semanas: unknown[]
  hoy: string
  esperado: { terminado: boolean; motivo_fin: string | null; ultimo_dia: string; semana_actual: number; semanas_registradas: number[] }
}

const RUTA = resolve(__dirname, '../../../tests/casos_mesociclo_estado.json')
const { casos } = JSON.parse(readFileSync(RUTA, 'utf8')) as { casos: Caso[] }

describe('Regla de estado: tabla compartida con el servidor', () => {
  it('la tabla tiene casos', () => expect(casos.length).toBeGreaterThan(10))

  it.each(casos.map((c) => [c.nombre, c] as const))('%s', (_n, c) => {
    const meso = {
      fecha_inicio: c.inicio,
      duracion_semanas: c.duracion,
      historial_medidas: c.semanas.map((semana) => ({ semana })),
    } as unknown as Mesociclo
    const e = estadoMesociclo(meso, c.hoy)
    expect({
      terminado: e.terminado,
      motivo_fin: e.motivoFin,
      ultimo_dia: e.ultimoDia,
      semana_actual: e.semanaActual,
      semanas_registradas: [...e.semanasRegistradas].sort((a, b) => a - b),
    }).toEqual(c.esperado)
  })
})
