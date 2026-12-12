# Leer los datos sin conexión (aprobado el 12-12-2026)

**Objetivo:** abrir DORFIN sin internet (modo avión, gimnasio sin señal) y ver rutinas,
ejercicios, «la última vez», historial, perfil y estadísticas tal como se cargaron la última
vez, y entrenar completo. Las series ya van a la cola local (`registro-offline.md`); esta
entrega trata de **leer**.

**Estado:** aprobado (sección 11) e implementado en la rama `feat/lectura-offline`. La fase 1
añadió `dorfin-pwa/src/tests/lectura-offline.test.tsx` con 10 pruebas que describían el
comportamiento de `main` (14ba70f). En la fase 2 se invirtieron (fallan con ese código y pasan
con el nuevo) y se añadieron las de la sección 10.

---

## 1. Diagnóstico

### 1.1 Por qué todo aparece vacío

Los datos del servidor solo viven **en memoria**, en el `QueryClient` de TanStack Query
(`App.tsx`). Cuando iOS cierra la PWA, se pierden. Nada de lo que viene del servidor se
guarda en el teléfono (la prueba lo comprueba: `localStorage` no contiene ni el nombre de la
rutina). Lo que sí sobrevive: la sesión (`dorfin-auth`), el consentimiento, las medidas de
grasa, las marcas de «ejercicio hecho hoy» y la cola de series (IndexedDB).

El service worker tampoco ayuda. Su única regla para la API (`vite.config.ts`) es
`NetworkFirst` para `https://api.dorfin.app/…`, y la app llama a `VITE_API_URL`. Como sin red
ves la pantalla vacía, casi seguro que en Vercel esa variable **no** es `api.dorfin.app` y la
regla nunca se aplica. **Confirmado** en el bundle publicado (12-12-2026): la app llama a
`https://dorfin-api.onrender.com` y el `sw.js` publicado conserva la regla de `api.dorfin.app`,
que nunca coincide. Si coincidiera, la regla
sería peligrosa: guarda respuestas con datos personales indexadas solo por URL (sin
distinguir el usuario del `Authorization`) y nada las borra al cerrar sesión.

### 1.2 Qué pasa al reabrir sin red

TanStack Query v5 (5.101.0) **no lee `navigator.onLine` al arrancar**
(`query-core/onlineManager.js`: empieza en `online = true` y solo cambia con los eventos
`online`/`offline`). Por eso hay dos casos:

| Caso | Qué hace la app | Qué ves | Prueba |
|---|---|---|---|
| **A. Abrir la app ya sin red** (lo tuyo: iOS no emite `offline` porque la página nace sin red) | Cada consulta sale a la red, falla con «Network Error» y se reintenta 7 veces (1+2+4+8+8+8+8 = **~39 s**). Luego queda en error. | **Rutinas:** esqueletos 39 s y después **nada**: ni rutinas ni «Sin rutinas aún» (`routines` es `undefined`, la condición `length === 0` no se cumple). **Detalle de rutina:** sin ejercicios. **Inicio:** racha **0**. **Ejercicio:** ~39 s sin poder registrar (el ejercicio no se inicializa hasta que el historial se rinde); después sugiere **0 kg** y dice **«Sin registro previo — primer intento»**, que es falso. | A1–A4 |
| **B. Se pierde la red con la app abierta** (evento `offline`) | Las consultas nuevas quedan **en pausa**: ni una petición. | Pantalla vacía indefinidamente (ni esqueleto ni mensaje). **En la pantalla del ejercicio no se puede registrar ninguna serie:** el botón se ve, pero el ejercicio nunca se inicializa porque espera al historial, que está en pausa. | B1–B2 |

Hallazgos adicionales:

- **`getUltimo` y `getActivo` (`src/lib/api/index.ts`) convierten cualquier error en `null`**
  («sin registro previo» / «sin mesociclo»), también un fallo de red. Hoy solo confunde; con
  una caché guardada sería grave: **un fallo de red sobrescribiría el dato bueno con `null`**.
  En la fase 2 solo el 404 debe dar `null`. (Prueba «getUltimo convierte un fallo de red…».)
- `RutinaDetailPage` llama a `routinesApi.completar()` al marcar todos los ejercicios, sin
  esperar ni reintentar. Sin red se pierde y el día no queda completado en el servidor (y el
  backend usa `date.today()` del servidor, no la fecha del teléfono). Ver sección 9.
