import type { Ciclo, CicloAnterior, CicloRutina, Routine, TipoRutina } from '@/types'
import type { CompletadoPendiente } from '@/lib/sync/completados'

/**
 * «Día x de N»: posición en el ciclo que calcula el servidor por (dia, id), no el `dia` guardado,
 * que con datos antiguos puede estar repetido (docs/arquitectura/ciclo-entrenamiento.md, sección 4).
 * Sin posición (backend anterior o copia guardada antigua): «Día {dia}», como antes.
 */
export function etiquetaDia(r: Pick<Routine, 'dia' | 'posicion' | 'n'>): string {
  return r.posicion != null && r.n != null ? `Día ${r.posicion} de ${r.n}` : `Día ${r.dia}`
}

// ── Vuelta que se ve: la del servidor + la cola del teléfono (sección 7.1) ─────────────────────
// Mismas reglas que app/services/ciclo.py (_tramos): una rutina cuenta una vez por vuelta; la vuelta
// se cierra «completa» al estar hechas todas; un ENTRENO ya hecho en otra fecha la cierra «por
// repetición» y abre la siguiente; un descanso de más o el mismo entreno el mismo día no cuentan.
// El servidor manda: en cuanto responde, la cola ya no tiene lo subido.

export interface RutinaVista extends CicloRutina {
  /** Hecha por algo que aún está en la cola del teléfono. */
  pendienteDeSubir: boolean
  /** Descanso registrado hoy (cuente o no para la vuelta). */
  registradoHoy: boolean
}

export interface VistaCiclo extends Omit<Ciclo, 'numero' | 'rutinas'> {
  /** Vuelta que se ve; si aún no empieza, la que empezará (0 sin ninguna vuelta todavía). */
  numero: number
  empezada: boolean
  rutinas: RutinaVista[]
}

interface Hecha { fecha: string; id_cliente: string | null; pendiente: boolean; orden: number }
interface Tramo {
  numero: number
  lista: Omit<CicloRutina, 'estado' | 'fecha_hecha' | 'id_cliente'>[]
  contadas: Map<number, Hecha>
  fechas: string[]          // todas las del tramo (también descansos de más y duplicados)
  fin: string | null
  cerrada_por: 'completa' | 'repeticion' | null
  inicio: string | null
  tocado: boolean           // cambió por la cola: se recalcula lo que el servidor ya traía
}

const DIA_MS = 86_400_000
const diasEntre = (a: string, b: string) =>
  Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DIA_MS)
const ayer = (f: string) => new Date(Date.parse(f + 'T00:00:00Z') - DIA_MS).toISOString().slice(0, 10)

const listaActual = (rutinas: Routine[]) =>
  [...rutinas]
    .sort((a, b) => (a.posicion ?? a.dia) - (b.posicion ?? b.dia) || a.id - b.id)
    .map((r, i) => ({
      rutina_id: r.id, nombre: r.nombre, posicion: r.posicion ?? i + 1,
      tipo: (r.nombre.toLowerCase().includes('descanso') ? 'descanso' : 'entreno') as TipoRutina,
    }))

function tramoNuevo(numero: number, rutinas: Routine[]): Tramo {
  return { numero, lista: listaActual(rutinas), contadas: new Map(), fechas: [], fin: null, cerrada_por: null, inicio: null, tocado: true }
}

function retrasoDe(t: Tramo, hoy: string, ultimaDelServidor: string | null): number {
  if (!t.inicio) return 0
  let hasta: string
  if (t.fin) hasta = t.fin
  else {
    const fechas = [...t.fechas, ...(ultimaDelServidor ? [ultimaDelServidor] : [])]
    hasta = fechas.some((f) => f >= hoy) ? hoy : ayer(hoy)
    for (const f of fechas) if (f > hasta) hasta = f
  }
  const transcurridos = hasta >= t.inicio ? diasEntre(t.inicio, hasta) + 1 : 0
  return transcurridos - t.contadas.size
}

function siguienteDe(t: Tramo): number | null {
  if (t.fin || t.contadas.size === 0) return null
  let ultima: { id: number; h: Hecha } | null = null
  for (const [id, h] of t.contadas) {
    if (!t.lista.some((r) => r.rutina_id === id)) continue
    if (!ultima || h.fecha > ultima.h.fecha || (h.fecha === ultima.h.fecha && h.orden > ultima.h.orden)) ultima = { id, h }
  }
  if (!ultima) return null
  const p = t.lista.findIndex((r) => r.rutina_id === ultima!.id)
  for (let k = 1; k <= t.lista.length; k++) {
    const r = t.lista[(p + k) % t.lista.length]
    if (!t.contadas.has(r.rutina_id)) return r.rutina_id
  }
  return null
}

