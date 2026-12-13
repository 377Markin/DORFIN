# Conservar el ejercicio en curso (incidencia #20) — aprobado el 13-12-2026

**Objetivo:** que cambiar de app, bloquear el iPhone, que iOS cierre DORFIN o recargar a mitad de
un ejercicio no haga perder lo que llevabas: series marcadas, peso/reps/RIR que estabas poniendo,
fase (aproximación o efectivas) y descanso. Al volver, el descanso muestra el tiempo **real** que
queda.

**Estado:** diagnóstico sobre `main` (cd82ad3). Propuesta **aprobada el 13-12-2026** con un cambio
(D4: sin la condición de «el mismo día») y dos condiciones (sección 9): la copia se escribe antes de
encolar la serie, en el mismo paso (6.1), y «la última vez» y el peso sugerido al reanudar salen de
la sesión anterior (5.3). Se implementa en la rama `feat/ejercicio-en-curso`.

Relación con otros documentos:

- `registro-offline.md` (sección 6, «Fuera de alcance», y decisión 8.3): ya anotaba que
  `workoutStore` no se persiste y que esto iría en un PR aparte. Es este.
- `lectura-offline.md`: «la última vez» y la copia guardada de las consultas. Aquí no se cambia,
  pero se congela «la última vez» del ejercicio en curso (sección 5.3).
- `ciclo-entrenamiento.md` (7.2): marcas por ejercicio, por vuelta.
- Prepara la #36 (aviso de fin de descanso con la app cerrada), sin notificaciones todavía.

---

## 1. Diagnóstico

### 1.1 Dónde vive hoy el ejercicio en curso

Repartido entre un store de zustand **solo en memoria** y estado local de la pantalla:

| Dato | Dónde | Archivo:línea |
|---|---|---|
| Ejercicio activo, series (peso, reps, RIR, `completada`, `idCliente`) | `useWorkoutStore.activeExercise` — `create()` **sin `persist`** (a diferencia de `authStore.ts:17` y `consentStore.ts:21`) | `src/lib/stores/workoutStore.ts:30` |
| Descanso (`restTimerActive`, `restSecondsLeft`) | mismo store; se descuenta de 1 en 1 con `setInterval` en una variable del módulo | `workoutStore.ts:19`, `:81-96` |
| `tickRestTimer` | no lo llama nadie (código muerto: el descuento real es el `setInterval` de `setRestTimer`) | `workoutStore.ts:98-105` |
| Fase (`warmup`/`workout`), aproximación en curso, si está descansando la aproximación, serie actual | `useState` de `EjercicioPage` | `src/pages/EjercicioPage.tsx:129-132` |
| «Peso sin dato» (se entrenó sin red y sin copia: hay que indicar el peso) | `useState` | `EjercicioPage.tsx:167` |
| Lo que estás escribiendo en el número (tocar el peso y teclear) | `useState` de `NumericStepper`; se aplica al salir del campo o con Enter | `EjercicioPage.tsx:51-61` |
| Datos de la rutina para este ejercicio: series, descanso, `rir_objetivo`, `rutinaId` | `location.state`, puesto por `RutinaDetailPage.handleEjercicioClick` | `EjercicioPage.tsx:116-127`, `RutinaDetailPage.tsx:186-196` |
| Si ya se inicializó | `useRef(false)`, se pierde al desmontar la pantalla | `EjercicioPage.tsx:165` |

Al montar `EjercicioPage`, en cuanto se conoce «la última vez», el efecto de inicialización
**siempre** llama a `stopRestTimer()` y `startExercise(...)`, que reconstruye las series desde cero
(`EjercicioPage.tsx:180-188`, `workoutStore.ts:36-48`). No mira si el store ya tenía ese mismo
ejercicio a medias.

### 1.2 Qué está ya a salvo

