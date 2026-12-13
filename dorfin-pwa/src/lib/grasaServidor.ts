/**
 * Historial de grasa corporal en el servidor (docs/arquitectura/perfil.md, 9.3 y 10).
 *
 * El localStorage (`dorfin-grasa-u{id}-historial`) no se borra nunca: es la copia sin conexión.
 * Sincronizar = pedir lo que hay en el servidor y enviar las entradas locales cuyo `id_cliente`
 * no está. Siempre la misma operación, la primera vez y todas las demás:
 * - las nuevas llevan id aleatorio y `creada_en` (momento de la medición, ISO con hora y zona);
 * - las antiguas, un id calculado (SHA-256 de la entrada normalizada, con la fecha original
 *   entera; dos idénticas se distinguen por su número de aparición). Se escribe en la entrada.
 */
import { medicionesGrasaApi } from '@/lib/api'
import { navegadorSinRed } from '@/lib/red'
import { fechaLocal } from '@/lib/sync/cola'
import type { EntradaHistorial, MedicionGrasaApi } from '@/types'

type Entrada = Record<string, unknown>

/** El mismo máximo que el servidor y que el historial del teléfono. */
const MAX_POR_ENVIO = 200
const MAX_MEDIDAS = 60
const ID_VALIDO = /^[A-Za-z0-9-]{8,36}$/
const ISO_CON_ZONA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/

export const claveHistorialGrasa = (usuarioId: number | string | undefined) => `dorfin-grasa-u${usuarioId}-historial`

const esObjeto = (v: unknown): v is Entrada => !!v && typeof v === 'object' && !Array.isArray(v)
const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const enRango = (v: unknown, min: number, max: number): number | null => {
  const n = numero(v)
  return n !== null && n >= min && n <= max ? n : null
}
const tieneId = (e: Entrada) => typeof e.id_cliente === 'string' && ID_VALIDO.test(e.id_cliente)

// ── id calculado de las entradas antiguas ─────────────────────

/** La entrada como la ve getHistorial (grasa ?? porcentaje, peso ?? 0…), en JSON con las claves
 * ordenadas: la forma vieja y la ya normalizada dan el mismo texto. La fecha va tal cual
 * (ISO completa en las primeras versiones). */
function canonica(e: Entrada): string {
  const medidas = esObjeto(e.medidas)
    ? Object.fromEntries(Object.keys(e.medidas).sort().map((k) => [k, (e.medidas as Entrada)[k]]))
    : {}
  return JSON.stringify({
    categoria: typeof e.categoria === 'string' ? e.categoria : null,
    confianza: numero(e.confianza),
    fecha: typeof e.fecha === 'string' ? e.fecha : 'Sin fecha',
    grasa: numero(e.grasa) ?? numero(e.porcentaje) ?? 0,
    margenError: numero(e.margenError),
    masaGrasa: numero(e.masaGrasa),
    masaLibreGrasa: numero(e.masaLibreGrasa),
    masaMuscular: numero(e.masaMuscular),
    medidas,
    peso: numero(e.peso) ?? 0,
  })
}

