import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { warmUpApi } from './lib/api/client'
import { pedirAlmacenamientoPersistente } from './lib/sync'

warmUpApi()
// La cola de series vive en IndexedDB: que el navegador no la expulse por falta de espacio.
pedirAlmacenamientoPersistente()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