- `src/index.css` importa las fuentes de `fonts.googleapis.com`. No están en la precaché: sin
  red la app se ve con otra tipografía y es una petición más al abrir.

### 1.3 Qué peticiones salen al abrir sin red

| Petición | ¿Quién la decide? | ¿Sale con `navigator.onLine === false`? |
|---|---|---|
| Página (`index.html`) y JS/CSS | Service worker (precaché + `NavigationRoute` a `index.html`) | No: se sirve del teléfono. |
| Comprobación de actualización de `sw.js` | **WebKit**, en cada navegación | Sí, la decide el navegador. No la controlamos. |
| CSS y fuentes de Google | Nosotros (`index.css`) | Sí. |
| `warmUpApi()` → `GET /` | Nosotros (`main.tsx`) | Sí (prueba). |
| Consultas de la pantalla abierta | Nosotros (TanStack) | Sí en el caso A, con 7 reintentos cada una (prueba). |
| `POST /training-logs/` del sincronizador | Nosotros | Solo si hay series en cola: al abrir, con `visibilitychange` y cada 30 s. |
| `POST /auth/refresh` | Nosotros | **No.** Solo sale tras un 401, y sin red no hay respuesta. La sesión no se cierra (prueba). |

**El aviso «Desactiva el modo avión» lo muestra iOS**, no DORFIN. Según lo poco que hay
documentado, aparece cuando una app intenta usar la red con el modo avión activo. No hay
documentación de Apple sobre cuándo exactamente lo dispara una PWA, ni si lo muestra una vez
por apertura. **Lo que depende de nosotros:** no lanzar peticiones cuando el teléfono sabe que
no hay red (`warmUpApi`, consultas, sincronizador) y servir las fuentes desde la app. Eso
reduce las peticiones a la que hace WebKit para comprobar `sw.js`, **que no podemos evitar**
(su política la decide el navegador). Por eso no prometo que el aviso desaparezca: lo
comprobaremos en el iPhone (sección 12). Lo que sí garantiza este diseño es que, **aparezca o
no el aviso**, al aceptarlo verás tus datos.

---

## 2. Opciones

### Opción A — Persistir la caché de TanStack Query en IndexedDB · **recomendada**

`PersistQueryClientProvider` de `@tanstack/react-query-persist-client` (misma versión que
`@tanstack/react-query`, 5.101.0; unos 3 KB gzip) con un **persister propio sobre Dexie**, que
ya está en el proyecto (base `dorfin`, nueva tabla `cache_consultas`; la tabla
`series_pendientes` no se toca, Dexie hace la migración de la versión 1 a la 2 sin perder
filas).

- Al abrir: se restaura la caché del usuario desde IndexedDB (decenas de ms; mientras tanto las
  consultas esperan, `useIsRestoring`), la pantalla pinta **al instante** lo último guardado y
  luego refresca en segundo plano si hay red.
- Tras cada cambio de la caché se guarda (con un máximo de una escritura por segundo).
- **Pros:** un único punto; las pantallas no cambian su forma de pedir datos; también mejora el
  arranque en frío de Render **con** red (ves los datos mientras despierta, en vez de
  esqueletos 40 s). IndexedDB no compite con los 5 MB de `localStorage` y guarda objetos sin
  serializar.
- **Contras:** una dependencia pequeña nueva. Restauración asíncrona: hay que esperar a que
  termine antes de inicializar el ejercicio (lo cubre `useIsRestoring` y una prueba).

### Opción B — Corregir la regla del service worker (`NetworkFirst` a la URL real de la API)

- **Pros:** sin dependencias.
- **Contras:** caché por URL sin separar usuarios (las respuestas llevan `Authorization`, la
  caché no); hay que borrarla a mano al cerrar sesión; no sabe «de hace cuánto» es un dato; con
  `networkTimeoutSeconds: 10` cada pantalla tarda 10 s sin señal; las respuestas `POST` no se
  pueden cachear, y React Query no sabe que un dato viene de caché. **Descartada**, y propongo
  **quitar la regla actual** en este PR.

### Opción C — Instantáneas propias en `localStorage` por pantalla

- **Contras:** código repetido en cada pantalla, 5 MB compartidos con el historial de grasa,
  serialización síncrona del historial entero. **Descartada.**

### Opción D — `experimental_createQueryPersister` (persistencia por consulta)

- **Contras:** experimental en v5 y no persiste `setQueryData`. **Descartada** por ahora.

