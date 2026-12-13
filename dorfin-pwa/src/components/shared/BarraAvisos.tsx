/**
 * Barra de avisos de la app (docs/arquitectura/visibilidad-movil.md, 3.3): «Sin conexión ·
 * datos de hace X» a la izquierda y la píldora de series pendientes a la derecha, en una sola
 * fila justo debajo de la barra de estado y su holgura. Opaca, sin solaparse entre sí.
 *
 * Publica su alto en la variable CSS --alto-barra-avisos (0 si no se ve) para que las
 * cabeceras (.pt-cabecera) bajen en vez de quedar tapadas.
 *
 * Los dos indicadores se montan siempre (IndicadorPendientes refresca la cola al montarse;
 * IndicadorSinConexion comprueba la conexión): la barra solo se oculta.
 */
import { useLayoutEffect, useRef } from 'react'
import { useSinConexion } from '@/lib/red'
import { useColaStore } from '@/lib/sync'
import { IndicadorSinConexion } from '@/components/shared/IndicadorSinConexion'
import { IndicadorPendientes } from '@/components/shared/SeriesPendientes'

export const VARIABLE_ALTO = '--alto-barra-avisos'

export function BarraAvisos({ conSinConexion }: { conSinConexion: boolean }) {
  const sinConexion = useSinConexion() && conSinConexion
  const hayPendientes = useColaStore((s) => s.pendientes.length > 0)
  const visible = sinConexion || hayPendientes
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const raiz = document.documentElement
    const el = ref.current
    const fijar = () => raiz.style.setProperty(VARIABLE_ALTO, `${visible && el ? el.offsetHeight : 0}px`)
    fijar()
    let observador: ResizeObserver | undefined
    if (visible && el && typeof ResizeObserver !== 'undefined') {
      observador = new ResizeObserver(fijar)
      observador.observe(el)
    }
    return () => {
      observador?.disconnect()
      raiz.style.setProperty(VARIABLE_ALTO, '0px')
    }
  }, [visible])

  return (
    <div
      ref={ref}
      data-testid="barra-avisos"
      hidden={!visible}
      className="fixed inset-x-0 top-[var(--alto-zona-superior)] z-[55] mx-auto max-w-md bg-dorfin-surface border-b border-dorfin-purple shadow-card"
    >
      <div className="flex items-center gap-2 px-3 py-1.5 min-h-[2.25rem]">
        <div className="flex-1 min-w-0">{conSinConexion && <IndicadorSinConexion />}</div>
        <IndicadorPendientes />
      </div>
    </div>
  )
}