| Qué | Dónde | Sobrevive a que iOS cierre la app |
|---|---|---|
| Cada serie **completada** | cola en IndexedDB (`series_pendientes`, `src/lib/sync/cola.ts:57-66`) **antes** de marcarla como hecha (`EjercicioPage.tsx:255-270`); luego en el servidor | sí |
| Ejercicio terminado (marca de la rutina) | `localStorage` `dorfin-completados-u{u}-r{r}-v{vuelta}` (`src/lib/ciclo.ts:219`), escrita por `RutinaDetailPage.tsx:51-58` **solo al volver** con `ejercicioCompletado` | sí, una vez escrita |
| Día completado | cola `completados_pendientes` | sí |
| Datos para entrenar sin red (rutina, «la última vez») | `cache_consultas` / precarga | sí |

Las series de aproximación no se guardan nunca (a propósito: no cuentan en el historial).

### 1.3 Qué se pierde en cada caso

Notas sobre iOS (comportamiento esperado, **sin verificar aún en tu iPhone**; está en el plan de
prueba de la sección 8): con la app en segundo plano, iOS suspende el JavaScript al poco tiempo, así
que los `setInterval` se detienen; si la memoria hace falta, iOS mata el proceso sin avisar (no se
ejecuta ningún `useEffect` de limpieza). Una PWA instalada en la pantalla de inicio, al volver a
abrirse tras ser cerrada, arranca en `start_url` = `/` (`vite.config.ts:21`), no en la pantalla
donde estabas.

| Caso | Datos del ejercicio | Descanso | Pantalla al volver |
|---|---|---|---|
| **Cambiar de app, poco rato** (proceso suspendido, no cerrado) | Se conservan (siguen en memoria). | **Se congela:** el `setInterval` no corre en segundo plano y al volver sigue descontando desde donde se quedó. Si pasaste 60 s fuera en un descanso de 90 s, al volver marca ~1:29 en vez de 0:30. | La misma. |
| **Bloquear la pantalla un rato** | Igual que arriba mientras iOS no mate el proceso; cuanto más tiempo, más probable que lo mate (y entonces, fila siguiente). | Congelado (igual). Al acabar no avanza a la siguiente aproximación ni, tras la última serie, vuelve a la rutina hasta que el contador llega a 0 **con la app delante**. | La misma. |
| **iOS cierra DORFIN** | **Se pierde todo lo de 1.1:** series marcadas en pantalla, peso/reps/RIR editados de las series que faltan, serie actual, fase y aproximación, «peso sin dato». Las completadas siguen en la cola/servidor. | Se pierde. | Inicio (`/`). Para seguir hay que ir a la rutina y entrar en el ejercicio: **vuelve a empezar en aproximación, serie 1 de N**. |
| **Recargar** (pestaña de Safari; en la PWA no hay botón de recargar) | Igual que el anterior: la URL `/ejercicio/:id` y `location.state` sí sobreviven (el navegador conserva `history.state`), pero el store está vacío y la pantalla llama a `startExercise` → **serie 1 de N, aproximación**. | Se pierde. | La del ejercicio, reiniciada. |
| **Salir dentro de la app** («Volver», o la barra inferior: `BottomNav`, `App.tsx:74`) **y volver a entrar** | **También se pierde**, aunque el store sigue en memoria: al remontar, `initialized` vuelve a `false` y `startExercise` lo pisa (`EjercicioPage.tsx:165`, `:182-187`). Este caso no estaba en la incidencia y ocurre sin que iOS haga nada. | `stopRestTimer()` lo corta (`:184`). | Serie 1, aproximación. |

**Consecuencia peor que perder la pantalla: series duplicadas de verdad.** Tras cualquiera de los
tres últimos casos, la app te propone otra vez «Serie 1 de 4». Si llevabas 2 hechas y sigues la
pantalla, haces y registras 4 más: 6 series en el historial (con `id_cliente` distintos, así que el
índice único no las frena: son series nuevas). Además, «la última vez» pasa a mostrar la serie que
acabas de hacer hoy:

- desde la cola: `enColaPrevia` filtra por `creada_en < apertura`, y `apertura` es la hora del
  **nuevo** montaje (`EjercicioPage.tsx:149-155`);
- desde el servidor, en cuanto se sincroniza: `ultimo-log-nombre` devuelve la última serie, que es
  la de hoy (`EjercicioPage.tsx:134-144`).

