/**
 * Temporizador de descanso de EjercicioPage, fijo encima de la barra inferior.
 *
 * Publica su alto en la variable CSS --alto-temporizador (0 al cerrarse) para que los avisos,
 * que salen abajo (Avisos.tsx), se coloquen encima de él en vez de taparlo
 * (docs/arquitectura/visibilidad-movil.md, sección 10.3).
 *
 * Los segundos se calculan desde la hora de fin del descanso (useSegundosRestantes,
 * docs/arquitectura/ejercicio-en-curso.md 5.1): si iOS suspende la app, al volver se ve lo que
 * queda de verdad.
 */
import { useEffect, useLayoutEffect, useReducer, useRef } from 'react'
import { segundosRestantes, type Descanso } from '@/lib/ejercicioEnCurso'
import { motion } from 'framer-motion'
import { Clock } from 'lucide-react'

export const VARIABLE_ALTO_TEMPORIZADOR = '--alto-temporizador'

/**
 * Segundos que quedan del descanso. Se repinta cada 250 ms y al volver a la app; cada vez se
 * recalcula desde la hora de fin, así que un temporizador parado por iOS no atrasa nada.
 */
export function useSegundosRestantes(d: Descanso | null): number {
  const [, repintar] = useReducer((x: number) => x + 1, 0)
  const fin = d?.fin_en
  useEffect(() => {
    if (fin === undefined) return
    const t = setInterval(repintar, 250)
    document.addEventListener('visibilitychange', repintar)
    window.addEventListener('pageshow', repintar)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', repintar)
      window.removeEventListener('pageshow', repintar)
    }
  }, [fin])
  return segundosRestantes(d)
}

export function TemporizadorDescanso({ seconds, onStop, label = 'Descanso' }: { seconds: number; onStop: () => void; label?: string }) {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const raiz = document.documentElement
    const el = ref.current
    const fijar = () => raiz.style.setProperty(VARIABLE_ALTO_TEMPORIZADOR, `${el ? el.offsetHeight : 0}px`)
    fijar()
    let observador: ResizeObserver | undefined
    if (el && typeof ResizeObserver !== 'undefined') {
      observador = new ResizeObserver(fijar)
      observador.observe(el)
    }
    return () => {
      observador?.disconnect()
      raiz.style.setProperty(VARIABLE_ALTO_TEMPORIZADOR, '0px')
    }
  }, [])

  return (
    <motion.div ref={ref} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }}
      className="fixed left-4 right-4 mx-auto bg-dorfin-card border border-dorfin-green/30 rounded-2xl p-4 flex items-center gap-4 shadow-glow-sm z-40" style={{ maxWidth: 'calc(100vw - 2rem)', bottom: 'calc(5rem + env(safe-area-inset-bottom))' }}>
      <Clock size={20} className="text-dorfin-green shrink-0" />
      <div className="flex-1">
        <p className="text-dorfin-muted text-xs">{label}</p>
        <p className="font-display text-2xl text-dorfin-green">{mins}:{secs.toString().padStart(2, '0')}</p>
      </div>
      <button onClick={onStop} className="btn-ghost text-sm py-2 px-4">Saltar</button>
    </motion.div>
  )
}
