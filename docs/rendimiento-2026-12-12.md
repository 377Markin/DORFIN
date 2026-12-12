# Rendimiento: ¿dónde se iban los cinco minutos? (12-12-2026)

## Resumen

| | Antes | Después |
|---|---|---|
| Servidor despierto (local) | 3,1 s | 3,1 s |
| Servidor dormido 38 s, la duración medida en producción (local) | **nunca**: atascado tras 5 min, hacía falta recargar | **41,1 s** |
| Servidor dormido 60 s (local) | **nunca**: atascado tras 5 min | **63,1 s** |

La interfaz y la API en caliente son rápidas. El tiempo se iba en que la app **dejaba de
intentarlo antes de que el backend de Render despertara**. Cada petición se cortaba a
los 15 s y se reintentaba una sola vez, así que la app se rendía a los ~31 s. El servidor
tardaba unos 38 s en despertar y la app ya no volvía a pedir nada. La pantalla de la
rutina se quedaba vacía y la del ejercicio, cargando indefinidamente.

Después de la corrección, el tiempo hasta la primera serie es lo que tarda en despertar
el servidor más ~3 s. Para quitar también esa espera habría que evitar que el backend se
duerma (otro plan de Render o un ping periódico). No se ha hecho porque es una decisión
de infraestructura.

## 1. Medido en producción

Solo endpoints públicos (`GET /`, preflight CORS). No se usó ninguna cuenta ni se
escribió nada en la base de datos.

| Medición | Resultado |
|---|---|
| Primera petición a la API con Render dormido (preflight CORS, ~15:03) | **38,1 s** |
| `GET /` tras 18 min sin tráfico propio (15:28) | 0,82 s. No estaba dormido; quizá otra persona usó la app en ese rato |
| `GET /` en caliente (5 muestras) | 0,20–0,80 s (mediana 0,20 s) |
| Interfaz visible en dorfin.vercel.app, iPhone 13 emulado, red 4G (9 Mbps, 170 ms) | primera pintura 1,3 s; formulario 1,8 s |
| Igual con red débil «gimnasio» (1,6 Mbps, 300 ms) | primera pintura 2,2 s; formulario 2,5 s |
| Visita repetida (service worker) | 0,8 s |

En las mediciones de interfaz se bloquearon las llamadas a la API para no despertar
Render y no estropear la medición en frío.

## 2. Simulado en local

Esta parte no es producción. Recorrido completo: abrir `/rutinas/1` con sesión iniciada,
tocar el primer ejercicio, «Saltar aproximación» y esperar los controles de peso y
repeticiones (que solo aparecen cuando el ejercicio está listo para registrar).

- Backend local (mismo código), PostgreSQL local desechable y datos ficticios: 1 usuario,
  1 rutina, 4 ejercicios y 1 registro previo.
- Build de producción de la PWA servida con `vite preview` y Chromium headless (Playwright)
  emulando un iPhone 13.
- Un proxy imita Render: añade 250 ms por petición y, en los escenarios «dormido», retiene
  las peticiones hasta que pasa el tiempo de arranque. «Antes» es `main` (24d3694) y
  «después», esta rama (c9e6d70). Una ejecución por escenario.

| Escenario | Interfaz | Ejercicio abierto | 1.ª serie registrable | Peticiones (cortadas) |
|---|---|---|---|---|
| antes, despierto | 0,51 s | 1,59 s | 3,06 s | 11 (0) |
| después, despierto | 0,53 s | 1,62 s | 3,09 s | 12 (0) |
| antes, dormido 38 s | 0,53 s | — | **no llegó en 300 s** | 6 (6) |
| después, dormido 38 s | 0,56 s | 39,6 s | **41,1 s** | 18 (6) |
| antes, dormido 60 s | 0,55 s | — | **no llegó en 300 s** | 6 (6) |
| después, dormido 60 s | 0,56 s | 61,6 s | **63,1 s** | 21 (9) |

«Antes, dormido» se quedó en la lista vacía «Mis rutinas DÍA Agregar ejercicio»: sus 6
peticiones se cortaron a los 15 s y nunca se repitieron.

## Limitaciones

- Solo se observó un arranque en frío real (38 s), y su duración varía. Render documenta
  arranques de hasta ~1 min, por eso se simuló también 60 s.
- Las simulaciones locales usan una ejecución por escenario. Las diferencias del orden
  de milisegundos no son significativas.
- La comparación antes/después en producción solo podrá hacerse tras publicar la
  versión (al fusionar en `main`).
