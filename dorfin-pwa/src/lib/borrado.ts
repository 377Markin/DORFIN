/**
 * Confirmación de las papeleras (docs/arquitectura/perfil.md, 1.1 y 6;
 * docs/arquitectura/dialogos-confirmacion.md). Borrar un ejercicio o una rutina no borra sus
 * series: el historial se conserva por nombre, y el aviso lo dice en verde.
 */
import { confirmar } from '@/lib/confirmacion'

export const confirmarBorrarEjercicio = (nombre: string) =>
  confirmar({
    titulo: 'QUITAR EJERCICIO',
    texto: `¿Quitar «${nombre}» de esta rutina? Se borra el ejercicio de la rutina.`,
    accion: 'Quitar ejercicio',
    tono: 'peligro',
    conservaHistorial: true,
  })

export const confirmarBorrarRutina = (nombre: string) =>
  confirmar({
    titulo: 'BORRAR RUTINA',
    texto: `¿Borrar la rutina «${nombre}»? Se borran la rutina y sus ejercicios.`,
    accion: 'Borrar rutina',
    tono: 'peligro',
    conservaHistorial: true,
  })
