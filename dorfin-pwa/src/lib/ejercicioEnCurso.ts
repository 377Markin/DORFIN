/**
 * Copia del ejercicio en curso en el teléfono (docs/arquitectura/ejercicio-en-curso.md).
 *
 * Una sola fila por usuario en localStorage (síncrono: cuando setItem vuelve, está escrita, y se
 * lee antes de pintar). No es la verdad de las series: eso es la cola/servidor. Solo recuerda la
 * pantalla (fase, pesos, descanso) y qué serie corresponde a qué id_cliente.
 */
import type { ActiveSet, Exercise } from '@/types'
import type { CuerpoSerie } from '@/lib/sync/cola'
import type { UltimaVez } from '@/lib/ultimaVez'

export const VERSION_EN_CURSO = 1
/** D4: caduca tras 3 h sin ninguna acción (no al cambiar de día). */
export const CADUCIDAD_EN_CURSO_MS = 3 * 60 * 60 * 1000

export const claveEnCurso = (usuarioId: number) => `dorfin-ejercicio-en-curso-u${usuarioId}`

export interface Descanso {
  tipo: 'aproximacion' | 'serie'
  inicio_en: number
  fin_en: number
}

/** Serie ya escrita en la copia y aún sin confirmar en la cola (sección 6.1). */
export interface Registrando {
  serieNum: number
  nombre: string
  cuerpo: CuerpoSerie
}

export interface EjercicioEnCurso {
  version: typeof VERSION_EN_CURSO
  usuario_id: number
  rutina_id: string
  ejercicio: Exercise
  total_series: number
  descanso_s: number
  rir_objetivo: number[]
  iniciado_en: number
  /** Congelada al empezar (5.3). */
  ultima_vez: Exclude<UltimaVez, { tipo: 'cargando' }>
  actualizado_en: number
  en_pantalla: boolean
  tocado: boolean
  fase: 'warmup' | 'workout'
  aproximacion: number
  peso_sin_dato: boolean
  series: ActiveSet[]
  registrando: Registrando[]
  descanso: Descanso | null
}

const esFoto = (v: unknown, usuarioId: number): v is EjercicioEnCurso => {
  const f = v as EjercicioEnCurso
  return !!f && typeof f === 'object' && f.version === VERSION_EN_CURSO && f.usuario_id === usuarioId
    && !!f.ejercicio && typeof f.ejercicio.id === 'number' && Array.isArray(f.series) && Array.isArray(f.registrando)
    && typeof f.actualizado_en === 'number' && !!f.ultima_vez
}

/** La copia del usuario, o null. Una copia ilegible, de otra versión o de otro usuario se borra. */
export function leerEnCurso(usuarioId: number): EjercicioEnCurso | null {
  let texto: string | null
  try {
    texto = localStorage.getItem(claveEnCurso(usuarioId))
  } catch {
    return null
  }
  if (texto === null) return null
  try {
    const v = JSON.parse(texto)
    if (esFoto(v, usuarioId)) return v
  } catch {
    // ilegible: se borra abajo
  }
  borrarEnCurso(usuarioId)
  return null
}

/** Escribe la copia. Si localStorage falla (lleno, modo privado), se sigue sin ella. */
export function guardarEnCurso(f: EjercicioEnCurso): void {
  try {
    localStorage.setItem(claveEnCurso(f.usuario_id), JSON.stringify(f))
  } catch (e) {
    console.warn('DORFIN: no se pudo guardar el ejercicio en curso', e)
  }
}

export function borrarEnCurso(usuarioId: number): void {
  try {
    localStorage.removeItem(claveEnCurso(usuarioId))
  } catch {
    // nada que hacer
  }
}

export const caducado = (f: EjercicioEnCurso, ahora = Date.now()) => ahora - f.actualizado_en > CADUCIDAD_EN_CURSO_MS

/** Series efectivas completadas. */
export const seriesHechas = (f: Pick<EjercicioEnCurso, 'series'>) => f.series.filter((s) => s.completada).length

/** La serie actual: la primera sin completar (se completan en orden), o la última si están todas. */
export const serieActual = (f: Pick<EjercicioEnCurso, 'series' | 'total_series'>) =>
  f.series.find((s) => !s.completada)?.serieNum ?? f.total_series

/** ¿Es la copia de este ejercicio de esta rutina? */
export const esElMismo = (f: EjercicioEnCurso, ejercicioId: number, rutinaId: unknown) =>
  f.ejercicio.id === ejercicioId && (rutinaId === undefined || rutinaId === null || String(rutinaId) === f.rutina_id)

/** El location.state con el que RutinaDetailPage abre el ejercicio, a partir de la copia. */
export const estadoDeRuta = (f: EjercicioEnCurso) => ({
  exercise: f.ejercicio,
  series: f.total_series,
  rutinaId: f.rutina_id,
  descanso: f.descanso_s,
  rir_objetivo: f.rir_objetivo,
})

/** Segundos que quedan de un descanso, calculados desde la hora de fin (sección 5.1). */
export function segundosRestantes(d: Descanso | null, ahora = Date.now()): number {
  if (!d) return 0
  const duracion = Math.round((d.fin_en - d.inicio_en) / 1000)
  return Math.min(duracion, Math.max(0, Math.ceil((d.fin_en - ahora) / 1000)))
}
