/**
 * Superseries (#52), PR 1: la foto del ejercicio en curso pasa a v2 sin cambiar la conducta
 * (docs/arquitectura/superseries.md, 4.2, sección 7 y D6/D12/D13). Un ejercicio = una superserie
 * de 1 (`companeros: []`). Datos ficticios.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, join, relative } from 'node:path'
import * as foto from '@/lib/ejercicioEnCurso'
import { caducado, claveEnCurso, guardarEnCurso, leerEnCurso, CADUCIDAD_EN_CURSO_MS, VERSION_EN_CURSO, type EjercicioEnCurso } from '@/lib/ejercicioEnCurso'
import { useWorkoutStore } from '@/lib/stores/workoutStore'

const USUARIO = 7
// Funciones nuevas del PR 1, leídas del módulo (así el resto del archivo carga aunque no existan).
const { ejerciciosDe, ejercicioDelTurno, cambiarEjercicio } = foto as unknown as Record<string, (...a: unknown[]) => unknown>

type Foto = Record<string, unknown>

/** Lo que tiene una foto v1, tal cual la escribía la app antes de este PR. */
function fotoV1(cambios: Foto = {}): Foto {
  const ahora = Date.now()
  return {
    version: 1,
    usuario_id: USUARIO,
    rutina_id: '1',
    ejercicio: { id: 3, nombre: 'Sentadilla', musculo: 'Pierna', descripcion: '' },
    total_series: 4,
    descanso_s: 90,
    rir_objetivo: [2, 2, 1, 1],
    iniciado_en: ahora - 10 * 60_000,
    ultima_vez: { tipo: 'dato', peso: 102.5, reps: 5, rir: 2, origen: 'servidor' },
    actualizado_en: ahora - 60_000,
    en_pantalla: false,
    tocado: true,
    fase: 'workout',
    aproximacion: 0,
    peso_sin_dato: false,
    series: [1, 2, 3, 4].map((n) => ({
      serieNum: n, peso: 102.5, repeticiones: 5, rir: 2, completada: n === 1, ...(n === 1 ? { idCliente: 'c-1' } : {}),
    })),
    registrando: [{ serieNum: 1, nombre: 'Sentadilla', cuerpo: { ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '102.5', fecha: '2026-12-17', id_cliente: 'c-1' } }],
    descanso: { tipo: 'serie', inicio_en: ahora - 30_000, fin_en: ahora + 60_000 },
    ...cambios,
  }
}

/** Un compañero con forma válida (para probar rangos con companeros.length = 1). */
const companero = (id = 5): Foto => ({
  ejercicio: { id, nombre: 'Remo', musculo: 'Espalda', descripcion: '' },
  total_series: 3, descanso_s: 60, rir_objetivo: [2, 2, 1], iniciado_en: Date.now(),
  ultima_vez: { tipo: 'sin-datos' }, fase: 'workout', aproximacion: 0, peso_sin_dato: true,
  series: [], registrando: [],
})

/** Foto de la versión actual con los campos de superserie que se pasen (o sin ellos). */
const fotoActual = (cambios: Foto = {}) => fotoV1({ version: VERSION_EN_CURSO, ...cambios })

const escribir = (f: Foto | string, usuario = USUARIO) =>
  localStorage.setItem(claveEnCurso(usuario), typeof f === 'string' ? f : JSON.stringify(f))
const guardada = (usuario = USUARIO): Foto | null => {
  const v = localStorage.getItem(claveEnCurso(usuario))
  return v ? JSON.parse(v) : null
}
/** Una foto corrupta: se lee como null, queda borrada y no se rellena. */
function esperaDescartada(f: Foto, motivo: string) {
  escribir(f)
  expect(leerEnCurso(USUARIO), motivo).toBeNull()
  expect(localStorage.getItem(claveEnCurso(USUARIO)), motivo).toBeNull()
}

beforeEach(() => {
  localStorage.clear()
  useWorkoutStore.getState().resetWorkout()
})