---

## 3. Qué se guarda y qué no

Se guarda solo lo que está en estado `success` y cuya clave está en esta lista
(`dehydrateOptions.shouldDehydrateQuery`):

| Clave | Pantalla | ¿Se guarda? |
|---|---|---|
| `['routines']` | Rutinas | sí |
| `['routine', id]`, `['rutina-ejercicios', id]` | Detalle de rutina | sí |
| `['exercise', id]` | Ejercicio (si se abre sin `state`) | sí |
| `['ultimo-log', id]`, `['ultimo-log-nombre', nombre]` | Ejercicio: «La última vez» y peso sugerido | sí |
| `['historial-ejercicio-nombre', nombre]` | Perfil: récords y su historial | sí |
| `['historial-semanal']` | Rutinas → Historial | sí |
| `['streak']`, `['stats']` | Inicio y Perfil | sí |
| `['mesociclo-activo']` | Perfil y Mesociclo | sí (contiene medidas corporales; mismo nivel de privacidad que `dorfin-grasa-…`, que ya está en el teléfono) |
| `['routines-all']`, `['ejercicios-todas-rutinas', …]` | Solo sugerencias al **crear** un ejercicio (desactivado sin red) | no |
| `['exercises', fuente]` | Catálogo (Wger/local), grande y no se usa en las pantallas | no |
| Errores, consultas pendientes, cualquier cosa de `/auth` | — | no |
| Mutaciones | — | no (las series van por la cola propia) |

El perfil del usuario ya está en `dorfin-auth` (zustand persistido): no hace falta guardarlo
otra vez.

Nota: «historial» se guarda solo para lo que se haya visto con red. Si nunca abriste el
historial de un ejercicio con conexión, sin red no aparecerá (la pantalla lo dirá; sección 6).
No propongo precargarlo todo al abrir: serían decenas de peticiones a un Render dormido.

## 4. Cuánto duran, versión de la app y separación por usuario

- **Duración:** `maxAge` = **30 días** (igual que el token de renovación), y no se guarda ningún
  dato con más de 30 días (`dataUpdatedAt`). En memoria, `gcTime = Infinity`: si una consulta que
  nadie mira se borrara, desaparecería también de la copia en la siguiente escritura.
  **No vale `gcTime` = 30 días:** 2.592.000.000 ms pasa de 2^31−1 y `setTimeout` lo convierte en
  ~1 ms (las pruebas lo detectaron: se borraba todo al instante). `staleTime` **no cambia**: con
  red, todo se vuelve a pedir como hoy; la caché solo evita la pantalla vacía.
- **Cambio de versión:** `buster` = una constante `VERSION_CACHE` en el código
  (`'1'`), que se sube **a mano** cuando cambia la forma de una respuesta que lee el frontend.
  Una caché con otro `buster` se descarta entera. No uso el hash del commit: cada despliegue
  borraría la caché, y si la primera apertura tras actualizarse fuera sin red verías todo vacío
  justo en el gimnasio. Para no olvidarlo, una prueba compara una «huella» de los tipos de
  `src/types/index.ts` y `src/lib/api/index.ts` con `HUELLA_API` y falla si cambian: obliga a
  decidir si hay que subir `VERSION_CACHE` (el mensaje de la prueba lo explica).
- **Por usuario:** la caché se guarda con la clave `rq-u{id}`. Solo se restaura la del usuario
  con sesión; sin sesión no se restaura nada. Al iniciar sesión otro usuario se borran las cachés
  de usuarios distintos (no las series pendientes; esas ya se filtran por `usuario_id`).

## 5. Cerrar sesión

- **Cerrar sesión (botón):** se borra la caché guardada de ese usuario (`rq-u{id}`) y la de
  memoria (`qc.clear()`, como hoy). **La cola de series no se toca** (tabla distinta) y se envía
  al volver a entrar el mismo usuario, como ya está aprobado. La confirmación actual de «tienes
  N series sin sincronizar» se mantiene.
- **Sesión caducada** (el servidor rechaza la renovación): se conserva la caché, porque no lo
  decidiste tú y al volver a entrar la recuperas; mientras tanto no se ve (`ProtectedRoute`
  lleva a `/auth`).
- **Borrar la cuenta:** se borra todo lo del usuario, incluida la caché.

## 6. `networkMode` y qué ves sin conexión