Con eso el peso sugerido y las aproximaciones se calculan sobre la serie de hoy, no sobre la sesión
anterior.

---

## 2. Qué se guarda: una «foto» del ejercicio en curso

Un único objeto, versionado, que reemplaza al estado repartido de 1.1. Los `useState` de fase, serie
actual, aproximación y «peso sin dato» pasan al store, para que haya un solo sitio que guardar.

```ts
interface EjercicioEnCurso {
  version: 1
  usuario_id: number
  // Lo que hoy llega por location.state (para poder reabrir sin pasar por la rutina)
  rutina_id: number
  ejercicio: { id: number; nombre: string; musculo: string; descripcion: string } // id de RutinaEjercicio
  total_series: number
  descanso_s: number
  rir_objetivo: number[]
  // Contexto al empezar
  iniciado_en: number      // ms; sustituye a `apertura` para «la última vez» (5.3)
  ultima_vez: UltimaVez    // congelada al empezar: dato | primera-vez | sin-datos (5.3)
  actualizado_en: number   // ms de la última escritura (caducidad, sección 4)
  en_pantalla: boolean     // true mientras EjercicioPage está montada (sección 4.1)
  tocado: boolean          // hubo alguna acción (sin ella no se guarda ni se ofrece «Continuar»)
  // Progreso
  fase: 'warmup' | 'workout'
  aproximacion: number     // índice 0..3
  peso_sin_dato: boolean
  series: ActiveSet[]      // incluye completada e idCliente
  // Series ya escritas en la copia y aún sin confirmar en la cola (6.1)
  registrando: { serieNum: number; nombre: string; cuerpo: CuerpoSerie }[]
  // Descanso (sección 5)
  descanso: { tipo: 'aproximacion' | 'serie'; inicio_en: number; fin_en: number } | null
}
```

La serie actual no se guarda: es la primera no completada (las series se completan en orden), así
no puede contradecir a `series`. «Descansando la aproximación» tampoco: es `descanso.tipo ===
'aproximacion'`. Sin `fecha`: la caducidad es solo por inactividad (D4) y cada serie lleva su propia
fecha, capturada al completarla (`cuerpoSerie`, `src/lib/sync/cola.ts:53`).

Tamaño: ~1–2 KB. No guarda nada que no esté ya en el teléfono (ni tokens ni datos nuevos del
usuario).

Lo que **no** se guarda: el texto a medio teclear dentro del campo numérico (`inputVal`). Se aplica
al salir del campo o con Enter; guardarlo exigiría escribir en cada tecla y la pérdida, en el peor
caso, es un número a medio escribir. Sí se guarda en cuanto se aplica (también con
`visibilitychange`, que en iOS quita el foco y dispara `onBlur` → `commitEdit`; a comprobar en el
iPhone).

## 3. Dónde guardarlo: `localStorage`, por usuario

**Decidido (D1): `localStorage`, clave `dorfin-ejercicio-en-curso-u{usuario_id}`.**

| | `localStorage` | IndexedDB (Dexie, tabla nueva, versión 4) |
|---|---|---|
| Escritura | **Síncrona**: cuando `setItem` vuelve, está escrito. Si iOS mata la app un instante después, la foto ya está. | Asíncrona: hay una ventana entre pedir la escritura y que se confirme la transacción. |
| Lectura al abrir | Síncrona, **antes del primer render**: la pantalla nace ya en la serie correcta, sin parpadeo ni estado «cargando». | Asíncrona: la pantalla tendría que esperar (otro estado de carga que se cruzaría con el de «la última vez» y con `useIsRestoring`). |
| Tamaño | 1–2 KB; muy lejos del límite de ~5 MB (el historial de grasa ya vive ahí). | Sin problema. |
| Borrado por iOS | Igual de expuesto que IndexedDB (`registro-offline.md`, 1.3). | Igual. |
| Fallos conocidos en Safari | Ninguno relevante; en modo privado puede lanzar al escribir → se captura y se sigue sin guardar. | Conexión perdida al volver de segundo plano (mitigado en la cola, pero añade riesgo justo en el caso que queremos cubrir). |

