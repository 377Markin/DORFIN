/**
 * Ejercicio en curso (docs/arquitectura/ejercicio-en-curso.md).
 *
 * El estado vive en memoria y se copia al teléfono (localStorage, src/lib/ejercicioEnCurso.ts)
 * en cuanto hay alguna acción (`tocado`). Las acciones discretas (serie completada, descanso,
 * fase) escriben al momento; los cambios de peso/reps/RIR se agrupan (ESPERA_GUARDADO_MS) y se
 * escriben ya si la app pasa a segundo plano. El descanso guarda su hora de fin: lo que queda se
 * calcula (segundosRestantes), no se descuenta.
 */
import { create } from 'zustand'
import type { ActiveSet, Exercise, RIRLevel } from '@/types'
import type { CuerpoSerie, SeriePendiente } from '@/lib/sync/cola'
import {
  VERSION_EN_CURSO, borrarEnCurso, guardarEnCurso, leerEnCurso, superserieDeUno,
  type EjercicioEnCurso,
} from '@/lib/ejercicioEnCurso'

export const ESPERA_GUARDADO_MS = 400

interface Empezar {
  usuarioId: number
  rutinaId: unknown
  ejercicio: Exercise
  totalSeries: number
  descansoS: number
  rirObjetivo: number[]
  ultimaVez: EjercicioEnCurso['ultima_vez']
}

interface WorkoutState {
  enCurso: EjercicioEnCurso | null
  /** false si se cargó del teléfono y aún no se ha cruzado con la cola (sección 6.1). */
  reconciliado: boolean

  /** El de memoria del usuario o, si no hay, la copia del teléfono (sin mirar la caducidad). */
  cargar: (usuarioId: number) => EjercicioEnCurso | null
  /** Empieza de cero. Sustituye (y borra del teléfono) cualquier otro. */
  empezar: (e: Empezar) => void
  actualizarSerie: (serieNum: number, cambios: Partial<Pick<ActiveSet, 'peso' | 'repeticiones' | 'rir'>>) => void
  /** Peso elegido a mano sin dato previo: a todas las series que faltan. */
  ponerPesoATodas: (peso: number) => void
  /** Llegó «la última vez» tras empezar sin dato: se aplica a las que faltan. */
  aplicarDato: (u: Extract<EjercicioEnCurso['ultima_vez'], { tipo: 'dato' }>) => void
  /** Condición 1: completa la serie, la deja en `registrando`, arranca el descanso y escribe ya. */
  marcarSerie: (serieNum: number, cuerpo: CuerpoSerie, nombre: string) => void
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
      const u = e.ultimaVez
      set({
        reconciliado: true,
        enCurso: {
          version: VERSION_EN_CURSO,
          usuario_id: e.usuarioId,
          rutina_id: e.rutinaId === undefined || e.rutinaId === null ? '' : String(e.rutinaId),
          ejercicio: e.ejercicio,
          total_series: e.totalSeries,
          descanso_s: e.descansoS,
          rir_objetivo: e.rirObjetivo,
          iniciado_en: ahora,
          ultima_vez: e.ultimaVez,
          actualizado_en: ahora,
          en_pantalla: true,
          tocado: false,
          fase: 'warmup',
          aproximacion: 0,
          peso_sin_dato: e.ultimaVez.tipo === 'sin-datos',
          series: buildSets(e.totalSeries, u.tipo === 'dato' ? u.peso : 0, u.tipo === 'dato' ? u.reps : 10, e.rirObjetivo),
          registrando: [],
          descanso: null,
          ...superserieDeUno(), // un ejercicio suelto = superserie de 1 (superseries.md, 4.2)
        },
      })
    },

    actualizarSerie: (serieNum, cambios) => cambiar((e) => ({
      ...e, series: e.series.map((s) => (s.serieNum === serieNum ? { ...s, ...cambios } : s)),
    }), false),

    ponerPesoATodas: (peso) => cambiar((e) => ({
      ...e, peso_sin_dato: false, series: e.series.map((s) => (s.completada ? s : { ...s, peso })),
    }), false),

    aplicarDato: (u) => cambiar((e) => ({
      ...e, peso_sin_dato: false, ultima_vez: u,
      series: e.series.map((s) => (s.completada ? s : { ...s, peso: u.peso, repeticiones: u.reps })),
    }), true, false),

    marcarSerie: (serieNum, cuerpo, nombre) => cambiar((e) => {
      const ahora = Date.now()
      return {
        ...e,
        series: e.series.map((s) => (s.serieNum === serieNum ? { ...s, completada: true, idCliente: cuerpo.id_cliente } : s)),
        registrando: [...e.registrando.filter((r) => r.serieNum !== serieNum), { serieNum, nombre, cuerpo }],
        descanso: { tipo: 'serie', inicio_en: ahora, fin_en: ahora + e.descanso_s * 1000 },
      }
    }, true),

    confirmarRegistro: (idCliente) => cambiar((e) => ({
      ...e, registrando: e.registrando.filter((r) => r.cuerpo.id_cliente !== idCliente),
    }), true, false),

    deshacerSerie: (idCliente) => cambiar((e) => ({
      ...e,
      series: e.series.map((s) => (s.idCliente === idCliente ? { ...s, completada: false, idCliente: undefined } : s)),
      registrando: e.registrando.filter((r) => r.cuerpo.id_cliente !== idCliente),
      descanso: null,
    }), true),

    adoptarSerie: (p) => cambiar((e) => {
      if (e.series.some((s) => s.idCliente === p.id_cliente)) return e
      const libre = e.series.find((s) => !s.completada)
      if (!libre) return e
      const c = p.cuerpo
      return {
        ...e,
        series: e.series.map((s) => (s.serieNum === libre.serieNum ? {
          ...s, completada: true, idCliente: p.id_cliente,
          peso: parseFloat(String(c.anotaciones)) || s.peso,
          repeticiones: parseInt(c.repeticiones) || s.repeticiones,
          rir: c.rir as RIRLevel,
        } : s)),
      }
    }, true),

    iniciarDescanso: (tipo, segundos) => cambiar((e) => {
      const ahora = Date.now()
      return { ...e, descanso: { tipo, inicio_en: ahora, fin_en: ahora + segundos * 1000 } }
    }, true),

    finDescanso: (totalAproximaciones) => cambiar((e) => {
      if (e.descanso?.tipo === 'aproximacion') {
        const siguiente = e.aproximacion + 1
        return siguiente < totalAproximaciones
          ? { ...e, descanso: null, aproximacion: siguiente }
          : { ...e, descanso: null, fase: 'workout' }
      }
      return { ...e, descanso: null }
    }, true),

    pasarAEfectivas: () => cambiar((e) => ({ ...e, descanso: null, fase: 'workout' }), true),

    entrarEnPantalla: () => cambiar((e) => ({ ...e, en_pantalla: true }), true, false),

    salirDePantalla: () => cambiar((e) => ({ ...e, en_pantalla: false }), true, false),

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
