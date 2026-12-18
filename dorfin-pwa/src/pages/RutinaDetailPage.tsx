import { useState, useEffect } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { ChevronLeft, Dumbbell, Plus, X, Check, Trash2, Clock, Repeat } from 'lucide-react'
import toast from 'react-hot-toast'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useIsRestoring } from '@tanstack/react-query'
import { routinesApi, rutinaEjerciciosApi, cicloApi } from '@/lib/api'
import { Skeleton, EmptyState } from '@/components/shared'
import type { RutinaEjercicio } from '@/lib/api'
import { useAuthStore } from '@/lib/stores/authStore'
import { useSinConexion, exigirConexion, sinConexionAhora, avisarSinConexion } from '@/lib/red'
import { useVistaCiclo } from '@/lib/hooks'
import { db, fechaLocal, quitarCompletado, registrarCompletado } from '@/lib/sync'
import { confirmar } from '@/lib/confirmacion'
import { invalidarPrecarga } from '@/lib/precarga'
import { confirmarBorrarEjercicio } from '@/lib/borrado'
import { claveMarcas, etiquetaDia, leerMarcas } from '@/lib/ciclo'
import { useWorkoutStore } from '@/lib/stores/workoutStore'
import {
  caducado, esElMismo, esLaMismaSuperserie, estadoDeRuta, idsDe, type EjercicioEnCurso, type EstadoDeEjercicio,
} from '@/lib/ejercicioEnCurso'
import { esSuperserie, nombresDe, seriesHechasDeTodos } from '@/lib/superserie'
import { TarjetaEjercicioAMedias } from '@/components/shared/EjercicioAMedias'