async function sha256ComoUuid(texto: string): Promise<string> {
  const huella = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  const h = Array.from(new Uint8Array(huella), (b) => b.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

/** id de una entrada antigua; `aparicion` = 1.ª, 2.ª… entre las idénticas. */
export function idDeterminista(e: Entrada, aparicion: number): Promise<string> {
  return idDeTexto(canonica(e), aparicion)
}

const idDeTexto = (texto: string, aparicion: number) =>
  sha256ComoUuid(aparicion > 1 ? `${texto}#${aparicion}` : texto)

function leerHistorial(clave: string): Entrada[] | null {
  try {
    const p: unknown = JSON.parse(localStorage.getItem(clave) ?? '[]')
    return Array.isArray(p) ? (p as Entrada[]) : null
  } catch {
    return null
  }
}

/** Las entradas sin id, con su texto canónico y su número de aparición. */
function sinId(historial: Entrada[]) {
  const vistas = new Map<string, number>()
  const faltan: { i: number; clave: string; texto: string; aparicion: number }[] = []
  historial.forEach((e, i) => {
    if (!esObjeto(e)) return
    const texto = canonica(e)
    const aparicion = (vistas.get(texto) ?? 0) + 1
    vistas.set(texto, aparicion)
    if (!tieneId(e)) faltan.push({ i, clave: `${aparicion}\u0000${texto}`, texto, aparicion })
  })
  return faltan
}

/** Pone id a las entradas que no lo tienen y lo guarda en el localStorage. No toca nada más.
 * El cálculo es asíncrono: al final se vuelve a leer el historial, por si se guardó una medición
 * mientras tanto. Devuelve el historial tal como queda. */
export async function asegurarIds(usuarioId: number): Promise<Entrada[]> {
  const clave = claveHistorialGrasa(usuarioId)
  const antes = leerHistorial(clave)
  if (!antes) return []
  const pendientes = sinId(antes)
  if (pendientes.length === 0) return antes

  const ids = new Map<string, string>()
  try {
    for (const p of pendientes) ids.set(p.clave, await idDeTexto(p.texto, p.aparicion))
  } catch (e) {
    console.warn('DORFIN: no se pudieron calcular los ids de grasa corporal', e)
    return antes
  }

  const ahora = leerHistorial(clave)
  if (!ahora) return antes
  let cambiado = false
  for (const p of sinId(ahora)) {
    const id = ids.get(p.clave)
    if (id) { ahora[p.i] = { ...ahora[p.i], id_cliente: id }; cambiado = true }
  }
  if (cambiado) {
    try {
      localStorage.setItem(clave, JSON.stringify(ahora))
    } catch (e) {
      console.warn('DORFIN: no se pudieron guardar los ids de grasa corporal', e)
    }
  }
  return ahora
}

// ── De la entrada del teléfono a la del servidor ──────────────

/** Día de la medición: YYYY-MM-DD igual; una ISO con hora → el día en el teléfono
 * (las primeras versiones guardaban toISOString(), en UTC); cualquier otra cosa → null. */
export function fechaDeMedicion(original: unknown): string | null {
  if (typeof original !== 'string') return null
  const dia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(original)
  if (dia) {
    const [a, m, d] = dia.slice(1).map(Number)
    const f = new Date(a, m - 1, d)
    return f.getFullYear() === a && f.getMonth() === m - 1 && f.getDate() === d ? original : null
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(original)) {
    const f = new Date(original)
    return Number.isNaN(f.getTime()) ? null : fechaLocal(f)
  }
  return null
}

/** Lo que se envía al servidor, ya dentro de su validación; null si no se puede enviar
 * (sin id o sin una grasa válida): una sola entrada inválida haría rechazar todo el lote. */
export function aMedicionApi(e: Entrada): MedicionGrasaApi | null {
  if (!esObjeto(e) || !tieneId(e)) return null
  const grasa = enRango(numero(e.grasa) ?? numero(e.porcentaje), 1, 75)
  if (grasa === null) return null

  const sueltas: Entrada = { cintura: e.cintura, cuello: e.cuello, abdomen: e.abdomen, cadera: e.cadera }
  const fuente: Entrada = { ...sueltas, ...(esObjeto(e.medidas) ? e.medidas : {}) }
  const medidas: Record<string, number> = {}
  for (const [k, v] of Object.entries(fuente)) {
    const n = enRango(v, 0, 400)
    if (n !== null && k.length >= 1 && k.length <= 40 && Object.keys(medidas).length < MAX_MEDIDAS) medidas[k] = n
  }
  const habiaMedidas = esObjeto(e.medidas) || Object.values(sueltas).some((v) => v !== undefined)

  const creada = typeof e.creada_en === 'string' && e.creada_en.length <= 40 && ISO_CON_ZONA.test(e.creada_en)
    && !Number.isNaN(new Date(e.creada_en).getTime()) ? e.creada_en : null

  return {
    id_cliente: e.id_cliente as string,
    fecha: fechaDeMedicion(e.fecha),
    fecha_original: e.fecha == null ? null : String(e.fecha).slice(0, 64),
    peso: enRango(e.peso, 0, 400) ?? 0,     // 0 = el teléfono no tenía peso
    grasa,
    margen_error: enRango(e.margenError, 0, 100),
    confianza: enRango(e.confianza, 0, 100),
    categoria: typeof e.categoria === 'string' ? e.categoria.slice(0, 60) : null,
    masa_muscular: enRango(e.masaMuscular, 0, 400),
    masa_grasa: enRango(e.masaGrasa, 0, 400),
    masa_libre_grasa: enRango(e.masaLibreGrasa, 0, 400),
    medidas: habiaMedidas ? medidas : null,
    creada_en: creada,
  }
}

/** Una medición del servidor con la forma del historial local. */
export function desdeApi(m: MedicionGrasaApi): EntradaHistorial {
  const medidas = m.medidas ?? {}
  return {
    fecha: m.fecha ?? m.fecha_original ?? 'Sin fecha',
    peso: m.peso ?? 0,
    grasa: m.grasa,
    porcentaje: m.grasa,
    margenError: m.margen_error ?? undefined,
    confianza: m.confianza ?? undefined,
    categoria: m.categoria ?? undefined,
    masaMuscular: m.masa_muscular ?? undefined,
    masaGrasa: m.masa_grasa ?? undefined,
    masaLibreGrasa: m.masa_libre_grasa ?? undefined,
    cintura: medidas.cintura,
    cuello: medidas.cuello,
    abdomen: medidas.abdomen,
    cadera: medidas.cadera,
    medidas,
    id_cliente: m.id_cliente,
    creada_en: m.creada_en ?? undefined,
  }
}

/** El historial local más las del servidor que no están en el teléfono (otro dispositivo),
 * sin duplicados y por fecha. Sin nada nuevo, el local tal cual. */
export function unirHistorial(local: EntradaHistorial[], servidor: MedicionGrasaApi[]): EntradaHistorial[] {
  const ids = new Set(local.map((h) => h.id_cliente).filter(Boolean))
  const extra = servidor.filter((m) => !ids.has(m.id_cliente)).map(desdeApi)
  if (extra.length === 0) return local
  const dia = (h: EntradaHistorial) => fechaDeMedicion(h.fecha) ?? ''
  return [...local, ...extra]
    .map((h, i) => ({ h, i, d: dia(h) }))
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.i - b.i))
    .map((x) => x.h)
}

