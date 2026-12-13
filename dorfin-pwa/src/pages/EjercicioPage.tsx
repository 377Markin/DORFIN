import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { useParams, useLocation, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { ChevronLeft, Check, ChevronUp, ChevronDown, Zap, SkipForward } from 'lucide-react'
import { useUltimoLog, useExercise } from '@/lib/hooks'
import { useQuery, useIsRestoring } from '@tanstack/react-query'
import { trainingLogsApi } from '@/lib/api'
import { useWorkoutStore } from '@/lib/stores/workoutStore'
import { Skeleton } from '@/components/shared'
import { EstadoSeries, AVISO_MS } from '@/components/shared/SeriesPendientes'
import { TemporizadorDescanso, useSegundosRestantes } from '@/components/shared/TemporizadorDescanso'
import { registrarSerie, estadoDeSerie, useColaStore, refrescarCola, cuerpoSerie } from '@/lib/sync'
import { estadoConsulta, resolverUltimaVez, type UltimaVez } from '@/lib/ultimaVez'
import { useAuthStore } from '@/lib/stores/authStore'
import { caducado, esElMismo, serieActual } from '@/lib/ejercicioEnCurso'
import { cruzarConLaCola } from '@/lib/cruceConLaCola'
import toast from 'react-hot-toast'
import type { Exercise, RIRLevel } from '@/types'

const RIR_OPTIONS = [
  { value: 0 as RIRLevel, label: 'RIR 0', color: 'text-red-400', ring: 'border-red-400', bg: 'bg-red-400' },
  { value: 1 as RIRLevel, label: 'RIR 1', color: 'text-orange-400', ring: 'border-orange-400', bg: 'bg-orange-400' },
  { value: 2 as RIRLevel, label: 'RIR 2-3', color: 'text-dorfin-green', ring: 'border-dorfin-green', bg: 'bg-dorfin-green' },
  { value: 4 as RIRLevel, label: 'RIR 4+', color: 'text-blue-400', ring: 'border-blue-400', bg: 'bg-blue-400' },
]

const WARMUP_SETS = [
  { pct: 0.20, reps: 5, label: 'Serie 1' },
  { pct: 0.50, reps: 3, label: 'Serie 2' },
  { pct: 0.70, reps: 2, label: 'Serie 3' },
  { pct: 0.85, reps: 1, label: 'Serie 4' },
]

function RIRSelector({ value, onChange }: { value: RIRLevel; onChange: (v: RIRLevel) => void }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {RIR_OPTIONS.map((opt) => (
        <motion.button key={opt.value} whileTap={{ scale: 0.92 }} onClick={() => onChange(opt.value)}
          className={`flex flex-col items-center gap-1.5 p-3 rounded-xl border-2 transition-all ${value === opt.value ? `${opt.ring} ${opt.bg}/10` : 'border-dorfin-border'}`}>
          <div className={`w-3 h-3 rounded-full ${opt.bg}`} />
          <span className={`text-xs font-bold ${value === opt.value ? opt.color : 'text-dorfin-faint'}`}>{opt.label}</span>
        </motion.button>
      ))}
    </div>
  )
}

/** Cada cuánto se repite el paso al mantener pulsado «+» o «−». */
const REPETIR_CADA_MS = 120
/** Red de seguridad: si nunca llega el fin del toque, deja de repetir pasado este tiempo. */
const LIMITE_MANTENER_MS = 10_000
/** 33,3 − 2,5 da 30.799999999999997 en coma flotante: cada paso se deja en 2 decimales. */
const redondear2 = (x: number) => Math.round(x * 100) / 100

