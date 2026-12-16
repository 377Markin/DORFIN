/**
 * Mesociclo (docs/arquitectura/mesociclo.md, #19).
 *
 * 1. La fecha de inicio es la del teléfono, no la de UTC: a las 20:00 del sábado en Colombia,
 *    toISOString() ya da domingo.
 * 2. Si crear, extender o guardar la meta falla, se avisa con el mensaje del servidor; un peso vacío
 *    se avisa sin hacer la petición.
 * 3. La semana N se desbloquea el día 7·(N−1), como «Sem N» (antes, cada 5 días).
 * 5. Ciclo de vida (docs/arquitectura/mesociclo-ciclo-de-vida.md, #49): termina por tiempo o al
 *    registrar todas las semanas; las pasadas sin medidas, «Sin registrar»; «Nuevo mesociclo»;
 *    «Próxima medición» con frecuencia semanal.
 * 4. «Progreso del mesociclo» en Perfil compara la semana 1 con la última aunque el historial
 *    llegue después de pintarse vacío (copia guardada y luego respuesta del servidor, #45).
 * Datos ficticios; la API se simula con el adaptador de axios.
 */
// Antes de crear cualquier Date: el teléfono está en Colombia (UTC − 5, sin horario de verano).
process.env.TZ = 'America/Bogota'

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import toast from 'react-hot-toast'
import type { Mesociclo } from '@/types'

const estado = vi.hoisted(() => ({ meso: null as unknown }))

vi.mock('@/lib/hooks', async (original) => {
  const real = await original<typeof import('@/lib/hooks')>()
  return {
    ...real,
    useMesocicloActivo: () => ({ data: estado.meso, isLoading: false }),
    useGrasaSincronizada: () => ({ getHistorial: () => [], saveHistorial: () => undefined, saveMedidas: () => undefined, getUltimaMedicion: () => null }),
    useStats: () => ({ data: undefined, isLoading: false }),
    useLogout: () => ({ mutate: () => undefined, isPending: false }),
  }
})

import { apiClient } from '@/lib/api/client'
import { useAuthStore } from '@/lib/stores/authStore'
import MesocicloPage from '@/pages/MesocicloPage'
import { DialogoConfirmacion } from '@/components/shared/DialogoConfirmacion'
import { ajustesConfirmacion } from '@/lib/confirmacion'
import PerfilPage from '@/pages/PerfilPage'

type Respuesta = { status: number; data: unknown }
let enviadas: InternalAxiosRequestConfig[] = []

/** Responde a cada petición con `responder` (por defecto 200 con el cuerpo enviado). */
function simularApi(responder: (c: InternalAxiosRequestConfig) => Respuesta = (c) => ({ status: 200, data: c.data ? JSON.parse(c.data) : {} })) {
  enviadas = []
  apiClient.defaults.adapter = (config) => {
    enviadas.push(config)
    const { status, data } = responder(config)
    const resp = { data, status, statusText: '', headers: {}, config } as AxiosResponse
    if (status >= 400) {
      return Promise.reject(new AxiosError(`Error ${status}`, 'ERR_BAD_REQUEST', config, null, resp))
    }
    return Promise.resolve(resp)
  }
}

const error422 = (msg: string): Respuesta => ({ status: 422, data: { detail: [{ type: 'valor_invalido', loc: ['body'], msg }] } })

const MESO: Mesociclo = {
  id: 5, usuario_id: 7, fecha_inicio: '2026-12-01', peso_inicial: 80, medidas: {},
  meta: 'Hipertrofia', duracion_semanas: 12, frecuencia_medidas: 'semanal', historial_medidas: [],
}

function pintar(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>)
}

