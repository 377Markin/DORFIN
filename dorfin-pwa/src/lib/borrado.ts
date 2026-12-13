/**
 * Textos de confirmación de las papeleras (docs/arquitectura/perfil.md, 1.1 y 6).
 * Borrar un ejercicio o una rutina no borra sus series: el historial se conserva por nombre.
 */
export const confirmarBorrarEjercicio = (nombre: string) =>
  window.confirm(
    `¿Quitar «${nombre}» de esta rutina?\n\nSe borra el ejercicio de la rutina. El historial de tus series se conserva.`,
  )

export const confirmarBorrarRutina = (nombre: string) =>
  window.confirm(
    `¿Borrar la rutina «${nombre}»?\n\nSe borran la rutina y sus ejercicios. El historial de tus series se conserva.`,
  )
