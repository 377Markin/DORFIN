/**
 * Estado de un mesociclo en el día del teléfono (docs/arquitectura/mesociclo-ciclo-de-vida.md, 2, 4 y 5).
 *
 * La misma regla que el servidor (app/utils/mesociclo_estado.py): termina por tiempo (pasó su
 * último día) o al registrar todas sus semanas, lo que llegue antes (D1). Se calcula aquí con
 * fechaLocal() y no se lee de la respuesta: sin conexión, la copia guardada es de otro día.
 */
import { fechaLocal } from '@/lib/sync/cola'
import type { Mesociclo } from '@/types'

export const DIAS_POR_SEMANA = 7
const DURACION_POR_DEFECTO = 4 // la del modelo del servidor
const MS_DIA = 86_400_000

/** «YYYY-MM-DD» → número de día (sin horas ni zona horaria). */
const numeroDeDia = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return Date.UTC(a, m - 1, d) / MS_DIA
}
const diaIso = (n: number) => new Date(n * MS_DIA).toISOString().slice(0, 10)

/** Un número entero (o su texto, «2»); null si no lo es. Como numero_de_semana del servidor: true o
 * [2] no son semanas (Number() los convertía en 1 y 2). Ver tests/casos_mesociclo_estado.json. */
export function numeroDeSemana(valor: unknown): number | null {
  if (typeof valor !== 'number' && typeof valor !== 'string') return null
  if (typeof valor === 'string' && valor.trim() === '') return null
  const n = Number(valor)
  return Number.isInteger(n) ? n : null
}

export type MotivoFin = 'tiempo' | 'registros'

export interface EstadoMesociclo {
  duracion: number
  /** Días desde el inicio (0 el primer día). */
  diasDesdeInicio: number
  /** 1…duración. */
  semanaActual: number
  /** Último día del ciclo, YYYY-MM-DD (inicio + 7·duración − 1). */
  ultimoDia: string
  /** Semanas distintas con registro dentro del ciclo: dos registros de la misma semana cuentan uno. */
  semanasRegistradas: Set<number>
  terminado: boolean
  motivoFin: MotivoFin | null
}

export function estadoMesociclo(meso: Mesociclo, hoy: string = fechaLocal()): EstadoMesociclo {
  const duracion = meso.duracion_semanas || DURACION_POR_DEFECTO
  const inicio = numeroDeDia(meso.fecha_inicio)
  const ultimo = inicio + DIAS_POR_SEMANA * duracion - 1
  const dia = numeroDeDia(hoy)
  const diasDesdeInicio = dia - inicio

  const semanasRegistradas = new Set<number>()
  for (const h of meso.historial_medidas ?? []) {
    const s = numeroDeSemana(h?.semana)
    if (s !== null && s >= 1 && s <= duracion) semanasRegistradas.add(s)
  }

  const motivoFin: MotivoFin | null =
    semanasRegistradas.size >= duracion ? 'registros' : dia > ultimo ? 'tiempo' : null
  const semana = Math.max(1, Math.floor(diasDesdeInicio / DIAS_POR_SEMANA) + 1)

  return {
    duracion,
    diasDesdeInicio,
    semanaActual: Math.min(semana, duracion),
    ultimoDia: diaIso(ultimo),
    semanasRegistradas,
    terminado: motivoFin !== null,
    motivoFin,
  }
}

/** La menor extensión que ofrece «¿Qué sigue?» (SEMANAS_EXTRA del servidor). */
export const EXTENSION_MINIMA = 4

/** El estado que tendría con `semanasExtra` semanas más, con la misma regla (sin tocar el ciclo). */
export function estadoTrasExtender(meso: Mesociclo, semanasExtra: number, hoy: string = fechaLocal()): EstadoMesociclo {
  const duracion = (meso.duracion_semanas || DURACION_POR_DEFECTO) + semanasExtra
  return estadoMesociclo({ ...meso, duracion_semanas: duracion }, hoy)
}

