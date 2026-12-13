/**
 * Ayuda para las pruebas que pasan por el aviso de confirmación propio
 * (docs/arquitectura/dialogos-confirmacion.md). No es un archivo de pruebas.
 */
import { screen, within, fireEvent } from '@testing-library/react'
import { ajustesConfirmacion } from '@/lib/confirmacion'

/** Sin la protección contra el doble toque: las pruebas pulsan en cuanto se abre el aviso. */
export function sinGuarda() {
  ajustesConfirmacion.guardaMs = 0
}

export const avisoAbierto = () => screen.findByRole('alertdialog')

/** Pulsa un botón dentro del aviso abierto («Cancelar», «Borrar rutina»…). */
export async function pulsarEnAviso(nombre: string | RegExp) {
  const aviso = await avisoAbierto()
  fireEvent.click(within(aviso).getByRole('button', { name: nombre }))
}