- **`networkMode: 'offlineFirst'`** en las consultas: si hay datos guardados se muestran ya; la
  `queryFn` se intenta una vez. Con `'online'` (el anterior) una consulta sin red se quedaba en
  pausa sin intentarlo, que era el caso B.
- **Con `navigator.onLine === false` no sale nada a la red:** al arrancar,
  `onlineManager.setOnline(navigator.onLine)`; un interceptor de axios corta cualquier petición
  antes de salir (consultas, envíos de la cola, cambios); las consultas no se reintentan (pasan
  enseguida a lo guardado o a «sin conexión») y se vuelven a pedir solas con el evento `online`;
  `warmUpApi` espera al evento `online`; el sincronizador solo envía con `online` o al volver a
  la app con red.
- **Si iOS dice «hay red» pero no la hay** (wifi del gimnasio sin salida): las consultas fallan y
  se reintentan en segundo plano **sin borrar** lo que se ve.
- **Pantalla del ejercicio:** espera solo a que termine la restauración de la caché y a leer la
  cola. Luego se inicializa con lo que haya: la cola, la caché o, al primer fallo sin respuesta,
  nada. Nunca más espera 39 s ni se queda bloqueada. Si no hay ningún dato y no se pudo
  preguntar, muestra «Sin conexión · no hay datos guardados de este ejercicio», el peso aparece
  como «—» (no 0 kg) y «Completar serie» pide indicar el peso primero. Si el dato llega después
  (vuelve la red o despierta Render) y aún no has tocado el peso, se aplica. «Sin registro
  previo — primer intento» solo aparece cuando el servidor respondió que no hay registros.
- **Mientras se restaura la caché** las pantallas muestran el esqueleto de carga, no «sin
  datos». «Restaurando» se calcula a partir del usuario cuya caché ya se restauró, para que al
  cambiar de usuario nunca se vean datos del anterior (las pruebas detectaron esa carrera).

**Indicador** (franja fina bajo la barra de estado, en todas las pantallas protegidas):

- «**Sin conexión · datos de hace 2 h**» (o «de ayer», «de hace 3 días»; `date-fns` en
  español). X = hora de la última respuesta del servidor guardada en la caché
  (`dataUpdatedAt` más reciente). Aparece si `onlineManager` dice que no hay red **o** si la
  última petición se quedó sin respuesta, para cubrir el wifi sin salida: lo anotan el
  interceptor de axios («Network Error», no un timeout, que suele ser Render despertando) y
  `warmUpApi` al abrir. Se borra con cualquier respuesta; mientras tanto se vuelve a comprobar
  cada 20 s y al volver a la app.
- Al volver la red: desaparece y los datos se refrescan solos.
- Sin nada guardado: «Sin conexión. Abre DORFIN una vez con internet para tener tus rutinas en el
  teléfono» en lugar de la pantalla vacía.

**Acciones desactivadas sin conexión** (botón atenuado; al tocarlo, aviso «Necesitas conexión
para crear o editar rutinas. Puedes seguir entrenando: tus series se guardan en el teléfono»):
crear, editar y borrar rutina; añadir y borrar ejercicio; reiniciar ciclo; registrar descanso;
crear mesociclo y guardar medidas; extender mesociclo; cambiar meta; borrar cuenta.
**Siguen activos:** ver todo lo guardado, entrenar y completar series (cola).

## 7. Convivencia con la cola de series

- **Peso sugerido:** ya usa la última serie en cola de ese ejercicio si la hay; si no, la caché;
  si no, 0. Sin cambios, salvo que ahora la caché existe sin red.
- **«La última vez»:** muestra lo más reciente entre la cola y la caché; si viene de la cola,
  con la etiqueta «En el teléfono · sin sincronizar». Solo cuentan las series de la cola
  anteriores a abrir la pantalla: las que registras en ese momento no son «la última vez». Así,
  si entrenas dos veces sin red, la tarjeta y el peso sugerido coinciden.
- **Racha, estadísticas e historial** guardados no incluyen las series en cola: bajo esos
  bloques, «+N series sin sincronizar no incluidas» mientras haya pendientes.
- **Al sincronizar:** se invalidan las mismas consultas que hoy (`ultimo-log`, `historial…`,
  `streak`, `stats`) y **también** `historial-semanal`, `routines` y `routine`; las nuevas
  respuestas se guardan en la caché. Un fallo de red nunca sobrescribe un dato guardado
  (corrección de `getUltimo`/`getActivo`).

## 8. Riesgos y tamaño

