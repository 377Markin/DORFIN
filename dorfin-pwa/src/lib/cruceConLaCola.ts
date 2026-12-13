/**
 * Al restaurar del teléfono el ejercicio en curso, se cruza con la cola de series
 * (docs/arquitectura/ejercicio-en-curso.md, 6.1). Nunca crea una serie nueva:
 *
 * - `registrando` que no está en la cola (iOS mató la app entre escribir la copia y encolar): se
 *   encola con el MISMO cuerpo. Si ya había llegado al servidor, este responde con la fila existente
 *   (una fila por usuario e id_cliente): nunca hay dos.
 * - Red de seguridad: una serie de la cola de este ejercicio, posterior al inicio, que la copia no
 *   tiene, se adopta como completada.
 */
import { useWorkoutStore } from '@/lib/stores/workoutStore'
import { listarCola, refrescarCola, registrarSerie, sincronizarAhora } from '@/lib/sync'

export async function cruzarConLaCola(usuarioId: number): Promise<void> {
  const st = useWorkoutStore.getState()
  const f = st.enCurso
  if (!f || st.reconciliado || f.usuario_id !== usuarioId) return
  useWorkoutStore.setState({ reconciliado: true })
  let cola
  try {
    cola = await listarCola(usuarioId)
  } catch {
    useWorkoutStore.setState({ reconciliado: false }) // IndexedDB no disponible: se reintentará
    return
  }
  const enCola = new Set(cola.map((c) => c.id_cliente))
  for (const r of f.registrando) {
    if (!enCola.has(r.cuerpo.id_cliente)) {
      try {
        await registrarSerie(r.nombre, r.cuerpo, r.cuerpo)
      } catch {
        continue // ni cola ni servidor: sigue en `registrando` para la próxima vez
      }
    }
    useWorkoutStore.getState().confirmarRegistro(r.cuerpo.id_cliente)
  }
  const enCopia = new Set(f.series.map((s) => s.idCliente).filter(Boolean))
  for (const p of cola) {
    if (p.usuario_id === usuarioId && p.cuerpo.ejercicio_id === f.ejercicio.id && p.creada_en >= f.iniciado_en && !enCopia.has(p.id_cliente)) {
      useWorkoutStore.getState().adoptarSerie(p)
    }
  }
  await refrescarCola()
  void sincronizarAhora()
}