Por qué no IndexedDB aquí, si la cola de series sí está ahí: la cola guarda **datos que no se pueden
perder** y crece (decenas de filas); la foto es **estado de pantalla**, una sola fila pequeña que se
reescribe entera, y lo importante es que esté escrita de forma síncrona y se lea antes de pintar.
Si la foto se perdiera, las series hechas siguen en la cola: lo peor es volver a ver «serie 1».

Por qué no el middleware `persist` de zustand (como `authStore`): su `name` es fijo, y aquí la clave
lleva el usuario; además hace falta caducidad, validación de versión y control de cuándo se escribe
(sección 7). Un módulo pequeño propio (`src/lib/ejercicioEnCurso.ts`: `leer(uid)`, `guardar(foto)`,
`borrar(uid)`) es más simple y fácil de probar.

**Por usuario:** la clave lleva `u{id}` y la foto repite `usuario_id`; solo se lee la del usuario
con sesión. Otra cuenta en el mismo teléfono no ve ni toca la tuya (mismo criterio que las marcas
por vuelta, `ciclo-entrenamiento.md` 7.2).

**Al cerrar sesión** (`cerrarSesionLocal`, `src/lib/hooks/index.ts:24`): **se borra**,
junto a la caché de consultas. Es estado de pantalla, no un dato: las series ya hechas están en la
cola (que se conserva) y caducaría igualmente (sección 4). Decidido (D2).

## 4. Reanudar

### 4.1 Al abrir la app

`en_pantalla` distingue «iOS me cerró mientras entrenaba» de «salí del ejercicio a propósito»: se
pone a `true` al montar `EjercicioPage` y a `false` en su limpieza al desmontar (navegar dentro de
la app). Cuando iOS mata la app o se recarga, la limpieza **no** se ejecuta, así que queda `true`.

| Situación al abrir | Qué hace |
|---|---|
| Foto válida (4.2) con `en_pantalla = true` | **Te lleva directo** al ejercicio (`navigate('/ejercicio/:id', { replace: true, state })` con los datos de la foto), una sola vez por arranque, con un aviso breve: «Retomando Press banca · serie 3 de 4». «Volver» lleva a la rutina, como siempre. |
| Foto válida con `en_pantalla = false` (saliste tú) | No te mueve. En Inicio y en el detalle de la rutina aparece una tarjeta: «Press banca a medias · 2 de 4 series · **Continuar** · Descartar». |
| Foto caducada o inválida | Se borra sin preguntar. Si tenía series completadas, aviso único: «Press banca quedó a medias (2 de 4 series guardadas)». Las series no se tocan. |

Por qué llevarte directo en vez de preguntar: si iOS te cerró la app entre series, lo único que
quieres al abrir es volver a esa pantalla; un diálogo más es un toque más con las manos ocupadas.
Decidido así (D3).

### 4.2 Cuánto tiempo vale (D4, decidido)

La foto vale mientras hayan pasado **menos de 3 h** desde `actualizado_en`, que se renueva con cada
acción. **No** caduca al cambiar de día: si entrenas a las 23:30 y pasas la medianoche, sigue
valiendo; cada serie ya guarda su fecha local al completarla, así que las de antes de medianoche
quedan con el día anterior y las de después con el nuevo. Pasadas las 3 h se descarta con el aviso
de 4.1.

### 4.3 Entrar en un ejercicio con otra foto guardada

- **El mismo ejercicio** (`ejercicio.id` y `rutina_id` iguales, foto válida): se **restaura**, no se
  llama a `startExercise`. Esto arregla también el caso «Volver y volver a entrar» de 1.3.
- **Otro ejercicio**:
  - si la foto no tiene ninguna serie efectiva completada → se reemplaza sin preguntar;
  - si tiene alguna → `confirmar()` (`dialogos-confirmacion.md`): «Tienes Press banca a medias (2 de
    4). ¿Empezar Sentadilla? Las series hechas se conservan.» Aceptar descarta la foto (no las
    series). Decidido (D5).
