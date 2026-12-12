import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
// Fuentes servidas desde la app (precacheadas por el service worker): sin red se ven igual y
// no hay petición a Google al abrir. Solo el subconjunto latino (incluye á, é, ñ, ¿, ¡).
import '@fontsource/bebas-neue/latin-400.css'
import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-500.css'
import '@fontsource/dm-sans/latin-600.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import './index.css'
import { warmUpApi } from './lib/api/client'
import { iniciarEstadoDeRed } from './lib/red'
import { pedirAlmacenamientoPersistente } from './lib/sync'

// Si el teléfono ya sabe que no hay red (modo avión), ni consultas ni warmUpApi salen a la red.
iniciarEstadoDeRed()
warmUpApi()
// Restos de la antigua regla del service worker para la API (ya no se usa).
void globalThis.caches?.delete('api-cache').catch(() => undefined)
// La cola de series vive en IndexedDB: que el navegador no la expulse por falta de espacio.
pedirAlmacenamientoPersistente()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
