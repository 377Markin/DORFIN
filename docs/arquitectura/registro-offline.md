# Registro de series sin conexión (aprobado el 12-12-2026)

**Objetivo:** que nunca se pierda una serie registrada, aunque Render esté dormido o no haya
señal en el gimnasio.

**Estado:** aprobado (sección 8). La fase 1 no cambió código de la app; solo añadió
pruebas que reproducen el problema:

- `dorfin-pwa/src/tests/registro-offline.test.tsx` (7 pruebas, servidor simulado con un adaptador de axios)
- `tests/test_registro_offline.py` (3 pruebas, BD SQLite temporal con datos ficticios)

Las pruebas describen el comportamiento **de hoy** (`main`, 8bb448a): pasan porque el
problema existe. En la fase 2 se invertirán para que fallen con el código actual y pasen con
el nuevo.

---

## 1. Diagnóstico

### 1.1 Qué pasa hoy al tocar «Completar serie»

`EjercicioPage.handleCompleteSet` (`dorfin-pwa/src/pages/EjercicioPage.tsx:225`):

1. `completeSet(currentSerie)` marca la serie como hecha **en memoria** (barra de progreso).
2. `await createLog.mutateAsync(...)` hace `POST /training-logs/`.
3. Solo si el POST responde bien arranca el descanso y pasa a la serie siguiente.

La mutación `useCreateLog` (`src/lib/hooks/index.ts:89`) no tiene reintentos.
`createQueryClient` (`src/lib/queryClient.ts`) solo configura `queries`; las mutaciones usan el
valor por defecto de TanStack Query v5 (5.101.0): `retry: 0` y `networkMode: 'online'`.
Nada de la serie se escribe en el teléfono.

| Caso | Qué ve el usuario | Qué queda en el servidor | Prueba |
|---|---|---|---|
| **Render dormido (~60 s)** | Spinner 15 s; luego «Error al guardar la serie». La barra marca la serie como hecha, pero no arranca el descanso ni pasa a la siguiente. | Nada. Un solo intento, cortado a los 15 s; no se repite aunque el servidor despierte al poco. | 1a, 1b |
| **Timeout con guardado «fantasma»** (Render despierta justo cuando el cliente corta) | «Error al guardar la serie». Lo natural es volver a tocar el botón. | **Dos filas idénticas**: la primera se guardó aunque el cliente no recibió respuesta. El backend no tiene forma de saber que es la misma serie. | 2, backend 1 |
| **Modo avión, el navegador emite `offline`** | Spinner infinito con el botón desactivado; ningún mensaje. | Nada mientras dure. Si la app sigue abierta y vuelve la red, se envía una vez. **Si iOS cierra la PWA** (cambiar de app, bloquear el móvil un rato), la mutación en pausa solo vivía en memoria y se pierde. | 3a, 3b |
| **Sin salida a internet pero `navigator` cree que hay red** (wifi del gimnasio sin conexión, cobertura nula, o abrir la app ya en modo avión: TanStack v5 parte de «online» y solo cambia con el evento) | «Error al guardar la serie» al instante. | Nada. Ningún reintento. | 4 |

Además:

- **Rechazo sin manejar:** cuando el POST falla, `handleCompleteSet` lanza desde el `onClick`
  (no hay `try/catch`). No rompe la pantalla, pero deja la interfaz a medias (serie
  «hecha» sin descanso). La prueba 1b lo captura explícitamente.
- **Fecha:** si no se envía `fecha`, el backend usa `datetime.now()` del servidor
  (`app/models/traininglog.py`). Una serie enviada más tarde quedaría con el día del envío
  (prueba backend 2). Probablemente Render corre en UTC: entrenando de noche en una zona
  horaria por detrás de UTC, la serie podría caer ya en el día siguiente. No lo he
  comprobado en producción. El campo `fecha` ya existe en `TrainingLogCreate` y se respeta
  (prueba backend 3).