- **El ejercicio ya no está en la rutina** (lo quitaste; se sabe cuando `rutina-ejercicios` tiene
  datos): la foto se descarta. Las series siguen en el historial por nombre.

### 4.4 Cuándo se borra la foto

- Al terminar el ejercicio y volver a la rutina con `ejercicioCompletado` (botón «Siguiente
  ejercicio», fin del último descanso o «Saltar»): después de que `RutinaDetailPage` escriba la
  marca.
- Al descartarla (tarjeta, confirmación de 4.3), al caducar y al cerrar sesión (D2).
- **No** al pulsar «Volver» a mitad: hoy eso pierde el progreso; con la propuesta se conserva con
  `en_pantalla = false`.

## 5. Temporizador de descanso por hora de fin

### 5.1 Diseño

- `setRestTimer(segundos)` guarda `descanso = { tipo, inicio_en: Date.now(), fin_en: Date.now() +
  segundos·1000 }` y escribe la foto **una vez**. Ya no hay `restSecondsLeft` que se descuente en el
  store ni escrituras cada segundo.
- Lo que queda se **calcula**: `restantes = max(0, ceil((fin_en − Date.now()) / 1000))`, acotado a
  la duración original (si el reloj del teléfono retrocede, nunca muestra más de lo que duraba).
- `TemporizadorDescanso` solo necesita repintarse: un intervalo de ~250 ms **en el componente**,
  que recalcula desde `Date.now()` (si se suspende, al reanudar el primer tic ya da la cifra real).
  Además, se recalcula al instante con `visibilitychange` → `visible` y con `pageshow`.
- Cuando `restantes` llega a 0 (porque corre o porque al volver ya había pasado) se hace la misma
  transición que hoy: siguiente aproximación, pasar a efectivas o, si estaban todas, volver a la
  rutina con `ejercicioCompletado` (`EjercicioPage.tsx:213-232`). Así, si iOS te cerró la app en el
  último descanso y vuelves cuando ya terminó, la marca del ejercicio se escribe igual.
- «Saltar» borra `descanso` (igual que hoy `stopRestTimer`).
- Se elimina `tickRestTimer` (sin uso) y la variable de módulo `restInterval`.

### 5.2 Para la #36 (sin notificaciones todavía)

`descanso.fin_en` queda como dato público del store (`descansoTerminaEn()`): es justo lo que hará
falta para programar un aviso con la app cerrada. Este PR no pide permisos ni muestra notificaciones.

### 5.3 «La última vez» y el peso sugerido al reanudar (condición 2)

Ambos salen de la **sesión anterior**, nunca de las series de este ejercicio en curso:

- **«La última vez»** se congela al empezar en `ultima_vez`. Mientras hay ejercicio en curso la
  pantalla muestra esa, no la que calcularía ahora; da igual que la serie de hoy esté en la cola o
  ya en el servidor (`ultimo-log-nombre` devuelve la última fila, que sería la de hoy). Para
  calcularla al empezar, el filtro de la cola usa `iniciado_en` en vez de `apertura`.
- **Las aproximaciones** se calculan con el peso de esa `ultima_vez` congelada.
- **El peso, las reps y el RIR** de las series que faltan son los de la foto: los que se pusieron al
  empezar (desde `ultima_vez`) más lo que hayas cambiado. Al reanudar **no** se vuelve a llamar a
  `startExercise`, así que no se recalculan.
- **Única excepción, segura:** si empezaste sin red y sin copia («peso sin dato», 1.1) y luego llega
  el dato, se aplica a las series que faltan, como hoy (`EjercicioPage.tsx:189-195`). En ese estado
  no se puede completar ninguna serie efectiva sin indicar antes el peso (`:248-251`), que lo
  desactiva; así que el dato que llega no puede venir de este ejercicio en curso.

Fuera de alcance (anotado): empezar el mismo ejercicio **de cero** otra vez el mismo día (tras
descartar la foto o pasadas 3 h) sigue usando la serie más reciente, que puede ser de hoy, como en
`main`.

## 6. Coherencia con la cola, el servidor y el ciclo

### 6.1 Nunca duplicar

