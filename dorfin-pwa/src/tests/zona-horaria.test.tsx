/**
 * Zona horaria del usuario (docs/arquitectura/zona-horaria.md).
 *
 * 1. Cada petición a la API lleva la zona IANA del teléfono en X-Zona-Horaria, para que el
 *    servidor (en UTC) calcule «hoy» y «esta semana» como el usuario.
 * 2. La fecha de una medición de grasa corporal es la del teléfono, no la de UTC: a las 20:26
 *    del sábado en Colombia, toISOString() ya da domingo.
 * Datos ficticios.
 */
// Antes de crear cualquier Date: el teléfono está en Colombia (UTC − 5, sin horario de verano).
process.env.TZ = 'America/Bogota'

import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import type { InternalAxiosRequestConfig, AxiosResponse } from 'axios'
import { apiClient, warmUpApi } from '@/lib/api/client'
import { useAuthStore } from '@/lib/stores/authStore'
import { useGrasaCorporal } from '@/lib/hooks'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('1. Cabecera X-Zona-Horaria', () => {
  function capturar() {
    const enviadas: InternalAxiosRequestConfig[] = []
    apiClient.defaults.adapter = (config) => {
      enviadas.push(config)
      return Promise.resolve({ data: {}, status: 200, statusText: 'OK', headers: {}, config } as AxiosResponse)
    }
    return enviadas
  }

  it('cada petición lleva la zona IANA del teléfono', async () => {
    const enviadas = capturar()
    await apiClient.get('/training-logs/streak')
    await apiClient.post('/rutinas/3/descanso')
    expect(enviadas).toHaveLength(2)
    for (const c of enviadas) expect(c.headers.get('X-Zona-Horaria')).toBe('America/Bogota')
  })

  it('si el navegador no da una zona, no envía la cabecera (el servidor usa America/Bogota)', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: undefined } as unknown as Intl.ResolvedDateTimeFormatOptions)
    const enviadas = capturar()
    await apiClient.get('/training-logs/streak')
    expect(enviadas[0].headers.get('X-Zona-Horaria')).toBeFalsy()
  })
})

describe('1b. warmUpApi sigue siendo una petición simple', () => {
  it('GET / sin cabeceras propias: el navegador no hace petición previa (preflight)', async () => {
    const fetchSimulado = vi.fn().mockResolvedValue(new Response('{}'))
    await warmUpApi(fetchSimulado as unknown as typeof fetch)
    expect(fetchSimulado).toHaveBeenCalledTimes(1)
    const [url, init] = fetchSimulado.mock.calls[0]
    expect(String(url)).toMatch(/\/$/)
    expect(init.method).toBe('GET')
    expect(init.headers).toBeUndefined()
  })
})

describe('2. Fecha de la grasa corporal', () => {
  it('el sábado a las 20:26 en Colombia se guarda con fecha del sábado, no del domingo (UTC)', () => {
    // Precondición: el entorno de la prueba está de verdad en Colombia.
    expect(new Date('2026-12-13T01:26:00Z').getDate()).toBe(12)

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-13T01:26:00Z'))
    useAuthStore.getState().setAuth({ id: 7, nombre: 'Atleta', email: 'atleta@example.com' } as never, 'tok', 'ref')

    const { result } = renderHook(() => useGrasaCorporal())
    const resultado = { porcentaje: 20, margenError: 3, confianza: 80, categoria: 'En forma', masaMuscular: 50, masaGrasa: 15, masaLibreGrasa: 60 }
    act(() => { result.current.saveHistorial(resultado as never, { cintura: 85, cuello: 38 }, 75) })

    const historial = JSON.parse(localStorage.getItem('dorfin-grasa-u7-historial') ?? '[]')
    expect(historial.at(-1).fecha).toBe('2026-12-12')
  })
})
