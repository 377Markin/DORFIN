import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Plus, Dumbbell, Moon, Trash2, X, Check, History, ChevronDown, ChevronUp, Clock } from 'lucide-react'
import toast from 'react-hot-toast'
import { useRoutines, useCreateRoutine, useDeleteRoutine, useVistaCiclo } from '@/lib/hooks'
import { useQuery } from '@tanstack/react-query'
import { useIsRestoring } from '@tanstack/react-query'
import { trainingLogsApi } from '@/lib/api'
import type { Routine } from '@/types'
import { registrarCompletado } from '@/lib/sync'
import { EmptyState, Skeleton, PageHeader } from '@/components/shared'
import { NotaSinSincronizar } from '@/components/shared/SeriesPendientes'
import { useQueryClient } from '@tanstack/react-query'
import { useSinConexion, exigirConexion, sinConexionAhora, avisarSinConexion } from '@/lib/red'
import { confirmarBorrarRutina } from '@/lib/borrado'
import { etiquetaDia, type VistaCiclo } from '@/lib/ciclo'

const MUSCLE_GROUPS = [
  'Pectoral, hombro y tríceps',
  'Espalda y bíceps',
  'Cuádriceps, femorales y pantorrilla',
  'Hombros',
  'Bíceps y tríceps',
  'Full body',
  'Descanso',
]

function formatFecha(dateStr: string) {
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
}

function formatSemana(dateStr: string) {
  const inicio = new Date(dateStr + 'T00:00:00')
  const fin = new Date(inicio)
  fin.setDate(fin.getDate() + 6)
  const meses = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']
  return `${inicio.getDate()} ${meses[inicio.getMonth()]} — ${fin.getDate()} ${meses[fin.getMonth()]} ${fin.getFullYear()}`
}