- **La foto no envía nada.** La verdad de las series es la cola/servidor; la foto solo recuerda
  qué serie de la pantalla corresponde a qué `id_cliente`. Restaurar no encola, no hace POST y no
  cambia la cola. Una serie restaurada como completada muestra su estado real con `estadoDeSerie`
  (`src/lib/sync/index.ts:200-204`): pendiente, sincronizada o con error, como hoy `EstadoSeries`.
- **Orden al completar una serie (condición 1):** en un solo paso síncrono, antes de tocar
  IndexedDB:
  1. se construye el cuerpo del POST con su `id_cliente` y su fecha local (`cuerpoSerie`);
  2. la serie se marca como completada con ese `id_cliente`, se añade a `registrando` (con el
     cuerpo entero), arranca el descanso y **se escribe la foto** (`localStorage`, síncrono);
  3. después, `registrarSerie` encola **ese mismo cuerpo** (mismo `id_cliente`);
  4. al confirmarse la cola, sale de `registrando` (otra escritura). Si fallan la cola y el envío
     directo, se deshace: la serie vuelve a no completada, se para el descanso y aviso, como hoy.

  Si iOS mata la app entre 2 y 3, la foto tiene la serie en `registrando`. Al restaurar, si la cola
  no la tiene, **se vuelve a encolar con el mismo cuerpo**: si en realidad ya había llegado al
  servidor y salido de la cola, el servidor responde 200 con la fila existente (índice único por
  `(usuario_id, id_cliente)`, `registro-offline.md` sección 3); nunca hay dos filas.
- **Red de seguridad: cruce con la cola al restaurar.** Se leen las series de la cola de ese
  `ejercicio_id` con `creada_en ≥ iniciado_en`. Una que no está en la foto se **adopta**: se marca
  como completada la primera serie pendiente de la foto con sus datos (peso, reps, RIR) y su
  `id_cliente`. No se envía nada nuevo. Con el orden de arriba no debería ocurrir; cubre una foto que
  no se pudo escribir (p. ej. `localStorage` lleno o bloqueado).
- **Una serie rechazada (422)** sigue en la foto como completada con error, igual que hoy en
  pantalla; descartarla desde la lista de pendientes no la «desmarca» en la foto (no cambia el
  comportamiento actual).

### 6.2 Vuelta del ciclo y marcas por vuelta

- La foto **no** guarda la vuelta ni escribe marcas. La marca la sigue escribiendo
  `RutinaDetailPage` al volver con `ejercicioCompletado`, en la clave de la vuelta **que se ve en
  ese momento** (`RutinaDetailPage.tsx:45`, `:51-58`). Así se respeta «manda el servidor»: si la
  vuelta cambió mientras entrenabas (se sincronizó la cola y el servidor la cerró), la marca va a la
  vuelta buena.
- Si la rutina ya sale hecha en la vuelta (`rutinaHecha`), la marca no cambia nada, como hoy.
- Una foto caducada con series completadas **no** marca el ejercicio como hecho (solo cuenta un
  ejercicio terminado). Decidido (D6).
- Completar el día (`registrarCompletado`) no cambia: depende de las marcas, no de la foto.
- `migrarMarcasLocales` (`ciclo.ts:237`) solo toca claves `dorfin-completados-*`; la clave nueva
  `dorfin-ejercicio-en-curso-*` no coincide con su patrón.

## 7. Que no se note en la velocidad

Escrituras a `localStorage`, cada una de 1–2 KB (`JSON.stringify` + `setItem`, por debajo de 1 ms en
un iPhone):

| Momento | Cuándo se escribe |
|---|---|
| Empezar el ejercicio / restaurar | 1 escritura |
| Completar serie efectiva | 2, inmediatas: antes de encolar y al confirmarse la cola (6.1) |
| Empezar o saltar un descanso; cambiar de aproximación o de fase | 1, inmediata |
| Cambiar peso/reps/RIR con los botones | **agrupadas**: se escribe 400 ms después del último toque. Mantener pulsado un botón cambia el valor cada 120 ms (`EjercicioPage.tsx:54`): 3 s pulsado = 1 escritura, no 25 |
| Teclear en el campo numérico | 0 por tecla; 1 al aplicar (salir del campo o Enter) |
| Segundos del descanso | **0** (se calcula de `fin_en`) |
| App a segundo plano (`visibilitychange` → `hidden`, y `pagehide`) | se vacía lo agrupado pendiente: 0 o 1 |
| Salir de la pantalla (desmontar) | 1 (`en_pantalla = false`) |

