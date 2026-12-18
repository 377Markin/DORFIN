/**
 * Copia del ejercicio en curso en el teléfono (docs/arquitectura/ejercicio-en-curso.md).
 *
 * Una sola fila por usuario en localStorage (síncrono: cuando setItem vuelve, está escrita, y se
 * lee antes de pintar). No es la verdad de las series: eso es la cola/servidor. Solo recuerda la
 * pantalla (fase, pesos, descanso) y qué serie corresponde a qué id_cliente.
 *
 * v2 (docs/arquitectura/superseries.md, 4.2 y D13): la de v1 más `companeros`, `turno`, `ronda`,
 * `hicieron` y `saltaron`. El primer ejercicio sigue en el primer nivel; un ejercicio suelto es una
 * superserie de 1 (`companeros: []`). Fuera de este módulo nadie toca `companeros`: se lee con
 * `ejerciciosDe`/`ejercicioDelTurno` y se escribe con `cambiarEjercicio` (lo vigila
 * src/tests/superseries.test.tsx).
 */
import type { ActiveSet, Exercise } from '@/types'
import type { CuerpoSerie } from '@/lib/sync/cola'
import type { UltimaVez } from '@/lib/ultimaVez'

export const VERSION_EN_CURSO = 2
/** Versiones que se leen: la v1 se migra a v2 al leerla (D6); cualquier otra se borra. */
const VERSIONES_LEGIBLES: unknown[] = [1, VERSION_EN_CURSO]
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

/** Lo que es de cada ejercicio de la superserie (el del primer nivel y cada compañero). */
export interface EjercicioDeLaFoto {
  ejercicio: Exercise
  total_series: number
  descanso_s: number
  rir_objetivo: number[]
  iniciado_en: number
  /** Congelada al empezar (5.3). */
  ultima_vez: Exclude<UltimaVez, { tipo: 'cargando' }>
  fase: 'warmup' | 'workout'
  aproximacion: number
  peso_sin_dato: boolean
  series: ActiveSet[]
  registrando: Registrando[]
}

/** Campos de la superserie (v2). Índices: 0 = el del primer nivel; 1.. = companeros[i - 1]. */
export interface SuperserieDeLaFoto {
  /** [] = superserie de 1 (un ejercicio suelto). */
  companeros: EjercicioDeLaFoto[]
  turno: number
  /** Empieza en 1. */
  ronda: number
  /** Índices que completaron serie en esta ronda. */
  hicieron: number[]
  /** Índices que saltaron turno en esta ronda. */
  saltaron: number[]
}

export interface EjercicioEnCurso extends EjercicioDeLaFoto, SuperserieDeLaFoto {
  version: typeof VERSION_EN_CURSO
  usuario_id: number
  rutina_id: string
  actualizado_en: number
  en_pantalla: boolean
  tocado: boolean
  /** Uno solo, compartido por la superserie. */
  descanso: Descanso | null
}

/** Los campos de superserie de un ejercicio suelto (superserie de 1). */
export const superserieDeUno = (): SuperserieDeLaFoto => ({ companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [] })

const esObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Lo mínimo de un ejercicio de la foto (lo mismo que se exigía en v1 al primer nivel). */
const esEjercicioDeLaFoto = (v: unknown) =>
  esObjeto(v) && esObjeto(v.ejercicio) && typeof v.ejercicio.id === 'number'
    && Array.isArray(v.series) && Array.isArray(v.registrando)

const esFotoBase = (f: unknown, usuarioId: number): f is Record<string, unknown> =>
  esObjeto(f) && VERSIONES_LEGIBLES.includes(f.version) && f.usuario_id === usuarioId
    && esEjercicioDeLaFoto(f) && typeof f.actualizado_en === 'number' && !!f.ultima_vez

const esIndice = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max
const esListaDeIndices = (v: unknown, max: number) => Array.isArray(v) && v.every((n) => esIndice(n, max))

/**
 * Una foto v1 o v2 del usuario, completada a v2 (condición 2 de D13): solo se rellenan los campos
 * de superserie AUSENTES; uno presente e inválido hace la foto corrupta (null). Nunca toca nada
 * más (ni `actualizado_en` ni `iniciado_en`: migrar no alarga la caducidad). `cambiada` dice si
 * hay que reescribirla.
 */
function aFotoV2(v: unknown, usuarioId: number): { foto: EjercicioEnCurso; cambiada: boolean } | null {
  if (!esFotoBase(v, usuarioId)) return null
  if (v.companeros !== undefined && !(Array.isArray(v.companeros) && v.companeros.every(esEjercicioDeLaFoto))) return null
  const max = Array.isArray(v.companeros) ? v.companeros.length : 0
  if (v.turno !== undefined && !esIndice(v.turno, max)) return null
  if (v.ronda !== undefined && !(Number.isInteger(v.ronda) && (v.ronda as number) >= 1)) return null
  if (v.hicieron !== undefined && !esListaDeIndices(v.hicieron, max)) return null
  if (v.saltaron !== undefined && !esListaDeIndices(v.saltaron, max)) return null
  const relleno: Partial<SuperserieDeLaFoto> = {}
  for (const [campo, valor] of Object.entries(superserieDeUno()) as [keyof SuperserieDeLaFoto, never][]) {
    if (v[campo] === undefined) relleno[campo] = valor
  }
  const cambiada = v.version !== VERSION_EN_CURSO || Object.keys(relleno).length > 0
  if (!cambiada) return { foto: v as unknown as EjercicioEnCurso, cambiada }
  return { foto: { ...v, ...relleno, version: VERSION_EN_CURSO } as unknown as EjercicioEnCurso, cambiada }
}