- **Hallazgo de pruebas:** `TrainingLog` guarda la fecha como cadena en una columna `Date`.
  PostgreSQL la convierte, pero SQLite no, así que hasta ahora `/training-logs` no se
  podía probar en la suite. La prueba backend incluye un adaptador, solo para pruebas, que
  imita a PostgreSQL.
- El service worker (`vite.config.ts`) solo cachea `GET` a `api.dorfin.app`; no hace nada con
  los `POST` y no ayuda aquí.

### 1.2 Qué hay en el teléfono

| Clave de `localStorage` | Contenido | ¿Existe también en el servidor? |
|---|---|---|
| `dorfin-auth` | usuario (nombre, email…) y tokens (persist de zustand) | sí |
| `access_token`, `refresh_token` | copia de los tokens para axios | — |
| `dorfin-consent` | aceptación de términos y fecha | no |
| `dorfin-grasa-u{id}` | último formulario de medidas | parcialmente (mesociclo) |
| `dorfin-grasa-u{id}-historial` | historial de % de grasa y composición | **no**. Lo que se guarda desde Cuerpo DORFIN (`CuerpoDorfinPage.handleGuardar`) solo vive en el teléfono. |
| `dorfin-completados-u{id}-r{rutina}-{día}` | ejercicios marcados como hechos ese día | no (se acumula una clave por día y no se limpian) |
| `dorfin-ciclo-completado-u{id}` | hora en que se completó el ciclo | no |

`workoutStore` (ejercicio activo, series, descanso) **no** se persiste: si iOS cierra la app
a mitad de ejercicio, el progreso en pantalla se pierde (prueba 5).

### 1.3 ¿Puede iOS borrar esos datos?

Sí, y depende de cómo se abra la app:

- **Desde Safari (pestaña):** WebKit borra todo el almacenamiento escribible por script
  (`localStorage`, IndexedDB, service worker, Cache API) de un sitio si pasan **7 días de uso
  de Safari sin interactuar con él**. El resultado: sesión cerrada, historial de grasa perdido
  y, con una cola local, también cualquier serie pendiente.
- **Desde la pantalla de inicio (PWA instalada):** está **exenta** de ese límite de 7 días.
  Su almacenamiento está **separado del de Safari**: la sesión y los datos de una no se ven en
  la otra. **Borrar el icono borra sus datos.** Sigue siendo posible la expulsión por falta de
  espacio en el disco. Desde Safari 17, `navigator.storage.persist()` permite pedir
  almacenamiento persistente, que lo exime de esa expulsión.
- Ambos casos afectan igual a `localStorage` e IndexedDB: cambiar de uno a otro **no** protege
  contra el borrado. Lo que protege es que los datos pasen poco tiempo solo en el teléfono.