function NumericStepper({ label, value, onChange, step = 1, min = 0, vacio = false }: {
  label: string; value: number; onChange: (v: number) => void; step?: number; min?: number
  /** Sin valor conocido: muestra «—» (p. ej. peso sin datos guardados y sin conexión). */
  vacio?: boolean
}) {
  const interval = useRef<ReturnType<typeof setInterval> | null>(null)
  const [editing, setEditing] = useState(false)
  const [inputVal, setInputVal] = useState(String(value))

  const pararRef = useRef(() => {
    if (interval.current) clearInterval(interval.current)
    interval.current = null
  })
  const stopHold = pararRef.current

  // iOS puede no avisar del fin del toque (llamada, cambio de app…): se para al ocultarse la
  // página, al perder el foco la ventana y al desmontar.
  useEffect(() => {
    const parar = pararRef.current
    const alCambiarVisibilidad = () => { if (document.visibilityState === 'hidden') parar() }
    document.addEventListener('visibilitychange', alCambiarVisibilidad)
    window.addEventListener('blur', parar)
    return () => {
      parar()
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
      window.removeEventListener('blur', parar)
    }
  }, [])

  /**
   * Un paso al pulsar y otro cada REPETIR_CADA_MS mientras siga pulsado. El valor se acumula
   * aquí (no el `value` del momento de pulsar, #41) y se usa el `onChange` del momento de pulsar:
   * un gesto es una sola elección (con peso sin dato, cada paso va a todas las series que faltan).
   */
  const startHold = (delta: number) => {
    stopHold()
    const cambiar = onChange
    let actual = value
    const paso = () => {
      const siguiente = redondear2(Math.max(min, actual + delta))
      if (siguiente === actual) return
      actual = siguiente
      cambiar(siguiente)
    }
    paso()
    const inicio = Date.now()
    interval.current = setInterval(() => {
      if (Date.now() - inicio > LIMITE_MANTENER_MS) stopHold()
      else paso()
    }, REPETIR_CADA_MS)
  }

  const commitEdit = () => {
    const parsed = parseFloat(inputVal)
    if (!isNaN(parsed)) onChange(Math.max(min, parsed))
    setEditing(false)
  }

  return (
    <div className="bg-dorfin-surface rounded-2xl p-4 border border-dorfin-border">
      <p className="text-dorfin-muted text-xs font-medium tracking-widest uppercase mb-3 text-center">{label}</p>
      <div className="flex items-center gap-4">
        <motion.button whileTap={{ scale: 0.88 }} aria-label={`Bajar ${label}`}
          onPointerDown={() => startHold(-step)}
          onPointerUp={stopHold} onPointerLeave={stopHold} onPointerCancel={stopHold} onLostPointerCapture={stopHold}
          onContextMenu={(e) => e.preventDefault()}
          className="touch-none select-none [-webkit-touch-callout:none] w-14 h-14 rounded-2xl bg-dorfin-green flex items-center justify-center shadow-glow-sm">
          <ChevronDown size={22} className="text-dorfin-bg" strokeWidth={3} />
        </motion.button>
        <div className="flex-1 text-center">
          {editing ? (
            <input
              type="number"
              value={inputVal}
              onChange={e => setInputVal(e.target.value)}
              onBlur={commitEdit}
              onKeyDown={e => e.key === 'Enter' && commitEdit()}
              className="w-full text-center font-display text-5xl text-dorfin-text bg-transparent border-b-2 border-dorfin-green outline-none"
              autoFocus
            />
          ) : (
            <span
              className="font-display text-5xl text-dorfin-text cursor-pointer"
              onClick={() => { setInputVal(vacio ? '' : String(value)); setEditing(true) }}
            >
              {vacio ? '—' : value}
            </span>
          )}
        </div>
        <motion.button whileTap={{ scale: 0.88 }} aria-label={`Subir ${label}`}
          onPointerDown={() => startHold(step)}
          onPointerUp={stopHold} onPointerLeave={stopHold} onPointerCancel={stopHold} onLostPointerCapture={stopHold}
          onContextMenu={(e) => e.preventDefault()}
          className="touch-none select-none [-webkit-touch-callout:none] w-14 h-14 rounded-2xl bg-dorfin-green flex items-center justify-center shadow-glow-sm">
          <ChevronUp size={22} className="text-dorfin-bg" strokeWidth={3} />
        </motion.button>
      </div>
    </div>
  )
}

// Redondea al múltiplo de 2.5 más cercano
function roundTo2_5(val: number): number {
  return Math.round(val / 2.5) * 2.5
}

type Phase = 'warmup' | 'workout'

