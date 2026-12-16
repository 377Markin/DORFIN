/**
 * Series pendientes de sincronizar (docs/arquitectura/registro-offline.md, sección 5).
 *
 * - SincronizadorSeries: arranca la sincronización y refresca las consultas cuando el
 *   servidor confirma series. Sin interfaz.
 * - IndicadorPendientes: píldora fija que solo aparece si hay series en la cola; al tocarla
 *   muestra la lista, «Reintentar ahora» y, para las rechazadas, «Descartar».
 * - EstadoSeries: el estado de cada serie completada en la pantalla del ejercicio.
 */
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { CloudOff, AlertTriangle, RefreshCw, X } from 'lucide-react'
import { useAuthStore } from '@/lib/stores/authStore'
import { invalidarPrecarga } from '@/lib/precarga'
import {
  alSincronizar, descartar, estadoDeSerie, iniciarSincronizador, refrescarCola, reintentar, useColaStore,
  type CompletadoPendiente, type EstadoSerie, type MedidaPendiente, type SeriePendiente,
} from '@/lib/sync'
import { confirmar } from '@/lib/confirmacion'

/** Lo que se envía tarde (más de AVISO_MS después de completarla) se anuncia al confirmarse. */
export const AVISO_MS = 2000

export function SincronizadorSeries() {
  const qc = useQueryClient()
  const usuarioId = useAuthStore((s) => (s.isAuthenticated ? s.user?.id : undefined))

  useEffect(() => alSincronizar((r) => {
    qc.invalidateQueries({ queryKey: ['ultimo-log'] })
    qc.invalidateQueries({ queryKey: ['ultimo-log-nombre'] })
    qc.invalidateQueries({ queryKey: ['historial-ejercicio-nombre'] })
    qc.invalidateQueries({ queryKey: ['streak'] })
    qc.invalidateQueries({ queryKey: ['stats'] })
    // También lo que muestra el historial y el estado de las rutinas (y se guarda en el teléfono).
    qc.invalidateQueries({ queryKey: ['historial-semanal'] })
    qc.invalidateQueries({ queryKey: ['routines'] })
    qc.invalidateQueries({ queryKey: ['routine'] })
    // La vuelta del ciclo (docs/arquitectura/ciclo-entrenamiento.md, 7.1).
    qc.invalidateQueries({ queryKey: ['ciclo'] })
    invalidarPrecarga(qc)
    const tardias = r.enviadas.filter((s) => Date.now() - s.creada_en > AVISO_MS).length
    if (tardias > 0) toast.success(tardias === 1 ? '✓ 1 serie sincronizada' : `✓ ${tardias} series sincronizadas`)
    const dias = r.completados.filter((c) => Date.now() - c.creada_en > AVISO_MS).length
    if (dias > 0) toast.success(dias === 1 ? '✓ 1 día completado sincronizado' : `✓ ${dias} días completados sincronizados`)
    // Medidas del mesociclo (mesociclo-ciclo-de-vida.md, D9): la semana ya está en el servidor.
    if (r.medidas?.length || r.medidasRechazadas?.length) {
      qc.invalidateQueries({ queryKey: ['mesociclo-activo'] })
      qc.invalidateQueries({ queryKey: ['mesociclos'] })
    }
    const medidas = (r.medidas ?? []).filter((m) => Date.now() - m.creada_en > AVISO_MS)
    if (medidas.length > 0) toast.success(medidas.length === 1
      ? `✓ Medidas de la semana ${medidas[0].semana} sincronizadas`
      : `✓ ${medidas.length} semanas de medidas sincronizadas`)
  }), [qc])

  // Se reinicia al cambiar de usuario: solo se envían las series de quien tiene la sesión.
  useEffect(() => iniciarSincronizador(), [usuarioId])

  return null
}

// Descartar lo rechazado de la cola, con el aviso propio (docs/arquitectura/dialogos-confirmacion.md).
async function descartarConAviso(idCliente: string) {
  try {
    await descartar(idCliente)
  } catch {
    toast.error('No se pudo descartar')
  }
}

async function descartarSerie(p: SeriePendiente) {
  const { anotaciones, repeticiones, rir, fecha } = p.cuerpo
  const confirmado = await confirmar({
    titulo: 'DESCARTAR SERIE',
    texto: `¿Descartar esta serie de ${p.nombre} (${anotaciones} kg × ${repeticiones} · RIR ${rir} · ${fecha})? No se podrá recuperar.`,
    accion: 'Descartar serie',
    tono: 'peligro',
  })
  if (confirmado) await descartarConAviso(p.id_cliente)
}