Mientras no haya ninguna acción (`tocado = false`, solo has abierto el ejercicio) no se escribe nada.
Un ejercicio de 4 series con aproximación: unas **15–25 escrituras en total**. Sin escrituras por
segundo ni por tecla. El repintado del temporizador (cada 250 ms) solo cambia estado local del
componente, como hoy cada segundo.

## 8. Pruebas

Vitest con datos ficticios (`fake-indexeddb` como en las pruebas de la cola, `localStorage` de
jsdom), en el archivo nuevo `src/tests/ejercicio-en-curso.test.tsx`.

- «Matar la app» = desmontar el árbol de React y vaciar la memoria (store), conservando
  `localStorage` e IndexedDB. Como iOS no ejecuta las limpiezas al matar la app, la prueba
  devuelve la foto a como estaba antes de desmontar.
- «Suspender» = adelantar el reloj (`Date.now`) sin que corra el temporizador, como iOS con el
  `setInterval` parado, y luego `visibilitychange`.

Todas fallan en `main` y pasan con la rama:

| # | Prueba | Por qué falla en `main` |
|---|---|---|
| 1 | Completar la serie 1, cambiar el peso de la 2, «matar la app» y volver a abrir el ejercicio → «Serie 2 de 4», fase efectivas, peso cambiado, serie 1 completada con el **mismo** `id_cliente`. | Vuelve a «aproximación, serie 1». |
| 2 | Lo mismo saliendo con «Volver» y entrando otra vez (sin matar la app). | `startExercise` pisa el store al remontar. |
| 3 | Descanso de 90 s; suspender 60 s; volver → el temporizador muestra `0:30`. | Muestra ~`1:29` (congelado). |
| 4 | Descanso de la última serie; «matar la app»; volver cuando ya terminó → vuelve a la rutina y la marca del ejercicio queda escrita en la vuelta actual; la foto se borra. | No hay foto: ni descanso ni marca. |
| 5 | Descanso de aproximación; «matar la app»; volver pasados 60 s → aproximación siguiente. | Vuelve a la primera. |
| 6 | Abrir en `/` con foto y `en_pantalla = true` → acaba en el ejercicio, «Retomando…». Con `en_pantalla = false` → se queda en Inicio con la tarjeta «Continuar», que lleva al ejercicio. | Se queda en Inicio sin nada. |
| 7 | Caducidad (D4): foto de las 23:30 reabierta a las 00:10 → **se reanuda**; foto con más de 3 h sin actividad → se borra con el aviso «quedó a medias». | No hay foto. |
| 8 | Por usuario: la foto del usuario 7 no aparece con la sesión del usuario 8; cerrar sesión borra la del usuario y **no** toca la cola de series. | No hay foto. |
| 9 | Restaurar no hace ningún POST ni cambia la cola. | Tras «matar», propone «Serie 1» otra vez. |
| 10 | **Condición 1, orden:** al pulsar «Completar serie», la foto con esa serie (y su `id_cliente`) ya está escrita cuando IndexedDB recibe la serie (se comprueba dentro del propio `add` de la cola). | No hay foto. |
| 11 | **Condición 1, cierre a mitad:** foto con una serie en `registrando` que la cola no tiene → al restaurar se encola con el **mismo** `id_cliente` y llega una sola fila al servidor, aunque el servidor ya la tuviera. | No hay foto. |
| 12 | **Red de seguridad:** serie en la cola de ese ejercicio, posterior a `iniciado_en`, que no está en la foto → se adopta como completada. | Ídem. |
| 13 | **Condición 2:** tras completar series hoy (una ya en el servidor, otra en la cola), reanudar muestra «la última vez» de la sesión anterior (102.5 kg), las aproximaciones con ese peso y las series que faltan con el peso de la foto, no el de hoy. | Muestra la serie de hoy y la usa para el peso. |
| 14 | Escrituras: mantener pulsado «+» ~1 s → como mucho 2 escrituras de la clave; `visibilitychange` → `hidden` escribe lo pendiente; abrir el ejercicio sin tocar nada no escribe. | No hay escrituras. |
| 15 | Foto corrupta, de otra `version` o de otro usuario en la clave → se ignora y se borra; la pantalla arranca normal. | — |
| 16 | D5: con una foto con series efectivas hechas, entrar en otro ejercicio pregunta; «Cancelar» no navega; aceptar descarta la foto (no las series). Sin series hechas, no pregunta. | No pregunta. |
| 17 | El ejercicio de la foto ya no está en la rutina → al cargar la rutina, la foto se descarta. | No hay foto. |

