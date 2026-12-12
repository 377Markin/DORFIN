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
    <div
      role="status"
      className="fixed top-0 left-0 right-0 z-40 mx-auto max-w-md flex items-center justify-center gap-1.5 bg-dorfin-card/95 border-b border-dorfin-border px-3 py-1 text-[11px] text-dorfin-muted"
      style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.25rem)' }}
    >
      <WifiOff size={12} className="shrink-0" />
      <span>{textoSinConexion(hora)}</span>
    </div>
  )
}