function resumenDe(t: Tramo, hoy: string): CicloAnterior {
  const faltan = t.lista.filter((r) => !t.contadas.has(r.rutina_id))
  return {
    numero: t.numero, inicio: t.inicio!, fin: t.fin!, cerrada_por: t.cerrada_por!,
    retraso: retrasoDe(t, hoy, null),
    no_hechas: faltan.filter((r) => r.tipo === 'entreno').map((r) => r.nombre),
    no_registrados: faltan.filter((r) => r.tipo === 'descanso').map((r) => r.nombre),
  }
}

export function combinarCiclo(
  srv: Ciclo | null | undefined, rutinas: Routine[], cola: CompletadoPendiente[], hoy: string,
): VistaCiclo {
  // 1. Punto de partida: la vuelta que da el servidor (o ninguna).
  let actual: Tramo | null = null
  let previo: Tramo | null = null
  const base = srv?.numero ?? (srv?.anterior ? srv.anterior.numero : 0)
  if (srv && srv.numero != null) {
    actual = {
      numero: srv.numero,
      lista: srv.rutinas.map(({ rutina_id, nombre, posicion, tipo }) => ({ rutina_id, nombre, posicion, tipo })),
      contadas: new Map(srv.rutinas.filter((r) => r.estado === 'hecha' && r.fecha_hecha).map((r) => [
        r.rutina_id, { fecha: r.fecha_hecha!, id_cliente: r.id_cliente, pendiente: false, orden: 0 },
      ])),
      fechas: srv.rutinas.flatMap((r) => (r.fecha_hecha ? [r.fecha_hecha] : [])),
      fin: srv.fin, cerrada_por: srv.cerrada_por, inicio: srv.inicio, tocado: false,
    }
  }
  const ultimaDelServidor = srv?.dias?.length ? srv.dias[srv.dias.length - 1].fecha : null
  const descansoHoy = new Set<number>()

  // 2. La cola encima, en el orden en que el servidor la ordenará: (fecha, momento).
  const pendientes = cola.filter((c) => c.estado === 'pendiente')
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || Date.parse(a.momento) - Date.parse(b.momento))
  pendientes.forEach((c, i) => {
    const orden = i + 1
    if (c.tipo === 'descanso' && c.fecha === hoy) descansoHoy.add(c.rutina_id)
    if (actual && actual.fin) {
      const previa = actual.contadas.get(c.rutina_id)
      const seQueda = actual.cerrada_por === 'completa' && c.fecha === actual.fin && previa !== undefined
        && (c.tipo === 'descanso' || previa.fecha === c.fecha)
      if (seQueda) { actual.fechas.push(c.fecha); return }
      previo = actual
      actual = null
    }
    if (!actual) actual = tramoNuevo((previo?.numero ?? base) + 1, rutinas)
    const t: Tramo = actual
    t.tocado = true
    const previa = t.contadas.get(c.rutina_id)
    if (previa) {
      if (c.tipo === 'entreno' && c.fecha !== previa.fecha) {
        t.cerrada_por = 'repeticion'
        t.fin = t.fechas.reduce((m, f) => (f > m ? f : m), t.fechas[0])
        previo = t
        actual = tramoNuevo(t.numero + 1, rutinas)
        actual.contadas.set(c.rutina_id, { fecha: c.fecha, id_cliente: c.id_cliente, pendiente: true, orden })
        actual.fechas.push(c.fecha)
        actual.inicio = c.fecha
      } else {
        t.fechas.push(c.fecha) // duplicado del mismo día o descanso de más
        return
      }
    } else {
      t.contadas.set(c.rutina_id, { fecha: c.fecha, id_cliente: c.id_cliente, pendiente: true, orden })
      t.fechas.push(c.fecha)
      if (!t.inicio || c.fecha < t.inicio) t.inicio = c.fecha
    }
    const a = actual!
    if (!a.fin && a.lista.length > 0 && a.lista.every((r) => a.contadas.has(r.rutina_id))) {
      a.cerrada_por = 'completa'
      a.fin = c.fecha
    }
  })

  // 3. Una vuelta cerrada se ve hasta el final de ese día; después, la siguiente aún sin empezar.
  let anterior: CicloAnterior | null = srv?.anterior ?? null
  if (previo) anterior = resumenDe(previo, hoy)
  if (actual && (actual as Tramo).fin && (actual as Tramo).fin! < hoy) {
    anterior = resumenDe(actual, hoy)
    previo = actual
    actual = null
  }

  const n = actual ? actual.lista.length : rutinas.length || srv?.n || 0
  if (!actual) {
    const lista = listaActual(rutinas).length ? listaActual(rutinas) : (srv?.rutinas ?? [])
    return {
      numero: previo ? (previo as Tramo).numero + 1 : base > 0 && srv?.numero == null ? base + 1 : base,
      empezada: false, inicio: null, fin: null, cerrada_por: null,
      n, hechos: 0, retraso: 0, siguiente: null, dias: [], anterior,
      rutinas: lista.map((r) => ({
        rutina_id: r.rutina_id, nombre: r.nombre, posicion: r.posicion, tipo: r.tipo,
        estado: 'pendiente', fecha_hecha: null, id_cliente: null, pendienteDeSubir: false,
        registradoHoy: descansoHoy.has(r.rutina_id),
      })),
    }
  }

  const t: Tramo = actual
  const deHoyEnElServidor = srv?.dias?.find((d) => d.fecha === hoy)?.estado
  return {
    numero: t.numero,
    empezada: true,
    inicio: t.inicio,
    fin: t.fin,
    cerrada_por: t.cerrada_por,
    n: t.lista.length,
    hechos: t.contadas.size,
    retraso: t.tocado || !srv ? retrasoDe(t, hoy, ultimaDelServidor) : srv.retraso,
    siguiente: t.tocado || !srv ? siguienteDe(t) : srv.siguiente,
    dias: t.tocado ? (srv?.numero === t.numero ? srv.dias : []) : (srv?.dias ?? []),
    anterior,
    rutinas: t.lista.map((r) => {
      const h = t.contadas.get(r.rutina_id)
      return {
        ...r,
        estado: h ? 'hecha' : t.fin ? (r.tipo === 'descanso' ? 'no_registrado' : 'no_hecha') : 'pendiente',
        fecha_hecha: h?.fecha ?? null,
        id_cliente: h?.id_cliente ?? null,
        pendienteDeSubir: h?.pendiente ?? false,
        registradoHoy: r.tipo === 'descanso' && (descansoHoy.has(r.rutina_id) || h?.fecha === hoy
          || deHoyEnElServidor === 'descanso_de_mas'),
      }
    }),
  }
}