function HistorialSheet({ onClose }: { onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ['historial-semanal'],
    queryFn: () => trainingLogsApi.getHistorialSemanal(),
    staleTime: 0,
  })

  const [semanaAbierta, setSemanaAbierta] = useState<string | null>(
    data?.[0]?.semana_inicio ?? null
  )

  useEffect(() => {
    if (data && data.length > 0 && !semanaAbierta) {
      setSemanaAbierta(data[0].semana_inicio)
    }
  }, [data])

  // Agrupar semanas por mes
  const porMes: Record<string, typeof data> = {}
  data?.forEach(semana => {
    const d = new Date(semana.semana_inicio + 'T00:00:00')
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    if (!porMes[key]) porMes[key] = []
    porMes[key]!.push(semana)
  })

  const mesesNombres = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre']

  return (
    <>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/60 z-[60]" onClick={onClose} />
      <motion.div initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        className="fixed bottom-0 left-0 right-0 z-[70] bg-dorfin-card rounded-t-3xl p-6 pb-10 max-w-md mx-auto max-h-[85vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-dorfin-text font-display text-2xl">HISTORIAL</h2>
            <p className="text-dorfin-muted text-xs mt-0.5">Tu evolución semana a semana</p>
          </div>
          <button onClick={onClose}><X size={20} className="text-dorfin-muted" /></button>
        </div>
        <NotaSinSincronizar className="-mt-4 mb-4" />

        {isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
          </div>
        ) : !data || data.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-4xl mb-3">📭</p>
            <p className="text-dorfin-text font-semibold">Sin entrenos aún</p>
            <p className="text-dorfin-faint text-sm mt-1">Completa tu primera sesión para ver el historial</p>
          </div>
        ) : (
          <div className="space-y-6">
            {Object.entries(porMes).sort(([a], [b]) => b.localeCompare(a)).map(([mesKey, semanas]) => {
              const [año, mes] = mesKey.split('-')
              const nombreMes = mesesNombres[parseInt(mes) - 1]
              return (
                <div key={mesKey}>
                  <p className="text-dorfin-green text-xs font-bold uppercase tracking-widest mb-3">
                    {nombreMes} {año}
                  </p>
                  <div className="space-y-2">
                    {semanas!.map(semana => {
                      const abierta = semanaAbierta === semana.semana_inicio
                      const totalEjercicios = semana.dias.reduce((acc, d) => acc + d.ejercicios.length, 0)
                      return (
                        <div key={semana.semana_inicio} className="card border-dorfin-border overflow-hidden">
                          <button
                            onClick={() => setSemanaAbierta(abierta ? null : semana.semana_inicio)}
                            className="w-full p-4 flex items-center justify-between"
                          >
                            <div className="text-left">
                              <p className="text-dorfin-text text-sm font-semibold">
                                {formatSemana(semana.semana_inicio)}
                              </p>
                              <p className="text-dorfin-faint text-xs mt-0.5">
                                {semana.dias.length} días · {totalEjercicios} series
                              </p>
                            </div>
                            {abierta
                              ? <ChevronUp size={16} className="text-dorfin-muted" />
                              : <ChevronDown size={16} className="text-dorfin-muted" />
                            }
                          </button>

                          <AnimatePresence>
                            {abierta && (
                              <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                className="overflow-hidden border-t border-dorfin-border"
                              >
                                <div className="p-4 space-y-4">
                                  {semana.dias.map(dia => (
                                    <div key={dia.fecha}>
                                      <p className="text-dorfin-muted text-xs tracking-widest mb-2 capitalize">
                                        {formatFecha(dia.fecha)}
                                      </p>
                                      <div className="space-y-1.5">
                                        {dia.ejercicios.map((ej, i) => (
                                          <div key={i} className="flex items-center justify-between py-1.5 border-b border-dorfin-border/50 last:border-0">
                                            <span className="text-dorfin-text text-sm font-medium">{ej.nombre}</span>
                                            <span className="text-dorfin-faint text-xs">
                                              {ej.peso > 0 ? `${ej.peso}kg` : '—'} × {ej.repeticiones}r · RIR {ej.rir}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </motion.div>
    </>
  )
}

const ESTILO_DIA: Record<string, { clase: string; texto: string }> = {
  entreno:         { clase: 'bg-dorfin-green', texto: 'entreno' },
  descanso:        { clase: 'bg-dorfin-purple', texto: 'descanso' },
  descanso_de_mas: { clase: 'border border-dorfin-purple', texto: 'descanso de más' },
  a_medias:        { clase: 'bg-yellow-300', texto: 'a medias' },
  sin_entrenar:    { clase: 'bg-dorfin-surface border border-dorfin-border', texto: 'sin entrenar' },
}

/** «Vuelta 3 · 4 de 7 · 1 día de retraso», la tira de días y, si la hay, la vuelta anterior. */
function ResumenVuelta({ vista }: { vista: VistaCiclo }) {
  const a = vista.anterior
  const faltaron = a ? [...a.no_hechas.map((n) => `${n}: no hecha`), ...a.no_registrados.map((n) => `${n}: no registrado`)] : []
  return (
    <div className="card p-4 space-y-2" data-testid="resumen-vuelta">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-dorfin-text text-sm font-semibold">
          {vista.empezada ? `Vuelta ${vista.numero}` : 'Vuelta nueva'}
          <span className="text-dorfin-muted font-normal"> · {vista.hechos} de {vista.n}</span>
        </p>
        <p className={`text-xs ${vista.retraso > 0 ? 'text-yellow-300' : 'text-dorfin-muted'}`}>
          {vista.fin
            ? '✓ Vuelta completa'
            : vista.retraso > 0
              ? `${vista.retraso} ${vista.retraso === 1 ? 'día' : 'días'} de retraso`
              : vista.empezada ? 'Al día' : 'Empieza con el primer día que completes'}
        </p>
      </div>
      {vista.dias.length > 0 && (
        <div className="flex gap-1" aria-label="Días de esta vuelta">
          {vista.dias.map((d) => (
            <span key={d.fecha} title={`${d.fecha}: ${ESTILO_DIA[d.estado]?.texto ?? d.estado}`}
              className={`h-2 flex-1 max-w-8 rounded-full ${ESTILO_DIA[d.estado]?.clase ?? 'bg-dorfin-surface'}`} />
          ))}
        </div>
      )}
      {a && !vista.fin && (
        <p className="text-dorfin-muted text-xs">
          Vuelta {a.numero} {a.cerrada_por === 'completa' ? 'completa' : 'cerrada'}
          {a.retraso > 0 ? ` con ${a.retraso} ${a.retraso === 1 ? 'día' : 'días'} de retraso` : ''}
          {faltaron.length > 0 && <span className="text-red-300"> · {faltaron.join(' · ')}</span>}
        </p>
      )}
    </div>
  )
}

export default function RutinasPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { data: routines, isLoading: cargandoRutinas } = useRoutines()
  // Mientras se restaura la caché del teléfono, cuenta como «cargando» (no «sin datos»).
  const restaurando = useIsRestoring()
  const isLoading = cargandoRutinas || restaurando
  const qc = useQueryClient()
  // Sin conexión: se ve lo guardado y se entrena; crear o editar rutinas necesita el servidor.
  const sinConexion = useSinConexion()
  const conRed = <A extends unknown[]>(f: (...a: A) => void) => exigirConexion(sinConexion, f)
  const [showHistorial, setShowHistorial] = useState(false)

  // La vuelta del ciclo (servidor + cola del teléfono). Sin reinicio a las 5 h: una rutina sigue
  // hecha hasta que cierra la vuelta (docs/arquitectura/ciclo-entrenamiento.md).
  const { vista } = useVistaCiclo()
  const estadoDe = (id: number) => vista.rutinas.find((r) => r.rutina_id === id)

  useEffect(() => {
    qc.invalidateQueries({ queryKey: ['routines'] })
    qc.invalidateQueries({ queryKey: ['ciclo'] })
  }, [])

  const createMutation = useCreateRoutine()
  const deleteMutation = useDeleteRoutine()
  // El aviso no congela la app como window.confirm: la red puede caerse mientras se lee.
  const borrarRutina = async (routine: Routine) => {
    if (!(await confirmarBorrarRutina(routine.nombre))) return
    if (sinConexionAhora()) { avisarSinConexion(); return }
    deleteMutation.mutate(routine.id)
  }
  // Descanso: por la cola, también sin red; disponible todos los días (regla 6).
  const registrarDescanso = async (routine: Routine) => {
    try {
      await registrarCompletado(routine)
    } catch {
      toast.error('No se pudo registrar el descanso')
    }
  }
  const [showForm, setShowForm] = useState(false)
  const [nombre, setNombre] = useState('')
  const [dia, setDia] = useState(1)
  // «Día #» es la posición donde entra el día nuevo: por defecto, al final (N + 1). Con 1, cada día
  // nuevo se colocaría el primero y movería todos los demás.
  const posicionFinal = (routines?.length ?? 0) + 1
  useEffect(() => {
    if (showForm) setDia(posicionFinal)
  }, [showForm])

  useEffect(() => {
    if (searchParams.get('nuevo') === '1') {
      setShowForm(true)
      setSearchParams({})
    }
  }, [searchParams])

  const handleCreate = () => {
    if (!nombre.trim()) return
    const nextDia = dia || (routines?.length ?? 0) + 1
    createMutation.mutate({ nombre, dia: nextDia }, {
      onSuccess: () => { setShowForm(false); setNombre('') }
    })
  }

  return (
    <div className="min-h-dvh bg-dorfin-bg pb-nav">
      <div className="px-5 pt-cabecera">
        <div className="flex items-start justify-between">
          <PageHeader title="DORFIN" subtitle="Tus rutinas de entrenamiento" />
          <button
            onClick={() => setShowHistorial(true)}
            className="mt-1 p-2 rounded-xl hover:bg-dorfin-surface transition-colors flex items-center gap-1.5 text-dorfin-muted hover:text-dorfin-text"
          >
            <History size={18} />
            <span className="text-xs font-medium">Historial</span>
          </button>
        </div>
      </div>

      <div className="px-5 space-y-3">
        {!isLoading && (routines?.length ?? 0) > 0 && <ResumenVuelta vista={vista} />}
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)
        ) : routines === undefined ? (
          <EmptyState
            icon={sinConexion ? '📵' : '⚠️'}
            title={sinConexion ? 'Sin conexión' : 'No se pudieron cargar tus rutinas'}
            subtitle={sinConexion
              ? 'Abre DORFIN una vez con internet para tener tus rutinas en el teléfono.'
              : 'Inténtalo de nuevo en un momento.'}
          />
        ) : routines.length === 0 ? (
          <EmptyState
            icon="📋"
            title="Sin rutinas aún"
            subtitle="Crea tu primera rutina para comenzar"
            action={
              <button onClick={conRed(() => setShowForm(true))} className={`btn-primary ${sinConexion ? 'opacity-50' : ''}`}>
                Crear rutina
              </button>
            }
          />
        ) : (
          routines?.map((routine, i) => {
            const isRest = routine.nombre.toLowerCase().includes('descanso')
            const enVuelta = estadoDe(routine.id)
            const isFirst = enVuelta?.estado === 'hecha'
            const registradoHoy = enVuelta?.registradoHoy === true
            const esSiguiente = vista.siguiente === routine.id

            return (
              // Entrada corta y sin transition-all (ver RutinaDetailPage); la pulsación la
              // anima framer-motion (whileTap) en vez de active:scale + transition-all.
              <motion.div
                key={routine.id}
                data-testid={`rutina-${routine.id}`}
                data-estado={enVuelta?.estado ?? 'pendiente'}
                initial={{ y: 6, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: Math.min(i, 5) * 0.03, duration: 0.2 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => { if (!isRest) navigate(`/rutinas/${routine.id}`) }}
                className={`relative rounded-2xl p-5 border-2 cursor-pointer transition-colors ${
                  isFirst
                    ? 'bg-dorfin-green border-transparent'
                    : isRest
                    ? 'card border-dorfin-border cursor-default'
                    : 'card border-dorfin-purple/40 hover:border-dorfin-purple'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      {isRest
                        ? <Moon size={16} className="text-dorfin-muted" />
                        : <Dumbbell size={16} className={isFirst ? 'text-dorfin-bg' : 'text-dorfin-green'} />
                      }
                      <span className={`text-xs font-bold tracking-widest uppercase ${isFirst ? 'text-dorfin-bg/70' : 'text-dorfin-muted'}`}>
                        {etiquetaDia(routine)}
                      </span>
                      {esSiguiente && (
                        <span className="text-[10px] font-bold uppercase tracking-widest text-dorfin-green border border-dorfin-green rounded-full px-2 py-0.5">
                          Siguiente
                        </span>
                      )}
                    </div>
                    <h3 className={`font-body font-semibold text-lg leading-tight ${isFirst ? 'text-dorfin-bg' : 'text-dorfin-text'}`}>
                      {routine.nombre}
                    </h3>
                    {enVuelta?.pendienteDeSubir && (
                      <p className="text-dorfin-bg/70 text-xs mt-1 flex items-center gap-1">
                        <Clock size={12} /> pendiente de subir
                      </p>
                    )}
                    {isRest && !registradoHoy && (
                      <button
                        onClick={(e) => { e.stopPropagation(); void registrarDescanso(routine) }}
                        className="mt-2 text-xs font-medium bg-dorfin-surface hover:bg-dorfin-border text-dorfin-text border border-dorfin-purple rounded-lg px-3 py-2 transition-colors"
                      >
                        ✓ Registrar descanso de hoy
                      </button>
                    )}
                    {isRest && registradoHoy && (
                      <p className={`text-xs mt-1 ${isFirst ? 'text-dorfin-bg/70' : 'text-dorfin-muted'}`}>✓ Descanso registrado hoy</p>
                    )}
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); conRed(() => void borrarRutina(routine))() }}
                    aria-label="Borrar rutina"
                    className={`p-2 rounded-lg transition-colors ${isFirst ? 'hover:bg-black/10' : 'hover:bg-dorfin-surface'} ${sinConexion ? 'opacity-40' : ''}`}
                  >
                    <Trash2 size={15} className={isFirst ? 'text-dorfin-bg/60' : 'text-dorfin-faint'} />
                  </button>
                </div>
              </motion.div>
            )
          })
        )}

        {!showForm && (routines?.length ?? 0) > 0 && (
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={conRed(() => setShowForm(true))}
            className={`w-full card border-dashed border-dorfin-border p-4 flex items-center justify-center gap-2 text-dorfin-muted hover:text-dorfin-text hover:border-dorfin-purple transition-colors ${sinConexion ? 'opacity-50' : ''}`}
          >
            <Plus size={18} /> Agregar día
          </motion.button>
        )}

        <AnimatePresence>
          {showForm && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="card p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-dorfin-text font-semibold">Nuevo día</h3>
                <button onClick={() => { setShowForm(false); setNombre('') }}>
                  <X size={18} className="text-dorfin-muted" />
                </button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                <div className="col-span-1">
                  <label className="text-dorfin-muted text-xs mb-1 block">Día #</label>
                  <input type="number" min={1} max={posicionFinal} value={dia}
                    onChange={(e) => setDia(Number(e.target.value))}
                    className="input-field text-center" />
                </div>
                <div className="col-span-3">
                  <label className="text-dorfin-muted text-xs mb-1 block">Grupo muscular</label>
                  <select value={nombre} onChange={(e) => setNombre(e.target.value)} className="input-field">
                    <option value="">Escribe abajo o selecciona</option>
                    {MUSCLE_GROUPS.map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
              </div>
              <input placeholder="O escribe un nombre personalizado" value={nombre}
                onChange={(e) => setNombre(e.target.value)} className="input-field" />
              <button onClick={conRed(handleCreate)}
                disabled={createMutation.isPending || !nombre.trim()}
                className="btn-primary w-full flex items-center justify-center gap-2">
                <Check size={18} /> Crear día
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {showHistorial && <HistorialSheet onClose={() => setShowHistorial(false)} />}
      </AnimatePresence>
    </div>
  )
}