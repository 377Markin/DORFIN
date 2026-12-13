import type { AxiosError } from 'axios'
import apiClient from './client'

/** «El servidor dice que no hay» (404) frente a cualquier otro fallo, que se relanza:
 * un fallo de red nunca se convierte en «sin datos» ni sobrescribe la caché. */
const es404 = (e: unknown) => (e as AxiosError)?.response?.status === 404
import type {
  TrainingLog, TrainingLogCreate,
  Exercise, Routine, RoutineCreate,
  Mesociclo, MesocicloCreate,
  UserStats, StreakData, MedicionGrasaApi, Ciclo,
} from '@/types'

// ── Training Logs ────────────────────────────────────────────
export const trainingLogsApi = {
  list: async (limit = 50, offset = 0): Promise<TrainingLog[]> => {
    const { data } = await apiClient.get<TrainingLog[]>('/training-logs/', { params: { limit, offset } })
    return data
  },

  create: async (body: TrainingLogCreate): Promise<TrainingLog> => {
    const { data } = await apiClient.post<TrainingLog>('/training-logs/', body)
    return data
  },

  getById: async (id: number): Promise<TrainingLog> => {
    const { data } = await apiClient.get<TrainingLog>(`/training-logs/${id}`)
    return data
  },

  getUltimo: async (ejercicioId: number): Promise<TrainingLog | null> => {
    try {
      const { data } = await apiClient.get<TrainingLog>(`/training-logs/ultimo/${ejercicioId}`)
      return data
    } catch (e) {
      if (es404(e)) return null
      throw e
    }
  },

  delete: async (id: number): Promise<void> => {
    await apiClient.delete(`/training-logs/${id}`)
  },

  getStreak: async (): Promise<StreakData> => {
    const { data } = await apiClient.get<StreakData>('/training-logs/streak')
    return data
  },

  getStats: async (): Promise<UserStats> => {
    const { data } = await apiClient.get<UserStats>('/training-logs/stats')
    return data
  },

  getHistorialEjercicio: async (ejercicioId: number) => {
    const { data } = await apiClient.get(`/training-logs/ejercicio/${ejercicioId}/historial`)
    return data as {
      ejercicio_id: number
      ejercicio_nombre: string
      logs: { fecha: string; peso: number; repeticiones: number; rir: number; series: number }[]
    }
  },
  getHistorialSemanal: async () => {
    const { data } = await apiClient.get('/training-logs/historial/semanal')
    return data as {
      semana_inicio: string
      dias: {
        fecha: string
        ejercicios: { nombre: string; peso: number; repeticiones: number; rir: number; series: number }[]
      }[]
    }[]
  },
  getHistorialPorNombre: async (nombre: string) => {
    const { data } = await apiClient.get(`/training-logs/ejercicio/nombre/${encodeURIComponent(nombre)}/historial`)
    return data as {
      ejercicio_nombre: string
      logs: { fecha: string; peso: number; repeticiones: number; rir: number; series: number }[]
    }
  },
}

// ── Exercises ─────────────────────────────────────────────────
export const exercisesApi = {
  list: async (fuente: 'local' | 'wger' = 'local', limit = 50): Promise<Exercise[]> => {
    const { data } = await apiClient.get<Exercise[]>('/ejercicios/', { params: { fuente, limit } })
    return data
  },

  getById: async (id: number): Promise<Exercise> => {
    const { data } = await apiClient.get<Exercise>(`/ejercicios/${id}`)
    return data
  },

  create: async (body: { nombre: string; musculo: string; descripcion: string }): Promise<Exercise> => {
    const { data } = await apiClient.post<Exercise>('/ejercicios/', body)
    return data
  },
}

// ── Routines ──────────────────────────────────────────────────
export const routinesApi = {
  list: async (): Promise<Routine[]> => {
    const { data } = await apiClient.get<Routine[]>('/rutinas/')
    return data
  },

  /**
   * Todo lo necesario sin red en una petición. null si el backend aún no lo tiene: el anterior
   * responde 422 (lee «precarga» como /rutinas/{routine_id}, que no es un entero) o 404.
   */
  precarga: async (): Promise<PrecargaResponse | null> => {
    try {
      const { data } = await apiClient.get<PrecargaResponse>('/rutinas/precarga')
      return data
    } catch (e) {
      const status = (e as AxiosError)?.response?.status
      if (status === 404 || status === 422) return null
      throw e
    }
  },

  create: async (body: RoutineCreate): Promise<Routine> => {
    const { data } = await apiClient.post<Routine>('/rutinas/', body)
    return data
  },

  getById: async (id: number): Promise<Routine> => {
    const { data } = await apiClient.get<Routine>(`/rutinas/${id}`)
    return data
  },

  update: async (id: number, body: RoutineCreate): Promise<Routine> => {
    const { data } = await apiClient.put<Routine>(`/rutinas/${id}`, body)
    return data
  },

  delete: async (id: number): Promise<void> => {
    await apiClient.delete(`/rutinas/${id}`)
  },

  completar: async (id: number): Promise<Routine> => {
    const { data } = await apiClient.post<Routine>(`/rutinas/${id}/completar`)
    return data
  },
  registrarDescanso: async (id: number): Promise<Routine> => {
    const { data } = await apiClient.post<Routine>(`/rutinas/${id}/descanso`)
    return data
  },
  resetCiclo: async (): Promise<Routine[]> => {
    const { data } = await apiClient.post<Routine[]>('/rutinas/reset-ciclo')
    return data
  },
}

