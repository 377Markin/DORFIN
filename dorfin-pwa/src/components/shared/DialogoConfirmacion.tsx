/**
 * Aviso de confirmación de DORFIN (docs/arquitectura/dialogos-confirmacion.md, 2 y 4).
 *
 * Se monta una sola vez en App y pinta lo que pide confirmar() (src/lib/confirmacion.ts):
 * - Hoja de borde a borde que sube desde abajo, como las demás hojas; velo oscuro con
 *   desenfoque, como ConsentModal. Título corto en font-display y la pregunta en el texto.
 * - La acción arriba (roja si destruye, verde si no) y «Cancelar» abajo, con el foco.
 *   Escape, tocar fuera o cambiar de pantalla cancelan.
 * - Durante los primeros 300 ms se ignoran los toques (doble toque en el botón que lo abrió).
 * - Por encima de todo, también de los avisos (toasts), y respetando las zonas seguras.
 */
import { useEffect, useId, useRef, type KeyboardEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Check } from 'lucide-react'
import {
  ajustesConfirmacion, registrarAnfitrion, responderConfirmacion, useConfirmacionStore,
  type OpcionesConfirmacion,
} from '@/lib/confirmacion'
import { ROJO, VERDE } from '@/components/shared/Avisos'
import { COLORES } from '@/lib/colores'

export function DialogoConfirmacion() {
  const abierto = useConfirmacionStore((s) => s.abierto)
  const { pathname } = useLocation()

  useEffect(() => registrarAnfitrion(), [])

  // Cambiar de pantalla con el aviso abierto lo cancela: la pregunta ya no tiene sentido.
  const rutaInicial = useRef(true)
  useEffect(() => {
    if (rutaInicial.current) { rutaInicial.current = false; return }
    responderConfirmacion(false)
  }, [pathname])

  return (
    <AnimatePresence>
      {abierto && <Hoja key={abierto.id} opciones={abierto.opciones} />}
    </AnimatePresence>
  )
}

function Hoja({ opciones }: { opciones: OpcionesConfirmacion }) {
  const id = useId()
  const idTitulo = `${id}-titulo`
  const idTexto = `${id}-texto`
  const idNota = `${id}-nota`
  const accionRef = useRef<HTMLButtonElement>(null)
  const cancelarRef = useRef<HTMLButtonElement>(null)
  const abiertoEn = useRef(Date.now())

  const listo = () => Date.now() - abiertoEn.current >= ajustesConfirmacion.guardaMs
  const responder = (respuesta: boolean) => { if (listo()) responderConfirmacion(respuesta) }

  useEffect(() => {
    // Foco en la opción segura; al cerrar, vuelve a donde estaba.
    const previo = document.activeElement as HTMLElement | null
    cancelarRef.current?.focus()
    // Sin esto, en iOS arrastrar sobre el velo desplaza la página de detrás.
    const raiz = document.documentElement
    const overflowPrevio = raiz.style.overflow
    raiz.style.overflow = 'hidden'
    const alPulsar = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') responderConfirmacion(false) }
    document.addEventListener('keydown', alPulsar)
    return () => {
      document.removeEventListener('keydown', alPulsar)
      raiz.style.overflow = overflowPrevio
      if (previo?.isConnected) previo.focus()
    }
  }, [])

  // Foco atrapado: Tab y Mayús+Tab solo pasan entre los dos botones.
  const alTeclear = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return
    e.preventDefault()
    const destino = document.activeElement === accionRef.current ? cancelarRef.current : accionRef.current
    destino?.focus()
  }

  const peligro = opciones.tono === 'peligro'

  return (
    <>
      <motion.div
        data-testid="velo-confirmacion"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: { duration: 0.15 } }}
        onClick={() => responder(false)}
        className="fixed inset-0 z-[10000] bg-black/80 backdrop-blur-sm overscroll-contain"
      />
      <motion.div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        aria-describedby={opciones.conservaHistorial ? `${idTexto} ${idNota}` : idTexto}
        onKeyDown={alTeclear}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%', transition: { duration: 0.15 } }}
        transition={{ type: 'spring', damping: 28, stiffness: 300 }}
        className="fixed bottom-0 inset-x-0 z-[10001] mx-auto max-w-md max-h-hoja flex flex-col bg-dorfin-card rounded-t-3xl border border-b-0 border-dorfin-border shadow-2xl px-6 pt-6 pb-hoja"
      >
        <h2 id={idTitulo} className="font-display text-2xl text-dorfin-text mb-2">
          {opciones.titulo}
        </h2>

        <div className="min-h-0 overflow-y-auto overscroll-contain">
          <p id={idTexto} className="text-dorfin-muted text-sm leading-relaxed">
            {opciones.texto}
          </p>
          {opciones.conservaHistorial && (
            <div
              data-nota-historial
              className="mt-4 flex items-start gap-2 rounded-2xl border border-dorfin-green/30 bg-dorfin-green/10 px-3 py-2.5 text-dorfin-green text-sm font-medium"
            >
              <Check size={16} strokeWidth={3} aria-hidden="true" className="mt-0.5 flex-none" />
              <p id={idNota}>El historial de tus series se conserva.</p>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col gap-3 flex-none">
          <button
            ref={accionRef}
            onClick={() => responder(true)}
            style={{ backgroundColor: peligro ? ROJO : VERDE, color: COLORES.bg }}
            className="h-12 w-full rounded-2xl font-semibold text-sm active:scale-98 transition-transform"
          >
            {opciones.accion}
          </button>
          <button
            ref={cancelarRef}
            onClick={() => responder(false)}
            className="h-12 w-full rounded-2xl border border-dorfin-purple bg-dorfin-surface text-dorfin-text text-sm font-medium"
          >
            Cancelar
          </button>
        </div>
      </motion.div>
    </>
  )
}
