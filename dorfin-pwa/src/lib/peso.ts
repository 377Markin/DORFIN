/**
 * Peso escrito en una medición o en «Nuevo mesociclo»: 0 < peso ≤ 400 kg, como valida el servidor
 * (mediciones_grasa.peso, mesociclos.peso_inicial). Una sola función para todos los formularios
 * (docs/arquitectura/mesociclo-ciclo-de-vida.md, 11.3): antes, la hoja semanal no validaba y 450 se
 * subía como 0.
 */
export const PESO_MAXIMO = 400
export const MENSAJE_PESO = 'El peso de hoy debe ser mayor que 0 y como mucho 400 kg.'

/** Vacío → sin peso (se usa el del perfil), no inválido. Admite coma decimal. */
export function validarPeso(texto: string | undefined): { peso?: number; invalido: boolean } {
  const t = String(texto ?? '').trim()
  if (!t) return { invalido: false, peso: undefined }
  const n = Number(t.replace(',', '.'))
  return Number.isFinite(n) && n > 0 && n <= PESO_MAXIMO
    ? { invalido: false, peso: n }
    : { invalido: true, peso: undefined }
}
