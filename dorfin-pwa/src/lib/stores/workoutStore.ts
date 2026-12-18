/**
 * Ejercicio en curso (docs/arquitectura/ejercicio-en-curso.md).
 *
 * El estado vive en memoria y se copia al teléfono (localStorage, src/lib/ejercicioEnCurso.ts)
 * en cuanto hay alguna acción (`tocado`). Las acciones discretas (serie completada, descanso,
 * fase) escriben al momento; los cambios de peso/reps/RIR se agrupan (ESPERA_GUARDADO_MS) y se
 * escriben ya si la app pasa a segundo plano. El descanso guarda su hora de fin: lo que queda se
 * calcula (segundosRestantes), no se descuenta.
 *
 * Superserie (docs/arquitectura/superseries.md, 6 y 6.1): las acciones de la serie actúan sobre el
 * ejercicio del turno (`ejercicioDelTurno`); con un solo ejercicio es el de siempre. Las reglas de
 * turno y ronda están en src/lib/superserie.ts.
 */
import { create } from 'zustand'
import type { ActiveSet, Exercise, RIRLevel } from '@/types'
import type { CuerpoSerie, SeriePendiente } from '@/lib/sync/cola'
import {
  VERSION_EN_CURSO, borrarEnCurso, cambiarEjercicio, ejerciciosDe, ejercicioDelTurno, formarSuperserie, guardarEnCurso,
  leerEnCurso, quitarDeLaSuperserie, superserieDeUno,
  type EjercicioDeLaFoto, type EjercicioEnCurso,
} from '@/lib/ejercicioEnCurso'
import { alCompletar, alDeshacer, alSaltar, alTerminarAproximacion, esSuperserie, puedeSaltarTurno } from '@/lib/superserie'

export const ESPERA_GUARDADO_MS = 400

/** Lo de cada ejercicio al empezar. */
export interface DatosEjercicio {
  ejercicio: Exercise
  totalSeries: number
  descansoS: number
  rirObjetivo: number[]
  ultimaVez: EjercicioEnCurso['ultima_vez']
}

interface Empezar extends DatosEjercicio {
  usuarioId: number
  rutinaId: unknown
  /** Los demás ejercicios de la superserie (D3: en la interfaz, como mucho uno). */
  superserie?: DatosEjercicio[]
}

interface WorkoutState {
  enCurso: EjercicioEnCurso | null
  /** false si se cargó del teléfono y aún no se ha cruzado con la cola (sección 6.1). */
  reconciliado: boolean

  /** El de memoria del usuario o, si no hay, la copia del teléfono (sin mirar la caducidad). */
  cargar: (usuarioId: number) => EjercicioEnCurso | null
  /** Empieza de cero (un ejercicio o una superserie). Sustituye (y borra del teléfono) cualquier otro. */
  empezar: (e: Empezar) => void
  actualizarSerie: (serieNum: number, cambios: Partial<Pick<ActiveSet, 'peso' | 'repeticiones' | 'rir'>>) => void
  /** Peso elegido a mano sin dato previo: a todas las series que faltan. */
  ponerPesoATodas: (peso: number) => void
  /** Llegó «la última vez» del ejercicio `indice` tras empezar sin dato: se aplica a las que faltan. */
  aplicarDato: (u: Extract<EjercicioEnCurso['ultima_vez'], { tipo: 'dato' }>, indice?: number) => void
  /** Condición 1: completa la serie, la deja en `registrando`, arranca el descanso y escribe ya. */
  marcarSerie: (serieNum: number, cuerpo: CuerpoSerie, nombre: string) => void
  /** 6.1: el del turno queda en espera sin marcar nada. Solo si `puedeSaltarTurno`. */
  saltarTurno: () => void
  confirmarRegistro: (idCliente: string) => void
  /** Ni la cola ni el servidor la guardaron: vuelve a no completada. */
  deshacerSerie: (idCliente: string) => void
  /** Serie de la cola que la copia no tenía (red de seguridad, 6.1). */
  adoptarSerie: (s: SeriePendiente) => void
  iniciarDescanso: (tipo: 'aproximacion' | 'serie', segundos: number) => void
  /** Fin (o «Saltar») del descanso. Tras el de aproximación, la siguiente o las efectivas. */
  finDescanso: (totalAproximaciones: number) => void
  pasarAEfectivas: () => void
  entrarEnPantalla: () => void
  salirDePantalla: () => void
  /**
   * Ejercicios borrados de la rutina (D10): salen de la superserie y el otro sigue solo; si no
   * queda ninguno, se descarta. Las series no se tocan (siguen en el historial por nombre).
   */
  quitarEjercicios: (ejercicioIds: number[]) => void
  /** Borra el de memoria y la copia del teléfono (no toca las series). */
  descartar: (usuarioId?: number) => void
  /** Borra solo la memoria (lo que pierde la app cuando iOS la mata). */
  resetWorkout: () => void
}

let temporizador: ReturnType<typeof setTimeout> | null = null
let pendiente = false

