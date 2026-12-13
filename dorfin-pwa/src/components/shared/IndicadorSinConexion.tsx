/**
 * «Sin conexión · datos de hace X» (docs/arquitectura/lectura-offline.md, sección 6).
 * X = hora del dato del servidor más reciente que hay en la caché.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { formatDistanceToNow } from 'date-fns'
import { es } from 'date-fns/locale'
import { WifiOff } from 'lucide-react'
import { useSinConexion, useRedStore, navegadorSinRed } from '@/lib/red'
import { comprobarConexion } from '@/lib/api/client'
import { horaDatosMasRecientes } from '@/lib/cacheConsultas'

export function textoSinConexion(hora: number | null, ahora = Date.now()): string {
  if (hora === null) return 'Sin conexión · no hay datos guardados'
  if (ahora - hora < 60000) return 'Sin conexión · datos de hace un momento'
  return `Sin conexión · datos de hace ${formatDistanceToNow(hora, { locale: es })}`
}

export function IndicadorSinConexion() {
  const qc = useQueryClient()
  const sinConexion = useSinConexion()
  const cache = qc.getQueryCache()
  const hora = useSyncExternalStore(
    (cb) => cache.subscribe(cb),
    () => horaDatosMasRecientes(qc),
    () => horaDatosMasRecientes(qc),
  )
  // Para que «hace X» avance aunque no cambie nada más.
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!sinConexion) return
    const t = setInterval(() => setTick((n) => n + 1), 30000)
    return () => clearInterval(t)
  }, [sinConexion])

  // Si se cree que no hay salida (wifi sin internet) pero el teléfono dice que hay red, se
  // vuelve a comprobar cada 20 s y al volver a la app: nada más dispara un aviso de «online».
  const sinRespuesta = useRedStore((s) => s.sinRespuesta)
  useEffect(() => {
    if (!sinRespuesta) return
    const comprobar = () => { if (!navegadorSinRed()) void comprobarConexion() }
    const alVolver = () => { if (document.visibilityState === 'visible') comprobar() }
    const t = setInterval(comprobar, 20000)
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver) }
  }, [sinRespuesta])

  if (!sinConexion) return null
  return (
    // Va dentro de BarraAvisos (opaca, bajo la barra de estado): aquí solo el contenido.
    <div role="status" className="flex items-center gap-1.5 min-w-0 text-xs font-medium text-dorfin-text">
      <WifiOff size={14} className="shrink-0 text-yellow-300" aria-hidden="true" />
      <span className="truncate">{textoSinConexion(hora)}</span>
    </div>
  )
}