/** Fija «ahora» (solo Date: framer-motion y las promesas siguen con el reloj real). */
function ahora(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

beforeEach(() => {
  estado.meso = null
  useAuthStore.setState({
    user: { id: 7, nombre: 'Atleta', email: 'atleta@example.com', meta: 'Hipertrofia' } as never,
    isAuthenticated: true,
  })
  simularApi()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  toast.remove()
})

async function crearMesociclo(peso: string) {
  fireEvent.click(screen.getByRole('button', { name: /crear mesociclo/i }))
  const campo = await screen.findByPlaceholderText('75')
  if (peso) fireEvent.change(campo, { target: { value: peso } })
  const botones = screen.getAllByRole('button', { name: /crear mesociclo/i })
  fireEvent.click(botones[botones.length - 1])
}

const posts = (url: RegExp) => enviadas.filter((c) => c.method === 'post' && url.test(c.url ?? ''))

describe('1. Fecha de inicio', () => {
  it('creado el sábado a las 20:00 en Colombia, empieza el sábado (no el domingo de UTC)', async () => {
    // Precondición: el entorno de la prueba está de verdad en Colombia.
    expect(new Date('2026-12-13T01:00:00Z').getDate()).toBe(12)
    ahora('2026-12-13T01:00:00Z')
    pintar(<MesocicloPage />)
    await crearMesociclo('75.5')
    await waitFor(() => expect(posts(/\/mesociclos\/$/)).toHaveLength(1))
    const cuerpo = JSON.parse(posts(/\/mesociclos\/$/)[0].data)
    expect(cuerpo.fecha_inicio).toBe('2026-12-12')
    expect(cuerpo).toMatchObject({ peso_inicial: 75.5, meta: 'Hipertrofia', duracion_semanas: 12, frecuencia_medidas: 'semanal' })
  })
})

describe('2. Avisos de error', () => {
  it('si el servidor rechaza el mesociclo, se muestra su mensaje', async () => {
    const aviso = vi.spyOn(toast, 'error')
    simularApi(() => error422('Con medidas semanales, la duración debe ser 8, 12, 16 o 24 semanas.'))
    pintar(<MesocicloPage />)
    await crearMesociclo('75')
    await waitFor(() => expect(aviso).toHaveBeenCalledWith('Con medidas semanales, la duración debe ser 8, 12, 16 o 24 semanas.'))
  })

  it('con el peso vacío, avisa y no envía nada', async () => {
    const aviso = vi.spyOn(toast, 'error')
    pintar(<MesocicloPage />)
    await crearMesociclo('')
    await waitFor(() => expect(aviso).toHaveBeenCalledWith(expect.stringMatching(/peso inicial/i)))
    expect(posts(/\/mesociclos\/$/)).toHaveLength(0)
  })

  it('si extender el mesociclo falla, se muestra el mensaje del servidor', async () => {
    const aviso = vi.spyOn(toast, 'error')
    ahora('2026-12-13T17:00:00Z') // con el reloj real, desde feb-2027 ni +4 semanas lo dejarían en curso
    estado.meso = {
      ...MESO, duracion_semanas: 8,
      historial_medidas: Array.from({ length: 8 }, (_, i) => ({ fecha: '2026-12-01', semana: i + 1, mes: 1, medidas: {} })),
    }
    simularApi(() => error422('Solo se puede extender 4, 8, 12 o 16 semanas.'))
    pintar(<MesocicloPage />)
    fireEvent.click(screen.getByRole('button', { name: /extender este mesociclo/i }))
    fireEvent.click(await screen.findByRole('button', { name: /continuar entrenando/i }))
    await waitFor(() => expect(aviso).toHaveBeenCalledWith('Solo se puede extender 4, 8, 12 o 16 semanas.'))
  })

  it('si «Guardar meta» de Perfil falla en el mesociclo, se muestra el mensaje del servidor', async () => {
    const aviso = vi.spyOn(toast, 'error')
    estado.meso = MESO
    simularApi((c) => (c.url?.startsWith('/mesociclos/')
      ? error422('La meta debe ser una de: Hipertrofia, Definición.')
      : { status: 200, data: {} }))
    const { container } = pintar(<PerfilPage />)
    fireEvent.click(container.querySelector('svg.lucide-settings')!.closest('button')!)
    fireEvent.click(await screen.findByRole('button', { name: 'Fuerza' }))
    fireEvent.click(screen.getByRole('button', { name: /guardar meta/i }))
    await waitFor(() => expect(aviso).toHaveBeenCalledWith('La meta debe ser una de: Hipertrofia, Definición.'))
  })
})

describe('3. Desbloqueo de semanas cada 7 días', () => {
  it('día 10 («Sem 2»): la semana 3 sigue bloqueada y faltan 4 días', () => {
    ahora('2026-12-11T17:00:00Z') // vie 11-12 a las 12:00 en Colombia; inicio mar 01-12
    estado.meso = MESO
    pintar(<MesocicloPage />)
    expect(screen.getByText(/Sem 2/)).toBeInTheDocument()
    // Semanas 3 y 4: se abren los días 14 y 21.
    expect(screen.getAllByText(/^En \d+d$/).map((e) => e.textContent)).toEqual(['En 4d', 'En 11d'])
  })

  it('día 7 (mar 08-12): la semana 2 está abierta; la 3 y la 4, en 7 y 14 días', () => {
    ahora('2026-12-08T17:00:00Z')
    estado.meso = MESO
    pintar(<MesocicloPage />)
    expect(screen.getByText(/Sem 2/)).toBeInTheDocument()
    expect(screen.getAllByText(/^En \d+d$/).map((e) => e.textContent)).toEqual(['En 7d', 'En 14d'])
  })
})

describe('4. Progreso del mesociclo en Perfil', () => {
  const semana = (n: number, peso: number) => ({ fecha: '2026-12-01', semana: n, mes: 1, medidas: { peso_kg: peso } })

  it('pintado sin medidas y luego con 3, compara la semana 1 con la 3', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const arbol = () => <QueryClientProvider client={qc}><MemoryRouter><PerfilPage /></MemoryRouter></QueryClientProvider>

    estado.meso = MESO // copia guardada: aún sin medidas
    const { rerender } = render(arbol())
    expect(screen.queryByText('Progreso del mesociclo')).not.toBeInTheDocument()

    // Llega la respuesta del servidor sin que Perfil se desmonte.
    estado.meso = { ...MESO, historial_medidas: [semana(1, 80), semana(2, 79), semana(3, 78)] }
    rerender(arbol())
    expect(screen.getByText('Sem 1 → Sem 3')).toBeInTheDocument()
  })
})