Fuentes: [WebKit, Tracking Prevention](https://webkit.org/tracking-prevention/) (exención de la
pantalla de inicio y almacenamiento aislado de Safari),
[WebKit, Full Third-Party Cookie Blocking and More](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)
(límite de 7 días), [WebKit Features in Safari 17.0](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/)
(cuota y `persist()`). Hay un informe de usuario ([bug 209563](https://bugs.webkit.org/show_bug.cgi?id=209563))
de que `persist()` no evita el límite de 7 días **en Safari**. Conclusión: usar DORFIN desde la
pantalla de inicio.

---

## 2. Opciones

Las tres comparten dos piezas: un **identificador generado en el teléfono** (sección 3) y la
**fecha del entrenamiento enviada por el teléfono**.

### Opción A — Cola propia en IndexedDB (Dexie) + sincronizador · **recomendada**

1. Al tocar «Completar serie» se escribe la serie en una tabla `series_pendientes` de IndexedDB
   (`id_cliente`, `usuario_id`, cuerpo del POST con `fecha` local, `creada_en`, `intentos`,
   `estado`, `ultimo_error`). **Solo cuando esa escritura termina** se marca la serie como hecha y
   arranca el descanso: la interfaz ya no espera a la red.
2. Un sincronizador (`src/lib/sync/`) envía las pendientes en orden, una a una, con `apiClient`
   (así usa la renovación de tokens que ya existe). Se dispara al encolar, al abrir la app
   (tras `warmUpApi`), con los eventos `online` y `visibilitychange`, y cada 30 s mientras haya
   pendientes. Solo puede haber una sincronización en marcha a la vez.
3. Resultado de cada envío:
   - 2xx → se borra de la cola y se invalidan `ultimo-log`, `historial…`, `streak` y `stats`.
   - Error transitorio (sin respuesta, timeout, 5xx, 408, 429; el mismo `isTransient`) → se
     queda en la cola y se reintenta con espera creciente. **Sin límite de intentos.**
   - 401/403 tras fallar la renovación → se queda en la cola y se avisa de que hay que iniciar sesión.
   - Otro 4xx (p. ej. 422) → `estado = 'rechazada'`, se conserva y se muestra. Solo el usuario
     puede descartarla.
4. Al abrir la app se llama a `navigator.storage.persist()`.

- **Pros:** cubre los cuatro casos y sobrevive a que iOS cierre la app. Es independiente de
  React Query. IndexedDB no compite con los 5 MB de `localStorage` (donde ya está el historial de
  grasa). Dexie da versionado del esquema local y consultas por estado.
- **Contras:** nueva dependencia (Dexie, ~25 KB gzip). IndexedDB en Safari tuvo fallos en el
  pasado (p. ej. conexión perdida al volver de segundo plano). Se mitiga reabriendo la BD si
  falla, y la prueba en iPhone del final lo comprueba.

### Opción B — La misma cola, en `localStorage`

El mismo diseño que A, pero guardando la cola en una clave `dorfin-series-pendientes-u{id}`.

- **Pros:** sin dependencia. La escritura es síncrona: la serie está en disco antes de seguir.
- **Contras:** bloquea el hilo (despreciable con decenas de series). Comparte los 5 MB con el
  resto de datos. Reescribe el JSON entero en cada cambio, con riesgo de corrupción si dos
  pestañas escriben a la vez (improbable en una PWA de un usuario). Ante el borrado de iOS es
  igual de vulnerable que IndexedDB.

Si al probar A en el iPhone apareciera algún fallo de IndexedDB, B es el plan de respaldo: el
sincronizador sería el mismo y solo cambiaría el módulo de almacenamiento.

### Opción C — Persistir las mutaciones de React Query

`retry` para mutaciones + `persistQueryClient` con un persister asíncrono en IndexedDB +
`setMutationDefaults` para poder reanudarlas tras reabrir la app (`resumePausedMutations`).

- **Pros:** poco código propio.
- **Contras:** por defecto solo se persisten las mutaciones **en pausa** (modo avión con evento
  `offline`). Una que está reintentando por timeout (Render dormido) se pierde si iOS cierra la
  app, que es justo el caso principal. Forzarlo requiere `shouldDehydrateMutation` y un manejo
  fino del ciclo de vida interno de TanStack, frágil entre versiones. Además, lo que el usuario
  ve como pendiente queda a merced de la caché de consultas.

**Descartada:** Background Sync del service worker (`workbox-background-sync`). Safari/iOS no
implementa la Background Sync API, y en el service worker habría que duplicar la renovación de
tokens.

---

## 3. Cómo se evitan los duplicados

- Al completar la serie, el teléfono genera `id_cliente = crypto.randomUUID()` (iOS 15.4+; si
  no existe, se usa `crypto.getRandomValues`). Se guarda en la cola **antes** del primer envío
  y se reutiliza en todos los reintentos.
- El backend añade `id_cliente` (opcional) a `TrainingLogCreate`. En `create_log`:
  1. Si viene `id_cliente` y ya existe una fila con ese `(usuario_id, id_cliente)` → devuelve esa
     fila con **200** (no 409), y el teléfono la da por sincronizada.
  2. Si no existe → la inserta (201).
  3. Si dos envíos llegan a la vez, el índice único rechaza el segundo (`IntegrityError`) →
     `rollback` y se devuelve la fila existente.
- Sin `id_cliente` (versiones antiguas de la app en caché) funciona como hoy.
- Alternativa sin esquema descartada: deduplicar comparando ejercicio, peso, reps y RIR en una
  ventana de tiempo. Dos series idénticas seguidas son habituales en fuerza y se borraría una
  serie real.

## 4. Cambio de esquema y cómo aplicarlo en Neon

**Sí hace falta:** una columna nueva y un índice único parcial **por usuario** en
`training_logs`. Como `create_all` no altera tablas existentes, se aplica a mano en Neon
**antes** de fusionar. El backend actual ignora la columna, así que aplicarlo antes es seguro.

### 4.1 Rama de respaldo en Neon (antes de tocar nada)

1. Consola de Neon → el proyecto de DORFIN → **Branches** → **New branch** (o *Create branch*).
2. *Parent branch*: la rama de producción (normalmente `main`/`production`). *Include data up to*:
   **Current point in time**. Nombre: `respaldo-antes-id-cliente-2026-12-12`.
3. Crear. Es una copia instantánea (copy-on-write): no ocupa espacio extra hasta que las ramas
   divergen y no afecta a producción. No hace falta conectarle ningún *compute* ni cambiar la
   `DATABASE_URL`.

### 4.2 SQL (DBeaver, conectado a la rama de producción)

En DBeaver, comprueba que la conexión está en **Auto-Commit** (icono de la barra de
herramientas o *Database → Transaction Mode → Auto-Commit*): `CREATE INDEX CONCURRENTLY` falla
dentro de una transacción. Ejecuta las sentencias **una a una** (Ctrl+Enter), no como script.

```sql
-- 0. Antes: anota el número de filas.
SELECT count(*) AS filas_antes FROM training_logs;

-- 1. Columna nueva, nullable y sin DEFAULT: solo cambia metadatos; no reescribe la tabla
--    ni toca las filas existentes (quedan con NULL).
ALTER TABLE training_logs ADD COLUMN IF NOT EXISTS id_cliente VARCHAR(36);

-- 2. Índice único parcial POR USUARIO. Las filas antiguas (NULL) no chocan entre sí, y el
--    mismo id_cliente en dos usuarios distintos no choca. CONCURRENTLY no bloquea escrituras.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS ux_training_logs_usuario_id_cliente
  ON training_logs (usuario_id, id_cliente)
  WHERE id_cliente IS NOT NULL;
```

### 4.3 Comprobación

```sql
-- La columna existe y admite NULL (esperado: id_cliente | character varying | 36 | YES)
SELECT column_name, data_type, character_maximum_length, is_nullable
  FROM information_schema.columns
 WHERE table_name = 'training_logs' AND column_name = 'id_cliente';

-- El índice existe, es único, parcial y VÁLIDO (esperado: una fila con indisunique = true,
-- indisvalid = true y la definición con "WHERE (id_cliente IS NOT NULL)")
SELECT i.relname AS indice, x.indisunique, x.indisvalid, pg_get_indexdef(x.indexrelid) AS definicion
  FROM pg_index x
  JOIN pg_class i ON i.oid = x.indexrelid
 WHERE i.relname = 'ux_training_logs_usuario_id_cliente';

-- Mismo número de filas que en el paso 0, y ninguna con id_cliente todavía
SELECT count(*) AS filas_despues, count(id_cliente) AS con_id_cliente FROM training_logs;
```

Si `indisvalid` sale `false` (un `CONCURRENTLY` interrumpido deja el índice a medias), bórralo
con `DROP INDEX CONCURRENTLY IF EXISTS ux_training_logs_usuario_id_cliente;` y repite el paso 2.

### 4.4 Cómo deshacerlo

- **Antes de fusionar el PR:** se puede deshacer en cualquier momento; el backend en producción no
  usa la columna.
- **Después de fusionar:** primero revierte el backend (o fusiona un revert); el código nuevo
  sí lee la columna.

```sql
DROP INDEX CONCURRENTLY IF EXISTS ux_training_logs_usuario_id_cliente;
ALTER TABLE training_logs DROP COLUMN IF EXISTS id_cliente;
```

Esto solo borra los identificadores, no las series. Si algo saliera mal con los datos, la rama
de respaldo de 4.1 conserva la tabla tal como estaba: desde la consola de Neon se puede
restaurar la rama de producción a ese estado (*Branches → producción → Restore*) o consultar la
rama de respaldo desde DBeaver. Cuando todo esté comprobado, la rama de respaldo se puede
borrar desde la consola.

### 4.5 En el código

- El modelo SQLAlchemy declara la columna y el mismo índice parcial (`postgresql_where` y
  `sqlite_where`), para que las pruebas (SQLite nueva) y una BD creada desde cero lo tengan.
  `create_all` no lo crea en la tabla ya existente de Neon: por eso el SQL de arriba.
- **El SQL no lo ejecuta Claude:** lo ejecuta el dueño del proyecto, y el PR no se fusiona hasta
  que lo confirme.

## 5. Qué ve el usuario

- **Al completar una serie:** el descanso arranca al instante, con o sin red. Si se envió en
  menos de ~2 s: «¡Serie registrada! 💪», como hoy. Si no: «Serie guardada en el teléfono · se
  sincronizará sola». Nunca más «Error al guardar la serie» para un fallo de red.
- **Indicador persistente** (píldora fija arriba a la derecha, en todas las pantallas), solo si
  hay series en la cola: «3 series pendientes». Al tocarlo se abre una lista con ejercicio,
  peso × reps, RIR, fecha, hora y estado («esperando conexión» o «enviando…»), y un botón
  «Reintentar ahora».
- **Si ni el teléfono ni el servidor pueden guardarla** (IndexedDB falla y no hay red): «No se
  pudo guardar la serie. Inténtalo de nuevo.» La serie no se marca como hecha. Si IndexedDB
  falla pero hay red, se envía directamente.
- **Al sincronizar:** «✓ 3 series sincronizadas» (solo para las que tardaron más de 2 s) y el
  indicador desaparece. Racha, estadísticas e
  historial se refrescan.
- **Rechazada (4xx):** indicador en rojo, «1 serie no se pudo guardar», con el motivo. Opciones:
  «Reintentar» o «Descartar», con confirmación. Nunca se descarta sola.
- **Sesión caducada con pendientes:** la lista muestra «Inicia sesión para sincronizarlas». La cola se
  conserva (cerrar sesión ya solo borra credenciales) y solo se envía cuando entra el mismo
  `usuario_id`.
- **Cerrar sesión con pendientes:** confirmación: «Tienes 2 series sin sincronizar. Se enviarán
  cuando vuelvas a entrar.»
- En la pantalla del ejercicio, bajo el título, cada serie completada muestra su estado:
  «S1 ✓ sincronizada», «S2 ⏳ pendiente» o «S3 ⚠ error». El botón ya no se queda con el spinner:
  guardar en el teléfono tarda milisegundos.
- El peso y las repeticiones sugeridos al abrir un ejercicio tienen en cuenta su última serie aún
  en cola, para que no retrocedan. (La tarjeta «La última vez» sigue mostrando la del servidor.)

## 6. Riesgos

| Riesgo | Mitigación |
|---|---|
| iOS borra el almacenamiento con series pendientes (Safari tras 7 días; disco lleno; borrar el icono) | Sincronizar en cuanto haya red, para que la cola dure minutos. `navigator.storage.persist()`. Recomendar usarla desde la pantalla de inicio. Aviso visible mientras haya pendientes. |
| Duplicados por reintentos | `id_cliente` + índice único + respuesta idempotente (secciones 3 y 4). |
| Serie guardada con fecha equivocada | Enviar la `fecha` local del teléfono, capturada al completar. |
| Versión vieja de la PWA en caché sin `id_cliente` | El backend acepta envíos sin él. `registerType: 'autoUpdate'` actualiza en la siguiente apertura. |
| Fallos de IndexedDB en Safari | Reabrir la BD si falla. Si la escritura en la cola falla, se intenta el POST directo y, si también falla, un aviso claro: no se marca como hecha en silencio. Plan B: opción B. |
| Orden de despliegue (backend nuevo sin columna en Neon) | Aplicar el SQL primero; está en la checklist del PR. |
| Falsa sensación de «guardado» | El mensaje dice «en el teléfono» y el indicador no desaparece hasta que el servidor confirma. |
| Una serie rechazada para siempre bloquea la cola | Las rechazadas se apartan (`estado = 'rechazada'`) y no bloquean las siguientes. |

**Fuera de alcance** (anotado, no se corrige sin que lo pidas):

- `dorfin-grasa-u{id}-historial` solo existe en el teléfono y está expuesto al mismo borrado.
- El progreso del ejercicio en curso (`workoutStore`) no se persiste. Con la cola, las series no
  se pierden, pero la pantalla vuelve a «Serie 1» si iOS cierra la app.
- Las claves `dorfin-completados-…-{día}` se acumulan sin limpiarse.
- Otras mutaciones (rutinas, medidas) tienen el mismo patrón sin reintentos.

## 7. Recomendación

**Opción A** (cola en IndexedDB con Dexie, `id_cliente` e índice único en Neon), en una rama
`feat/registro-offline` con commits separados:

1. Backend: `id_cliente` opcional e idempotencia en `POST /training-logs/` + pruebas (las de
   `tests/test_registro_offline.py` pasan a exigir una sola fila al reenviar).
2. Frontend: módulo de cola + sincronizador + pruebas con servidor simulado (dormido 60 s,
   timeout fantasma, modo avión con cierre de la app, wifi sin salida).
3. Frontend: `EjercicioPage` encola en vez de esperar a la red, más el indicador y la lista de
   pendientes.
4. PR con la checklist del SQL de Neon y 3 pasos para probarlo en el iPhone.

## 8. Decisiones (12-12-2026)

1. **Opción A:** cola en IndexedDB con Dexie e `id_cliente` (UUID) generado en el teléfono.
2. **Cambio de esquema aprobado**, con el índice único parcial **por usuario**:
   `(usuario_id, id_cliente) WHERE id_cliente IS NOT NULL` (la columna del usuario en
   `training_logs` se llama `usuario_id`). Así un `id_cliente` repetido de otro usuario nunca
   devuelve una serie ajena. Ante un reintento duplicado, el backend responde **200 con la serie
   existente** y el teléfono la saca de la cola. El SQL lo ejecuta el dueño del proyecto en Neon
   (DBeaver) antes de fusionar.
3. **Conservar el ejercicio en curso** si iOS cierra la app: sí, pero en un PR aparte, después
   de este.

Además, en este PR:

- El teléfono envía **siempre** la `fecha` local del entrenamiento (Colombia, UTC−5) y nunca la
  deja al servidor. Una prueba registra una serie a las 21:00 hora de Colombia y comprueba que
  queda con la fecha de ese día.
- Se captura el error del botón al fallar el guardado, y cada serie muestra su estado
  (pendiente, sincronizada o con error) en vez del spinner infinito.
- El descanso arranca y la app pasa a la serie siguiente aunque el guardado quede pendiente.