/**
 * La copia del usuario, o null. Una copia ilegible, corrupta, de otra versión o de otro usuario se
 * borra. Una v1 (o una v2 a la que le falten campos) se completa y se reescribe una sola vez.
 */
export function leerEnCurso(usuarioId: number): EjercicioEnCurso | null {
  let texto: string | null
  try {
    texto = localStorage.getItem(claveEnCurso(usuarioId))
  } catch {
    return null
  }
  if (texto === null) return null
  try {
    const leida = aFotoV2(JSON.parse(texto), usuarioId)
    if (leida) {
      if (leida.cambiada) guardarEnCurso(leida.foto)
      return leida.foto
    }
  } catch {
    // ilegible: se borra abajo
  }
  borrarEnCurso(usuarioId)
  return null
}

/** Los ejercicios de la superserie, en orden: [el del primer nivel, ...compañeros]. */
export const ejerciciosDe = (f: EjercicioEnCurso): EjercicioDeLaFoto[] => [f, ...f.companeros]

/** El ejercicio al que le toca (con `companeros: []`, el del primer nivel). */
export const ejercicioDelTurno = (f: EjercicioEnCurso): EjercicioDeLaFoto => ejerciciosDe(f)[f.turno]

/** Cambia el ejercicio `indice` de la superserie (0 = el del primer nivel). No muta `f`. */
export function cambiarEjercicio(f: EjercicioEnCurso, indice: number, cambios: Partial<EjercicioDeLaFoto>): EjercicioEnCurso {
  if (!esIndice(indice, f.companeros.length)) throw new RangeError(`DORFIN: no hay ejercicio ${indice} en la superserie`)
  if (indice === 0) return { ...f, ...cambios }
  return { ...f, companeros: f.companeros.map((c, i) => (i === indice - 1 ? { ...c, ...cambios } : c)) }
}

/** Los campos de una superserie recién formada con estos compañeros (PR 2, sección 6). */
export const formarSuperserie = (otros: EjercicioDeLaFoto[]): SuperserieDeLaFoto =>
  ({ ...superserieDeUno(), companeros: otros })

/**
 * Quita el ejercicio `indice` de la superserie (D10: se borró de la rutina). El otro sigue solo
 * con sus series; si se quita el del primer nivel, el primer compañero pasa a ocupar su sitio.
 * La ronda en curso se reinicia (turno 0, sin `hicieron` ni `saltaron`). null si no queda ninguno.
 */
export function quitarDeLaSuperserie(f: EjercicioEnCurso, indice: number): EjercicioEnCurso | null {
  if (!esIndice(indice, f.companeros.length)) return f
  const resto = ejerciciosDe(f).filter((_, i) => i !== indice)
  if (resto.length === 0) return null
  const [primero, ...otros] = resto
  return { ...f, ...primero, companeros: otros, turno: 0, hicieron: [], saltaron: [] }
}

/** Ids de los ejercicios de la superserie, en orden. */
export const idsDe = (f: EjercicioEnCurso) => ejerciciosDe(f).map((e) => e.ejercicio.id)

/** ¿Es la copia de esta superserie (mismos ejercicios, en orden) de esta rutina? */
export const esLaMismaSuperserie = (f: EjercicioEnCurso, ids: number[], rutinaId: unknown) =>
  esElMismo(f, ids[0], rutinaId) && idsDe(f).length === ids.length && idsDe(f).every((id, i) => id === ids[i])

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

/** Lo que lleva el location.state de un ejercicio (y de cada compañero de la superserie). */
export interface EstadoDeEjercicio {
  exercise: Exercise
  series: number
  descanso: number
  rir_objetivo: number[]
}

/** El location.state con el que RutinaDetailPage abre el ejercicio, a partir de la copia. */
export const estadoDeRuta = (f: EjercicioEnCurso) => {
  const estado = (e: EjercicioDeLaFoto): EstadoDeEjercicio =>
    ({ exercise: e.ejercicio, series: e.total_series, descanso: e.descanso_s, rir_objetivo: e.rir_objetivo })
  const [, ...otros] = ejerciciosDe(f)
  return {
    ...estado(f),
    rutinaId: f.rutina_id,
    ...(otros.length > 0 ? { superserie: otros.map(estado) } : {}),
  }
}

/** Segundos que quedan de un descanso, calculados desde la hora de fin (sección 5.1). */
export function segundosRestantes(d: Descanso | null, ahora = Date.now()): number {
  if (!d) return 0
  const duracion = Math.round((d.fin_en - d.inicio_en) / 1000)
  return Math.min(duracion, Math.max(0, Math.ceil((d.fin_en - ahora) / 1000)))
}
