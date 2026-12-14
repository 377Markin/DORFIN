/**
 * Reanudar el ejercicio en curso (docs/arquitectura/ejercicio-en-curso.md, sección 4).
 *
 * - ReanudarAlAbrir: una vez por arranque y usuario. Copia caducada (3 h sin actividad) → se borra,
 *   con aviso si tenía series hechas. Si estabas en el ejercicio cuando iOS cerró la app
 *   (`en_pantalla`), te lleva directo a él (D3).
 * - TarjetaEjercicioAMedias: si saliste tú del ejercicio, «Continuar» o «Descartar» (Inicio y rutina).
 */
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Dumbbell } from 'lucide-react'
import { useAuthStore } from '@/lib/stores/authStore'
import { useWorkoutStore } from '@/lib/stores/workoutStore'
import {
  caducado, estadoDeRuta, serieActual, seriesHechas, type EjercicioEnCurso,
} from '@/lib/ejercicioEnCurso'

const useUsuarioActivo = () => useAuthStore((s) => (s.isAuthenticated ? s.user?.id : undefined))

const dondeVa = (f: EjercicioEnCurso) =>
  f.fase === 'warmup' ? `aproximación ${f.aproximacion + 1}` : `serie ${serieActual(f)} de ${f.total_series}`

export function ReanudarAlAbrir() {
  const usuarioId = useUsuarioActivo()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const revisado = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (usuarioId === undefined || revisado.current === usuarioId) return
    revisado.current = usuarioId
    const st = useWorkoutStore.getState()
    const f = st.cargar(usuarioId)
    if (!f) return
    if (caducado(f)) {
      st.descartar(usuarioId)
      const hechas = seriesHechas(f)
      if (hechas > 0) {
        toast(`${f.ejercicio.nombre} quedó a medias (${hechas} de ${f.total_series} series guardadas)`, { icon: '📋', id: 'ejercicio-caducado' })
      }
      return
    }
    if (f.en_pantalla && f.tocado && !pathname.startsWith('/ejercicio/')) {
      navigate(`/ejercicio/${f.ejercicio.id}`, { replace: true, state: estadoDeRuta(f) })
      toast(`Retomando ${f.ejercicio.nombre} · ${dondeVa(f)}`, { icon: '🏋️', id: 'retomando' })
    }
  }, [usuarioId])

  return null
}

export function TarjetaEjercicioAMedias({ rutinaId }: { rutinaId?: string | number }) {
  const usuarioId = useUsuarioActivo()
  const enCurso = useWorkoutStore((s) => s.enCurso)
  const navigate = useNavigate()

  useEffect(() => {
    if (usuarioId !== undefined) useWorkoutStore.getState().cargar(usuarioId)
  }, [usuarioId])

  const f = enCurso
  if (!f || f.usuario_id !== usuarioId || !f.tocado || f.en_pantalla || caducado(f)) return null
  if (rutinaId !== undefined && String(rutinaId) !== f.rutina_id) return null

  return (
    <div className="card p-4 border-dorfin-green/40 flex items-center gap-3" data-testid="ejercicio-a-medias">
      <Dumbbell size={20} className="text-dorfin-green shrink-0" aria-hidden="true" />
      <p className="flex-1 min-w-0 text-dorfin-text text-sm">
        {`${f.ejercicio.nombre} a medias · ${seriesHechas(f)} de ${f.total_series} series`}
      </p>
      <button
        onClick={() => useWorkoutStore.getState().descartar(f.usuario_id)}
        className="text-dorfin-muted text-xs underline min-h-11 px-1"
      >
        Descartar
      </button>
      <button
        onClick={() => navigate(`/ejercicio/${f.ejercicio.id}`, { state: estadoDeRuta(f) })}
        className="btn-primary !py-2 !px-4 text-sm"
      >
        Continuar
      </button>
    </div>
  )
}