Las de `registro-offline.test.tsx` y `lectura-offline.test.tsx` que leen `restTimerActive` y
`activeExercise` del store se adaptan a la API nueva sin cambiar lo que comprueban. Además, al
implementar:

- `registro-offline`, «localStorage solo guarda credenciales»: ahora también está la clave de la
  foto (D1). La serie sigue viviendo en IndexedDB.
- `lectura-offline` D1: desde la 2.ª apertura sin red se **retoma** el mismo ejercicio (ya en series
  efectivas), así que no hay aproximación que saltar; sigue comprobando que la caché sobrevive y que
  cada apertura encola una serie.
- **Fallo encontrado por las pruebas 2, 7 y 8 de `registro-offline`:** con la foto escrita antes de
  encolar, durante unos milisegundos la serie no está en la cola y `EstadoSeries` la mostraba como
  «✓ sincronizada» (`estadoDeSerie` da «sincronizada» a lo que no está en la cola). Corregido: lo que
  sigue en `registrando` cuenta como pendiente.

Encontrado y **no corregido** (no se pidió): al mantener pulsado «+» o «−», `NumericStepper` repite
siempre el mismo valor (`value` queda fijo en el `setInterval`, `EjercicioPage.tsx`, `startHold`):
sube o baja un solo paso, no sigue contando.

**En el iPhone** (después del PR, con la PWA instalada): (1) serie 2 hecha, cambiar el peso, ir a
otra app 2 min y volver → mismo punto y descanso real; (2) bloquear 5 min en mitad de un descanso →
al desbloquear, terminado y en la serie siguiente; (3) forzar cierre desde el selector de apps en
mitad del ejercicio y abrir → te lleva al ejercicio, «Retomando…»; (4) comprobar a qué ruta abre iOS
tras el cierre (confirma la suposición de 1.3).

## 9. Decisiones (13-12-2026)

| | Decisión |
|---|---|
| **D1** | `localStorage`, clave `dorfin-ejercicio-en-curso-u{id}`, módulo propio. |
| **D2** | Cerrar sesión borra la foto; la cola de series se conserva. |
| **D3** | Directo al ejercicio si estabas en esa pantalla cuando se cerró; tarjeta «Continuar» si saliste tú. |
| **D4** | *(Cambiada.)* Caduca solo tras 3 h sin actividad; **sin** la condición de «el mismo día». |
| **D5** | Preguntar al empezar otro ejercicio solo si el de a medias tiene alguna serie efectiva hecha. |
| **D6** | Un ejercicio que caduca a medias no se marca como hecho. |
| **D7** | «Volver» a mitad conserva el progreso. |
| **D8** | Un solo PR en `feat/ejercicio-en-curso`. |

Condiciones:

1. Al completar una serie, la foto se escribe **antes** de encolarla y en el mismo paso; el cruce con
   la cola queda como red de seguridad (6.1; pruebas 10, 11 y 12).
2. «La última vez» y el peso sugerido, al reanudar, salen de la sesión anterior y no de las series de
   hoy (5.3; prueba 13).

Sin cambios en el backend ni en la BD. No sube `VERSION_CACHE` (no cambia ninguna respuesta
guardada).
