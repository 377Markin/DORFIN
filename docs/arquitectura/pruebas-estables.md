# Pruebas estables en `lectura-offline.test.tsx` (incidencia #10)

**Objetivo:** que `dorfin-pwa/src/tests/lectura-offline.test.tsx` dé el mismo resultado siempre:
sola, por bloques, con el archivo entero, en cualquier orden y con la máquina cargada.

**Estado:** diagnóstico terminado el 13-12-2026 sobre `main` (cfc48cb). **Aprobado el
13-12-2026** con las decisiones de la sección 9. Se implementa en dos PR: PR 1
(`fix/sincronizacion-doble-aviso`, cierra la incidencia del doble aviso) y PR 2
(`test/pruebas-estables`, cierra la #10).

**Resumen:**

| Fallo | Causa | ¿Fallo de la app? |
|---|---|---|
| **F5** (`expected 3 to be 2`, :896) | Dos disparadores del sincronizador se solapan y **cada uno avisa a los oyentes de la misma serie**: se invalida todo dos veces y se pide la precarga dos veces. En la prueba lo provoca el intervalo de 40 ms; F5 falla siempre que la sincronización tarda más de 40 ms. | **Sí.** En el teléfono: dos avisos «✓ 1 serie sincronizada», el doble de peticiones a Render y el id repetido en `sincronizadas`. No duplica datos en el servidor. |
| **E1** (`expected [ { id: 1, … } ] to deeply equal [ 'nueva' ]`) | La prueba anterior (D3) deja **un guardado de la copia programado** que se ejecuta ya dentro de E1. Si cae entre el `guardar()` de E1 y su guardado combinado, gana la rutina de D3 porque es más reciente. | No (solo aislamiento entre pruebas). |
| F5 en el PR #9 («Pierna pesada» aparece sin red) | El mismo mecanismo que E1, con F4 como prueba anterior. | No. |

Además hay una tercera fuga que hoy no rompe nada pero puede hacerlo: **los reintentos de
consultas de pruebas anteriores siguen vivos** y llaman al servidor simulado de la prueba en
curso (sección 3).

---

## 1. Cómo lo comprobé

- Sin tocar el repositorio: una copia instrumentada del archivo (registro de peticiones, de cada
  escritura en IndexedDB y de cada transacción de Dexie, y de las consultas de `QueryClient` de
  otras pruebas), que ya he retirado. Queda en el scratchpad de esta sesión solo como referencia.
- Línea base con el archivo original:

| Ejecución | Resultado |
|---|---|
| F5 sola (`-t "F5"`), `main` | falla **siempre** (`expected 3 to be 2`, :896) |
| Archivo completo, 10 veces | 1 de 10 con algún fallo (E1) |
| Archivo completo, 10 veces con la CPU cargada (8 bucles ocupados, uno por núcleo) | **9 de 10** con algún fallo: E1 7 veces, F5 9 veces |
| 6 veces más con carga, mirando el mensaje | E1 6/6 con el mensaje exacto de CI; F5 6/6 con `3 to be 2` |
| Las demás suites con esperas fijas (ciclo, registro-offline, grasa-servidor, racha-inicio, confirmar-borrado, dialogo-confirmacion-movimiento, movimiento-reducido), 8 veces con carga | 80/80 en verde las 8 veces |

- Vitest aísla cada archivo (configuración por defecto: `vitest.config.ts` no cambia `isolate`),
  así que las fugas solo cruzan pruebas **del mismo archivo**.

## 2. F5: la sincronización avisa dos veces (fallo de la app)

### 2.1 Mecanismo

1. `sincronizarSeries` (`src/lib/sync/cola.ts:129-142`) solo deja una sincronización a la vez:
   si llega otra llamada mientras tanto, marca `repetir` y **devuelve la misma promesa**. Bien
   para no enviar dos veces.
2. Pero cada llamada a `sincronizarAhora` (`src/lib/sync/index.ts:69-91`) espera ese mismo
   resultado y luego **cada una** ejecuta `oyentes.forEach((f) => f(r))` (`index.ts:84`) con las
   mismas series enviadas.
3. El oyente de `SincronizadorSeries` (`src/components/shared/SeriesPendientes.tsx:29-46`)
   invalida 9 claves + la precarga y muestra el aviso «✓ 1 serie sincronizada» si la serie se
   envió tarde. Dos avisos = todo dos veces.
4. Disparadores que pueden solaparse (`index.ts:171-181` y `:104`, `:132`): al montar, evento
   `online`, `visibilitychange`, el intervalo, y cada `registrarSerie`/`registrarCompletado`.
5. En F5 (`lectura-offline.test.tsx:884-897`): el evento `online` lanza la sincronización y el
   intervalo, que en las pruebas es de **40 ms** (`:181`), lanza otra si la primera aún no ha
   terminado (aún hay pendientes). Resultado: precarga al reconectar + **dos** tras sincronizar = 3.

### 2.2 Pruebas de que es esto

- Midiendo la duración de la sincronización en F5 dentro del archivo completo: **35 ms → 2
  precargas (pasa); 43 y 45 ms → 3 (falla)**. F5 sola: 81 y 169 ms → 3 siempre. El umbral es el
  intervalo de 40 ms. Sola tarda más porque es la primera prueba que monta la app (módulos y JIT
  en frío); con la máquina cargada pasa lo mismo en el archivo entero.
- Contando los avisos con un oyente propio: con el intervalo de 40 ms llegan **dos avisos con la
  misma serie** separados 8 ms; con el intervalo a 100 000 ms, uno solo y F5 sola pasa (3 de 3).
- Prueba directa, sin intervalos: dos `sincronizarAhora()` a la vez con una serie en la cola →
  **1 POST, 2 avisos, `sincronizadas` = `['id', 'id']`**; con `SincronizadorSeries` montado:
  **dos `toast.success('✓ 1 serie sincronizada')`, 2 `GET /rutinas/precarga` y 2 `GET /rutinas/`**.

Por eso la causa anotada en #10 (un guardado de F4) no explicaba este síntoma: no depende de
ninguna prueba anterior.

### 2.3 Qué supone en el teléfono

- **Cuándo:** cuando un segundo disparador llega mientras una sincronización está en curso. El
  caso más probable en el gimnasio: completas una serie con Render despertando (el POST puede
  tardar hasta 15 s, `REQUEST_TIMEOUT_MS`), cambias a la música y vuelves → `visibilitychange`
  durante el envío. También al abrir la app con series en cola y red (montaje + `online` o
  `visibilitychange`), o el intervalo de 30 s durante un envío lento.
- **Qué ves:** el aviso «✓ 1 serie sincronizada» dos veces.
- **Qué cuesta:** todas las consultas de la pantalla y la precarga se piden dos veces. La primera
  la cancela TanStack, pero `routinesApi.precarga()` (`src/lib/api/index.ts:111-113`) y el resto
  no pasan `signal`, así que la petición llega igual a Render (plan gratuito).
- **Qué no pasa:** no se envía la serie dos veces (lo impide `sincronizarSeries` y, en el
  servidor, `id_cliente`). No se pierden datos.
- **No lo he visto en el iPhone:** está demostrado en las pruebas, no observado en el teléfono.

**Prioridad propuesta:** media-baja (molesto y gasta peticiones; no pierde ni duplica datos).
Pero conviene arreglarlo **antes** de estabilizar F5: si solo se arreglara la prueba (p. ej.
subiendo el intervalo), F5 taparía un fallo real.

## 3. E1 (y el F5 del PR #9): guardados que cruzan de una prueba a otra

### 3.1 Mecanismo

1. `crearPersister` (`src/lib/cacheConsultas.ts:141-170`) agrupa los guardados: cada cambio de la
   caché programa un `setTimeout(escribir, persistencia.esperaMs)` (`:160`; 5 ms en las pruebas,
   `lectura-offline.test.tsx:180`), que luego encadena `guardarCombinando` (`:154`).
2. Al desmontar, `ProveedorConsultas` solo se da de baja de la caché (`ProveedorConsultas.tsx:46-49`):
   **el temporizador ya programado y la escritura en fila siguen vivos.**
3. La única protección es «si la sesión ya no es de este usuario, no escribas» (`cacheConsultas.ts:132`
   y `:153`). En las pruebas todas usan el usuario 7 (`lectura-offline.test.tsx:182`), así que no
   frena nada.
4. D3 (`:684-698`) termina con la app montada y sin `cerrarApp`; el `afterEach` (`:186-192`)
   desmonta pero no espera a nada. El `beforeEach` de E1 borra `cache_consultas` (`:172`) y **en
   paralelo** llega la escritura de D3.
5. Dexie pone las transacciones en fila. Según cuándo empiece la de D3:
   - antes del `clear()` → se borra, inocua;
   - después del `clear()` pero antes de `guardar()` de E1 → `guardar()` la sobrescribe, inocua;
   - **entre `guardar()` y el guardado combinado de E1** → `combinarCopias` (`cacheConsultas.ts:111-120`)
     se queda con la rutina de D3 porque su `dataUpdatedAt` es de hace milisegundos y la de E1 es
     de hace 1 minuto → `expected [ { id: 1, usuario_id: 7, … } ] to deeply equal [ 'nueva' ]`,
     el mensaje de CI.

### 3.2 Pruebas de que es esto

- En una ejecución normal del archivo cuento **17 escrituras de la copia que se confirman dentro
  del `beforeEach` de la prueba siguiente** (por suerte, casi siempre antes del `clear()`).
- D3 deja **siempre** (6 de 6) una escritura que empieza después de terminar D3.
- Con el retraso adecuado, vi la escritura de D3 crear la fila **dentro de E1, después del
  `clear()`** (con las claves de D3: `routines`, `ciclo`, `routine`, …). E1 pasó solo porque su
  `guardar()` llegó después y la sobrescribió.
- **Reproducción determinista:** retuve esa transacción de D3 (la del código real) y la solté
  justo después del `guardar()` de E1: **5 de 5 fallos con el mensaje exacto de CI**. Sin
  retenerla, 3 de 3 en verde.
- F4 → F5: F4 también deja siempre (5 de 5) una escritura que se confirma en el `beforeEach` de
  F5; en mis ejecuciones, antes del `clear()`. En el CI del PR #9 cayó después, F5 restauró
  «Pierna pesada» y falló :892. **No lo he reproducido de forma determinista**; el mecanismo es
  el mismo que en E1.

### 3.3 Segundo factor en E: esperas fijas positivas

`escrituras()` (`:721`) espera 50 ms y **da por hecho** que el guardado ya terminó. Con la máquina
muy cargada el guardado de la propia prueba podría no haber terminado (el mensaje sería
`['guardada']`). No lo he visto, pero E1–E4 tienen ese riesgo.

### 3.4 ¿Fallo de la app?

No. En la app, `ProveedorConsultas` solo se desmonta al cambiar de usuario o cerrar sesión (la
protección del punto 3 descarta la escritura) o al cerrar la página (el temporizador muere con ella).

## 4. La tercera fuga: reintentos de pruebas anteriores

Las pruebas que abren la app con `servidorSinRed()` y `navigator` «en línea» (A1–A4, C1, «sin
respuesta no se intenta renovar…») dejan consultas reintentando: hasta 7 reintentos con esperas de
2 a 8 s (`src/lib/queryClient.ts:22-31`). Nadie llama a `qc.clear()` salvo `cerrarApp`, y el archivo
entero dura unos 6 s, así que esos reintentos **se ejecutan durante pruebas posteriores y llaman a
su servidor simulado** (el adaptador de `apiClient` es global). Visto: reintentos de `precarga`,
`ultimo-log` y `ultimo-log-nombre` de A1, A3, A4 y C1 durante B2, B5 y «La última vez muestra una
serie…».

Hoy no rompe nada porque esas pruebas están en modo avión (el interceptor corta la petición) o no
cuentan peticiones. Pero cualquier prueba que cuente peticiones con red (F1 `:800`, F2 `:830`/`:837`,
F5 `:896`, B1 `:256`, B4 `:303`, D1 `:638`) queda expuesta si cambia el ritmo (CI lento, o una
prueba nueva más larga).

## 5. Revisión del resto (mismo patrón)

### 5.1 `lectura-offline.test.tsx`

Estado global que el `beforeEach`/`afterEach` **no** reinicia: los `QueryClient` de cada prueba (y
sus reintentos), los guardados programados del persister, la sincronización en curso (`enCurso`
y `repetir`, módulo `sync/cola.ts` y `sync/completados.ts`), y el usuario (siempre 7). Entre el
`afterEach` y el siguiente `beforeEach`, `navigator.onLine` vuelve a ser el real (`true`).

Pruebas que terminan con la app montada y su `QueryClient` vivo (sin `cerrarApp`): A1, A2, A4,
B1, B2, B4, B6, C1–C5, la de la renovación, las tres de caché por usuario con app, «Coherencia…»
(las dos), D2, D3, E6, F2-b, F4 y F5.

Esperas fijas:

| Línea | Prueba | Tipo | Riesgo |
|---|---|---|---|
| 721 | E1–E4 (`escrituras()`, 50 ms) | **positiva**: da por hecho que el guardado terminó | **alto** (E1 ya falla) |
| 636, 660, 765 | D1, D1-A, E5 (`esperaMs * 20`) | da tiempo a guardar y luego comprueba que nada empeoró | medio: si el guardado no ha llegado, la prueba **pasa sin probar nada** |
| 672, 689, 793 | D2, D3, `soloListaConRed` (F1, F2-b, F4) (50 ms «a la precarga») | **positiva**: la precarga debe haber llegado y haberse guardado | **alto** con carga |
| 696 | D3 (`findByText(…, { timeout: 500 })`) | positiva con tiempo **menor** que el de por defecto (1 s) | medio |
| 892 | F5 (`findByText(…, { timeout: 500 })` que debe fallar) | negativa | bajo (tarda 500 ms siempre) |
| 239, 255, 277, 302, 330, 356, 393, 418, 437, 461, 477, 832, 835 | A4, B1, B2, B4, B5, C1, C5, renovación, caché por usuario, F2 | negativa («no salió nada en X ms») | no falla de más; puede **pasar sin probar** si lo que debía no ocurrir ocurre más tarde |

### 5.2 Otros archivos

| Archivo | Qué tiene | Riesgo |
|---|---|---|
| `ciclo.test.tsx` | `SincronizadorSeries` con intervalo de 40 ms; esperas negativas de 50–100 ms (196, 263, 313, 349) | bajo: la prueba de :200 comprueba con `toContain`, tolera el doble aviso. 8/8 con carga |
| `registro-offline.test.tsx` | intervalo de 40 ms; `posts` `toHaveLength(2)` (:171); espera negativa (:255) | bajo: `sincronizarSeries` no envía dos veces. 8/8 con carga |
| `grasa-servidor.test.tsx` | esperas negativas (:258, :369); cambia `navigator.onLine` y lo restaura en `afterEach` | bajo (`retry: false`, sin persister). 8/8 con carga |
| `racha-inicio.test.tsx` | espera negativa de 30 ms (:78) | bajo |
| `confirmar-borrado`, `dialogo-confirmacion-movimiento`, `movimiento-reducido` | `esperar(ms)` | bajo; 8/8 con carga |

Ninguno monta `ProveedorConsultas` ni la precarga, que son el origen de los fallos.

## 6. Propuesta

Dos PR, cada uno con su rama y CI en verde.

### PR 1 — `fix/sincronizacion-doble-aviso` (app)

- **Prueba primero (falla hoy):** dos `sincronizarAhora()` a la vez con una serie en cola →
  exactamente **un** aviso a los oyentes, un `toast.success` y `sincronizadas` sin repetidos.
  Hoy da 2 avisos, 2 toasts y `['id', 'id']`.
- **También (decidido en la aprobación):** `useColaStore.sincronizadas` no acumula ids repetidos,
  con su propia prueba.
- **Cambio:** que `sincronizarAhora` se encargue de no repetir: si ya hay una en curso, la llamada
  nueva se une a ella (y pide otra pasada al terminar, como ya hace `sincronizarSeries`) y **solo
  quien la lanzó avisa a los oyentes**, una vez por cada lote enviado. Sin cambiar disparadores
  ni intervalos.
- F5 debe pasar entonces sola y con el intervalo de 40 ms, **sin tocar F5**.

### PR 2 — `test/pruebas-estables` (solo pruebas, más una función pequeña)

1. **Saber cuándo no queda nada pendiente.** Exportar desde `cacheConsultas.ts` una función
   `vaciarGuardados()` que ejecuta ya los guardados programados de todos los persisters y espera
   a que terminen sus escrituras. Es código de la app que solo usan las pruebas (decisión 2); su
   comentario dice que existe para esperar los guardados pendientes y que la usan las pruebas.
2. **`afterEach` que deja todo en reposo, en este orden:** desmontar; `qc.clear()` de **cada**
   `QueryClient` creado en la prueba (`abrirApp` los apunta en una lista; `clear()` destruye las
   consultas y eso cancela sus reintentos: `query-core/build/modern/query.js:86-88`); esperar a
   que no haya sincronización en curso (`useColaStore.sincronizando === false`);
   `await vaciarGuardados()`; y por último restaurar los mocks.
3. **Comprobar el reposo** al final del `afterEach`: ningún `QueryClient` de la prueba con
   consultas en curso, ningún guardado pendiente, ninguna sincronización. Si queda algo, falla
   diciendo qué y en qué prueba. Esta es la **prueba que falla hoy** para el aislamiento (D3, F4 y
   las de A la harían fallar) y que evita que vuelva a pasar.
4. **Esperas positivas → esperas por condición:**
   - E1–E4: `escrituras()` → `await vaciarGuardados()`.
   - D1, D1-A, E5: `esperaMs * 20` → `await vaciarGuardados()` y luego `cacheIntacta()`. Más
     fuerte que hoy: garantiza que el guardado ocurrió antes de comprobar que no empeoró nada.
   - D2, D3, `soloListaConRed`: «50 ms a la precarga» → esperar a `qc.isFetching() === 0` y
     `await vaciarGuardados()` (helper `enReposo(qc)`).
   - D3 `timeout: 500` y F5 :892: tras `enReposo`, comprobar con `getByText`/`queryByText`. Lo
     que se quería probar («se ve al instante desde la copia», «sin copia no aparece») se mantiene
     y deja de depender de la velocidad.
5. **Esperas negativas** («no salió nada»): se mantienen como ventana de observación, pero
   **después** de `enReposo`, para que lo que deba no ocurrir tenga ocasión de ocurrir dentro de la
   ventana. No se suben los tiempos.
6. **Ninguna prueba se salta, ninguna comprobación se quita, ningún tiempo se sube.** F5 sigue
   exigiendo exactamente 2 precargas.

**Lo que no propongo:**

- **Temporizadores falsos en todo el archivo:** fake-indexeddb, Dexie y el `waitFor` de Testing
  Library dependen de los temporizadores reales; falsearlos obligaría a avanzar el reloj a mano en
  cada paso y sería más frágil. Se mantiene el uso actual (`toFake: ['Date']` en D1 y D1-A).
- **Una IndexedDB nueva por prueba** (`new IDBFactory()`): `db` es un singleton que se enlaza a
  IndexedDB al importarse; habría que recrearlo entre pruebas. Con el reposo garantizado, el
  `clear()` del `beforeEach` ya es determinista.
- **Subir `sincronizador.intervaloMs` en F5:** escondería el fallo de la sección 2.

**Defensa adicional (opcional):** en el `afterEach`, `clearAuth()`, para que cualquier escritura
que aún se escape la descarte la protección de la app (`cacheConsultas.ts:132`).

## 7. Cómo demostrar que quedó arreglado

Antes del código, la línea base de la sección 1 (F5 sola falla siempre; archivo con carga: 9 de
10 ejecuciones con fallo).

Después, todo con **0 fallos**:

| Comprobación | Orden (desde `dorfin-pwa/`) |
|---|---|
| Prueba nueva del PR 1 | falla con `main`, pasa con la rama |
| Comprobación de reposo del PR 2 | falla con las pruebas de hoy, pasa con las nuevas |
| F5 sola, 20 veces | `for i in $(seq 20); do npx vitest run src/tests/lectura-offline.test.tsx -t "F5" \|\| break; done` |
| Bloque F, 20 veces | ídem con `-t "^F\. "` |
| D3 + E1 y F4 + F5, 20 veces | ídem con `-t "D3\|E1"` y `-t "F4\|F5"` |
| Archivo completo, 50 veces | ídem sin `-t` |
| Archivo completo, 20 veces con la CPU cargada | `bash -c 'p=(); for c in $(seq $(nproc)); do (while :; do :; done) & p+=($!); done; for i in $(seq 20); do npx vitest run src/tests/lectura-offline.test.tsx \|\| break; done; kill "${p[@]}"'` |
| Orden aleatorio, 20 semillas (solo en local, no en CI) | `npx vitest run src/tests/lectura-offline.test.tsx --sequence.shuffle --sequence.seed=$i` con `i` de 1 a 20 |
| Suite completa, 10 veces, y `npm run build` | `npx vitest run`; `npm run build` |
| CI | verde, y verde otra vez al relanzar |

Los resultados (número de ejecuciones y fallos de cada fila) van en la descripción del PR.

## 8. Decisiones que necesito

1. **¿Arreglo el fallo de la app (PR 1) y en ese orden, antes que las pruebas (PR 2)?**
   Recomiendo que sí: si no, F5 seguirá fallando sola o habría que esconder el fallo.
2. **¿Puedo añadir `vaciarGuardados()` a `src/lib/cacheConsultas.ts`?** Es código de la app que
   solo usan las pruebas. La alternativa sin tocar la app es esperar «lo bastante» (lo que hoy
   falla) o falsear todos los temporizadores (sección 6, descartado). Recomiendo añadirla.
3. **Esperas negativas:** ¿te vale mantenerlas como ventana de observación tras `enReposo` (no
   fallan de más; pueden pasar sin probar si algo ocurre muy tarde)? Recomiendo que sí.
4. **¿Orden aleatorio en CI** (`--sequence.shuffle` para este archivo)? Detecta dependencias de
   orden nuevas, pero un fallo puede no repetirse en local sin la semilla (Vitest la imprime).
   Recomiendo hacerlo solo en la comprobación local de la sección 7, no en CI.
5. **Incidencia #10:** ¿la cierro con el PR 2 y abro una aparte para el doble aviso (PR 1), o
   va todo en la #10?

## 9. Decisiones (aprobadas el 13-12-2026)

1. Primero el fallo de la app (PR 1) y después las pruebas (PR 2).
2. Sí a `vaciarGuardados()` en `cacheConsultas.ts`, documentando que existe para esperar los
   guardados pendientes y que la usan las pruebas.
3. Las esperas de «no salió nada» se mantienen, pero después de dejar todo en reposo.
4. Orden aleatorio solo en la comprobación local, no en CI.
5. Incidencia aparte para el doble aviso («Sincronización: dos disparadores avisan dos veces de la
   misma serie»); la cierra el PR 1. La #10 se cierra con el PR 2.
6. Añadido al PR 1: `useColaStore.sincronizadas` no acumula ids repetidos, con su prueba.