export default function EjercicioPage() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const usuarioId = useAuthStore((s) => (s.isAuthenticated ? s.user?.id : undefined))

  const stateExercise = location.state?.exercise as Exercise | undefined
  const { data: fetchedExercise } = useExercise(stateExercise ? null : Number(id))
  const exercise = stateExercise ?? fetchedExercise
  const rutinaIdRuta = location.state?.rutinaId

  const qUltimo = useUltimoLog(exercise?.id ?? null)
  const [guardando, setGuardando] = useState(false)

  // El ejercicio en curso (docs/arquitectura/ejercicio-en-curso.md): en memoria y copiado al
  // teléfono. `propio` es el de esta pantalla; si es otro (o ninguno), aún no se ha decidido.
  const enCurso = useWorkoutStore((s) => s.enCurso)
  const reconciliado = useWorkoutStore((s) => s.reconciliado)
  const propio = enCurso && exercise && enCurso.usuario_id === usuarioId && esElMismo(enCurso, exercise.id, rutinaIdRuta)
    ? enCurso : null

  const TOTAL_SERIES: number = propio?.total_series ?? location.state?.series ?? 4
  const DESCANSO: number = propio?.descanso_s ?? location.state?.descanso ?? 90
  const rirObjetivo: number[] = propio?.rir_objetivo ?? location.state?.rir_objetivo ?? []

  const phase: Phase = propio?.fase ?? 'warmup'
  const warmupIndex = propio?.aproximacion ?? 0
  const descanso = propio?.descanso ?? null
  const warmupResting = descanso?.tipo === 'aproximacion'
  const restTimerActive = descanso !== null
  const restSecondsLeft = useSegundosRestantes(descanso)
  const currentSerie = propio ? serieActual(propio) : 1
  const pesoSinDato = propio?.peso_sin_dato ?? false

  // Busca último log por nombre para compartir historial entre días
  const qNombre = useQuery({
    queryKey: ['ultimo-log-nombre', exercise?.nombre],
    staleTime: 0,
    queryFn: async () => {
      if (!exercise?.nombre) return null
      const historial = await trainingLogsApi.getHistorialPorNombre(exercise.nombre)
      if (!historial.logs || historial.logs.length === 0) return null
      return historial.logs[historial.logs.length - 1]
    },
    enabled: !!exercise?.nombre,
  })
  const restaurando = useIsRestoring()

  // Series de este ejercicio que siguen en la cola del teléfono y son de antes de empezarlo
  // (las de este ejercicio en curso nunca cuentan como «la última vez»).
  const apertura = useRef(Date.now())
  const colaCargada = useColaStore((s) => s.cargada)
  const pendientes = useColaStore((s) => s.pendientes)
  useEffect(() => { void refrescarCola() }, [])
  const desde = propio?.iniciado_en ?? apertura.current
  const enColaPrevia = exercise
    ? pendientes.filter((p) => p.cuerpo.ejercicio_id === exercise.id && p.creada_en < desde).slice(-1)[0]
    : undefined

  // Lo que se sabe ahora de «la última vez» (docs/arquitectura/lectura-offline.md, sección 6).
  const ultimaVezViva = resolverUltimaVez({
    restaurando, colaCargada, enCola: enColaPrevia,
    porNombre: estadoConsulta(qNombre), porId: estadoConsulta(qUltimo),
  })
  // Con un ejercicio en curso, la congelada al empezar: la de la sesión anterior (5.3).
  const ultimaVez: UltimaVez = propio ? propio.ultima_vez : ultimaVezViva
  const lastPeso = ultimaVez.tipo === 'dato' ? ultimaVez.peso : 0

  // Series de aproximación calculadas
  const warmupSets = WARMUP_SETS.map(s => ({
    ...s,
    peso: lastPeso > 0 ? roundTo2_5(lastPeso * s.pct) : 0,
  }))

  const currentWarmup = warmupSets[warmupIndex] ?? warmupSets[warmupSets.length - 1]
  const currentSet = propio?.series.find((s) => s.serieNum === currentSerie)
  const completedCount = propio?.series.filter((s) => s.completada).length ?? 0
  const allDone = completedCount >= TOTAL_SERIES

  // Al entrar: se retoma el de esta pantalla (memoria o teléfono) o, si no hay, se empieza de cero
  // en cuanto se sabe «la última vez». Antes de pintar, para no enseñar la serie 1 un instante.
  const iniciado = useRef(false)
  useLayoutEffect(() => {
    if (!exercise || usuarioId === undefined || iniciado.current) return
    const st = useWorkoutStore.getState()
    const f = st.cargar(usuarioId)
    if (f && esElMismo(f, exercise.id, rutinaIdRuta) && !caducado(f)) { iniciado.current = true; return }
    if (ultimaVezViva.tipo === 'cargando') return
    iniciado.current = true
    st.empezar({
      usuarioId, rutinaId: rutinaIdRuta, ejercicio: exercise,
      totalSeries: location.state?.series ?? 4, descansoS: location.state?.descanso ?? 90,
      rirObjetivo: location.state?.rir_objetivo ?? [], ultimaVez: ultimaVezViva,
    })
  }, [exercise, usuarioId, ultimaVezViva.tipo])

  // Restaurado del teléfono: se cruza con la cola (6.1).
  useEffect(() => {
    if (propio && !reconciliado && usuarioId !== undefined) void cruzarConLaCola(usuarioId)
  }, [propio !== null, reconciliado, usuarioId])

  // Mientras la pantalla está montada, `en_pantalla`; al salir dentro de la app, false (D3, D7).
  const idPropio = propio ? `${propio.ejercicio.id}-${propio.rutina_id}-${propio.iniciado_en}` : null
  useEffect(() => {
    if (!idPropio) return
    useWorkoutStore.getState().entrarEnPantalla()
    return () => useWorkoutStore.getState().salirDePantalla()
  }, [idPropio])

  // Empezó sin red y sin copia («peso sin dato»): si llega el dato y aún no has puesto el peso, se
  // aplica a las series que faltan. En ese estado no hay series efectivas completadas, así que el
  // dato no puede venir de este ejercicio en curso.
  useEffect(() => {
    if (propio?.peso_sin_dato && ultimaVezViva.tipo === 'dato') useWorkoutStore.getState().aplicarDato(ultimaVezViva)
  }, [propio?.peso_sin_dato, ultimaVezViva.tipo, ultimaVezViva.tipo === 'dato' ? ultimaVezViva.peso : null])

  /** Al elegir el peso a mano cuando no había dato: se aplica también a las series que faltan. */
  const cambiarPeso = (v: number) => {
    if (pesoSinDato) useWorkoutStore.getState().ponerPesoATodas(v)
    else useWorkoutStore.getState().actualizarSerie(currentSerie, { peso: v })
  }

  const volverALaRutina = (completado: boolean) =>
    navigate(`/rutinas/${propio?.rutina_id || rutinaIdRuta}`, completado ? { state: { ejercicioCompletado: exercise?.id }, replace: true } : { replace: true })

  /** Fin (o «Saltar») del descanso. Tras el de la última serie, de vuelta a la rutina. */
  const terminarDescanso = () => {
    const tipo = useWorkoutStore.getState().enCurso?.descanso?.tipo
    useWorkoutStore.getState().finDescanso(WARMUP_SETS.length)
    if (tipo === 'serie' && allDone) volverALaRutina(true)
  }

  // El descanso acaba por la hora de fin: también si terminó con la app cerrada o en segundo plano.
  useEffect(() => {
    if (descanso && restSecondsLeft === 0) terminarDescanso()
  }, [descanso?.fin_en, restSecondsLeft === 0])

  const handleCompleteWarmup = () => {
    useWorkoutStore.getState().iniciarDescanso('aproximacion', 60)
  }

  const handleSkipWarmup = () => {
    useWorkoutStore.getState().pasarAEfectivas()
  }

  // La serie se guarda primero en la copia del ejercicio en curso y, en el mismo paso, en la cola
  // del teléfono con el mismo id_cliente (ejercicio-en-curso.md 6.1); se envía en segundo plano.
  const handleCompleteSet = async () => {
    if (!propio || !currentSet || !exercise || guardando) return
    if (pesoSinDato) {
      toast('Indica el peso de la serie: sin conexión no hay datos guardados de este ejercicio.', { icon: '⚖️', id: 'peso-sin-dato' })
      return
    }
    const datos = {
      ejercicio_id: exercise.id,
      series: 1,
      repeticiones: String(currentSet.repeticiones),
      rir: currentSet.rir,
      descanso: `${DESCANSO}s`,
      anotaciones: String(currentSet.peso),
    }
    const cuerpo = cuerpoSerie(datos)
    const idCliente = cuerpo.id_cliente
    useWorkoutStore.getState().marcarSerie(currentSet.serieNum, cuerpo, exercise.nombre) // copia escrita ya
    setGuardando(true)
    try {
      await registrarSerie(exercise.nombre, datos, cuerpo)
    } catch {
      // Ni el teléfono ni el servidor pudieron guardarla: no se marca como hecha.
      useWorkoutStore.getState().deshacerSerie(idCliente)
      toast.error('No se pudo guardar la serie. Inténtalo de nuevo.')
      return
    } finally {
      setGuardando(false)
    }
    useWorkoutStore.getState().confirmarRegistro(idCliente)

    // Aviso: si el servidor confirma enseguida, como antes; si no, queda guardada en el teléfono.
    setTimeout(() => {
      if (estadoDeSerie(idCliente, useColaStore.getState()) === 'sincronizada') toast.success('¡Serie registrada! 💪')
      else toast('Serie guardada en el teléfono · se sincronizará sola', { icon: '📱' })
    }, AVISO_MS)
  }

  if (!exercise) {
    return (
      <div className="min-h-dvh bg-dorfin-bg px-5 pt-cabecera">
        <Skeleton className="h-8 w-40 mb-4" />
        <Skeleton className="h-20 w-full mb-4" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  return (
    <div className="min-h-dvh bg-dorfin-bg pb-nav-alto">
      <div className="px-5 pt-cabecera pb-2">
        <button
          onClick={() => volverALaRutina(false)}
          className="flex items-center gap-2 text-dorfin-muted text-sm mb-3"
        >
          <ChevronLeft size={16} /> Volver
        </button>
        <h1 className="font-display text-4xl text-dorfin-text">{exercise.nombre.toUpperCase()}</h1>

        {/* Indicador de fase */}
        <div className="flex items-center gap-2 mt-2 mb-1">
          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
            phase === 'warmup'
              ? 'bg-orange-400/10 text-orange-400 border border-orange-400/30'
              : 'bg-dorfin-green/10 text-dorfin-green border border-dorfin-green/30'
          }`}>
            {phase === 'warmup' ? '🔥 Aproximación' : '💪 Series efectivas'}
          </span>
        </div>

        {phase === 'workout' && propio && <EstadoSeries series={propio.series} registrando={propio.registrando.map((r) => r.cuerpo.id_cliente)} />}

        {phase === 'workout' && (
          <div className="flex gap-2 mt-2">
            {Array.from({ length: TOTAL_SERIES }).map((_, i) => (
              <div key={i} className={`flex-1 h-1.5 rounded-full transition-all duration-300 ${
                i < completedCount ? 'bg-dorfin-green' : i === completedCount ? 'bg-dorfin-green/40' : 'bg-dorfin-surface'
              }`} />
            ))}
          </div>
        )}

        {phase === 'warmup' && (
          <div className="flex gap-2 mt-2">
            {warmupSets.map((_, i) => (
              <div key={i} className={`flex-1 h-1.5 rounded-full transition-all duration-300 ${
                i < warmupIndex ? 'bg-orange-400' : i === warmupIndex ? 'bg-orange-400/40' : 'bg-dorfin-surface'
              }`} />
            ))}
          </div>
        )}
      </div>

      <div className="px-5 space-y-4 mt-4">
        {/* Último log */}
        {ultimaVez.tipo === 'cargando' ? (
          <Skeleton className="h-16 w-full" />
        ) : ultimaVez.tipo === 'dato' ? (
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
            className="card border-dorfin-purple/50 p-4 text-center">
            <p className="text-dorfin-muted text-xs font-medium tracking-wide uppercase mb-1">La última vez</p>
            <p className="font-display text-xl text-dorfin-text">
              {ultimaVez.peso}KG / {ultimaVez.reps} REPS / RIR {ultimaVez.rir}
            </p>
            {ultimaVez.origen === 'cola' && (
              <p className="text-yellow-300 text-[11px] mt-1">En el teléfono · sin sincronizar</p>
            )}
          </motion.div>
        ) : ultimaVez.tipo === 'sin-datos' ? (
          <div className="card p-3 border-dashed border-yellow-300/40">
            <p className="text-yellow-300 text-xs text-center">Sin conexión · no hay datos guardados de este ejercicio</p>
          </div>
        ) : (
          <div className="card p-3 border-dashed border-dorfin-border">
            <p className="text-dorfin-faint text-xs text-center">Sin registro previo — primer intento 💪</p>
          </div>
        )}

        {/* ── FASE APROXIMACIÓN ── */}
        <AnimatePresence mode="wait">
          {propio && phase === 'warmup' && !allDone && (
            <motion.div key="warmup" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
              className="space-y-4">

              {/* Explicación solo en la primera serie */}
              {warmupIndex === 0 && (
                <div className="card p-4 border-orange-400/20 bg-orange-400/5">
                  <div className="flex items-start gap-3">
                    <Zap size={16} className="text-orange-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-orange-400 text-xs font-bold uppercase tracking-widest mb-1">Series de aproximación</p>
                      <p className="text-dorfin-muted text-xs leading-relaxed">
                        Prepara tu cuerpo antes de las series efectivas. Estas series <span className="text-dorfin-text font-medium">no se cuentan</span> en tu historial. Descansa ~1 min entre cada una.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="card p-5 space-y-4">
                <div className="text-center">
                  <p className="text-dorfin-muted text-xs tracking-widest uppercase mb-1">
                    {currentWarmup.label} de {warmupSets.length} — {Math.round(currentWarmup.pct * 100)}% del peso
                  </p>
                  <div className="flex items-center justify-center gap-4 mt-3">
                    <div className="text-center">
                      <p className="font-display text-5xl text-orange-400">
                        {lastPeso > 0 ? currentWarmup.peso : '—'}
                      </p>
                      <p className="text-dorfin-faint text-xs mt-1">kg</p>
                    </div>
                    <div className="text-dorfin-apagado text-2xl" aria-hidden="true">×</div>
                    <div className="text-center">
                      <p className="font-display text-5xl text-dorfin-text">{currentWarmup.reps}</p>
                      <p className="text-dorfin-faint text-xs mt-1">reps</p>
                    </div>
                  </div>
                  {lastPeso === 0 && (
                    <p className="text-dorfin-faint text-xs mt-3">
                      {ultimaVez.tipo === 'sin-datos'
                        ? 'Sin conexión: no hay datos guardados de este ejercicio. Usa un peso con el que te sientas cómodo'
                        : 'Sin registro previo — usa un peso ligero con el que te sientas cómodo'}
                    </p>
                  )}
                </div>

                {/* Tabla resumen de todas las series */}
                <div className="border-t border-dorfin-border pt-4">
                  <p className="text-dorfin-muted text-xs uppercase tracking-widest mb-3">Plan completo</p>
                  <div className="space-y-2">
                    {warmupSets.map((s, i) => (
                      // Sin opacidad (sección 10.2): la serie actual va recuadrada en naranja; las
                      // hechas, con check y tachadas; las siguientes, con sus colores normales.
                      <div key={i} className={`flex items-center justify-between p-2 rounded-xl border transition-colors ${
                        i === warmupIndex ? 'bg-orange-400/10 border-orange-400/30' : 'border-transparent'
                      }`}>
                        <div className="flex items-center gap-2">
                          {i < warmupIndex
                            ? <><Check size={14} className="text-orange-400" aria-hidden="true" /><span className="sr-only">Hecha:</span></>
                            : <div className={`w-3.5 h-3.5 rounded-full border-2 ${i === warmupIndex ? 'border-orange-400' : 'border-dorfin-border'}`} />
                          }
                          <span className={`text-xs ${i < warmupIndex ? 'text-dorfin-faint line-through' : 'text-dorfin-muted'}`}>{s.label}</span>
                        </div>
                        <span className={`text-xs font-medium ${i < warmupIndex ? 'text-dorfin-faint line-through' : 'text-dorfin-text'}`}>
                          {lastPeso > 0 ? `${s.peso} kg` : '—'} × {s.reps} reps
                        </span>
                        <span className="text-dorfin-faint text-[10px]">{Math.round(s.pct * 100)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Botones */}
              <motion.button whileTap={{ scale: 0.97 }} onClick={handleCompleteWarmup}
                disabled={warmupResting}
                className="btn-primary w-full flex items-center justify-center gap-3 !py-5 !text-lg !bg-orange-400 hover:!bg-orange-300"
                style={{ backgroundColor: '#fb923c' }}
              >
                <Check size={22} strokeWidth={3} />
                {warmupIndex < warmupSets.length - 1 ? 'Listo — siguiente aproximación' : 'Listo — pasar a series efectivas'}
              </motion.button>

              <button onClick={handleSkipWarmup}
                className="w-full flex items-center justify-center gap-2 text-dorfin-muted text-sm py-3 hover:text-dorfin-text transition-colors">
                <SkipForward size={16} /> Saltar aproximación
              </button>
            </motion.div>
          )}

          {/* ── FASE EFECTIVA ── */}
          {propio && phase === 'workout' && !allDone && currentSet && (
            <motion.div key="workout" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
              className="card p-5 space-y-4">
              <div className="text-center">
                <p className="text-dorfin-muted text-xs tracking-widest uppercase mb-1">Serie</p>
                <p className="font-display text-5xl text-dorfin-text">
                  {currentSerie} <span className="text-dorfin-faint text-2xl">de {TOTAL_SERIES}</span>
                </p>
              </div>
              <NumericStepper label="Peso (KG)" value={currentSet.peso} vacio={pesoSinDato} step={2.5} onChange={cambiarPeso} />
              <NumericStepper label="Repeticiones" value={currentSet.repeticiones} min={1} onChange={(v) => useWorkoutStore.getState().actualizarSerie(currentSerie, { repeticiones: v })} />
              <div>
                <p className="text-dorfin-muted text-xs font-medium tracking-widest uppercase mb-2">Esfuerzo (RIR)</p>
                <RIRSelector value={currentSet.rir} onChange={(v) => useWorkoutStore.getState().actualizarSerie(currentSerie, { rir: v })} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Completado */}
        <AnimatePresence>
          {propio && allDone && (
            <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
              className="card p-8 text-center border-dorfin-green/40">
              <p className="text-5xl mb-3">🎉</p>
              <h3 className="font-display text-3xl text-dorfin-green mb-2">¡COMPLETADO!</h3>
              <p className="text-dorfin-muted text-sm mb-6">{TOTAL_SERIES} series de {exercise.nombre}</p>
              <button
                onClick={() => volverALaRutina(true)}
                className="btn-primary w-full">
                Siguiente ejercicio
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Botón completar serie efectiva */}
        {propio && phase === 'workout' && !allDone && (
          <motion.button whileTap={{ scale: 0.97 }} onClick={handleCompleteSet} disabled={guardando}
            className="btn-primary w-full flex items-center justify-center gap-3 !py-5 !text-lg">
            {guardando
              ? <span className="w-5 h-5 border-2 border-dorfin-bg/40 border-t-dorfin-bg rounded-full animate-spin" />
              : <><Check size={22} strokeWidth={3} /> Completar serie</>
            }
          </motion.button>
        )}
      </div>

      {/* Timer — diferente label según fase */}
      <AnimatePresence>
        {restTimerActive && (
          <TemporizadorDescanso
            seconds={restSecondsLeft}
            label={phase === 'warmup' ? 'Descanso aproximación' : 'Descanso'}
            onStop={terminarDescanso}
          />
        )}
      </AnimatePresence>
    </div>
  )
}