# Leer los datos sin conexión (aprobado el 12-12-2026)

**Objetivo:** abrir DORFIN sin internet (modo avión, gimnasio sin señal) y ver rutinas,
ejercicios, «la última vez», historial, perfil y estadísticas tal como se cargaron la última
vez, y entrenar completo. Las series ya van a la cola local (`registro-offline.md`); esta
entrega trata de **leer**.

**Estado:** aprobado (sección 11) e implementado en la rama `feat/lectura-offline` (PR #5).
**Probado en el iPhone el 12-12-2026: dos fallos graves.** Diagnóstico y corrección en la
**sección 13, aprobada el 12-12-2026** en dos PR: A (fallo 1, rama `fix/cache-sin-red`,
fusionado el 12-12-2026 como PR #6) y B (fallo 2, endpoint de precarga, rama
`feat/precarga-sin-red`, implementado; sección 13.5). La fase 1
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
(**corregido en 13.1**: ahora es «todo lo que tenga datos», sea cual sea su estado, y cada
escritura se combina con la copia guardada en lugar de sustituirla)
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

---

## 13. Fallos vistos en el iPhone (12-12-2026) · aprobado, en dos PR

**Invariante que se exige:** una sesión sin red **nunca** borra ni empeora la caché guardada. Solo
una respuesta correcta del servidor reemplaza un dato guardado. El último dato bueno se conserva
aunque la última actualización haya fallado.

Pruebas de reproducción (fase 1, sin tocar el código de la app), al final de
`dorfin-pwa/src/tests/lectura-offline.test.tsx`, bloque «D. Varias aperturas seguidas sin red».
Hoy fallan las tres; las otras 30 siguen pasando.

### 13.1 Fallo 1: la caché solo sirve para una apertura sin red — **causa confirmada**

Tu hipótesis es correcta. La cadena:

1. Al abrir sin red se restaura la copia y las pantallas pintan lo guardado (por eso la 1.ª
   apertura va bien).
2. Las consultas restauradas tienen datos viejos (`staleTime` vencido: 0 en «la última vez»,
   2–10 min en el resto), así que al montarse intentan actualizarse. En modo avión el interceptor
   de axios corta la petición y `shouldRetryQuery` no reintenta: la consulta pasa **al instante** a
   `status: 'error'`, **conservando `data`**. (Con wifi sin salida pasa lo mismo, pero tras los
   ~39 s de reintentos.)
3. Ese cambio es un evento `updated` de la caché. `persistQueryClientSubscribe`
   (`@tanstack/query-persist-client-core`, `persist.js`) reacciona a **cada** evento
   `added`/`removed`/`updated` guardando la copia **entera**: `dehydrate(queryClient, { shouldDehydrateQuery: debePersistir })`.
4. `debePersistir` (`src/lib/cacheConsultas.ts`) exige `status === 'success'`: las consultas en
   error **no entran** y `crearPersister` sustituye la fila `rq-u{id}` por esa copia sin ellas.
5. 2.ª apertura: la copia está vacía → «Abre DORFIN una vez con internet…».

Confirmación:

- **D1** (cargar con red y cerrar; luego, 3 veces: abrir en modo avión 10 minutos más tarde,
  Rutinas → Pierna pesada → Sentadilla, completar una serie, esperar 20 intervalos de escritura,
  cerrar) falla así: `Apertura 2 sin red: no se ven las rutinas guardadas (dice «Abre DORFIN una
  vez con internet para tener tus rutinas en el teléfono.»)`. Sin adelantar el reloj ya falla en
  la 1.ª apertura, pero solo por «la última vez» (`staleTime: 0`): rutinas y ejercicios aún no
  estaban vencidos.
- Experimento (deshecho): quitando solo la condición `status === 'success'` de `debePersistir`,
  D1 pasa las tres aperturas. No hay otra causa en ese recorrido.
- Por qué no lo vieron las pruebas del PR #5: solo reabrían **una** vez, y dentro del `staleTime`
  o con los reintentos del caso A en curso (la consulta sigue en `success` mientras reintenta).

Otros caminos que hoy también romperían el invariante (no los dispara tu recorrido, pero los
cierra la corrección):

- **Escribir es sustituir:** la copia se reescribe con lo que hay en memoria. Cualquier consulta
  que no esté en memoria con datos (un fallo al hidratar, un `removeQueries` futuro) se borra del
  teléfono en la siguiente escritura.
- **`persistQueryClientRestore` borra la copia** (`removeClient`) si falla la lectura de
  IndexedDB o `hydrate`. Un fallo pasajero de Safari al leer borraría todo.

**Corrección propuesta:**

1. `debePersistir`: se guarda toda consulta de la lista **que tenga datos** (`data !== undefined`),
   esté en `success`, en `error` o actualizándose. Se mantiene el límite de 30 días, medido con
   `dataUpdatedAt`, que solo cambia con una respuesta correcta del servidor: «datos de hace X»
   sigue diciendo la verdad.
2. `limpiar`: además de quitar el error, guarda la consulta como `status: 'success'` si tiene datos
   (al reabrir es «dato viejo», no «error»; ya se vuelve a pedir porque está vencida).
3. **Escribir fusionando, nunca sustituyendo** (`crearPersister`): en una transacción de Dexie se
   lee la copia guardada y, por cada consulta (`queryHash`), se queda la de `dataUpdatedAt` más
   reciente entre la guardada y la de memoria. Lo que no está en memoria se conserva. Si la lectura
   falla, **no se escribe**. Así, lo único que reemplaza un dato es otro más nuevo, y eso solo lo
   produce una respuesta del servidor (incluido un 404 de «sin registro», que es una respuesta
   correcta).
4. **Restaurar sin borrar:** `ProveedorConsultas` deja de usar `persistQueryClientRestore` y
   restaura por su cuenta: si falla la lectura o `hydrate`, se sigue solo en memoria **y esa sesión
   no escribe** (la copia queda como estaba para la siguiente apertura). Solo se descarta la copia
   por las reglas ya aprobadas: otra `VERSION_CACHE`, más de 30 días, cerrar sesión, borrar la
   cuenta o entrar otro usuario.

Efecto secundario aceptado: una consulta que ya no se usa (p. ej. `['routine', 5]` de una rutina
borrada) se queda en la copia hasta cumplir 30 días. No se ve en ninguna pantalla (la lista de
rutinas, más nueva, ya no la incluye) y ocupa unos cientos de bytes.

Pruebas que se añaden en la fase 2 (fallan con el código de hoy):

- D1 (la de arriba) en modo avión, y una variante con wifi sin salida (`navigator` «online»,
  «Network Error»), adelantando el reloj y sin esperar los 39 s reales.
- `debePersistir` acepta una consulta en `error` con datos.
- Fusión: una copia con X y una memoria sin X conserva X; una memoria con un X más viejo no lo
  pisa; una respuesta nueva sí lo reemplaza.
- Un fallo al leer la copia o al hidratar no la borra y esa sesión no la sobrescribe.

### 13.2 Fallo 2: «la última vez» solo existe para los ejercicios abiertos con red — confirmado

La pantalla del ejercicio lee dos consultas: `['ultimo-log', id]` (`GET /training-logs/ultimo/{id}`)
y `['ultimo-log-nombre', nombre]` (`GET /training-logs/ejercicio/nombre/{nombre}/historial`, y se
queda con el último elemento; tiene prioridad porque comparte el historial entre días). El peso
sugerido y las series de aproximación salen del mismo dato. Ambas se piden **solo al abrir ese
ejercicio**, así que lo no visitado nunca está en el teléfono. Lo mismo pasa con el detalle de cada
rutina (`['routine', id]` y `['rutina-ejercicios', id]`): sin abrirla con red, sin red ni siquiera
se llega al ejercicio.

- **D2** (con red solo la lista de rutinas; sin red, abrir Sentadilla con el `state` que pasa el
  detalle) falla: muestra «Sin conexión · no hay datos guardados de este ejercicio».
- **D3** (lo mismo, pero navegando Rutinas → Pierna pesada) falla antes: el detalle sale sin
  ejercicios.

**Opciones:**

| | Precargar en el cliente | Endpoint nuevo · **recomendado** |
|---|---|---|
| Peticiones al abrir con red | 1 por rutina (ejercicios) + 2 por ejercicio. Con 5 rutinas de 6 ejercicios: **65** | **1** |
| Con Render dormido (~40–60 s) | 65 peticiones esperando al arranque, cada una con sus reintentos | 1 petición, la misma espera que ya hay |
| Datos | El historial **completo** de cada ejercicio por nombre solo para quedarse con el último (~80 B por serie, crece sin límite) | Solo el último registro de cada ejercicio: pocos KB |
| Límite de peticiones (200/min) | Un tercio del minuto en cada apertura | Despreciable |
| Cambios | Solo frontend | Backend + frontend; sin cambio de esquema |

**Recomendación: endpoint nuevo `GET /rutinas/precarga`**, que devuelve en una sola respuesta todo
lo que necesitan sin red el detalle de cada rutina y la pantalla de cada ejercicio, con **las mismas
formas que los endpoints actuales**, para que el cliente lo coloque en las claves que ya leen las
pantallas (sin tocarlas):

```json
{
  "rutinas": [
    {
      "rutina":     { "...": "igual que GET /rutinas/1" },
      "ejercicios": [ { "...": "igual que GET /rutinas/1/ejercicios/" } ]
    }
  ],
  "ultimo_por_ejercicio": { "3": { "...": "igual que GET /training-logs/ultimo/3, o null si da 404" } },
  "ultimo_por_nombre": { "Sentadilla": { "fecha": "2026-12-10", "peso": 102.5, "repeticiones": 5, "rir": 2, "series": 1 } }
}
```

Backend (`app/controllers/routines.py`):

- Requiere sesión (`get_current_user`); solo rutinas y registros del usuario. Se declara **antes**
  de `/{routine_id}` (si no, FastAPI intenta convertir «precarga» en entero y responde 422).
- `ultimo_por_ejercicio`: una entrada por cada ejercicio de cada rutina, `null` si no tiene
  registros (equivale al 404 de hoy).
- `ultimo_por_nombre`: clave = el nombre tal como está guardado (es la clave que usa la app);
  valor = el último elemento que daría hoy `/training-logs/ejercicio/nombre/{nombre}/historial`
  (mismo criterio: ejercicios de las rutinas del usuario y del catálogo con ese nombre, sin
  distinguir mayúsculas, orden por `fecha` e `id`), o `null`. Para que no diverjan, la búsqueda de
  ids por nombre y el formato del registro se sacan a funciones comunes que usan los dos endpoints.
- Cuatro consultas fijas, no una por ejercicio: rutinas, sus ejercicios, ejercicios del catálogo
  con esos nombres, y el último registro de cada `ejercicio_id` (`row_number()` por
  `ejercicio_id` ordenado por `fecha desc, id desc`; vale en PostgreSQL y en SQLite ≥ 3.25).
- **Sin cambio de esquema en Neon.**
- Pruebas (pytest, usuario ficticio): cada valor coincide con lo que dan `GET /rutinas/{id}`,
  `GET /rutinas/{id}/ejercicios/`, `GET /training-logs/ultimo/{id}` y el último del historial por
  nombre; `null` sin registros; no aparece nada de otro usuario; 401 sin sesión.

Frontend:

- `routinesApi.precarga()` y un componente `PrecargaSinConexion` junto a `IndicadorSinConexion` en
  las pantallas protegidas: `useQuery(['precarga'])` cuando termina de restaurarse la caché y hay
  red, `staleTime` 5 min, con los reintentos de siempre (Render dormido).
- Con cada respuesta, coloca cada pieza en su clave (`['routine', '1']`, `['rutina-ejercicios', '1']`
  —el id de la ruta es texto—, `['ultimo-log', 3]`, `['ultimo-log-nombre', 'Sentadilla']`) con
  `setQueryData(..., { updatedAt })` **solo si** esa clave no tiene datos o los tiene más viejos que
  la precarga: nunca pisa una respuesta individual más reciente. Son respuestas correctas del
  servidor, así que cumplen el invariante.
- `['precarga']` no se guarda en el teléfono (sus piezas sí, ya están en `CLAVES_PERSISTIDAS`): no
  se duplica el tamaño.
- Se vuelve a pedir al sincronizar la cola y al crear o borrar rutinas o ejercicios (se añade a las
  invalidaciones existentes).
- Si el backend aún no tiene el endpoint (404), no hace nada: la app funciona como hoy. Orden de
  publicación: primero el backend en Render, después el frontend.
- No cambia la forma de ninguna respuesta guardada: **no hace falta subir `VERSION_CACHE`**; sí se
  actualiza `HUELLA_API` (cambia `src/lib/api/index.ts`).

Fuera de alcance (anotado): el historial completo de cada ejercicio (Perfil → récords) sigue
guardándose solo si se abrió con red, como dice la sección 3.

### 13.3 Decisiones (12-12-2026) y lo implementado en el PR A

Aprobada la sección 13, separada en dos PR para que el arreglo urgente no espere al endpoint:

- **PR A (solo frontend), fallo 1** — rama `fix/cache-sin-red`:
  1. `test(pwa)`: bloques D (D1 en modo avión y D1-A con wifi sin salida y los reintentos ya
     agotados; tres aperturas seguidas sin red, 10 min entre cada una, navegando y completando
     series) y E (copia combinada). Con el código anterior fallan 7: D1, D1-A, E1, E2, E3, E5 y
     el caso «error con datos» de `debePersistir`. E4 (30 días y lista también para lo guardado)
     y E6 (copia corrupta) son de protección y ya pasaban.
  2. `fix(pwa)`: `debePersistir` acepta toda consulta de la lista con datos; `limpiar` la guarda
     como `success`.
  3. `fix(pwa)`: `guardarCombinando` lee, combina (`combinarCopias`: por `queryHash`, gana el
     `dataUpdatedAt` más reciente; a igualdad, memoria) y escribe en **una transacción `rw` de
     Dexie**; además, las escrituras de un mismo persister van en fila. Si la lectura falla no se
     escribe. Lo combinado pasa otra vez por `debePersistir` (lista y 30 días), así que una clave
     que ya no existe en el servidor caduca a los 30 días. `restaurarCache` sustituye a
     `persistQueryClientRestore`: «no pude leer» (`no-leida`) no borra nada; «leí algo inválido»
     (corrupta, otra `VERSION_CACHE`, más de 30 días o `hydrate` falla) se descarta como antes.
     Cerrar sesión sigue borrando toda la copia del usuario (y la comprobación de sesión se hace
     dentro de la transacción, así que una escritura pendiente no la recrea).
  4. `docs`: esta sección.
- **PR B (después de fusionar el A), fallo 2**: `GET /rutinas/precarga` como en 13.2. Pruebas de
  backend: un usuario nunca recibe rutinas ni registros de otro; una rutina sin ejercicios y un
  ejercicio sin registros se devuelven bien. En el cliente se pide al abrir con red, después de
  sincronizar la cola y después de crear o editar rutinas o ejercicios; rellena las claves sin
  pisar datos más recientes, y «la última vez» de la cola sigue teniendo prioridad. Con 404 del
  endpoint (frontend publicado antes que Render) todo funciona como hoy (prueba). D2 y D3, que
  reproducen el fallo 2, entran en ese PR (fallarían en el A).

No hay cambio de esquema en Neon. No hace falta subir `VERSION_CACHE`: la forma de lo guardado
no cambia (una copia del PR #5 se lee igual).

### 13.4 Cómo comprobar el PR A en el iPhone

El PR A no precarga nada: sin red solo estará lo que hayas abierto **con red** (eso lo arregla el
PR B).

1. Con red, abre DORFIN y recorre **Rutinas → cada rutina → cada ejercicio** que vayas a usar
   (espera a ver «La última vez»), Inicio y Perfil. Si Render dormía, la primera carga tarda
   hasta ~1 min.
2. Cierra la app desde el selector de apps. Activa el modo avión (wifi apagado).
3. **Apertura 1:** abre DORFIN. Debes ver tus rutinas con «Sin conexión · datos de hace…». Entra
   en una rutina y un ejercicio: «La última vez» y el peso sugerido. Completa una serie. Espera
   1 minuto con la app abierta. Cierra la app desde el selector.
4. **Apertura 2:** igual que la 1 (otra rutina u otro ejercicio). Aquí fallaba el PR #5 con «Abre
   DORFIN una vez con internet…».
5. **Apertura 3** (mejor tras unos minutos): igual. Todo debe seguir ahí, y la hora de «datos de
   hace…» debe corresponder al paso 1, no a las aperturas sin red (ninguna ha traído datos
   nuevos).
6. Quita el modo avión con la app abierta: las 3 series se envían una vez, el indicador
   desaparece y «La última vez» pasa a ser la serie de hoy.
7. Opcional: repite 2–5 con wifi encendido pero sin internet (p. ej. el wifi del gimnasio
   sin salida); tras ~40 s sin respuesta los datos deben seguir viéndose y conservarse.

Si en algún paso ves «Abre DORFIN una vez con internet…» o desaparece «La última vez» de un
ejercicio que abriste en el paso 1, anota en qué apertura y qué pantalla.

### 13.5 Lo implementado en el PR B (fallo 2)

Rama `feat/precarga-sin-red`, desde `main` con el PR #6 fusionado:

1. `test(pwa)`: D2 y D3 (apartadas del PR A, que habrían dejado su CI en rojo).
2. `test(api)`: `tests/test_precarga.py`. Cada pieza coincide con `GET /rutinas/{id}`,
   `GET /rutinas/{id}/ejercicios/`, `GET /training-logs/ultimo/{id}` y el último del historial por
   nombre; una rutina sin ejercicios da `[]` y un ejercicio sin registros, `null`; un usuario nunca
   recibe rutinas ni registros de otro (ni siquiera series que otra persona registró con el id de un
   ejercicio suyo); sin sesión, 403 sin cabecera y 401 con un token falso, como el resto de la API; y
   **el mismo número de consultas con 1 que con 12 ejercicios** (como mucho 6, contando la del
   usuario de la sesión).
3. `refactor(api)`: `log_resumen`, `clave_nombre` e `ids_por_nombre` en `training_logs.py`, que usan
   el historial por nombre y la precarga, para que no diverjan. Sin cambios en el historial: se sigue
   comparando `lower()` del nombre guardado sin quitarle espacios («Sentadilla» y «SENTADILLA»
   comparten historial; «sentadilla » con un espacio al final, no). Así era antes.
4. `feat(api)`: `GET /rutinas/precarga` (`response_model=PrecargaResponse`, con los mismos esquemas
   que los endpoints de siempre), declarado antes de `/{routine_id}`. Cuatro consultas: rutinas,
   sus ejercicios, `ids_por_nombre` (dos) y el último registro de cada ejercicio con `row_number()`.
5. `feat(pwa)`: `routinesApi.precarga()`, `src/lib/precarga.ts` (`aplicarPrecarga`,
   `invalidarPrecarga`) y `PrecargaSinConexion`, montado en `App.tsx` con sesión. Se pide al abrir
   con red, tras restaurar la copia; se vuelve a pedir al sincronizar la cola, al registrar una
   serie, al crear o borrar una rutina o un ejercicio, al registrar un descanso, al reiniciar el
   ciclo y al completar una rutina. Cada pieza se coloca solo si su clave no tiene datos o los tiene
   más viejos que la precarga (`setQueryData` con `updatedAt` = hora de la respuesta). `['precarga']`
   no se guarda en el teléfono; sus piezas sí.
6. `fix(pwa)`: **el backend anterior responde 422, no 404** (lee «precarga» como `{routine_id}`).
   Comprobado ejecutando `main` en local con una sesión ficticia. El cliente trata 404 y 422 como
   «no disponible» (`null`): sin reintentos, sin peticiones nuevas al volver al primer plano, y la
   app funciona como antes. Prueba F2 con los dos códigos.

Pruebas del frontend (bloque F): una sola petición al abrir y qué claves se guardan (F1); backend
sin el endpoint, 422 y 404 (F2 y F2-b); no pisa un dato más reciente y sí uno más viejo (F3); la
cola sigue teniendo prioridad (F4); se vuelve a pedir tras sincronizar la cola (F5).
`HUELLA_API` actualizada; `VERSION_CACHE` no cambia (las formas guardadas son las mismas). Sin
cambio de esquema en Neon.

**Orden de publicación.** El frontend tolera el backend anterior (F2), así que si Vercel publica
antes que Render, lo peor es que durante unos minutos no haya precarga. Para saber que Render ya
tiene el endpoint no basta con `curl` sin sesión: los dos backends responden 403 sin token y 401
con uno falso, y `GET /` siempre dice `version 2.0.0`. Las comprobaciones válidas:

- En el panel de Render, *Events* del servicio: «Deploy live» con el commit de la fusión.
- Con tu sesión, en la consola del navegador con `dorfin.vercel.app` abierto:
  `fetch('https://dorfin-api.onrender.com/rutinas/precarga', { headers: { Authorization: 'Bearer ' + localStorage.getItem('access_token') } }).then(r => r.status)`
  → **200** con el endpoint; **422**, todavía el backend anterior. No hace falta copiar el token a
  ningún sitio.

### 13.6 Cómo comprobar el PR B en el iPhone

1. Con red, abre DORFIN y **solo** la lista de rutinas. Espera a que cargue (si Render dormía,
   hasta ~1 min) y unos segundos más. No abras ninguna rutina.
2. Cierra la app desde el selector de apps y activa el modo avión (wifi apagado).
3. **Apertura 1:** entra en una rutina que no abriste con red: deben verse sus ejercicios. Entra en
   un ejercicio: «La última vez» y el peso sugerido (no «Sin conexión · no hay datos guardados de
   este ejercicio»). Completa una serie, espera 1 minuto y cierra la app desde el selector.
4. **Aperturas 2 y 3:** lo mismo con otras rutinas y otros ejercicios. En el ejercicio de la
   apertura 1, «La última vez» debe ser la serie de la cola («En el teléfono · sin sincronizar»).
5. Quita el modo avión con la app abierta: las series se envían una vez, el indicador desaparece y,
   en unos segundos, «La última vez» de esos ejercicios pasa a ser la de hoy (la precarga se vuelve
   a pedir tras sincronizar).