| Riesgo | Mitigación |
|---|---|
| Datos viejos presentados como actuales | Indicador «datos de hace X»; con red se refrescan como hoy. |
| `completado_hoy` de las rutinas desactualizado sin red | Las marcas locales de «hecho hoy» (`dorfin-completados-…`) siguen mandando en el detalle; en la lista, el indicador avisa de que son datos guardados. Sección 9. |
| Un fallo de red borra un dato bueno (`getUltimo` → `null`) | Solo 404 → `null`; prueba que lo exige. |
| Respuesta con forma nueva tras un despliegue y caché vieja | `VERSION_CACHE` + prueba de huella. |
| Datos de otro usuario | Clave por usuario, restauración solo del usuario con sesión, borrado al cerrar sesión. |
| Carrera al restaurar (el ejercicio se inicializa antes de que llegue la caché) | Inicializar solo con `useIsRestoring() === false`; prueba. |
| iOS borra el almacenamiento (7 días en Safari, falta de espacio, borrar el icono) | Igual que la cola: usar la PWA desde la pantalla de inicio y `persist()`, ya pedido. Si se borra, vuelves a la situación de hoy, nunca a datos erróneos. |
| Fallos de IndexedDB en Safari | Si restaurar o guardar falla, la app funciona como hoy (solo memoria); nunca bloquea el arranque. |
| El aviso de iOS sigue apareciendo | Depende de WebKit (comprobación de `sw.js`); lo medimos en el iPhone. |

**Tamaño estimado:** rutinas y ejercicios, pocos KB; cada historial de ejercicio por nombre
crece ~80 bytes por serie (un año entrenando 4 días a la semana con ~20 series al día son ~4.000
series, ~350 KB si se han abierto todos); `stats` e `historial-semanal`, decenas de KB. En total,
**menos de 1 MB** el primer año. La cuota de IndexedDB en Safari 17+ es del orden de gigabytes
(depende del disco). Cada guardado reescribe la caché entera, como mucho una vez por segundo:
despreciable a ese tamaño.

## 9. Fuera de alcance (anotado, no lo corrijo sin que lo pidas)

- **Completar la rutina sin red** (`POST /rutinas/{id}/completar`): se pierde y, además, el
  servidor usa su propia fecha. Va en el **siguiente PR**, justo después de este (decisión 4).
- La precaché del service worker ya pesaba ~9 MB antes de este cambio, por las imágenes PNG de
  `public/` (las fuentes añaden 112 KB). Anotado, no lo toco.
- El progreso del ejercicio en curso (`workoutStore`) sigue sin persistirse (PR aparte ya
  aprobado).

## 10. Qué se implementó (fase 2)

Rama `feat/lectura-offline`, commits pequeños:

1. `fix(pwa)`: `getUltimo`/`getActivo` solo devuelven `null` ante 404; cualquier otro fallo se
   relanza y no sobrescribe la caché.
2. `feat(pwa)`: caché de consultas en IndexedDB (`src/lib/db.ts` versión 2 con
   `cache_consultas`; `src/lib/cacheConsultas.ts`; `ProveedorConsultas`), por usuario, 30 días,
   `VERSION_CACHE` + `HUELLA_API`, borrado al cerrar sesión o borrar la cuenta.
3. `feat(pwa)`: sin red no sale nada (`src/lib/red.ts`, interceptor, `offlineFirst`, sin
   reintentos en modo avión, `warmUpApi` y cola).
4. `feat(pwa)`: pantalla del ejercicio sin esperas y con mensajes honestos (`src/lib/ultimaVez.ts`).
5. `feat(pwa)`: indicador «Sin conexión · datos de hace X», estados vacíos honestos y acciones
   de edición desactivadas.
6. `chore(pwa)`: fuentes desde la app (`@fontsource`, subconjunto latino); fuera la regla del
   service worker para `api.dorfin.app` (y se borra su caché `api-cache` al abrir).

Pruebas (`src/tests/lectura-offline.test.tsx`, 30):

- **A (sin salida, navigator «online»):** reabrir tras cargar con red muestra rutinas, ejercicios,
  racha 5 y «La última vez» 102,5 kg con «Sin conexión · datos de hace…»; el ejercicio se
  inicializa al instante y el fallo de red no borra el dato.
