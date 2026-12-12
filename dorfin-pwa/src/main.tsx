import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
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
