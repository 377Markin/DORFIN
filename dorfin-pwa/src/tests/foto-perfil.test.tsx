/**
 * Foto de perfil (docs/arquitectura/perfil.md, 2 y 6).
 *
 * Antes se subía al disco de Render y se guardaba una ruta /static/… que nunca daba una imagen.
 * Ahora el teléfono la recorta a 256 × 256 JPEG, la envía como data URL de como mucho 150 KB,
 * una foto_url antigua (ruta) cuenta como «sin foto», y elegir el mismo archivo dos veces
 * vuelve a subirla. Servidor y canvas simulados; datos ficticios.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const FOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='
const NUEVA = 'data:image/jpeg;base64,/9j/NUEVA='

const { subirFoto, prepararFotoSimulada, simular } = vi.hoisted(() => ({
  subirFoto: vi.fn(async (_foto: string) => ({ foto_url: 'data:image/jpeg;base64,/9j/NUEVA=' })),
  prepararFotoSimulada: vi.fn(async (_archivo: File) => 'data:image/jpeg;base64,/9j/NUEVA='),
  simular: { prepararFoto: false },
}))

// En las pruebas de Perfil, el recorte (que necesita canvas) se simula; en las suyas, no.
vi.mock('@/lib/fotoPerfil', async (original) => {
  const real = await original<typeof import('@/lib/fotoPerfil')>()
  return {
    ...real,
    prepararFoto: (archivo: File) => (simular.prepararFoto ? prepararFotoSimulada(archivo) : real.prepararFoto(archivo)),
  }
})

vi.mock('@/lib/api/auth', async (original) => {
  const real = await original<typeof import('@/lib/api/auth')>()
  return { ...real, authApi: { ...real.authApi, subirFoto } }
})

vi.mock('@/lib/hooks', async (original) => {
  const real = await original<typeof import('@/lib/hooks')>()
  return {
    ...real,
    useStats: () => ({ data: undefined, isLoading: false }),
    useMesocicloActivo: () => ({ data: null }),
    useLogout: () => ({ mutate: () => undefined, isPending: false }),
  }
})

import { fotoVisible, prepararFoto, LADO_FOTO, LIMITE_FOTO } from '@/lib/fotoPerfil'
import { useAuthStore } from '@/lib/stores/authStore'
import PerfilPage from '@/pages/PerfilPage'

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

describe('fotoVisible: solo una data URL de imagen es una foto', () => {
  it.each([
    ['/static/fotos/1_abc.png', null],
    ['https://ejemplo.com/yo.jpg', null],
    ['', null],
    [undefined, null],
    [null, null],
    ['data:text/html;base64,PGgxPg==', null],
    ['data:image/svg+xml;base64,PHN2Zz4=', null],
    [FOTO, FOTO],
    ['data:image/png;base64,iVBORw0KGgo=', 'data:image/png;base64,iVBORw0KGgo='],
  ])('%s → %s', (url, esperado) => {
    expect(fotoVisible(url as string | null | undefined)).toBe(esperado)
  })
})

describe('prepararFoto: recorte central 256 × 256 en JPEG ≤ 150 KB', () => {
  let dibujos: { lienzo: HTMLCanvasElement; args: unknown[] }[]
  let calidades: number[]
  let tamanoPorCalidad: (q: number) => number
  const restaurar: (() => void)[] = []

  beforeEach(() => {
    dibujos = []
    calidades = []
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const lienzo = this
      return { drawImage: (...args: unknown[]) => dibujos.push({ lienzo, args }) } as unknown as CanvasRenderingContext2D
    } as never)
    const toDataURL = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation((tipo?: string, q?: unknown) => {
      calidades.push(q as number)
      const cabecera = `data:${tipo};base64,`
      return cabecera + 'A'.repeat(tamanoPorCalidad(q as number) - cabecera.length)
    })
    const crear = vi.fn(() => 'blob:foto')
    const revocar = vi.fn()
    Object.assign(URL, { createObjectURL: crear, revokeObjectURL: revocar })
    // Una foto apaisada del iPhone: 4032 × 3024.
    class ImagenFalsa {
      naturalWidth = 4032
      naturalHeight = 3024
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_v: string) { setTimeout(() => this.onload?.(), 0) }
    }
    const ImageOriginal = globalThis.Image
    globalThis.Image = ImagenFalsa as unknown as typeof Image
    restaurar.push(() => { getContext.mockRestore(); toDataURL.mockRestore(); globalThis.Image = ImageOriginal })
  })
  afterEach(() => { while (restaurar.length) restaurar.pop()!() })

  const archivo = () => new File([new Uint8Array(3_000_000)], 'IMG_0001.jpg', { type: 'image/jpeg' })

  it('recorta el cuadrado central, lo reduce a 256 × 256 y lo exporta en JPEG', async () => {
    tamanoPorCalidad = () => 30_000
    const foto = await prepararFoto(archivo())
    expect(foto.startsWith('data:image/jpeg;base64,')).toBe(true)
    expect(foto.length).toBeLessThanOrEqual(LIMITE_FOTO)
    expect(dibujos).toHaveLength(1)
    const { lienzo, args } = dibujos[0]
    expect([lienzo.width, lienzo.height]).toEqual([LADO_FOTO, LADO_FOTO])
    // (4032 − 3024) / 2 = 504 px de margen a cada lado.
    expect(args.slice(1)).toEqual([504, 0, 3024, 3024, 0, 0, 256, 256])
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:foto')
  })

  it('si no cabe en 150 KB, baja la calidad hasta que cabe', async () => {
    tamanoPorCalidad = (q) => (q > 0.6 ? LIMITE_FOTO + 1 : LIMITE_FOTO)
    const foto = await prepararFoto(archivo())
    expect(foto.length).toBe(LIMITE_FOTO)
    expect(calidades.length).toBeGreaterThan(1)
    expect(calidades).toEqual([...calidades].sort((a, b) => b - a))
  })

  it('si ni con la calidad más baja cabe, falla en vez de enviar algo que la API rechazará', async () => {
    tamanoPorCalidad = () => LIMITE_FOTO + 1
    await expect(prepararFoto(archivo())).rejects.toThrow()
  })
})

describe('Perfil', () => {
  beforeEach(() => {
    subirFoto.mockClear()
    prepararFotoSimulada.mockClear()
    simular.prepararFoto = true
  })
  afterEach(() => { simular.prepararFoto = false })

  function abrir(foto_url: string | undefined) {
    useAuthStore.setState({
      user: { id: 7, nombre: 'Atleta', email: 'atleta@example.com', foto_url } as never,
      isAuthenticated: true,
    })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><PerfilPage /></MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it('una foto_url antigua con ruta relativa se muestra como «sin foto», no como imagen rota', () => {
    abrir('/static/fotos/7_abc.png')
    expect(screen.queryByAltText('foto')).toBeNull()
  })

  it('una data URL se muestra', () => {
    abrir(FOTO)
    expect(screen.getByAltText('foto')).toHaveAttribute('src', FOTO)
  })

  it('elegir el mismo archivo dos veces la sube dos veces', async () => {
    abrir(undefined)
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    const archivo = new File(['x'], 'yo.jpg', { type: 'image/jpeg' })
    // jsdom no deja escribir la ruta de un input de archivo: se simula como en el navegador.
    let valor = ''
    Object.defineProperty(input, 'files', { configurable: true, get: () => (valor ? [archivo] : []) })
    Object.defineProperty(input, 'value', { configurable: true, get: () => valor, set: (v: string) => { valor = v } })

    const elegir = () => { valor = 'C:\\fakepath\\yo.jpg'; fireEvent.change(input) }

    elegir()
    await waitFor(() => expect(subirFoto).toHaveBeenCalledTimes(1))
    expect(prepararFotoSimulada).toHaveBeenCalledWith(archivo)
    expect(subirFoto).toHaveBeenCalledWith(NUEVA)
    // El input se vacía: el navegador vuelve a avisar aunque se elija el mismo archivo.
    expect(valor).toBe('')
    await waitFor(() => expect(screen.getByAltText('foto')).toHaveAttribute('src', NUEVA))

    elegir()
    await waitFor(() => expect(subirFoto).toHaveBeenCalledTimes(2))
  })
})