describe('5. Ciclo de vida', () => {
  const semana = (n: number) => ({ fecha: '2026-12-01', semana: n, mes: 1, medidas: { cintura: 80 } })
  // Como tu mesociclo 5: 4 semanas desde el 15-07; hoy, 13-12 (día 152).
  const ABANDONADO = { ...MESO, fecha_inicio: '2026-07-15', duracion_semanas: 4, historial_medidas: [] }
  const HOY = '2026-12-13T17:00:00Z' // dom 13-12 a las 12:00 en Colombia

  it('terminado por tiempo sin registros: no dice «Sem 4» y deja crear uno nuevo', async () => {
    ahora(HOY)
    estado.meso = ABANDONADO
    pintar(<MesocicloPage />)
    expect(screen.queryByText(/Sem 4/)).not.toBeInTheDocument()
    expect(screen.getByText('MESOCICLO TERMINADO')).toBeInTheDocument()
    expect(screen.getAllByText(/Terminó el 11 ago/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/0 de 4 semanas registradas/).length).toBeGreaterThan(0)
    // Las 4 semanas se ven como «Sin registrar» y no se pueden registrar (D2).
    expect(screen.getAllByText('Sin registrar')).toHaveLength(4)
    // Terminado por tiempo no se ofrece extender: las semanas nuevas también estarían en el pasado.
    expect(screen.queryByRole('button', { name: /extender este mesociclo/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /nuevo mesociclo/i }))
    expect(await screen.findByPlaceholderText('75')).toBeInTheDocument()
  })

  it('terminado: tocar una semana sin registrar no abre el formulario', () => {
    ahora(HOY)
    estado.meso = ABANDONADO
    pintar(<MesocicloPage />)
    const s2 = screen.getAllByText('Sin registrar')[1].closest('button')!
    expect(s2).toBeDisabled()
  })

  it('en curso en la semana 3 sin registros: la 1 y la 2 dicen «Sin registrar» y la 1 queda pendiente', () => {
    ahora(HOY)
    estado.meso = { ...MESO, fecha_inicio: '2026-11-29' } // día 15 → semana 3 de 12
    pintar(<MesocicloPage />)
    expect(screen.getByText(/Sem 3/)).toBeInTheDocument()
    expect(screen.getAllByText('Sin registrar')).toHaveLength(2)
    expect(screen.getByText(/Medidas: semanal · Semana 1 pendiente/)).toBeInTheDocument()
    // Atrasada pero en curso: se puede registrar (D2).
    expect(screen.getAllByText('Sin registrar')[0].closest('button')).not.toBeDisabled()
  })

  it('«Próxima medición» cuenta los días hasta la semana siguiente', () => {
    ahora(HOY)
    // Inicio mar 08-12: hoy es el día 5 de la semana 1, ya registrada; la 2 se abre el 15-12.
    estado.meso = { ...MESO, fecha_inicio: '2026-12-08', historial_medidas: [semana(1)] }
    pintar(<MesocicloPage />)
    expect(screen.getByText(/Medidas: semanal · Próxima: en 2 días/)).toBeInTheDocument()
  })

  it('la semana actual sin registrar: «Próxima: hoy»', () => {
    ahora(HOY)
    estado.meso = { ...MESO, fecha_inicio: '2026-12-08' }
    pintar(<MesocicloPage />)
    expect(screen.getByText(/Medidas: semanal · Próxima: hoy/)).toBeInTheDocument()
  })

  it('con frecuencia mensual no promete una fecha (D4)', () => {
    ahora(HOY)
    estado.meso = { ...MESO, fecha_inicio: '2026-12-08', frecuencia_medidas: 'mensual', duracion_semanas: 12 }
    pintar(<MesocicloPage />)
    expect(screen.getByText('Medidas: mensual')).toBeInTheDocument()
    expect(screen.queryByText(/Próxima/)).not.toBeInTheDocument()
  })

  it('una semana registrada dos veces cuenta una en el progreso', () => {
    ahora(HOY)
    estado.meso = { ...MESO, fecha_inicio: '2026-11-20', duracion_semanas: 4, historial_medidas: [semana(1), semana(1), semana(2), semana(3)] }
    pintar(<MesocicloPage />)
    expect(screen.queryByText('¡CICLO COMPLETADO!')).not.toBeInTheDocument()
    expect(screen.getByText('75%')).toBeInTheDocument()
  })

  it('terminado al registrar todas: «¡CICLO COMPLETADO!», nuevo o extender, y las semanas siguen a la vista', () => {
    ahora(HOY)
    estado.meso = { ...MESO, fecha_inicio: '2026-11-20', duracion_semanas: 4, historial_medidas: [1, 2, 3, 4].map(semana) }
    pintar(<MesocicloPage />)
    expect(screen.getByText('¡CICLO COMPLETADO!')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /nuevo mesociclo/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /extender este mesociclo/i })).toBeInTheDocument()
    expect(screen.getByText(/Progresión/)).toBeInTheDocument()
  })

  // «Extender» solo si con la menor extensión (4 semanas) el ciclo quedaría en curso: si no, quedaría
  // terminado al instante y el servidor responde 409 (mesociclo-ciclo-de-vida.md, 11.2).
  const completadoDesde = (inicio: string) =>
    ({ ...MESO, fecha_inicio: inicio, duracion_semanas: 4, historial_medidas: [1, 2, 3, 4].map(semana) })

  it('completado hace tiempo: con +4 semanas ya habría terminado (último día 12-12) → no ofrece extender', () => {
    ahora(HOY)
    estado.meso = completadoDesde('2026-10-18')
    pintar(<MesocicloPage />)
    expect(screen.getByText('¡CICLO COMPLETADO!')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /extender este mesociclo/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /nuevo mesociclo/i })).toBeInTheDocument()
  })

  it('con +4 semanas el último día sería hoy (13-12) → sí ofrece extender', () => {
    ahora(HOY)
    estado.meso = completadoDesde('2026-10-19')
    pintar(<MesocicloPage />)
    expect(screen.getByRole('button', { name: /extender este mesociclo/i })).toBeInTheDocument()
  })

  it('en curso, «Empezar otro mesociclo» pide confirmación y abre el formulario', async () => {
    ajustesConfirmacion.guardaMs = 0
    ahora(HOY)
    estado.meso = { ...MESO, fecha_inicio: '2026-11-29' }
    pintar(<><MesocicloPage /><DialogoConfirmacion /></>)
    fireEvent.click(screen.getByRole('button', { name: /empezar otro mesociclo/i }))
    expect(await screen.findByText(/queda como historial/)).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('75')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Empezar otro' }))
    expect(await screen.findByPlaceholderText('75')).toBeInTheDocument()
  })
})