// ── Mesociclos ────────────────────────────────────────────────
export const mesociclosApi = {
  list: async (): Promise<Mesociclo[]> => {
    const { data } = await apiClient.get<Mesociclo[]>('/mesociclos/')
    return data
  },

  getActivo: async (): Promise<Mesociclo | null> => {
    try {
      const { data } = await apiClient.get<Mesociclo>('/mesociclos/activo')
      return data
    } catch (e) {
      if (es404(e)) return null
      throw e
    }
  },

  create: async (body: MesocicloCreate): Promise<Mesociclo> => {
    const { data } = await apiClient.post<Mesociclo>('/mesociclos/', body)
    return data
  },

  update: async (id: number, body: MesocicloCreate): Promise<Mesociclo> => {
    const { data } = await apiClient.put<Mesociclo>(`/mesociclos/${id}`, body)
    return data
  },

  agregarMedidas: async (id: number, semana: number, mes: number, medidas: Record<string, number>): Promise<Mesociclo> => {
    const { data } = await apiClient.post<Mesociclo>(`/mesociclos/${id}/medidas`, { semana, mes, medidas })
    return data
  },

  extender: async (id: number, semanas_extra: number, meta: string): Promise<Mesociclo> => {
    const { data } = await apiClient.post<Mesociclo>(`/mesociclos/${id}/extender`, { semanas_extra, meta })
    return data
  },
}
// ── Rutina Ejercicios ─────────────────────────────────────────
export interface RutinaEjercicio {
  id: number
  rutina_id: number
  nombre: string
  musculo?: string
  descripcion?: string
  series?: number
  descanso?: number
  rir_objetivo?: number[] | null
}

export interface RutinaEjercicioCreate {
  nombre: string
  musculo?: string
  descripcion?: string
  series?: number
  descanso?: number
  rir_objetivo?: number[] | null
}

export const rutinaEjerciciosApi = {
  list: async (rutinaId: number): Promise<RutinaEjercicio[]> => {
    const { data } = await apiClient.get<RutinaEjercicio[]>(`/rutinas/${rutinaId}/ejercicios/`)
    return data
  },

  create: async (rutinaId: number, body: RutinaEjercicioCreate): Promise<RutinaEjercicio> => {
    const { data } = await apiClient.post<RutinaEjercicio>(`/rutinas/${rutinaId}/ejercicios/`, body)
    return data
  },

  delete: async (rutinaId: number, ejercicioId: number): Promise<void> => {
    await apiClient.delete(`/rutinas/${rutinaId}/ejercicios/${ejercicioId}`)
  },
}

// ── Precarga para usar la app sin red (GET /rutinas/precarga) ─
/** Un registro tal como lo da el historial por nombre (el último es «la última vez»). */
export interface LogResumen { fecha: string; peso: number; repeticiones: number; rir: number; series: number }

export interface PrecargaResponse {
  rutinas: { rutina: Routine; ejercicios: RutinaEjercicio[] }[]
  /** Igual que GET /training-logs/ultimo/{id}; null si no hay registros. */
  ultimo_por_ejercicio: Record<string, TrainingLog | null>
  /** Clave: el nombre tal como está guardado; valor: el último del historial por nombre o null. */
  ultimo_por_nombre: Record<string, LogResumen | null>
  /** Igual que GET /ciclo (backend con el ciclo por vueltas; el anterior no lo trae). */
  ciclo?: Ciclo
}

// ── Ciclo por vueltas (docs/arquitectura/ciclo-entrenamiento.md, 6.3) ─
// Completar un día no se llama desde aquí: va por la cola del teléfono (src/lib/sync/completados.ts).
export const cicloApi = {
  /** null solo ante 404: un backend sin el ciclo por vueltas. */
  get: async (): Promise<Ciclo | null> => {
    try {
      const { data } = await apiClient.get<Ciclo>('/ciclo')
      return data
    } catch (e) {
      if (es404(e)) return null
      throw e
    }
  },
  /** Desmarcar algo ya subido. Exige conexión (decisión B). */
  desmarcar: async (idCliente: string): Promise<void> => {
    await apiClient.delete(`/ciclo/completados/${encodeURIComponent(idCliente)}`)
  },
}

// ── Grasa corporal (docs/arquitectura/perfil.md, 9.3) ────────
export const medicionesGrasaApi = {
  /** null solo ante 404: un backend que aún no tiene el endpoint. */
  list: async (): Promise<MedicionGrasaApi[] | null> => {
    try {
      const { data } = await apiClient.get<MedicionGrasaApi[]>('/mediciones-grasa')
      return data
    } catch (e) {
      if (es404(e)) return null
      throw e
    }
  },

  /** Idempotente por id_cliente; devuelve todas las del usuario. */
  subir: async (mediciones: MedicionGrasaApi[]): Promise<MedicionGrasaApi[]> => {
    const { data } = await apiClient.post<MedicionGrasaApi[]>('/mediciones-grasa', { mediciones })
    return data
  },
}