// ── Marcas por ejercicio, por vuelta (sección 7.2) ─────────────────────────────────────────────
export const claveMarcas = (usuarioId: number, rutinaId: number | string, numero: number) =>
  `dorfin-completados-u${usuarioId}-r${rutinaId}-v${numero}`

const leerIds = (clave: string): number[] => {
  try {
    const v = JSON.parse(localStorage.getItem(clave) || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'number') : []
  } catch { return [] }
}

export const leerMarcas = (usuarioId: number, rutinaId: number | string, numero: number) =>
  leerIds(claveMarcas(usuarioId, rutinaId, numero))

/**
 * Con la vuelta ya conocida: las marcas de hoy (clave antigua por fecha) y las de antes de la
 * primera vuelta (v0) pasan a la vuelta actual; las de otras fechas y otras vueltas se borran, y
 * también la del reinicio de 5 h. Solo las del usuario indicado.
 */
export function migrarMarcasLocales(usuarioId: number, numero: number, hoy: Date = new Date()) {
  const patron = new RegExp(`^dorfin-completados-u${usuarioId}-r(\\d+)-(.+)$`)
  const claves: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k) claves.push(k)
  }
  for (const k of claves) {
    const m = patron.exec(k)
    if (!m) continue
    const [, rutina, resto] = m
    const vuelta = /^v(\d+)$/.exec(resto)
    if (vuelta && Number(vuelta[1]) === numero) continue
    const pasa = vuelta ? Number(vuelta[1]) === 0 : resto === hoy.toDateString()
    if (pasa) {
      const destino = claveMarcas(usuarioId, rutina, numero)
      const union = [...new Set([...leerIds(destino), ...leerIds(k)])]
      localStorage.setItem(destino, JSON.stringify(union))
    }
    localStorage.removeItem(k)
  }
  localStorage.removeItem(`dorfin-ciclo-completado-u${usuarioId}`)
}
