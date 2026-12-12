import '@testing-library/jest-dom'
// IndexedDB en memoria para la cola de series (jsdom no lo trae).
import 'fake-indexeddb/auto'

// Node ≥ 25 define un localStorage global propio (indefinido sin --localstorage-file)
// que tapa el de jsdom. Forzamos el de jsdom para que las pruebas funcionen en cualquier Node.
const dom = (globalThis as { jsdom?: { window: Window } }).jsdom
if (dom) {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true })
  }
}
