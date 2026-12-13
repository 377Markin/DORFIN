/**
 * Avisos de confirmación propios, en lugar de window.confirm
 * (docs/arquitectura/dialogos-confirmacion.md, 3).
 *
 * confirmar(opciones) abre el aviso que pinta DialogoConfirmacion (montado una sola vez en
 * App) y devuelve una promesa: true si se pulsa la acción, false si se cancela de cualquier
 * forma (Cancelar, Escape, tocar fuera, cambiar de pantalla).
 *
 * A diferencia de window.confirm, la app sigue viva mientras el aviso está abierto: quien
 * pregunta debe volver a comprobar lo que necesite (red, cola) después del await (4.2).
 */
import { create } from 'zustand'

export interface OpcionesConfirmacion {
  /** Corto, en font-display: «BORRAR RUTINA». */
  titulo: string
  /** La pregunta completa: «¿Borrar la rutina «Pierna»? Se borran…». */
  texto: string
  /** Texto del botón: la acción, nunca «OK». */
  accion: string
  /** 'peligro' = rojo (borrar, quitar, descartar, desmarcar); 'normal' = verde. */
  tono: 'peligro' | 'normal'
  /** Muestra «✓ El historial de tus series se conserva.» en verde. */
  conservaHistorial?: boolean
}

interface AvisoAbierto {
  /** Distinto en cada apertura (clave de la animación). */
  id: number
  opciones: OpcionesConfirmacion
  resolver: (respuesta: boolean) => void
}

interface EstadoConfirmacion {
  abierto: AvisoAbierto | null
  /** Cuántos DialogoConfirmacion hay montados (normalmente 1). */
  anfitriones: number
}

export const useConfirmacionStore = create<EstadoConfirmacion>()(() => ({ abierto: null, anfitriones: 0 }))

/** Protección contra el doble toque: durante este tiempo tras abrir se ignoran los toques. */
export const ajustesConfirmacion = { guardaMs: 300 }

let siguienteId = 1

export function confirmar(opciones: OpcionesConfirmacion): Promise<boolean> {
  const { abierto, anfitriones } = useConfirmacionStore.getState()
  if (anfitriones === 0) {
    // Mejor no hacer nada que ejecutar la acción sin preguntar o dejar la promesa colgada.
    console.error('DORFIN: confirmar() sin DialogoConfirmacion montado; se cancela:', opciones.titulo)
    return Promise.resolve(false)
  }
  // Gana el primero: un segundo aviso nunca sustituye al que se está leyendo.
  if (abierto) return Promise.resolve(false)
  return new Promise((resolver) => {
    useConfirmacionStore.setState({ abierto: { id: siguienteId++, opciones, resolver } })
  })
}

/** Cierra el aviso abierto (si lo hay) con esa respuesta. */
export function responderConfirmacion(respuesta: boolean) {
  const { abierto } = useConfirmacionStore.getState()
  if (!abierto) return
  useConfirmacionStore.setState({ abierto: null })
  abierto.resolver(respuesta)
}

/** Lo llama DialogoConfirmacion al montarse; devuelve la función para desmontarse. */
export function registrarAnfitrion(): () => void {
  useConfirmacionStore.setState((s) => ({ anfitriones: s.anfitriones + 1 }))
  return () => {
    useConfirmacionStore.setState((s) => ({ anfitriones: s.anfitriones - 1 }))
    if (useConfirmacionStore.getState().anfitriones === 0) responderConfirmacion(false)
  }
}
