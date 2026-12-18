/**
 * Reglas de la superserie (docs/arquitectura/superseries.md, secciones 6 y 6.1), como funciones
 * puras sobre la foto. El store las aplica; la pantalla solo las consulta. Con un solo ejercicio
 * (superserie de 1) ninguna cambia nada: la conducta es la de siempre.
 *
 * Índices: 0 = el ejercicio del primer nivel; 1.. = compañeros (ver ejerciciosDe).
 */
import {
  ejerciciosDe, ejercicioDelTurno, seriesHechas,
  type EjercicioDeLaFoto, type EjercicioEnCurso,
} from '@/lib/ejercicioEnCurso'

export const esSuperserie = (f: EjercicioEnCurso) => ejerciciosDe(f).length > 1

/** ¿Le quedan series efectivas por hacer? */
export const tieneSeries = (e: EjercicioDeLaFoto) => seriesHechas(e) < e.total_series

/** Todas las series de todos los ejercicios hechas. */
export const todoHecho = (f: EjercicioEnCurso) => ejerciciosDe(f).every((e) => !tieneSeries(e))

/** Series hechas entre todos los ejercicios. */
export const seriesHechasDeTodos = (f: EjercicioEnCurso) => ejerciciosDe(f).reduce((n, e) => n + seriesHechas(e), 0)

/** «Sentadilla + Remo». */
export const nombresDe = (f: EjercicioEnCurso) => ejerciciosDe(f).map((e) => e.ejercicio.nombre).join(' + ')

/** El primero, en orden, que aún tenga series (0 si ninguno). */
const primeroConSeries = (f: EjercicioEnCurso) => Math.max(0, ejerciciosDe(f).findIndex(tieneSeries))

/** 6.1, regla 2: el siguiente, en orden, que no haya actuado en esta ronda y tenga series; o -1. */
const siguienteEnLaRonda = (f: EjercicioEnCurso) =>
  ejerciciosDe(f).findIndex((e, i) => !f.hicieron.includes(i) && !f.saltaron.includes(i) && tieneSeries(e))

/**
 * 6.1, regla 3: cierra la ronda. Si alguien completó serie, descanso de la ronda (D5: el mayor
 * `descanso_s` de quienes la completaron; si solo queda uno, el suyo, D10) y `ronda + 1`. Si todos
 * saltaron, ni descanso nuevo ni ronda nueva. El turno vuelve al primero con series.
 */
function cerrarRonda(f: EjercicioEnCurso, ahora: number): EjercicioEnCurso {
  const base = { ...f, hicieron: [], saltaron: [], turno: primeroConSeries(f) }
  if (f.hicieron.length === 0) return base
  const segundos = Math.max(...f.hicieron.map((i) => ejerciciosDe(f)[i].descanso_s))
  return { ...base, ronda: f.ronda + 1, descanso: { tipo: 'serie' as const, inicio_en: ahora, fin_en: ahora + segundos * 1000 } }
}

/** Tras marcar la serie del turno: pasa el turno sin descanso (D5) o cierra la ronda. */
export function alCompletar(f: EjercicioEnCurso, ahora: number): EjercicioEnCurso {
  const g = { ...f, hicieron: [...f.hicieron, f.turno] }
  const siguiente = siguienteEnLaRonda(g)
  return siguiente >= 0 ? { ...g, turno: siguiente, descanso: null } : cerrarRonda(g, ahora)
}

/**
 * 6.1, regla 5: «Saltar turno» solo en series efectivas (no en aproximaciones, regla 6) y si hay
 * otro con series por hacer a quien pasar.
 */
export const puedeSaltarTurno = (f: EjercicioEnCurso) =>
  esSuperserie(f)
  && ejerciciosDe(f).every((e) => e.fase === 'workout')
  && tieneSeries(ejercicioDelTurno(f))
  && ejerciciosDe(f).filter(tieneSeries).length >= 2

/** «Saltar turno»: el del turno queda en espera sin marcar nada; no toca un descanso en marcha. */
export function alSaltar(f: EjercicioEnCurso, ahora: number): EjercicioEnCurso {
  if (!puedeSaltarTurno(f)) return f
  const g = { ...f, saltaron: [...f.saltaron, f.turno] }
  const siguiente = siguienteEnLaRonda(g)
  return siguiente >= 0 ? { ...g, turno: siguiente } : cerrarRonda(g, ahora)
}

/** D7: terminadas las aproximaciones del turno, las del siguiente; si no quedan, la ronda 1. */
export function alTerminarAproximacion(f: EjercicioEnCurso): EjercicioEnCurso {
  if (!esSuperserie(f)) return f
  const calentando = ejerciciosDe(f).findIndex((e) => e.fase === 'warmup')
  return { ...f, turno: calentando >= 0 ? calentando : primeroConSeries(f) }
}

/** Ni la cola ni el servidor guardaron la serie del ejercicio `i`: vuelve a tocarle a él. */
export function alDeshacer(f: EjercicioEnCurso, i: number): EjercicioEnCurso {
  if (!esSuperserie(f)) return f
  return { ...f, turno: i, hicieron: f.hicieron.filter((x) => x !== i) }
}