// ── Sincronizar ───────────────────────────────────────────────

async function sincronizar(usuarioId: number): Promise<MedicionGrasaApi[] | null> {
  if (navegadorSinRed()) return null
  const local = await asegurarIds(usuarioId)
  let remoto = await medicionesGrasaApi.list()
  if (remoto === null) return null   // backend sin el endpoint todavía

  const enServidor = new Set(remoto.map((m) => m.id_cliente))
  const faltan: MedicionGrasaApi[] = []
  for (const e of local) {
    const m = aMedicionApi(e)
    if (m && !enServidor.has(m.id_cliente)) { enServidor.add(m.id_cliente); faltan.push(m) }
  }
  for (let i = 0; i < faltan.length; i += MAX_POR_ENVIO) {
    remoto = await medicionesGrasaApi.subir(faltan.slice(i, i + MAX_POR_ENVIO))
  }
  return remoto
}

const enCola = new Map<number, Promise<MedicionGrasaApi[] | null>>()

/** Las sincronizaciones de un usuario van una detrás de otra: la que se pide después de
 * «Guardar» ve la medición nueva aunque otra estuviera en marcha. null si no se pudo
 * (sin conexión o backend sin el endpoint): se sigue con lo local. */
export function sincronizarGrasa(usuarioId: number): Promise<MedicionGrasaApi[] | null> {
  const anterior = enCola.get(usuarioId) ?? Promise.resolve(null)
  const siguiente = anterior.catch(() => null).then(() => sincronizar(usuarioId))
  enCola.set(usuarioId, siguiente)
  siguiente.finally(() => { if (enCola.get(usuarioId) === siguiente) enCola.delete(usuarioId) }).catch(() => undefined)
  return siguiente
}