const cancelarGuardado = () => {
  if (temporizador) clearTimeout(temporizador)
  temporizador = null
  pendiente = false
}

/** Escribe ya lo que haya pendiente (o la copia actual si `forzar`). */
export function guardarYa(forzar = false) {
  const hay = pendiente
  cancelarGuardado()
  const f = useWorkoutStore.getState().enCurso
  if (f && f.tocado && (hay || forzar)) guardarEnCurso(f)
}

const guardarLuego = () => {
  pendiente = true
  if (temporizador) clearTimeout(temporizador)
  temporizador = setTimeout(() => guardarYa(), ESPERA_GUARDADO_MS)
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') guardarYa() })
  window.addEventListener('pagehide', () => guardarYa())
}

/** Un ejercicio recién empezado: en aproximación, con las series de «la última vez». */
function ejercicioNuevo(d: DatosEjercicio, ahora: number): EjercicioDeLaFoto {
  const u = d.ultimaVez
  return {
    ejercicio: d.ejercicio,
    total_series: d.totalSeries,
    descanso_s: d.descansoS,
    rir_objetivo: d.rirObjetivo,
    iniciado_en: ahora,
    ultima_vez: d.ultimaVez,
    fase: 'warmup',
    aproximacion: 0,
    peso_sin_dato: d.ultimaVez.tipo === 'sin-datos',
    series: buildSets(d.totalSeries, u.tipo === 'dato' ? u.peso : 0, u.tipo === 'dato' ? u.reps : 10, d.rirObjetivo),
    registrando: [],
  }
}

/** Índice del ejercicio que cumple `cond`, o 0 (el del primer nivel) si ninguno. */
const indiceDe = (e: EjercicioEnCurso, cond: (ej: EjercicioDeLaFoto) => boolean) => Math.max(0, ejerciciosDe(e).findIndex(cond))

/** Cambia el ejercicio del turno a partir de cómo está. */
const delTurno = (e: EjercicioEnCurso, f: (ej: EjercicioDeLaFoto) => Partial<EjercicioDeLaFoto>) =>
  cambiarEjercicio(e, e.turno, f(ejercicioDelTurno(e)))

const buildSets = (total: number, peso: number, reps: number, rirObjetivo: number[]): ActiveSet[] =>
  Array.from({ length: total }, (_, i) => ({
    serieNum: i + 1,
    peso,
    repeticiones: reps,
    rir: (rirObjetivo[i] ?? 2) as RIRLevel,
    completada: false,
  }))