export default function RutinaDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const qc = useQueryClient()

  const user = useAuthStore((s) => s.user)
  // Sin conexión: se ve lo guardado y se entrena; añadir o borrar ejercicios necesita el servidor.
  const sinConexion = useSinConexion()
  const conRed = <A extends unknown[]>(f: (...a: A) => void) => exigirConexion(sinConexion, f)
  const [showForm, setShowForm]       = useState(false)
  const [nombre, setNombre]           = useState('')
  const [musculo, setMusculo]         = useState('')
  const [series, setSeries]           = useState(1)
  const [descanso, setDescanso]       = useState(90)
  const [rirObjetivo, setRirObjetivo] = useState<number[]>([])
  const [sugerencias, setSugerencias] = useState<string[]>([])
  const [showSugerencias, setShowSugerencias] = useState(false)
  // «Superserie con…» (docs/arquitectura/superseries.md, 6.1): el primer ejercicio elegido.
  const [formando, setFormando] = useState<RutinaEjercicio | null>(null)

  // Marcas por ejercicio, por vuelta (docs/arquitectura/ciclo-entrenamiento.md, 7.2): un día a medias
  // sigue a medias al día siguiente; la vuelta nueva empieza limpia. Manda la vuelta: si la rutina
  // está hecha en ella (servidor o cola), todos sus ejercicios salen hechos.
  const { vista } = useVistaCiclo()
  const enVuelta = vista.rutinas.find((r) => String(r.rutina_id) === id)
  const rutinaHecha = enVuelta?.estado === 'hecha'
  const storageKey = claveMarcas(user?.id ?? 0, id ?? '', vista.numero)
  const [completados, setCompletados] = useState<number[]>(() => leerMarcas(user?.id ?? 0, id ?? '', vista.numero))
  useEffect(() => {
    setCompletados(leerMarcas(user?.id ?? 0, id ?? '', vista.numero))
  }, [storageKey])

  useEffect(() => {
    // Un id, o los dos de una superserie (D11).
    const ids = ([] as number[]).concat(location.state?.ejercicioCompletado ?? [])
    if (ids.length > 0) {
      setCompletados(prev => {
        const next = [...prev, ...ids.filter((i) => !prev.includes(i))]
        localStorage.setItem(storageKey, JSON.stringify(next))
        return next
      })
      // Escrita la marca, el ejercicio en curso ya no hace falta (ejercicio-en-curso.md 4.4).
      const f = user ? useWorkoutStore.getState().cargar(user.id) : null
      if (f && ids.includes(f.ejercicio.id)) useWorkoutStore.getState().descartar(f.usuario_id)
    }
  }, [location.state])

  const restaurando = useIsRestoring()
  const { data: routine, isLoading: cargandoRutina } = useQuery({
    queryKey: ['routine', id],
    queryFn: () => routinesApi.getById(Number(id)),
    enabled: !!id,
  })

  const { data: ejercicios, isLoading: cargandoEjercicios } = useQuery({
    queryKey: ['rutina-ejercicios', id],
    queryFn: () => rutinaEjerciciosApi.list(Number(id)),
    enabled: !!id,
  })

  // Mientras se restaura la caché del teléfono, cuenta como «cargando» (no «sin datos»).
  const loadingRoutine = cargandoRutina || restaurando
  const loadingEjercicios = cargandoEjercicios || restaurando

  // Todas las rutinas del usuario para sacar ejercicios sugeridos
  const { data: todasRutinas } = useQuery({
    queryKey: ['routines-all'],
    queryFn: () => routinesApi.list(),
  })

  // Ejercicios de todas las rutinas para autocompletar
  const { data: ejerciciosOtrasRutinas } = useQuery({
    queryKey: ['ejercicios-todas-rutinas', todasRutinas?.map(r => r.id)],
    queryFn: async () => {
      if (!todasRutinas) return []
      const results = await Promise.all(
        todasRutinas.map(r => rutinaEjerciciosApi.list(r.id))
      )
      return results.flat()
    },
    enabled: !!todasRutinas && todasRutinas.length > 0,
  })

  useEffect(() => {
    if (ejercicios !== undefined) {
      if (ejercicios.length === 0) {
        // Sin ejercicios — limpiar todo
        localStorage.removeItem(storageKey)
        const f = user ? useWorkoutStore.getState().cargar(user.id) : null
        if (f && f.rutina_id === String(id)) useWorkoutStore.getState().descartar(f.usuario_id)
        setCompletados([])
      } else {
        const validIds = ejercicios.map(e => e.id)
        // Ejercicio en curso de esta rutina que ya no está en ella: se descarta (sus series siguen
        // en el historial por nombre; ejercicio-en-curso.md 4.3). En una superserie sale solo
        // ese y el otro sigue solo (D10).
        const f = user ? useWorkoutStore.getState().cargar(user.id) : null
        const borrados = f && f.rutina_id === String(id) ? idsDe(f).filter((i) => !validIds.includes(i)) : []
        if (borrados.length > 0) useWorkoutStore.getState().quitarEjercicios(borrados)
        setCompletados(prev => {
          const clean = prev.filter(i => validIds.includes(i))
          localStorage.setItem(storageKey, JSON.stringify(clean))
          return clean
        })
      }
    }
  }, [ejercicios])

  const createMutation = useMutation({
    mutationFn: (body: { nombre: string; musculo?: string; series: number; descanso?: number; rir_objetivo?: number[] }) =>
      rutinaEjerciciosApi.create(Number(id), body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['rutina-ejercicios', id] })
      qc.invalidateQueries({ queryKey: ['ejercicios-todas-rutinas'] })
      invalidarPrecarga(qc)
      setShowForm(false)
      setNombre('')
      setMusculo('')
      setSeries(1)
      setDescanso(90)
      setRirObjetivo([])
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (ejercicioId: number) =>
      rutinaEjerciciosApi.delete(Number(id), ejercicioId),
    onSuccess: (_, ejercicioId) => {
      qc.invalidateQueries({ queryKey: ['rutina-ejercicios', id] })
      qc.invalidateQueries({ queryKey: ['stats'] })
      qc.invalidateQueries({ queryKey: ['streak'] })
      qc.invalidateQueries({ queryKey: ['routines'] })
      invalidarPrecarga(qc)
      // Limpiar completado del ejercicio borrado del localStorage
      setCompletados(prev => {
        const next = prev.filter(i => i !== ejercicioId)
        localStorage.setItem(storageKey, JSON.stringify(next))
        return next
      })
    },
    onError: () => { toast.error('No se pudo quitar el ejercicio') },
  })

  // El aviso no congela la app como window.confirm: la red puede caerse mientras se lee.
  async function quitarEjercicio(ej: RutinaEjercicio) {
    if (!(await confirmarBorrarEjercicio(ej.nombre))) return
    if (sinConexionAhora()) { avisarSinConexion(); return }
    deleteMutation.mutate(ej.id)
  }

  function handleNombreChange(val: string) {
    setNombre(val)
    if (val.trim().length < 2) {
      setSugerencias([])
      setShowSugerencias(false)
      return
    }
    // Nombres únicos de todas las rutinas del usuario
    const todosNombres = (ejerciciosOtrasRutinas ?? []).map((e: RutinaEjercicio) => e.nombre)
    const unicos = [...new Set(todosNombres)]
    const filtradas = unicos.filter((n: string) =>
      n.toLowerCase().includes(val.toLowerCase()) &&
      n.toLowerCase() !== val.toLowerCase()
    )
    setSugerencias(filtradas)
    setShowSugerencias(filtradas.length > 0)
  }

  const handleCreate = () => {
    if (!nombre.trim()) return
    createMutation.mutate({
      nombre,
      musculo: musculo || undefined,
      series,
      descanso,
      rir_objetivo: rirObjetivo.length === series ? rirObjetivo : undefined,
    })
  }

  /**
   * D5: otro ejercicio (o superserie) sin terminar con alguna serie efectiva hecha → se pregunta
   * antes de empezar `nuevo`. true si se puede seguir (y entonces el anterior ya está descartado).
   */
  async function dejarElAnterior(f: EjercicioEnCurso | null, nuevo: string): Promise<boolean> {
    if (!f || caducado(f)) return true
    const hechas = seriesHechasDeTodos(f)
    if (hechas === 0) return true
    const si = await confirmar(esSuperserie(f)
      ? {
        titulo: 'SUPERSERIE SIN TERMINAR',
        texto: `Tienes la superserie ${nombresDe(f)} sin terminar (${hechas} ${hechas === 1 ? 'serie hecha' : 'series hechas'}). ¿Empezar ${nuevo}? Las series hechas se conservan.`,
        accion: `Empezar ${nuevo}`,
        tono: 'normal',
        conservaHistorial: true,
      }
      : {
        titulo: 'EJERCICIO A MEDIAS',
        texto: `Tienes ${f.ejercicio.nombre} a medias (${hechas} de ${f.total_series}). ¿Empezar ${nuevo}? Las series hechas se conservan.`,
        accion: `Empezar ${nuevo}`,
        tono: 'normal',
        conservaHistorial: true,
      })
    if (si) useWorkoutStore.getState().descartar(f.usuario_id)
    return si
  }

  const estadoDe = (ej: RutinaEjercicio): EstadoDeEjercicio => ({
    exercise: { id: ej.id, nombre: ej.nombre, musculo: ej.musculo ?? '', descripcion: ej.descripcion ?? '' },
    series: ej.series ?? 4,
    descanso: ej.descanso ?? 90,
    rir_objetivo: ej.rir_objetivo ?? [],
  })

  async function handleEjercicioClick(ej: RutinaEjercicio) {
    const f = user ? useWorkoutStore.getState().cargar(user.id) : null
    // Uno de los dos de la superserie en curso de esta rutina: se retoma la superserie.
    if (f && !caducado(f) && esSuperserie(f) && esElMismo(f, f.ejercicio.id, id) && idsDe(f).includes(ej.id)) {
      navigate(`/ejercicio/${f.ejercicio.id}`, { state: estadoDeRuta(f) })
      return
    }
    if (f && !esElMismo(f, ej.id, id) && !(await dejarElAnterior(f, ej.nombre))) return
    navigate(`/ejercicio/${ej.id}`, { state: { ...estadoDe(ej), rutinaId: id } })
  }

  /** «Superserie con…»: A y B de esta rutina, en ese orden (D1, D2). */
  async function empezarSuperserie(a: RutinaEjercicio, b: RutinaEjercicio) {
    setFormando(null)
    const f = user ? useWorkoutStore.getState().cargar(user.id) : null
    if (f && !esLaMismaSuperserie(f, [a.id, b.id], id) && !(await dejarElAnterior(f, `la superserie ${a.nombre} + ${b.nombre}`))) return
    navigate(`/ejercicio/${a.id}`, { state: { ...estadoDe(a), rutinaId: id, superserie: [estadoDe(b)] } })
  }

  function marcarCompletado(ejId: number) {
    if (rutinaHecha) return // hecho en la vuelta: se desmarca el día entero, con confirmación
    setCompletados(prev => {
      const next = prev.includes(ejId) ? prev.filter(i => i !== ejId) : [...prev, ejId]
      localStorage.setItem(storageKey, JSON.stringify(next))
      return next
    })
  }

  const marcasCompletas = ejercicios?.length
    ? ejercicios.every(ej => completados.includes(ej.id))
    : false
  const todosCompletos = rutinaHecha || marcasCompletas
  const hechos = rutinaHecha ? (ejercicios?.length ?? 0) : completados.length

  // Completar el día: a la cola del teléfono (también sin red o con Render dormido, #18).
  useEffect(() => {
    if (marcasCompletas && !rutinaHecha && routine) {
      registrarCompletado(routine).catch(() => toast.error('No se pudo guardar el día completado'))
    }
  }, [marcasCompletas])

  const limpiarMarcas = () => {
    localStorage.removeItem(storageKey)
    setCompletados([])
  }

  // Desmarcar el día, solo en la vuelta que se ve y con confirmación (decisión 5). Lo que aún está
  // en la cola se quita también sin red; lo ya subido exige conexión (decisión B).
  async function desmarcarDia() {
    if (!enVuelta || !rutinaHecha || !enVuelta.id_cliente) return
    const idCliente = enVuelta.id_cliente
    const pendienteAntes = enVuelta.pendienteDeSubir
    const confirmado = await confirmar({
      titulo: 'DESMARCAR DÍA',
      texto: `¿Desmarcar «${enVuelta.nombre}»? Volverá a estar pendiente en esta vuelta.`,
      accion: 'Desmarcar día',
      tono: 'peligro',
    })
    if (!confirmado) return
    // Con el aviso abierto la app sigue viva: la cola pudo subirlo y la red pudo cambiar
    // (docs/arquitectura/dialogos-confirmacion.md, 4.2). Se mira otra vez, no lo de antes.
    // Si IndexedDB no responde, se usa lo que se sabía al abrir el aviso.
    const sigueEnCola = await db.completados_pendientes.get(idCliente).then(Boolean, () => pendienteAntes)
    if (sigueEnCola) {
      await quitarCompletado(idCliente)
      limpiarMarcas()
      return
    }
    if (sinConexionAhora()) {
      avisarSinConexion()
      return
    }
    try {
      await cicloApi.desmarcar(idCliente)
      limpiarMarcas()
    } catch {
      toast.error('No se pudo desmarcar el día')
    } finally {
      qc.invalidateQueries({ queryKey: ['ciclo'] })
      qc.invalidateQueries({ queryKey: ['routines'] })
      invalidarPrecarga(qc)
    }
  }

  // Repetir un entreno ya hecho en otro día cierra la vuelta (regla 5): se pide confirmación.
  async function repetirHoy() {
    if (!routine || !enVuelta) return
    const faltan = vista.rutinas.filter((r) => r.estado !== 'hecha').map((r) => r.nombre)
    const aviso = faltan.length
      ? `Esto cierra la vuelta ${vista.numero} y empieza la siguiente con «${routine.nombre}». Quedarán sin hacer: ${faltan.join(', ')}.`
      : `Esto empieza la vuelta siguiente con «${routine.nombre}».`
    const confirmado = await confirmar({
      titulo: 'REPETIR HOY',
      texto: `¿Completar «${routine.nombre}» otra vez hoy? ${aviso}`,
      accion: 'Repetir hoy',
      tono: 'normal',
    })
    if (!confirmado) return
    try {
      await registrarCompletado(routine)
    } catch {
      toast.error('No se pudo guardar el día completado')
    }
  }
  const hoy = fechaLocal()
  const puedeRepetir = rutinaHecha && enVuelta?.tipo === 'entreno' && enVuelta.fecha_hecha !== hoy && !vista.fin

  return (
    <div className="min-h-dvh bg-dorfin-bg pb-nav">
      <div className="px-5 pt-cabecera pb-4">
        <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-dorfin-muted text-sm min-h-11 -my-3 mb-1">
          <ChevronLeft size={16} /> Mis rutinas
        </button>

        {loadingRoutine ? (
          <Skeleton className="h-10 w-48" />
        ) : (
          <>
            <p className="text-dorfin-muted text-xs tracking-widest uppercase mb-1">{routine ? etiquetaDia(routine) : ''}</p>
            <h1 className="font-display text-3xl text-dorfin-text leading-tight">{routine?.nombre}</h1>
            {ejercicios && ejercicios.length > 0 && (
              <div className="flex items-center gap-2 mt-2">
                <div className="flex gap-1">
                  {ejercicios.map(ej => (
                    <div key={ej.id} className={`h-1.5 w-6 rounded-full transition-all duration-300 ${
                      rutinaHecha || completados.includes(ej.id) ? 'bg-dorfin-green' : 'bg-dorfin-surface'
                    }`} />
                  ))}
                </div>
                <span className="text-dorfin-faint text-xs">{hechos}/{ejercicios.length}</span>
              </div>
            )}
          </>
        )}
      </div>

      <div className="px-5 space-y-3">
        <TarjetaEjercicioAMedias rutinaId={id} />
        {loadingEjercicios ? (
          Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)
        ) : ejercicios === undefined ? (
          <EmptyState
            icon={sinConexion ? '📵' : '⚠️'}
            title={sinConexion ? 'Sin conexión' : 'No se pudieron cargar los ejercicios'}
            subtitle={sinConexion
              ? 'Abre esta rutina una vez con internet para tenerla en el teléfono.'
              : 'Inténtalo de nuevo en un momento.'}
          />
        ) : ejercicios.length === 0 ? (
          <EmptyState
            icon="🏋️"
            title="No hay ejercicios"
            subtitle="Agrega ejercicios a esta rutina"
            action={
              <button onClick={conRed(() => setShowForm(true))} className={`btn-primary ${sinConexion ? 'opacity-50' : ''}`}>
                <Plus size={16} className="inline mr-2" /> Agregar ejercicio
              </button>
            }
          />
        ) : (
          <>
            {ejercicios?.map((ej, i) => {
              const hecho = rutinaHecha || completados.includes(ej.id)
              // Con quién puede ir en superserie: los demás que no están hechos.
              const conQuienPuedeIr = ejercicios.filter((o) => o.id !== ej.id && !(rutinaHecha || completados.includes(o.id)))
              return (
                // Sin desplazamiento horizontal ni transition-all: framer-motion anima la entrada
                // (opacidad y 6 px en vertical) y el CSS solo los colores al marcar «hecho».
                // Con x y transition-all las tarjetas se veían en escalera y de anchos distintos
                // (docs/arquitectura/visibilidad-movil.md, 2.4).
                <div key={ej.id} className="space-y-3">
                <motion.div
                  key={ej.id}
                  data-testid={`ejercicio-${ej.id}`}
                  data-hecho={String(hecho)}
                  initial={{ y: 6, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: Math.min(i, 5) * 0.03, duration: 0.2 }}
                  className={`card p-4 flex items-center gap-4 transition-colors border-2 ${
                    hecho ? 'border-dorfin-green/50 bg-dorfin-green/5' : 'border-dorfin-purple/90'
                  }`}
                >
                  <button
                    data-testid={`marcar-ejercicio-${ej.id}`}
                    aria-label={hecho ? `${ej.nombre}: hecho` : `Marcar ${ej.nombre} como hecho`}
                    onClick={() => marcarCompletado(ej.id)}
                    className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 transition-all ${
                      hecho ? 'bg-dorfin-green shadow-glow' : 'bg-dorfin-surface border border-dorfin-border'
                    }`}
                  >
                    {hecho
                      ? <Check size={20} className="text-dorfin-bg" strokeWidth={3} />
                      : <Dumbbell size={20} className="text-dorfin-green/60" />
                    }
                  </button>

                  <button className="flex-1 min-w-0 text-left" onClick={() => void handleEjercicioClick(ej)}>
                    <h3 className={`font-semibold text-base leading-tight ${hecho ? 'text-dorfin-green' : 'text-dorfin-text'}`}>
                      {ej.nombre}
                    </h3>
                    <p className="text-dorfin-faint text-xs mt-0.5">
                      {ej.musculo ? `${ej.musculo} · ` : ''}{ej.series ?? 4} series
                    </p>
                  </button>

                  {!hecho && conQuienPuedeIr.length > 0 && (
                    <button onClick={() => setFormando(formando?.id === ej.id ? null : ej)} aria-label={`Superserie con… (${ej.nombre})`}
                      title="Superserie con…" className="p-2 rounded-lg hover:bg-dorfin-surface transition-colors">
                      <Repeat size={15} className="text-dorfin-faint" />
                    </button>
                  )}

                  <button onClick={conRed(() => void quitarEjercicio(ej))} aria-label="Borrar ejercicio" className={`p-2 rounded-lg hover:bg-dorfin-surface transition-colors ${sinConexion ? 'opacity-40' : ''}`}>
                    <Trash2 size={15} className="text-dorfin-faint" />
                  </button>
                </motion.div>

                {/* Elegir el segundo de la superserie (sin red también: vive en el teléfono, D2) */}
                {formando?.id === ej.id && (
                  <div data-testid="elegir-superserie" className="card p-4 space-y-2 border-2 border-dorfin-purple/90">
                    <p className="text-dorfin-text text-sm font-semibold">Superserie: {ej.nombre} con…</p>
                    {conQuienPuedeIr.map((o) => (
                      <button key={o.id} onClick={() => void empezarSuperserie(ej, o)}
                        className="w-full text-left px-3 min-h-11 rounded-xl border border-dorfin-border text-dorfin-text text-sm hover:border-dorfin-purple transition-colors">
                        {o.nombre}
                      </button>
                    ))}
                    <button onClick={() => setFormando(null)} className="text-dorfin-muted text-sm underline min-h-11">Cancelar</button>
                  </div>
                )}
                </div>
              )
            })}

            {todosCompletos && (
              <motion.div
                initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                className="card p-5 text-center border-dorfin-green/40 bg-dorfin-green/5"
              >
                <p className="text-3xl mb-2">🎉</p>
                <p className="font-display text-2xl text-dorfin-green">¡DÍA COMPLETADO!</p>
                <p className="text-dorfin-muted text-sm mt-1">{ejercicios?.length} ejercicios terminados</p>
                {enVuelta?.pendienteDeSubir && (
                  <p className="text-yellow-300 text-xs mt-2 flex items-center justify-center gap-1">
                    <Clock size={12} /> Guardado en el teléfono, pendiente de subir. Se guardará al volver la conexión.
                  </p>
                )}
                {rutinaHecha && enVuelta?.fecha_hecha && enVuelta.fecha_hecha !== hoy && (
                  <p className="text-dorfin-muted text-xs mt-2">Hecho el {enVuelta.fecha_hecha}, en la vuelta {vista.numero}</p>
                )}
                {rutinaHecha && (
                  <div className="flex justify-center gap-4 mt-3">
                    {puedeRepetir && (
                      <button onClick={() => void repetirHoy()} className="text-xs text-dorfin-text underline min-h-11">
                        Repetir hoy
                      </button>
                    )}
                    <button onClick={() => void desmarcarDia()} className="text-xs text-dorfin-muted underline min-h-11">
                      Desmarcar día
                    </button>
                  </div>
                )}
              </motion.div>
            )}

            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={conRed(() => setShowForm(true))}
              className={`w-full card border-dashed border-dorfin-border p-4 flex items-center justify-center gap-2 text-dorfin-muted hover:text-dorfin-text hover:border-dorfin-purple transition-colors ${sinConexion ? 'opacity-50' : ''}`}
            >
              <Plus size={18} /> Agregar ejercicio
            </motion.button>
          </>
        )}

        <AnimatePresence>
          {showForm && (
            <motion.div
              initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }}
              className="card p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-dorfin-text font-semibold">Nuevo ejercicio</h3>
                <button onClick={() => { setShowForm(false); setNombre(''); setMusculo(''); setSeries(1); setDescanso(90); setShowSugerencias(false) }}>
                  <X size={18} className="text-dorfin-muted" />
                </button>
              </div>

              <div className="relative">
                <input
                  placeholder="Nombre del ejercicio (ej: Press banca)"
                  value={nombre}
                  onChange={e => handleNombreChange(e.target.value)}
                  className="input-field"
                  autoFocus
                  onBlur={() => setTimeout(() => setShowSugerencias(false), 150)}
                  onFocus={() => nombre.length >= 2 && sugerencias.length > 0 && setShowSugerencias(true)}
                />
                {showSugerencias && (
                  <div className="absolute top-full left-0 right-0 z-50 mt-1 bg-dorfin-card border border-dorfin-border rounded-xl overflow-hidden shadow-lg">
                    {sugerencias.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onMouseDown={() => {
                          setNombre(s)
                          setShowSugerencias(false)
                        }}
                        className="w-full px-4 py-3 text-left text-dorfin-text text-sm hover:bg-dorfin-surface border-b border-dorfin-border last:border-0"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <input
                placeholder="Músculo (ej: Pectoral) — opcional"
                value={musculo}
                onChange={e => setMusculo(e.target.value)}
                className="input-field"
              />

              <div>
                <p className="text-dorfin-muted text-xs uppercase tracking-widest mb-2">¿Cuántas series?</p>
                <div className="grid grid-cols-4 gap-2">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map(s => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSeries(s)}
                      className={`p-3 rounded-xl text-sm font-medium border transition-all text-center ${
                        series === s
                          ? 'bg-dorfin-green/10 border-dorfin-green text-dorfin-green'
                          : 'card border-dorfin-border text-dorfin-muted'
                      }`}
                    >{s}</button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-dorfin-muted text-xs uppercase tracking-widest mb-2">Descanso entre series (segundos)</p>
                <div className="grid grid-cols-4 gap-2">
                  {[60, 90, 120, 180].map(s => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setDescanso(s)}
                      className={`p-3 rounded-xl text-sm font-medium border transition-all text-center ${
                        descanso === s
                          ? 'bg-dorfin-green/10 border-dorfin-green text-dorfin-green'
                          : 'card border-dorfin-border text-dorfin-muted'
                      }`}
                    >{s}s</button>
                  ))}
                </div>
              </div>

              {/* RIR objetivo por serie */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-dorfin-muted text-xs uppercase tracking-widest">RIR objetivo por serie</p>
                  <span className="text-dorfin-faint text-[10px]">opcional</span>
                </div>
                <div className="space-y-2">
                  {Array.from({ length: series }, (_, i) => {
                    const RIR_OPTS = [
                      { value: 0, label: 'RIR 0', color: 'text-red-400', border: 'border-red-400', bg: 'bg-red-400/10' },
                      { value: 1, label: 'RIR 1', color: 'text-orange-400', border: 'border-orange-400', bg: 'bg-orange-400/10' },
                      { value: 2, label: 'RIR 2', color: 'text-dorfin-green', border: 'border-dorfin-green', bg: 'bg-dorfin-green/10' },
                      { value: 4, label: 'RIR 4+', color: 'text-blue-400', border: 'border-blue-400', bg: 'bg-blue-400/10' },
                    ]
                    const current = rirObjetivo[i]
                    return (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-dorfin-faint text-xs w-12 shrink-0">Serie {i + 1}</span>
                        <div className="flex gap-1 flex-1">
                          {RIR_OPTS.map(opt => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                const next = [...rirObjetivo]
                                next[i] = opt.value
                                setRirObjetivo(next)
                              }}
                              className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium border transition-all ${
                                current === opt.value
                                  ? `${opt.border} ${opt.bg} ${opt.color}`
                                  : 'border-dorfin-border text-dorfin-faint'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <button
                onClick={conRed(handleCreate)}
                disabled={createMutation.isPending || !nombre.trim()}
                className="btn-primary w-full flex items-center justify-center gap-2"
              >
                {createMutation.isPending
                  ? <span className="w-5 h-5 border-2 border-dorfin-bg/40 border-t-dorfin-bg rounded-full animate-spin" />
                  : <><Check size={18} /> Agregar</>
                }
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}