/** «Extender» solo con el ciclo completado y si con la menor extensión quedaría en curso: si no,
 * terminaría al instante y el servidor responde 409 (mesociclo-ciclo-de-vida.md, 11.2). */
export function sePuedeExtender(meso: Mesociclo, hoy: string = fechaLocal()): boolean {
  return estadoMesociclo(meso, hoy).motivoFin === 'registros'
    && !estadoTrasExtender(meso, EXTENSION_MINIMA, hoy).terminado
}

export type ProximaMedicion =
  | { tipo: 'pendiente'; semana: number } // una semana pasada sin registrar
  | { tipo: 'hoy' }                       // la semana actual está abierta y sin registrar
  | { tipo: 'en'; dias: number }          // la siguiente se abre en N días
  | null

/** Solo con frecuencia semanal y ciclo en curso (D4): con «mensual» el desbloqueo sigue siendo semanal. */
export function proximaMedicion(meso: Mesociclo, e: EstadoMesociclo): ProximaMedicion {
  if (e.terminado || (meso.frecuencia_medidas ?? 'semanal') !== 'semanal') return null
  for (let s = 1; s < e.semanaActual; s++) {
    if (!e.semanasRegistradas.has(s)) return { tipo: 'pendiente', semana: s }
  }
  if (!e.semanasRegistradas.has(e.semanaActual)) return { tipo: 'hoy' }
  const siguiente = e.semanaActual + 1
  if (siguiente > e.duracion) return null
  return { tipo: 'en', dias: DIAS_POR_SEMANA * (siguiente - 1) - e.diasDesdeInicio }
}

export function textoProximaMedicion(p: ProximaMedicion): string | null {
  if (!p) return null
  if (p.tipo === 'pendiente') return `Semana ${p.semana} pendiente`
  if (p.tipo === 'hoy') return 'Próxima: hoy'
  return p.dias === 1 ? 'Próxima: mañana' : `Próxima: en ${p.dias} días`
}

/** El mesociclo con las medidas que aún están en la cola del teléfono, como si ya estuvieran
 * registradas (mesociclo-ciclo-de-vida.md, 10.6: una semana en cola no es «Sin registrar»). Las
 * rechazadas por el servidor no cuentan. */
export function conMedidasEnCola(
  meso: Mesociclo,
  cola: { mesociclo_id: number; semana: number; mes: number; fecha: string; medidas: Record<string, number>; id_cliente: string; estado: string }[],
): Mesociclo {
  const propias = cola.filter((m) => m.mesociclo_id === meso.id && m.estado === 'pendiente')
  if (!propias.length) return meso
  const ids = new Set((meso.historial_medidas ?? []).map((h) => h.id_cliente).filter(Boolean))
  const extra = propias.filter((m) => !ids.has(m.id_cliente))
    .map(({ fecha, semana, mes, medidas, id_cliente }) => ({ fecha, semana, mes, medidas, id_cliente }))
  return extra.length ? { ...meso, historial_medidas: [...(meso.historial_medidas ?? []), ...extra] } : meso
}

/** Desde el botón general: la semana a la que cuenta una medición hecha `hoy`, o null si cuenta
 * solo como medición de grasa, con el porqué (D10: una semana registrada conserva su primer registro). */
export function destinoDeMedicion(meso: Mesociclo | null | undefined, hoy: string = fechaLocal()):
  { semana: number; nota: null } | { semana: null; nota: string } {
  if (!meso) return { semana: null, nota: 'Sin mesociclo: cuenta solo como medición de grasa.' }
  const e = estadoMesociclo(meso, hoy)
  if (e.terminado) return { semana: null, nota: 'El mesociclo terminó: cuenta solo como medición de grasa.' }
  if (e.diasDesdeInicio < 0) return { semana: null, nota: 'El mesociclo aún no ha empezado: cuenta solo como medición de grasa.' }
  if (e.semanasRegistradas.has(e.semanaActual)) {
    return { semana: null, nota: `La semana ${e.semanaActual} ya está registrada: cuenta solo como medición de grasa.` }
  }
  return { semana: e.semanaActual, nota: null }
}