async function descartarDia(c: CompletadoPendiente) {
  const confirmado = await confirmar({
    titulo: 'DESCARTAR DÍA',
    texto: `¿Descartar «${c.nombre}» del ${c.fecha}? No se podrá recuperar.`,
    accion: 'Descartar día',
    tono: 'peligro',
  })
  if (confirmado) await descartarConAviso(c.id_cliente)
}

async function descartarMedidaPendiente(m: MedidaPendiente) {
  const confirmado = await confirmar({
    titulo: 'DESCARTAR MEDIDAS',
    texto: `¿Descartar las medidas de la semana ${m.semana} (${m.fecha}) del mesociclo? Tu medición de grasa, si la hubo, se conserva.`,
    accion: 'Descartar medidas',
    tono: 'peligro',
  })
  if (confirmado) await descartarConAviso(m.id_cliente)
}

export function IndicadorPendientes() {
  const { pendientes, completados, medidas, requiereSesion, sincronizando } = useColaStore()
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const [abierto, setAbierto] = useState(false)

  useEffect(() => { void refrescarCola() }, [isAuthenticated])

  if (pendientes.length === 0 && completados.length === 0 && medidas.length === 0) return null
  const otrasRechazadas = [...completados, ...medidas].filter((c) => c.estado === 'rechazada').length
  const rechazadas = pendientes.filter((p) => p.estado === 'rechazada').length + otrasRechazadas
  const sinSesion = !isAuthenticated || requiereSesion

  const partes = [
    pendientes.length > 0 && `${pendientes.length} ${pendientes.length === 1 ? 'serie' : 'series'}`,
    completados.length > 0 && `${completados.length} ${completados.length === 1 ? 'día' : 'días'}`,
    medidas.length > 0 && `${medidas.length} ${medidas.length === 1 ? 'medida' : 'medidas'}`,
  ].filter(Boolean)
  const total = pendientes.length + completados.length + medidas.length
  const resumen = rechazadas > 0
    ? otrasRechazadas === 0
      ? `${rechazadas} ${rechazadas === 1 ? 'serie no se pudo guardar' : 'series no se pudieron guardar'}`
      : `${rechazadas} ${rechazadas === 1 ? 'no se pudo guardar' : 'no se pudieron guardar'}`
    : `${partes.join(' + ')} ${total === 1 ? 'pendiente' : 'pendientes'}`

  return (
    // Va dentro de BarraAvisos, a la derecha; el desplegable se abre debajo de la barra.
    <div className="relative shrink-0" data-testid="indicador-pendientes">
      <button
        onClick={() => setAbierto((v) => !v)}
        className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium border ${
          rechazadas > 0 ? 'bg-dorfin-card text-red-300 border-red-400/70' : 'bg-dorfin-card text-yellow-300 border-yellow-300/60'
        }`}
      >
        {rechazadas > 0 ? <AlertTriangle size={14} /> : <CloudOff size={14} />}
        {resumen}
      </button>

      {abierto && (
        <div className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-1.5rem)] card p-3 space-y-2 text-xs bg-dorfin-card border border-dorfin-border rounded-2xl shadow-lg">
          <div className="flex items-center justify-between">
            <p className="text-dorfin-text font-medium">Guardadas en el teléfono</p>
            <button aria-label="Cerrar" onClick={() => setAbierto(false)} className="text-dorfin-muted"><X size={14} /></button>
          </div>
          {sinSesion && <p className="text-yellow-300">Inicia sesión para sincronizarlas.</p>}
          <ul className="space-y-1.5 max-h-64 overflow-y-auto">
            {pendientes.map((p) => (
              <li key={p.id_cliente} className="flex items-center justify-between gap-2 rounded-xl bg-dorfin-surface px-2 py-1.5">
                <div className="min-w-0">
                  <p className="text-dorfin-text truncate">{p.nombre}</p>
                  <p className="text-dorfin-muted">
                    {p.cuerpo.anotaciones} kg × {p.cuerpo.repeticiones} · RIR {p.cuerpo.rir} · {p.cuerpo.fecha}{' '}
                    {new Date(p.creada_en).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                  <p className={p.estado === 'rechazada' ? 'text-red-300' : 'text-dorfin-muted'}>
                    {p.estado === 'rechazada' ? `Error: ${p.ultimo_error ?? 'rechazada'}` : sincronizando ? 'enviando…' : 'esperando conexión'}
                  </p>
                </div>
                {p.estado === 'rechazada' && (
                  <div className="flex flex-col gap-1 shrink-0">
                    <button className="text-dorfin-green" onClick={() => void reintentar(p.id_cliente)}>Reintentar</button>
                    <button
                      className="text-red-300"
                      onClick={() => void descartarSerie(p)}
                    >Descartar</button>
                  </div>
                )}
              </li>
            ))}
            {completados.map((c) => (
              <li key={c.id_cliente} className="flex items-center justify-between gap-2 rounded-xl bg-dorfin-surface px-2 py-1.5">
                <div className="min-w-0">
                  <p className="text-dorfin-text truncate">{c.tipo === 'descanso' ? 'Descanso' : 'Día completado'}: {c.nombre}</p>
                  <p className="text-dorfin-muted">{c.fecha} {new Date(c.creada_en).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                  <p className={c.estado === 'rechazada' ? 'text-red-300' : 'text-dorfin-muted'}>
                    {c.estado === 'rechazada' ? `Error: ${c.ultimo_error ?? 'rechazado'}` : sincronizando ? 'enviando…' : 'esperando conexión'}
                  </p>
                </div>
                {c.estado === 'rechazada' && (
                  <button
                    className="text-red-300 shrink-0"
                    onClick={() => void descartarDia(c)}
                  >Descartar</button>
                )}
              </li>
            ))}
            {medidas.map((m) => (
              <li key={m.id_cliente} className="flex items-center justify-between gap-2 rounded-xl bg-dorfin-surface px-2 py-1.5">
                <div className="min-w-0">
                  <p className="text-dorfin-text truncate">Medidas: semana {m.semana}</p>
                  <p className="text-dorfin-muted">{m.fecha} {new Date(m.creada_en).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                  <p className={m.estado === 'rechazada' ? 'text-red-300' : 'text-dorfin-muted'}>
                    {m.estado === 'rechazada' ? `Error: ${m.ultimo_error ?? 'rechazada'}` : sincronizando ? 'enviando…' : 'esperando conexión'}
                  </p>
                </div>
                {m.estado === 'rechazada' && (
                  <button
                    className="text-red-300 shrink-0"
                    onClick={() => void descartarMedidaPendiente(m)}
                  >Descartar</button>
                )}
              </li>
            ))}
          </ul>
          {!sinSesion && (
            <button
              onClick={() => void reintentar()}
              disabled={sincronizando}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-dorfin-border py-2 text-dorfin-text"
            >
              <RefreshCw size={13} className={sincronizando ? 'animate-spin' : ''} /> Reintentar ahora
            </button>
          )}
        </div>
      )}
    </div>
  )
}

const ESTILO: Record<EstadoSerie, { icono: string; clase: string }> = {
  sincronizada: { icono: '✓', clase: 'text-dorfin-green border-dorfin-green/30 bg-dorfin-green/5' },
  pendiente:    { icono: '⏳', clase: 'text-yellow-300 border-yellow-300/30 bg-yellow-300/5' },
  error:        { icono: '⚠', clase: 'text-red-300 border-red-400/40 bg-red-500/10' },
}

/** Estado de cada serie completada: «S1 ✓ sincronizada», «S2 ⏳ pendiente», «S3 ⚠ error». */
/** Bajo racha, estadísticas e historial: lo que viene del servidor aún no incluye la cola. */
export function NotaSinSincronizar({ className = '' }: { className?: string }) {
  const n = useColaStore((s) => s.pendientes.filter((p) => p.estado === 'pendiente').length)
  if (n === 0) return null
  return (
    <p className={`text-[11px] text-yellow-300/90 ${className}`}>
      +{n} {n === 1 ? 'serie sin sincronizar no incluida' : 'series sin sincronizar no incluidas'}
    </p>
  )
}

/**
 * `registrando`: id_cliente ya escritos en la copia del ejercicio en curso pero aún no en la cola
 * (docs/arquitectura/ejercicio-en-curso.md 6.1). No están en la cola, pero tampoco en el servidor:
 * cuentan como pendientes, nunca como sincronizadas.
 */
export function EstadoSeries({ series, registrando = [] }: { series: { serieNum: number; idCliente?: string }[]; registrando?: string[] }) {
  const pendientes = useColaStore((s) => s.pendientes)
  const conId = series.filter((s) => s.idCliente)
  if (conId.length === 0) return null
  return (
    <div className="flex flex-wrap gap-1.5 mt-2" aria-label="Estado de las series">
      {conId.map((s) => {
        const estado = registrando.includes(s.idCliente!) ? 'pendiente' : estadoDeSerie(s.idCliente!, { pendientes })
        const { icono, clase } = ESTILO[estado]
        return (
          <span key={s.serieNum} className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${clase}`}>
            {`S${s.serieNum} ${icono} ${estado}`}
          </span>
        )
      })}
    </div>
  )
}

