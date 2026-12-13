import type { AxiosError } from 'axios'

/**
 * El mensaje que manda el servidor en `detail`, para enseñárselo al usuario.
 * FastAPI lo da como texto (HTTPException) o como lista de errores de validación (422), cada uno
 * con su `msg`: los del mesociclo están en español (docs/arquitectura/mesociclo.md, 3.1).
 * Si no hay mensaje (sin red, 5xx sin cuerpo…), `porDefecto`.
 */
export function mensajeDelServidor(e: unknown, porDefecto: string): string {
  const detail = (e as AxiosError<{ detail?: unknown }>)?.response?.data?.detail
  if (typeof detail === 'string' && detail.trim()) return detail
  if (Array.isArray(detail)) {
    const mensajes = detail
      .map((d) => (d && typeof d === 'object' ? (d as { msg?: unknown }).msg : undefined))
      .filter((m): m is string => typeof m === 'string' && m.trim() !== '')
    if (mensajes.length) return mensajes.join(' ')
  }
  return porDefecto
}
