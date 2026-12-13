/**
 * Estado de la conexión (docs/arquitectura/lectura-offline.md, sección 6).
 *
 * Dos señales:
 * - onlineManager de TanStack Query, alineado con navigator.onLine al arrancar (v5 parte
 *   siempre de «online» y solo cambia con los eventos online/offline).
 * - sinRespuesta: la última petición falló sin respuesta del servidor (wifi sin salida,
 *   cobertura nula aunque navigator diga «online»). Se borra con cualquier respuesta.
 *   Un timeout NO cuenta: suele ser Render despertando, no falta de red.
 */
import { useSyncExternalStore } from 'react'
import { onlineManager } from '@tanstack/react-query'
import { create } from 'zustand'
import toast from 'react-hot-toast'

export const useRedStore = create<{ sinRespuesta: boolean }>()(() => ({ sinRespuesta: false }))

/** true solo si el navegador sabe que no hay red (modo avión). */
export function navegadorSinRed(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/** Al abrir la app: si el teléfono ya sabe que no hay red, las consultas no salen. */
export function iniciarEstadoDeRed() {
  onlineManager.setOnline(!navegadorSinRed())
}

const suscribir = (cb: () => void) => onlineManager.subscribe(cb)
const enLinea = () => onlineManager.isOnline()

export function useEnLinea(): boolean {
  return useSyncExternalStore(suscribir, enLinea, enLinea)
}

/** Sin conexión: el teléfono lo sabe o la última petición se quedó sin respuesta. */
export function useSinConexion(): boolean {
  const online = useEnLinea()
  const sinRespuesta = useRedStore((s) => s.sinRespuesta)
  return !online || sinRespuesta
}

export const MENSAJE_SIN_CONEXION =
  'Necesitas conexión para crear o editar. Puedes seguir entrenando: tus series se guardan en el teléfono.'

export function avisarSinConexion() {
  toast(MENSAJE_SIN_CONEXION, { icon: '📵', id: 'sin-conexion' })
}

/**
 * Lo mismo que useSinConexion (más navigator.onLine), leído en este momento y fuera de React:
 * para volver a comprobar después de un await, p. ej. tras confirmar un aviso
 * (docs/arquitectura/dialogos-confirmacion.md, 4.2).
 */
export function sinConexionAhora(): boolean {
  return !onlineManager.isOnline() || useRedStore.getState().sinRespuesta || navegadorSinRed()
}

/** Envuelve una acción que necesita el servidor: sin conexión, avisa y no hace nada. */
export function exigirConexion<A extends unknown[]>(sinConexion: boolean, accion: (...args: A) => void) {
  return (...args: A) => {
    if (sinConexion) {
      avisarSinConexion()
      return
    }
    accion(...args)
  }
}