- **B (modo avión):** ninguna petición; **abrir sin red y completar una serie de una rutina
  cargada antes** (Rutinas → detalle → ejercicio → «Completar serie»: queda en la cola con
  102,5 kg y, al volver la red, se envía una vez); `warmUpApi` y la cola esperan al evento
  `online`; lo no guardado se pide solo al volver la red.
- **C (sin red y sin caché):** «sin conexión, no hay datos guardados», peso «—», no registra 0 kg;
  «primer intento» solo si el servidor lo dice; crear rutina desactivado.
- `getUltimo`/`getActivo`: red ≠ 404. Sin respuesta no se renueva ni se cierra la sesión.
- Cerrar sesión borra la caché y conserva la cola; otro usuario no ve la del anterior (ni con la
  app abierta); caché con otra versión o de más de 30 días descartada; lista de consultas;
  migración de Dexie v1 → v2 sin perder series.
- Texto del indicador; fuentes y service worker; huella de la API.
- Cola: «+N series sin sincronizar no incluidas» bajo la racha; «La última vez» muestra una serie
  de un entreno anterior que sigue en la cola («En el teléfono · sin sincronizar») y el peso
  sugerido coincide.

Con el código anterior el archivo ni siquiera carga (los módulos nuevos no existen). Para
comprobar que no fallan solo por eso, se ejecutó sobre `main` añadiendo únicamente los archivos
nuevos (caché, red, proveedor, indicador): fallan 19 de 30. Las 11 restantes son las que
dependen solo de esos archivos nuevos (por ejemplo, restaurar la caché) o que ya pasaban antes
(la sesión no se cierra sin respuesta).

## 11. Decisiones (12-12-2026)

1. **Opción A:** caché de consultas en IndexedDB con `@tanstack/react-query-persist-client` y
   Dexie, lista fija, separada por usuario, `networkMode: 'offlineFirst'`.
2. **Mesociclo activo incluido**, con sus medidas, con las mismas reglas (por usuario, borrado al
   cerrar sesión).
3. **30 días y `VERSION_CACHE` manual** con la prueba que avisa si se olvida. No se borra la caché
   en cada despliegue: si el service worker se actualiza y se abre la app después sin red,
   quedaría vacía.
4. **«Completar rutina» sin red:** siguiente PR, justo después de este.
5. **Fuentes desde la app** y fuera la regla del service worker para `api.dorfin.app`
   (`VITE_API_URL` en producción: `https://dorfin-api.onrender.com`, confirmado en el bundle).

Además, en este PR:

- `getUltimo` y `getActivo` distinguen «el servidor dice que no hay datos» (404 o lista vacía) de
  «no hay red»; un fallo de red nunca se convierte en «sin datos» ni sobrescribe la caché.
- La pantalla del ejercicio nunca dice «Sin registro previo — primer intento» ni sugiere 0 kg si el
  dato no se pudo cargar: muestra el de la caché o un mensaje honesto.
- Sin red, la pantalla del ejercicio deja registrar la serie enseguida.
- Con `navigator.onLine === false` no salen `warmUpApi`, consultas ni envíos de la cola.

No hay cambio de esquema en Neon.

## 12. Cómo se comprobará en el iPhone (los pasos detallados están en el PR)

1. Abrir DORFIN con red, recorrer Rutinas → una rutina → un ejercicio, Perfil e Historial.
2. Cerrar la app desde el selector de apps, activar el modo avión (wifi también apagado) y
   abrirla. Anotar si aparece el aviso de iOS y cuántas veces.
3. Comprobar que se ve todo con «Sin conexión · datos de hace…», completar una serie, salir del
   modo avión y ver que se sincroniza.

## Fuentes

- [TanStack Query v5, persistQueryClient](https://tanstack.com/query/v5/docs/framework/react/plugins/persistQueryClient) (`maxAge` y `gcTime`, `buster`, persister en IndexedDB, restauración asíncrona).
- [TanStack Query v5, experimental_createQueryPersister](https://tanstack.com/query/v5/docs/framework/react/plugins/createPersister).
- [iPhone: The Missing Manual, «Airplane Mode and Wi-Fi Off Mode»](https://www.safaribooksonline.com/library/view/iphone-the-missing/9780596521677/ch06s06.html) (el aviso lo lanza iOS al intentar usar la red).
- [Apple Developer Forums, «iOS PWA Safari cannot open the page?»](https://developer.apple.com/forums/thread/116554).
- Código de `@tanstack/query-core` 5.101.0 instalado (`onlineManager.js`, `retryer.js`).