describe('Superseries, PR 1: foto v2', () => {
  it('1. Una foto v1 se lee como v2 (companeros [], turno 0, ronda 1) con lo mismo dentro y queda reescrita como v2', () => {
    const v1 = fotoV1()
    escribir(v1)
    const f = leerEnCurso(USUARIO) as unknown as Foto | null
    expect(f).not.toBeNull()
    expect(f).toMatchObject({ version: 2, companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [] })
    // Lo de v1 no cambia: mismas series, registrando y descanso.
    const { version: _v, ...restoV1 } = v1
    expect(f).toMatchObject(restoV1)
    // Reescrita en el teléfono como v2 (la próxima lectura ya no migra).
    expect(guardada()).toEqual(f)
  })

  it('1b. Migrar no toca actualizado_en ni iniciado_en: la caducidad de 3 h no se alarga', () => {
    const ahora = Date.now()
    // A 1 min de caducar y ya caducada: la migración no debe cambiar ninguna de las dos.
    for (const hace of [CADUCIDAD_EN_CURSO_MS - 60_000, CADUCIDAD_EN_CURSO_MS + 60_000]) {
      for (const version of [1, 2]) {
        const v = fotoV1({ version, actualizado_en: ahora - hace, iniciado_en: ahora - hace - 30 * 60_000 })
        const antes = caducado(v as unknown as EjercicioEnCurso, ahora)
        escribir(v)
        const f = leerEnCurso(USUARIO)!
        expect(f.actualizado_en, `v${version}, hace ${hace} ms`).toBe(v.actualizado_en)
        expect(f.iniciado_en).toBe(v.iniciado_en)
        expect(guardada()).toMatchObject({ actualizado_en: v.actualizado_en, iniciado_en: v.iniciado_en })
        expect(caducado(f, ahora)).toBe(antes)
      }
    }
  })

  it('2. Una foto version 2 sin los campos nuevos se completa, no se borra', () => {
    escribir(fotoV1({ version: 2 }))
    const f = leerEnCurso(USUARIO) as unknown as Foto | null
    expect(f).toMatchObject({ version: 2, companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [] })
    expect(guardada()).toMatchObject({ version: 2, companeros: [] })
  })

  it('3. Una foto de otra versión, ilegible o (v1) de otro usuario se sigue borrando', () => {
    for (const [malo, motivo] of [
      [JSON.stringify(fotoV1({ version: 99 })), 'versión 99'],
      [JSON.stringify(fotoV1({ version: 0 })), 'versión 0'],
      ['{no es json', 'ilegible'],
      [JSON.stringify(fotoV1({ usuario_id: 8 })), 'v1 de otro usuario'],
    ] as const) {
      escribir(malo)
      expect(leerEnCurso(USUARIO), motivo).toBeNull()
      expect(localStorage.getItem(claveEnCurso(USUARIO)), motivo).toBeNull()
    }
  })

  it('4. Con companeros [], completar una serie arranca el descanso como hoy y el turno no cambia', () => {
    const st = useWorkoutStore.getState()
    st.empezar({
      usuarioId: USUARIO, rutinaId: 1, ejercicio: { id: 3, nombre: 'Sentadilla', musculo: 'Pierna', descripcion: '' },
      totalSeries: 4, descansoS: 90, rirObjetivo: [2, 2, 1, 1], ultimaVez: { tipo: 'dato', peso: 100, reps: 5, rir: 2, origen: 'servidor' },
    })
    st.pasarAEfectivas()
    const antes = useWorkoutStore.getState().enCurso as unknown as Foto
    const cuerpo = { ejercicio_id: 3, series: 1, repeticiones: '5', rir: 2, descanso: '90s', anotaciones: '100', fecha: '2026-12-17', id_cliente: 'c-1' }
    useWorkoutStore.getState().marcarSerie(1, cuerpo as never, 'Sentadilla')
    const despues = useWorkoutStore.getState().enCurso!
    expect(despues.descanso?.tipo).toBe('serie')
    expect(despues.descanso!.fin_en - despues.descanso!.inicio_en).toBe(90_000)
    expect(despues.series[0]).toMatchObject({ completada: true, idCliente: 'c-1' })
    expect(despues.registrando.map((r) => r.cuerpo.id_cliente)).toEqual(['c-1'])
    const d = despues as unknown as Foto
    for (const campo of ['companeros', 'turno', 'ronda', 'hicieron', 'saltaron']) expect(d[campo], campo).toEqual(antes[campo])
    // Lo escrito en el teléfono es lo mismo que hay en memoria.
    expect(guardada()).toEqual(JSON.parse(JSON.stringify(despues)))
  })

  it('5. Ida y vuelta: v1 → v2; guardar y volver a leer da la misma foto; una tercera lectura no la cambia', () => {
    escribir(fotoV1())
    const primera = leerEnCurso(USUARIO)
    expect(primera).not.toBeNull()
    expect((primera as unknown as Foto).version).toBe(2)
    guardarEnCurso(primera!)
    const segunda = leerEnCurso(USUARIO)
    expect(segunda).toEqual(primera)
    const texto = localStorage.getItem(claveEnCurso(USUARIO))
    expect(leerEnCurso(USUARIO)).toEqual(primera)
    expect(localStorage.getItem(claveEnCurso(USUARIO))).toBe(texto)
  })

  it('5b. leerEnCurso reescribe solo si algo cambió, y una sola vez', () => {
    const escrituras: string[] = []
    // Espía que deja pasar la escritura real y cuenta las de la foto.
    const real = Storage.prototype.setItem
    const contar = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === claveEnCurso(USUARIO)) escrituras.push(v)
      return real.call(this, k, v)
    })
    try {
      localStorage.removeItem(claveEnCurso(USUARIO))
      real.call(localStorage, claveEnCurso(USUARIO), JSON.stringify(fotoV1()))
      leerEnCurso(USUARIO)
      expect(escrituras).toHaveLength(1) // la migración, una vez
      leerEnCurso(USUARIO)
      leerEnCurso(USUARIO)
      expect(escrituras).toHaveLength(1) // segunda y tercera lectura: cero
      // Una v2 completa no se reescribe nunca.
      escrituras.length = 0
      const completa = fotoActual({ companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [] })
      real.call(localStorage, claveEnCurso(USUARIO), JSON.stringify(completa))
      leerEnCurso(USUARIO)
      leerEnCurso(USUARIO)
      expect(escrituras).toHaveLength(0)
    } finally {
      contar.mockRestore()
    }
  })

  it('6. companeros presente pero inválido → la foto se descarta, no se rellena', () => {
    for (const malo of [{}, 'x', null, 3, [{}], [{ ...companero(), ejercicio: { id: '5' } }], [{ ...companero(), ejercicio: null }],
      [{ ...companero(), series: {} }], [{ ...companero(), registrando: 'x' }]]) {
      esperaDescartada(fotoActual({ companeros: malo }), `companeros = ${JSON.stringify(malo)}`)
    }
  })

  it('7. turno fuera de rango o no entero → la foto se descarta', () => {
    for (const [companeros, turno] of [[[], -1], [[], 1], [[], 1.5], [[], '0'], [[], null], [[companero()], 2], [[companero()], -1]] as const) {
      esperaDescartada(fotoActual({ companeros, turno }), `turno = ${JSON.stringify(turno)} con ${companeros.length} compañeros`)
    }
    // En rango, con un compañero: se lee tal cual.
    escribir(fotoActual({ companeros: [companero()], turno: 1, ronda: 1, hicieron: [0], saltaron: [] }))
    expect(leerEnCurso(USUARIO)).toMatchObject({ turno: 1, hicieron: [0] })
  })

  it('8. ronda < 1 o no entera, hicieron/saltaron no listas o fuera de rango → se descarta; ausentes → se rellenan', () => {
    for (const ronda of [0, -1, 1.5, '1', null]) {
      esperaDescartada(fotoActual({ companeros: [], turno: 0, ronda, hicieron: [], saltaron: [] }), `ronda = ${JSON.stringify(ronda)}`)
    }
    for (const campo of ['hicieron', 'saltaron']) {
      for (const malo of [{}, 'x', null, 0, [1], [-1], [0.5], ['0']]) {
        esperaDescartada(fotoActual({ companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [], [campo]: malo }),
          `${campo} = ${JSON.stringify(malo)}`)
      }
      // Con un compañero, el índice 1 sí es válido.
      escribir(fotoActual({ companeros: [companero()], turno: 0, ronda: 2, hicieron: [], saltaron: [], [campo]: [1] }))
      expect(leerEnCurso(USUARIO), `${campo} = [1] con un compañero`).toMatchObject({ ronda: 2, [campo]: [1] })
    }
    // Contraste con lo anterior: la misma foto con esos campos ausentes se rellena.
    escribir(fotoActual({ companeros: [], turno: 0 }))
    expect(leerEnCurso(USUARIO)).toMatchObject({ ronda: 1, hicieron: [], saltaron: [] })
    escribir(fotoActual())
    expect(leerEnCurso(USUARIO)).toMatchObject({ companeros: [], turno: 0, ronda: 1, hicieron: [], saltaron: [] })
  })

  it('9a. Acceso solo por funciones: fuera de lib/ejercicioEnCurso.ts (y de las pruebas) nadie nombra companeros', () => {
    const SRC = resolve(__dirname, '..')
    const archivos: string[] = []
    const recorrer = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const ruta = join(dir, n)
        if (statSync(ruta).isDirectory()) recorrer(ruta)
        else if (/\.(ts|tsx|js|jsx)$/.test(n)) archivos.push(relative(SRC, ruta).split('\\').join('/'))
      }
    }
    recorrer(SRC)
    expect(archivos).toContain('lib/ejercicioEnCurso.ts')
    const infractores = archivos
      .filter((a) => a !== 'lib/ejercicioEnCurso.ts' && !a.startsWith('tests/'))
      .filter((a) => readFileSync(join(SRC, a), 'utf8').includes('companeros'))
    expect(infractores).toEqual([])
  })

  it('9b. ejerciciosDe, ejercicioDelTurno y cambiarEjercicio esconden la forma de la foto', () => {
    expect(typeof ejerciciosDe).toBe('function')
    expect(typeof ejercicioDelTurno).toBe('function')
    expect(typeof cambiarEjercicio).toBe('function')
    escribir(fotoV1())
    const f = leerEnCurso(USUARIO) as unknown as Foto
    // Superserie de 1: la lista es la propia foto y le toca al ejercicio del primer nivel.
    expect(ejerciciosDe(f)).toEqual([f])
    expect(ejercicioDelTurno(f)).toBe(f)
    // Con un compañero: el orden es [primer nivel, compañeros…] y turno 1 = el compañero.
    const b = companero()
    const par = { ...f, companeros: [b], turno: 1 }
    expect(ejerciciosDe(par)).toEqual([par, b])
    expect(ejercicioDelTurno(par)).toEqual(b)
    // Escribir: el 0 cambia el primer nivel; el 1, solo el compañero. Nunca muta la original.
    const c0 = cambiarEjercicio(par, 0, { aproximacion: 2 }) as Foto
    expect(c0).toMatchObject({ aproximacion: 2, companeros: [b], turno: 1 })
    const c1 = cambiarEjercicio(par, 1, { aproximacion: 3 }) as Foto
    expect(c1).toMatchObject({ aproximacion: 0, companeros: [{ ...b, aproximacion: 3 }] })
    expect(par).toMatchObject({ aproximacion: 0, companeros: [b] })
    expect(() => cambiarEjercicio(par, 2, {})).toThrow()
  })
})
