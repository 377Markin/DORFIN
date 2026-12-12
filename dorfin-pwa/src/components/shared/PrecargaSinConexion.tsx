/**
 * Pide GET /rutinas/precarga al abrir la app con red (y cuando se invalida: tras sincronizar la
 * cola o cambiar rutinas o ejercicios) y coloca cada pieza en las claves de las pantallas, que
 * se guardan en el teléfono. Así, sin red, hay «la última vez» y el peso sugerido de TODOS los
 * ejercicios, sin haber abierto cada uno (docs/arquitectura/lectura-offline.md, sección 13.2).
 *
 * ['precarga'] no se guarda en el teléfono (sus piezas sí). Si el backend aún no tiene el
 * endpoint (404), no hace nada: la app funciona como antes.
 */
import { useEffect } from 'react'
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query'
import { routinesApi } from '@/lib/api'
import { CLAVE_PRECARGA, aplicarPrecarga } from '@/lib/precarga'

export function PrecargaSinConexion() {
  const qc = useQueryClient()
  const restaurando = useIsRestoring()
  // Después de restaurar la copia: así lo restaurado nunca pisa lo que trae la precarga.
  const { data, dataUpdatedAt } = useQuery({
    queryKey: CLAVE_PRECARGA,
    queryFn: () => routinesApi.precarga(),
    enabled: !restaurando,
    staleTime: 1000 * 60 * 5,
  })

  useEffect(() => {
    if (data) aplicarPrecarga(qc, data, dataUpdatedAt)
  }, [qc, data, dataUpdatedAt])

  return null
}
