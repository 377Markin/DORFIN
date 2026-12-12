/**
 * QueryClientProvider con la caché guardada en el teléfono (docs/arquitectura/lectura-offline.md).
 *
 * Se usa en lugar de PersistQueryClientProvider para controlar el orden al cambiar de usuario:
 * 1. se deja de guardar la caché del usuario anterior;
 * 2. se vacía la memoria (lo del anterior nunca se ve ni se guarda con la clave del nuevo);
 * 3. se restaura la del nuevo (restaurarCache: un fallo al leer no borra nada) y se empieza
 *    a guardar, combinando con la copia guardada (nunca se sustituye).
 * Mientras se restaura, las consultas esperan (IsRestoringProvider): la pantalla del ejercicio
 * no se inicializa con «sin datos» antes de que llegue la caché.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { IsRestoringProvider, QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { persistQueryClientSubscribe } from '@tanstack/react-query-persist-client'
import { useAuthStore } from '@/lib/stores/authStore'
import { borrarCachesDeOtros, opcionesPersistencia, restaurarCache } from '@/lib/cacheConsultas'

export function ProveedorConsultas({ client, children }: { client: QueryClient; children: ReactNode }) {
  const usuarioId = useAuthStore((s) => (s.isAuthenticated ? s.user?.id : undefined))
  // Usuario cuya caché ya se restauró. «Restaurando» se deriva en el mismo render en que cambia
  // el usuario (no espera a un efecto) y deja de serlo con un cambio de estado garantizado:
  // así las pantallas nunca siguen mostrando datos del usuario anterior.
  const [listoPara, setListoPara] = useState<number | undefined>(undefined)
  const restaurando = usuarioId !== undefined && listoPara !== usuarioId
  const anterior = useRef<number | undefined>(usuarioId)

  useEffect(() => {
    if (anterior.current !== undefined && anterior.current !== usuarioId) client.clear()
    anterior.current = usuarioId

    if (usuarioId === undefined) {
      setListoPara(undefined)
      return
    }
    let cancelado = false
    let dejarDeGuardar = () => {}
    const opciones = opcionesPersistencia(client, usuarioId)
    // Restauración propia (no persistQueryClientRestore, que borra la copia si falla la lectura):
    // si IndexedDB no se puede leer, se sigue en memoria y la copia se conserva.
    void restaurarCache(client, usuarioId).then(() => {
      if (cancelado) return
      dejarDeGuardar = persistQueryClientSubscribe(opciones)
      setListoPara(usuarioId)
      void borrarCachesDeOtros(usuarioId)
    })
    return () => {
      cancelado = true
      dejarDeGuardar()
    }
  }, [client, usuarioId])

  return (
    <QueryClientProvider client={client}>
      <IsRestoringProvider value={restaurando}>{children}</IsRestoringProvider>
    </QueryClientProvider>
  )
}