export const useWorkoutStore = create<WorkoutState>()((set, get) => {
  /** Aplica un cambio del usuario: lo marca como tocado y lo escribe (ya o agrupado). */
  const cambiar = (f: (e: EjercicioEnCurso) => EjercicioEnCurso, inmediato: boolean, accion = true) => {
    const actual = get().enCurso
    if (!actual) return
    const nuevo = f(actual)
    const conAccion = accion ? { ...nuevo, tocado: true, actualizado_en: Date.now() } : nuevo
    set({ enCurso: conAccion })
    if (!conAccion.tocado) return
    if (inmediato) guardarYa(true)
    else guardarLuego()
  }

  return {
    enCurso: null,
    reconciliado: true,

    cargar: (usuarioId) => {
      const m = get().enCurso
      if (m && m.usuario_id === usuarioId) return m
      const d = leerEnCurso(usuarioId)
      if (d) set({ enCurso: d, reconciliado: false })
      return d
    },

    empezar: (e) => {
      cancelarGuardado()
      borrarEnCurso(e.usuarioId)
      const ahora = Date.now()
      const otros = e.superserie ?? []
      set({
        reconciliado: true,
        enCurso: {
          version: VERSION_EN_CURSO,
          usuario_id: e.usuarioId,
          rutina_id: e.rutinaId === undefined || e.rutinaId === null ? '' : String(e.rutinaId),
          ...ejercicioNuevo(e, ahora),
          actualizado_en: ahora,
          en_pantalla: true,
          tocado: false,
          descanso: null,
          // Un ejercicio suelto = superserie de 1 (superseries.md, 4.2).
          ...(otros.length > 0 ? formarSuperserie(otros.map((d) => ejercicioNuevo(d, ahora))) : superserieDeUno()),
        },
      })
    },

    actualizarSerie: (serieNum, cambios) => cambiar((e) => delTurno(e, (ej) => ({
      series: ej.series.map((s) => (s.serieNum === serieNum ? { ...s, ...cambios } : s)),
    })), false),

    ponerPesoATodas: (peso) => cambiar((e) => delTurno(e, (ej) => ({
      peso_sin_dato: false, series: ej.series.map((s) => (s.completada ? s : { ...s, peso })),
    })), false),

    aplicarDato: (u, indice = 0) => cambiar((e) => cambiarEjercicio(e, indice, {
      peso_sin_dato: false, ultima_vez: u,
      series: ejerciciosDe(e)[indice].series.map((s) => (s.completada ? s : { ...s, peso: u.peso, repeticiones: u.reps })),
    }), true, false),

    marcarSerie: (serieNum, cuerpo, nombre) => cambiar((e) => {
      const ahora = Date.now()
      const ej = ejercicioDelTurno(e)
      const marcada = delTurno(e, (x) => ({
        series: x.series.map((s) => (s.serieNum === serieNum ? { ...s, completada: true, idCliente: cuerpo.id_cliente } : s)),
        registrando: [...x.registrando.filter((r) => r.serieNum !== serieNum), { serieNum, nombre, cuerpo }],
      }))
      // Superserie: sin descanso entre A y B; el de la ronda al cerrarla (D5, 6.1).
      if (esSuperserie(e)) return alCompletar(marcada, ahora)
      return { ...marcada, descanso: { tipo: 'serie', inicio_en: ahora, fin_en: ahora + ej.descanso_s * 1000 } }
    }, true),

    saltarTurno: () => {
      const e = get().enCurso
      if (!e || !puedeSaltarTurno(e)) return
      cambiar((x) => alSaltar(x, Date.now()), true)
    },

    confirmarRegistro: (idCliente) => cambiar((e) => {
      const i = indiceDe(e, (ej) => ej.registrando.some((r) => r.cuerpo.id_cliente === idCliente))
      return cambiarEjercicio(e, i, { registrando: ejerciciosDe(e)[i].registrando.filter((r) => r.cuerpo.id_cliente !== idCliente) })
    }, true, false),

    deshacerSerie: (idCliente) => cambiar((e) => {
      const i = indiceDe(e, (ej) => ej.series.some((s) => s.idCliente === idCliente) || ej.registrando.some((r) => r.cuerpo.id_cliente === idCliente))
      const ej = ejerciciosDe(e)[i]
      return alDeshacer({
        ...cambiarEjercicio(e, i, {
          series: ej.series.map((s) => (s.idCliente === idCliente ? { ...s, completada: false, idCliente: undefined } : s)),
          registrando: ej.registrando.filter((r) => r.cuerpo.id_cliente !== idCliente),
        }),
        descanso: null,
      }, i)
    }, true),

    adoptarSerie: (p) => cambiar((e) => {
      if (ejerciciosDe(e).some((ej) => ej.series.some((s) => s.idCliente === p.id_cliente))) return e
      const i = indiceDe(e, (ej) => ej.ejercicio.id === p.cuerpo.ejercicio_id)
      const ej = ejerciciosDe(e)[i]
      const libre = ej.series.find((s) => !s.completada)
      if (!libre) return e
      const c = p.cuerpo
      return cambiarEjercicio(e, i, {
        series: ej.series.map((s) => (s.serieNum === libre.serieNum ? {
          ...s, completada: true, idCliente: p.id_cliente,
          peso: parseFloat(String(c.anotaciones)) || s.peso,
          repeticiones: parseInt(c.repeticiones) || s.repeticiones,
          rir: c.rir as RIRLevel,
        } : s)),
      })
    }, true),

    iniciarDescanso: (tipo, segundos) => cambiar((e) => {
      const ahora = Date.now()
      return { ...e, descanso: { tipo, inicio_en: ahora, fin_en: ahora + segundos * 1000 } }
    }, true),

    finDescanso: (totalAproximaciones) => cambiar((e) => {
      if (e.descanso?.tipo === 'aproximacion') {
        const siguiente = ejercicioDelTurno(e).aproximacion + 1
        return siguiente < totalAproximaciones
          ? { ...delTurno(e, () => ({ aproximacion: siguiente })), descanso: null }
          : alTerminarAproximacion({ ...delTurno(e, () => ({ fase: 'workout' })), descanso: null })
      }
      return { ...e, descanso: null }
    }, true),

    // D7: terminadas las de A, las aproximaciones de B; luego la ronda 1.
    pasarAEfectivas: () => cambiar((e) => alTerminarAproximacion({ ...delTurno(e, () => ({ fase: 'workout' })), descanso: null }), true),

    entrarEnPantalla: () => cambiar((e) => ({ ...e, en_pantalla: true }), true, false),

    salirDePantalla: () => cambiar((e) => ({ ...e, en_pantalla: false }), true, false),

    quitarEjercicios: (ids) => {
      const e = get().enCurso
      if (!e) return
      let g: EjercicioEnCurso | null = e
      for (let i = ejerciciosDe(e).length - 1; i >= 0 && g; i--) {
        if (ids.includes(ejerciciosDe(e)[i].ejercicio.id)) g = quitarDeLaSuperserie(g, i)
      }
      if (!g) get().descartar(e.usuario_id)
      else if (g !== e) cambiar(() => g!, true, false)
    },

    descartar: (usuarioId) => {
      cancelarGuardado()
      const id = usuarioId ?? get().enCurso?.usuario_id
      if (id !== undefined) borrarEnCurso(id)
      if (usuarioId === undefined || get().enCurso?.usuario_id === usuarioId) set({ enCurso: null, reconciliado: true })
    },

    resetWorkout: () => {
      cancelarGuardado()
      set({ enCurso: null, reconciliado: true })
    },
  }
})
