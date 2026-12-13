# Días completados por vuelta del ciclo (#26, con #18)

**Objetivo:** que un día de la rutina quede «hecho» (verde) en cuanto se termina, también sin red o con
Render dormido, y que siga hecho durante toda la vuelta del ciclo (los N días de la rutina del usuario,
descansos incluidos), no solo hasta medianoche.

**Estado:** aprobado el 13-12-2026 (hora de Colombia), con las decisiones de la sección 10 y la regla 6
tal como está (el descanso cuenta según la tarjeta que se pulse). Diagnóstico sobre `main` en `c75dce5`.
Implementación por pasos (sección 13), empezando por el PR de orden de rutinas.

---

## 1. Qué pasó en el iPhone y por qué

### 1.1 Cómo se marca hoy un día como completado

1. Al terminar las series de un ejercicio, `EjercicioPage.tsx:213-217` vuelve al detalle con
   `navigate('/rutinas/{id}', { state: { ejercicioCompletado }, replace: true })`.
2. `RutinaDetailPage.tsx:42-51` añade ese id a `completados`, que se guarda en `localStorage` con la
   clave de `RutinaDetailPage.tsx:34`: `dorfin-completados-u{usuario}-r{rutina}-${new Date().toDateString()}`.
3. `RutinaDetailPage.tsx:189-191`: `todosCompletos` = todos los ejercicios de la rutina están en
   `completados`.
4. `RutinaDetailPage.tsx:193-197`: un `useEffect` que depende **solo** de `todosCompletos` llama a
   `routinesApi.completar(id)` (`POST /rutinas/{id}/completar`, `src/lib/api/index.ts:141-144`). Si va
   bien, solo invalida `['precarga']`; si falla, `() => undefined`: el error se descarta.
5. `routines.py:198-215` guarda `completado_fecha = hoy` (hoy del usuario, `hoy_usuario`).
6. La tarjeta de Rutinas se pone verde si `completado_hoy` (`RutinasPage.tsx:289`), que el servidor
   calcula como `completado_fecha == hoy` (`app/models/routine.py:34`).

### 1.2 Punto 1: el verde tardó unas 3 horas

Comprobado en el código (tus pistas, verificadas):

| Hecho | Dónde | Efecto |
|---|---|---|
| `completar()` se llama una sola vez, cuando `todosCompletos` cambia (o al montar el detalle con todo ya marcado) | `RutinaDetailPage.tsx:193-197` | Si esa petición falla, mientras sigas en la pantalla no se vuelve a intentar |
| El error se descarta, sin cola ni reintento | `RutinaDetailPage.tsx:195` | No queda rastro de que faltó |
| No es una consulta de TanStack ni una mutación con `retry`: no le aplican los 7 reintentos de `shouldRetryQuery` | `queryClient.ts:13-27` | Un solo intento |
| Ese intento tiene el tiempo máximo de axios: **15 s** | `queryClient.ts:14`, `client.ts:12` | Render dormido tarda ~40–60 s en despertar: con el servidor dormido, el POST se corta a los 15 s |
| Sin red (`navigator.onLine === false`) el interceptor lo corta sin salir | `client.ts:63-69` | Completar en el gimnasio sin cobertura se pierde (#18) |
| Un timeout no es «sin red»: el comentario de `client.ts:147` lo trata como «Render despertando» | `client.ts:147-149` | No se ve ningún aviso de «Sin conexión»; nada indica que no se guardó |
| Si el POST va bien, **no** se invalida `['routines']` | `RutinaDetailPage.tsx:195` (solo `invalidarPrecarga`) | La lista depende de que `RutinasPage` vuelva a pedir al montarse (`RutinasPage.tsx:216-218`). Si esa petición sale antes de que el POST termine (los dos esperando a que Render despierte), la lista llega sin el verde y no se vuelve a pedir hasta otro montaje o hasta que venza (`staleTime` 5 min, `hooks/index.ts:133`) y vuelvas a la app |

Lo que **sí** reintenta: volver a entrar al día. Al montarse el detalle, `completados` se lee de
`localStorage` y los ejercicios salen de la caché, así que `todosCompletos` ya es `true` en el primer
render y el efecto vuelve a enviar el POST. Por eso «en algún momento» se puso verde: la primera vez que
entraste al Día 1 con red **y** con Render ya despierto.

**Encaja con las 3 horas** cualquiera de estas dos cadenas (o las dos seguidas):

- **A. Sin cobertura en el gimnasio:** el POST ni sale (`client.ts:63-69`). Las series sí van a la cola
  y se suben luego; completar no.
- **B. Render dormido:** al salir del gimnasio Render se duerme a los 15 min. Cada vez que abres la app,
  `warmUpApi()` lo despierta, pero si entras al Día 1 en menos de ~40–60 s, el POST se corta a los 15 s.
  La lista de rutinas sí acaba cargando (sus reintentos duran ~2 min), sin el verde. Hasta que entras al
  día con Render ya despierto.

No puedo distinguir desde el código cuál fue. **Cómo comprobarlo (solo lectura):** en Render → Logs,
filtra por `completar` el día del entrenamiento. Si solo aparece un `POST /rutinas/<id>/completar` con
200 horas después del entreno, fue A o B; si aparecen varios con error o ninguno, B. No sé si Render
llega a pasar a la app una petición que el cliente ya abandonó por timeout: no lo he comprobado.

### 1.3 Punto 2: al día siguiente el día sale sin completar, y por dentro también

Es el diseño actual, no un fallo puntual:

- **Tarjeta:** `completado_hoy = completado_fecha == hoy` (`app/models/routine.py:34`). Al día siguiente
  es `false`. `completado_fecha` sigue guardada, pero nadie la lee para otra cosa.
- **Ejercicios:** la clave de `localStorage` lleva `new Date().toDateString()`
  (`RutinaDetailPage.tsx:34`): al día siguiente es otra clave, vacía. Las marcas del día anterior siguen
  en el teléfono (nunca se borran), pero ya no se leen.

### 1.4 El reinicio a las 5 horas no se dispara nunca con tu ciclo

`RutinasPage.tsx:185-214` guarda un instante en `localStorage` cuando **todas** las rutinas tienen
`completado_hoy` y, 5 h después, llama a `POST /rutinas/reset-ciclo` (`routines.py:259-272`, pone
`completado_fecha = NULL` en todas). Con un ciclo de varios días cada rutina se completa un día
distinto: nunca están todas «completadas hoy». Aunque se disparara, no haría falta: al día siguiente
`completado_hoy` vuelve a `false` solo. Es código que no hace nada útil, y el reinicio vive en el
cliente (`localStorage`), no en el servidor.

### 1.5 `dia` no sirve como posición en el ciclo

`routines.dia` es un número libre que eliges al crear el día (`RutinasPage.tsx:232` y `243-244`); el
servidor solo ordena por él (`routines.py:30`). Tu consulta (13-12-2026) lo confirma: hay un **repetido**
(Pierna y Descanso, los dos con `dia = 3`) y la antigua «Día 10 Hombros» era un hueco (ya borrada). La
sección 4 propone cómo dejar el orden explícito y estable.

### 1.6 Visto de paso (anotado, sin corregir)

- Cada ejercicio terminado **añade** una entrada al historial del navegador: Rutinas → Día → Ejercicio
  (se reemplaza por Día) → … Con 6 ejercicios, «‹ Mis rutinas» (`navigate(-1)`,
  `RutinaDetailPage.tsx:202`) tiene que pulsarse 7 veces para llegar a Rutinas. No afecta al verde.
- El descanso (`POST /rutinas/{id}/descanso`) tampoco funciona sin red: el botón exige conexión
  (`RutinasPage.tsx:326`).

---

## 2. Tu ciclo real

Consulta del 13-12-2026 (usuario 1, `ORDER BY dia, id`), con la posición que propone la sección 4:

| Posición | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| Rutina (id) | Empuje (1) | Jale (5) | **Pierna** (7) | Descanso (25) | Pecho y espalda (9) | Brazo (11) | Descanso (19) |
| `dia` guardado | 1 | 2 | **3** | **3** | 4 | 5 | 6 |
| Tipo | entreno | entreno | entreno | descanso | entreno | entreno | descanso |

N = 7 (5 de entreno + 2 de descanso). Un descanso es una rutina cuyo nombre contiene «descanso», como
hoy (`routines.py:230`). Pierna va antes que Descanso porque, con el mismo `dia`, desempata el `id`.

---

## 3. El modelo: vuelta por orden (B, decidido)

**Vocabulario.** *Vuelta*: una pasada por las N rutinas. *Hecho*: completado en esa vuelta. «Hecho» se
guarda en el servidor, con la fecha del teléfono, y dura toda la vuelta.

### 3.1 Reglas

1. **Empieza** con el primer día que completas, sea cual sea.
2. **Cada rutina queda hecha** hasta que termina la vuelta. Un día sin entrenar no salta ninguna
   rutina: la que tocaba sigue pendiente.
3. **Retraso** = días transcurridos − días hechos:

   ```
   días transcurridos = desde el inicio de la vuelta hasta ayer, + hoy si hoy ya completaste algo
   días hechos        = rutinas distintas hechas en la vuelta (entrenos y descansos registrados)
   ```

   Como la racha: hoy no cuenta como retraso hasta que acaba. Negativo = adelanto. Un descanso que
   descansas pero no registras suma 1 de retraso hasta que lo registras. Un descanso **de más**
   (regla 6) no resta retraso: es un día transcurrido sin rutina nueva.
4. **Cierre por completar** (decisión 3): la vuelta se cierra cuando están hechas **todas** sus
   rutinas, entrenos **y** descansos.
5. **Cierre por repetición** (decisión 2): completar un **entreno** ya hecho en la vuelta **en una
   fecha distinta** cierra la vuelta; lo que faltaba queda «no hecho» (entreno) o «no registrado»
   (descanso) y ese entreno abre la vuelta siguiente. Un entreno repetido **en la misma fecha** es un
   duplicado: se ignora. Así, si olvidas registrar un descanso, la vuelta se cierra igual en cuanto
   repites un entreno.
6. **Descanso de más** (corrección del 13-12): «Registrar descanso de hoy» está disponible **todos los
   días** en cada tarjeta de descanso, aunque ese descanso ya esté hecho en la vuelta (como hoy en
   `main`).
   - En una tarjeta **pendiente**, cuenta como ese descanso de la vuelta.
   - En una tarjeta **ya hecha** en la vuelta, es un descanso de más: crea el registro
     `ejercicio_id = 0` de ese día (cuenta para la racha) y se guarda como día completado de la vuelta
     para la tira («descanso de más»), pero **no cierra la vuelta ni resta retraso**. Un descanso nunca
     cierra una vuelta por repetición.
   - Dos veces el mismo descanso el mismo día: duplicado (un solo registro de racha, como hoy).
7. **Vuelta terminada** (decisión 4): se ve completa hasta el final del día del cierre; al día
   siguiente se ve la nueva, vacía, «Empieza cuando quieras».
8. **«Siguiente»** = la primera rutina pendiente después de la última hecha, en el orden del ciclo.

### 3.2 Casos con tu ciclo de 7

| Caso | Qué se ve en Rutinas | Qué se ve en el detalle |
|---|---|---|
| **Falto el día de Pierna** (lun Empuje, mar Jale, mié nada) | Jue: «Vuelta · 2/7 · 1 día de retraso»; Pierna pendiente (morado, no rojo) y marcada «Siguiente»; en la tira de fechas, mié «sin entrenar». Si la haces el jueves, el retraso sigue en 1 y la vuelta se alarga un día. | Pierna: ejercicios sin marcar, se entrena normal. |
| … y me la salto del todo | Pierna sigue pendiente; la vuelta no se cierra (falta un entreno). Al volver a hacer Empuje (otra fecha), la vuelta se cierra con «Pierna: no hecha» y Empuje abre la siguiente. | En la vuelta anterior (resumen en Rutinas): Pierna en rojo «no hecha». |
| **Descanso 2 días más** (Descanso del Día 4 registrado el jue; vie y sáb vuelves a pulsar «Registrar descanso de hoy» en esa tarjeta) | «2 días de retraso»; vie y sáb «descanso de más» en la tira. La racha sigue. Nada en rojo; la vuelta no se cierra. El domingo «Siguiente» es Pecho y espalda. La vuelta dura 9 días. Si vie y sáb no registras nada: mismo retraso, «sin entrenar» en la tira y la racha se corta. | Sin cambios. |
| **Empiezo en el Día 2** (Jale) | Jale abre la vuelta. El orden sigue Jale → … → Descanso (7) → Empuje. Se cierra al hacer Empuje, la última pendiente. | Sin cambios. |
| **Dos rutinas el mismo día** | Las dos hechas: «1 día de adelanto». | Las dos con todos sus ejercicios hechos. |
| **Añado una rutina a mitad** | Sale pendiente en la vuelta abierta (N = 8) y hace falta para cerrarla. Las vueltas cerradas no cambian (sección 5). | Sin cambios. |
| **Borro una rutina a mitad** | Desaparece de la vuelta abierta (N = 6). Si era la única pendiente, la vuelta se cierra en ese momento, con la fecha de su último completado. Lo hecho no cambia. | — |
| **Completo un día sin red** | Verde al instante con un reloj «pendiente de subir» (sale de la cola del teléfono, sección 7). Se sube con la fecha del teléfono al volver la red; el servidor la coloca en su sitio. | «¡Día completado!» y «Se guardará al volver la conexión». |
| **Cambio de teléfono** | Igual: lo hecho está en el servidor. Se pierde lo que estuviera en la cola del viejo sin subir (como las series). | Días hechos: todos los ejercicios marcados (manda el servidor). Un día a medias del teléfono viejo sale sin marcas. |
| **El día en que termino la vuelta** (sáb Brazo, dom Descanso del Día 7) | Sábado: Brazo verde, «6/7 · Siguiente: Descanso». Domingo, al registrar el Descanso: todo verde y «Vuelta completada en 7 días · sin retraso». Así hasta las 24:00. El lunes: vuelta nueva vacía. | Brazo con todo hecho. |
| … y olvido registrar el Descanso (sáb Brazo, lun Empuje) | El domingo: «6/7 · Siguiente: Descanso»; el lunes, al completar Empuje (entreno repetido en otra fecha), la vuelta se cierra con «Descanso: no registrado» y Empuje abre la siguiente. | Empuje con todo hecho, en la vuelta nueva. |
| **Desmarco un día** (decisión 5) | Con confirmación, solo en la vuelta que se ve (la abierta, o la terminada hoy). Si ya está subido, exige conexión. Vuelve a pendiente; si era el que cerró la vuelta, la vuelta se reabre. | Ejercicios: vuelven a las marcas locales que hubiera. |

---

## 4. Orden del ciclo y posición (decisión 8)

### 4.1 Propuesta: `dia` pasa a ser la posición, sin huecos ni repetidos

- **Posición** = orden por `(dia, id)`. Es estable aunque haya repetidos (desempata el `id`, que no
  cambia) y es lo que se muestra: «Día 4 de 7». La calcula el servidor (`posicion` y `n` en cada rutina).
- **El servidor mantiene `dia` = posición** en cada cambio, dentro de la misma transacción:
  - **Crear** con `dia = p`: se inserta en la posición `p` y las de `p` en adelante bajan una. Sin `dia`,
    o mayor que N + 1: al final.
  - **Editar** cambiando `dia`: se mueve a esa posición (la misma operación: se quita y se inserta).
  - **Borrar**: se compactan las siguientes.
  - Tras cada una: `dia` = 1…N en el orden `(dia, id)`.
- **Sin cambio de esquema** (no hace falta una columna `orden`): `dia` ya es esa columna; solo faltaba
  que alguien la mantuviera.
- En el formulario, «Día #» significa posición (por defecto N + 1).
- Las versiones de la PWA en caché siguen mostrando `Día {dia}`, que tras normalizar coincide con la
  posición.

### 4.2 ¿Hace falta SQL para tus datos actuales?

**No** (decisión C). La posición se calcula con `(dia, id)` y ya da el orden correcto con tus datos
(tabla de la sección 2). El primer crear, editar o borrar desde la app deja `dia` en 1…7: Descanso
(25) pasa a 4, Pecho y espalda a 5, Brazo a 6 y Descanso (19) a 7. Se puede comprobar después con la
consulta de la sección 11.

### 4.3 Cómo afecta a las vueltas

Los días completados guardan `rutina_id`, no la posición. Reordenar **nunca** cambia qué está hecho; solo
cambia la posición que se muestra y cuál es «Siguiente». Las vueltas cerradas guardan su propia lista
con las posiciones de cuando se cerraron (sección 5).

---

## 5. ¿Las vueltas pasadas se recalculan? (tu pregunta 1)

**Con el cálculo puro al leer, sí, y no solo las pasadas: también la actual.** El inicio de la vuelta
actual depende de dónde se cerraron las anteriores, y eso depende de la lista de rutinas. Ejemplo con tu
ciclo:

- Del 14 al 20 haces las 7 rutinas: la vuelta 1 se cierra el 20 al registrar el Descanso (7).
  Del 21 en adelante, vuelta 2: Empuje, Jale…
- El 23 añades «Hombros». Recalculando con la lista de hoy, la vuelta 1 **nunca se completó** (le falta
  Hombros): el Empuje del 21 pasa a ser una repetición que la cierra el 21 con «Hombros: no hecha».
  Resultado parecido, pero por casualidad.
- Si en vez de eso **borras Pierna** el 23, una vuelta antigua que se cerró por repetición podría
  resultar «completa» días antes, el resto de cierres se desplaza y la vuelta actual empieza en otra
  fecha: cambian sus días hechos y su retraso.

No basta con decir «solo importa la actual». **Propuesta: congelar cada vuelta al cerrarse**, y guardar
el número de vuelta en cada fila (lo que sugerías):

- `dias_completados.vuelta`: número de vuelta del usuario (1, 2, 3…), asignado al guardar.
- Tabla `vueltas`: una fila por vuelta con `inicio`, `fin`, `cerrada_por` (`completa` / `repeticion`) y
  la lista de rutinas **en el momento del cierre** (id, nombre, posición, tipo), para saber qué quedó
  «no hecho» aunque luego borres o renombres rutinas.
- **Vueltas cerradas:** no se recalculan nunca. Su retraso sale de sus filas y sus fechas, que ya no
  cambian.
- **Vuelta abierta:** se calcula con la lista de rutinas actual (por eso añadir o borrar a mitad
  funciona como en 3.2).

Al guardar un completado `c` con fecha `f`, el servidor decide su vuelta:

1. Si `f` cae dentro de una vuelta cerrada (`inicio ≤ f ≤ fin`; una subida tardía sin red) → va a esa
   vuelta. Si su rutina estaba «no hecha», pasa a hecha; si ya estaba hecha, es un duplicado. No mueve el
   cierre ni reabre nada.
2. Si no → a la vuelta abierta: se recorren sus filas más `c` en orden `(fecha, momento, id)` aplicando
   las reglas 4, 5 y 6 (un descanso ya hecho es «de más»: se guarda, pero no cuenta). Si eso la cierra,
   se congela, y las filas posteriores al cierre (solo pueden ser de la vuelta abierta) pasan a la
   siguiente.

**Desmarcar** (decisión 5) solo afecta a la vuelta que se ve: la abierta, o la cerrada hoy si la nueva
aún no tiene filas. En el segundo caso, si la fila desmarcada era la que la cerró, la vuelta se reabre
(se borran `fin`, `cerrada_por` y la lista congelada de esa fila de `vueltas`). Cualquier otra → 409.

---

## 6. Esquema: E2 con número de vuelta (decisión 6)

Dos tablas **nuevas**; ninguna tabla existente cambia. `routines.completado_fecha` no se toca y se
sigue escribiendo (lo leen las versiones de la PWA en caché). Las tablas nacen **vacías**.

### 6.1 SQL

```sql
CREATE TABLE IF NOT EXISTS vueltas (
    id              SERIAL PRIMARY KEY,
    usuario_id      INTEGER NOT NULL,
    numero          INTEGER NOT NULL,      -- 1, 2, 3… por usuario
    inicio          DATE NOT NULL,         -- fecha del primer completado
    fin             DATE,                  -- NULL mientras está abierta
    cerrada_por     VARCHAR(12),           -- 'completa' | 'repeticion'; NULL si abierta
    rutinas         TEXT,                  -- JSON al cerrar: [{rutina_id, nombre, posicion, tipo}]
    fecha_creacion  VARCHAR
);
CREATE INDEX IF NOT EXISTS ix_vueltas_usuario_id ON vueltas (usuario_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vueltas_usuario_numero ON vueltas (usuario_id, numero);

CREATE TABLE IF NOT EXISTS dias_completados (
    id              SERIAL PRIMARY KEY,
    usuario_id      INTEGER NOT NULL,
    id_cliente      VARCHAR(64) NOT NULL,  -- UUID del teléfono, o «srv-r{rutina}-{fecha}» del endpoint antiguo
    vuelta          INTEGER NOT NULL,      -- vueltas.numero del mismo usuario
    rutina_id       INTEGER NOT NULL,      -- sin clave foránea: la fila sobrevive al borrado de la rutina
    nombre_rutina   VARCHAR NOT NULL,      -- como nombre_ejercicio en training_logs
    tipo            VARCHAR(10) NOT NULL,  -- 'entreno' | 'descanso'
    fecha           DATE NOT NULL,         -- día del teléfono (fechaLocal)
    momento         VARCHAR(40),           -- ISO 8601 con zona, del teléfono: orden dentro del día
    desmarcado_en   VARCHAR(40),           -- NULL = vigente; desmarcar no borra la fila
    fecha_creacion  VARCHAR                -- día en que el servidor guardó la fila
);
CREATE INDEX IF NOT EXISTS ix_dias_completados_usuario_id ON dias_completados (usuario_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_dias_completados_usuario_cliente
    ON dias_completados (usuario_id, id_cliente);
```

- **Desmarcar no borra**: pone `desmarcado_en`. Volver a marcar crea otra fila con otro `id_cliente`.
  Así nada se pierde y el mismo `id_cliente` sigue siendo idempotente.
- Sin índice único `(usuario_id, rutina_id, fecha)`: el duplicado del mismo día lo ignora la regla 5.
- `id_cliente` de 64: el endpoint antiguo `/completar` (sin `id_cliente`) usa `srv-r{rutina}-{fecha}`,
  idempotente por la misma vía.
- `fecha`, `inicio` y `fin` como `DATE` con objetos `date` de Python (no texto): evita el pendiente
  conocido de `TrainingLog` con SQLite.
- Como en #16, una prueba compara el SQL que genera `create_all` (dialecto PostgreSQL) con este bloque.

### 6.2 Cómo se aplica en Neon (como en #16)

Se crea a mano **antes de fusionar** el PR del backend; después `create_all` ya no hace nada.

1. **Rama de respaldo** en Neon (Branches → *Create branch*) desde producción, en el momento actual:
   `respaldo-antes-ciclo-AAAA-MM-DD` (fecha de Colombia). Sin caducidad; no se borra sin que lo
   decidas. Comprueba en el panel que cabe una rama más.
2. **Recuento previo** (anótalo):

   ```sql
   SELECT (SELECT count(*) FROM users)                AS usuarios,
          (SELECT count(*) FROM training_logs)        AS registros,
          (SELECT count(*) FROM mesociclos)           AS mesociclos,
          (SELECT count(*) FROM routines)             AS rutinas,
          (SELECT count(*) FROM rutina_ejercicios)    AS ejercicios_de_rutina,
          (SELECT count(*) FROM exercises)            AS ejercicios_catalogo,
          (SELECT count(*) FROM mediciones_grasa)     AS mediciones_grasa,
          (SELECT count(*) FROM password_reset_codes) AS codigos_reset;
   ```
3. **Crear las tablas en DBeaver** (confirmación manual): **sin `BEGIN`** (DBeaver ya abre la
   transacción; en #16 avisó «there is already a transaction in progress»). Ejecuta el bloque de 6.1
   como script (Alt+X). Si algo da error: *Rollback* y me pasas el mensaje.
4. **Pulsa *Commit*** en DBeaver. Sin este paso las tablas solo existen en tu sesión y se pierden al
   cerrarla.
5. **Comprobación desde el SQL Editor de Neon** (otra sesión: confirma que el *Commit* quedó guardado):

   ```sql
   SELECT table_name, count(*) AS columnas FROM information_schema.columns
   WHERE table_name IN ('vueltas', 'dias_completados') GROUP BY 1;    -- vueltas 8, dias_completados 11
   SELECT tablename, indexname FROM pg_indexes
   WHERE tablename IN ('vueltas', 'dias_completados') ORDER BY 1, 2;  -- pkey + 2 en cada una
   SELECT (SELECT count(*) FROM vueltas) AS vueltas,
          (SELECT count(*) FROM dias_completados) AS dias;            -- 0 y 0
   ```
   Y repite el recuento del paso 2 en el mismo editor: tiene que dar **lo mismo**.
6. Fusionar; Render publica.

**Cómo deshacerlo**, de menos a más:

- **Solo el código:** `git revert -m 1 <fusión>` en un PR. `completado_fecha` se siguió escribiendo,
  así que la app vuelve a funcionar como hoy. Las tablas quedan sin uso.
- **También las tablas:** exportar antes `SELECT * FROM dias_completados` y `SELECT * FROM vueltas` a
  CSV y luego `DROP TABLE dias_completados; DROP TABLE vueltas;` (con *Commit*). Solo se pierde lo
  guardado en ellas.
- **Si algo saliera mal en otras tablas** (no debería: solo hay `CREATE`): Neon → Branches → *Restore*
  desde la rama de respaldo.

#### Ejecutado en producción (13-12-2026, hora de Colombia)

- **Rama de respaldo:** `respaldo-antes-ciclo-2026-12-13` (padre: producción, *Auto-delete: Never*).
- **Recuento** (SQL Editor de Neon):

  | | usuarios | registros | mesociclos | rutinas | ejercicios_de_rutina | ejercicios_catalogo | mediciones_grasa | codigos_reset |
  |---|---|---|---|---|---|---|---|---|
  | antes | 3 | 199 | 5 | 19 | 78 | 0 | 1 | 0 |
  | después | 3 | 199 | 5 | 19 | 78 | 0 | 1 | 0 |

- **Incidencia:** la primera vez se pulsó *Rollback* en vez de *Commit* en DBeaver y se deshicieron las 6
  sentencias (comprobado en Neon: las tablas no existían). Se cambió DBeaver a modo **Auto** y se repitió el
  script: 6 sentencias sin error, confirmadas automáticamente.
- **Comprobación** (SQL Editor de Neon): `dias_completados` 11 columnas y `vueltas` 8; 6 índices (3 por
  tabla); 0 filas en las dos.
- **DBeaver queda en modo Auto:** en los próximos scripts cada sentencia se confirma sola y **no hace falta
  pulsar *Commit*** (tampoco hay *Rollback* posible: para un script con varias sentencias que deban ir
  juntas, volver al modo manual o envolverlo en `BEGIN; … COMMIT;`).

### 6.3 API

- `POST /ciclo/completados` — `{ id_cliente, rutina_id, fecha, momento, tipo }`. Idempotente: el mismo
  `id_cliente` devuelve la fila existente. Valida que la rutina sea del usuario; `fecha` como mucho 1 día
  después de «hoy» del usuario. Con `tipo = 'descanso'` también crea el registro de descanso
  (`ejercicio_id = 0`) **con la fecha del teléfono**, sin duplicarlo (como `routines.py:233-252`),
  también si es un descanso de más (regla 6).
- `DELETE /ciclo/completados/{id_cliente}` — desmarcar (sección 5). Idempotente.
- `GET /ciclo` — la vuelta que se ve: `numero`, `inicio`, `fin`, `cerrada_por`, `n`, `hechos`,
  `retraso`, `siguiente`; rutinas en orden con `posicion`, `tipo`, `estado` (`hecha` / `pendiente` /
  `no_hecha` / `no_registrado`), `fecha_hecha`, `id_cliente`; `dias` (cada fecha desde el inicio:
  `entreno` / `descanso` / `descanso_de_mas` / `a_medias` / `sin_entrenar`, sección 8); y la vuelta
  anterior resumida.
- `GET /rutinas/` y `/rutinas/{id}`: añaden `posicion` y `n`.
- `POST /rutinas/{id}/completar` y `/descanso` (versiones en caché): siguen igual y además insertan en
  `dias_completados` con `id_cliente = srv-r{id}-{hoy}`.
- `POST /rutinas/reset-ciclo`: se deja, sin efecto sobre las vueltas.
- `GET /rutinas/precarga` incluye `ciclo` para tenerlo sin red.

---

## 7. Completar sin red (#18) y marcas por ejercicio

### 7.1 Cola

Igual que las series (`src/lib/sync/cola.ts`, `docs/arquitectura/registro-offline.md`):

- **Tabla nueva en IndexedDB** `completados_pendientes` (Dexie `version(3)`; las otras no cambian).
  Cada completado se guarda en el teléfono **antes** de enviarlo, con `id_cliente` (UUID),
  `fecha = fechaLocal()` y `momento` ISO con zona. Sale de la cola solo con un 2xx.
- **Una sola entrada por rutina y vuelta:** si desmarcas y vuelves a marcar el último ejercicio, se
  reutiliza la pendiente.
- **Desmarcar** (con confirmación): si aún está en la cola, se quita de la cola (también sin red); si
  ya está en el servidor, `DELETE`, que **exige conexión** (decisión B), como borrar una rutina.
- **Se envía** con el sincronizador de las series (cada 30 s, al volver la red y al volver a la app) y
  sus reintentos: un timeout con Render dormido **ya no pierde nada**.
- **Descansos también** por la cola (hoy exigen red, `RutinasPage.tsx:326`), incluidos los de más:
  el botón «Registrar descanso de hoy» sigue en cada tarjeta de descanso todos los días (regla 6). En
  una tarjeta ya hecha, el registro de hoy se ve aparte («✓ Descanso registrado hoy») sin quitar el
  verde de la vuelta.
- **Cerrar sesión no borra la cola** (como las series).
- Tras un envío correcto se invalidan `['ciclo']`, `['routines']` y `['precarga']` (hoy solo
  `['precarga']`, sección 1.2).

**Qué se ve sin red:** la vuelta = la del servidor (copia guardada) + lo pendiente de la cola, con las
mismas reglas; tarjeta verde con un reloj «pendiente de subir»; `BarraAvisos` cuenta los completados
pendientes junto a las series. El servidor manda en cuanto responde.

### 7.2 Marcas por ejercicio (decisiones 7 y 9)

- **Manda el servidor:** si la rutina está hecha en la vuelta que se ve (servidor o cola), todos sus
  ejercicios salen hechos, haya o no marcas locales.
- **Rutina a medias:** marcas en `localStorage` con la vuelta en la clave:
  `dorfin-completados-u{usuario}-r{rutina}-v{numero}`. Antes de la primera vuelta (sin número aún),
  `v0`. Un día a medias sigue a medias al día siguiente; la vuelta nueva empieza limpia.
- **Al abrir la app** (con sesión y la vuelta conocida, del servidor o de la copia guardada), una vez:
  - `dorfin-completados-u{usuario}-r*-<fecha de hoy>` → se pasa a la clave de la vuelta actual (unión
    con lo que ya hubiera) y se borra la antigua.
  - `dorfin-completados-u{usuario}-r*-<cualquier otra fecha>` → se borra.
  - Solo las del usuario con sesión; las de otras cuentas en el mismo teléfono no se tocan.
  - Las claves `-v{numero}` de vueltas anteriores también se borran al cambiar de vuelta.
- `dorfin-ciclo-completado-u{usuario}` (del reinicio de 5 h): se borra al abrir, la del usuario con
  sesión (decisión D).

---

## 8. Para qué se usa `training_logs` (tu pregunta 2)

**Solo para la etiqueta de un día de la tira de fechas en el que no completaste ninguna rutina:**
distinguir «a medias» (entrenaste algo) de «sin entrenar» (nada). No decide qué está hecho, no cambia el
retraso ni cierra vueltas.

La consulta usa solo fechas, nunca `ejercicio_id` → rutina, así que #21 no la afecta:

```sql
SELECT DISTINCT fecha FROM training_logs
WHERE usuario_id = :u AND ejercicio_id <> 0 AND fecha BETWEEN :inicio AND :hoy;
```

Ejemplo con tu ciclo, vuelta que empieza el lunes 14:

| Fecha | Qué pasó | `dias_completados` | Fechas con series | Tira |
|---|---|---|---|---|
| lun 14 | Empuje completo | Empuje | sí | entreno ✓ |
| mar 15 | Jale completo | Jale | sí | entreno ✓ |
| mié 16 | Pierna: 3 de 5 ejercicios y te fuiste | — | **sí** | **a medias** |
| jue 17 | No fuiste | — | no | **sin entrenar** |
| vie 18 | Pierna completa | Pierna | sí | entreno ✓ |

Viernes: «3/7 · 2 días de retraso», «Siguiente: Descanso». El retraso es 2 en los dos casos (mié y jue);
solo cambia la etiqueta (decisión E: se muestra «a medias»). Un día con solo un descanso de más sale
«descanso de más», no «sin entrenar».

---

## 9. Efectos en otras partes (solo anotado)

- **Racha** (`training_logs.py:176-216`): cuenta fechas con algún registro; el descanso cuenta porque
  crea un registro con `ejercicio_id = 0`. **Sin regresión:** el botón de descanso sigue disponible
  todos los días (regla 6), así que un descanso de más sigue contando para la racha, como hoy. Lo que
  mejora: el descanso sin red llega con la fecha del teléfono.
- **Días completados de Inicio** (`HomePage.tsx:59-83`, de `get_streak`): siguen siendo la semana L–D
  con «hubo registros ese día». No es la vuelta.
- **Mesociclo** (#19): todo va por semanas de 7 días (`duracion_semanas`, `frecuencia_medidas`) y el
  registro semanal se desbloquea cada 5 días (`MesocicloPage.tsx:736-742`). Con un ciclo de 7 coincide
  por casualidad; con 8 o con retrasos, no.

---

## 10. Decisiones

### 10.1 Tomadas (13-12-2026)

1. Modelo B (vuelta por orden).
2. Solo repetir un **entreno** ya hecho, en una fecha distinta, cierra la vuelta; lo que faltaba queda
   «no hecho» (entreno) o «no registrado» (descanso). En la misma fecha es un duplicado. Un descanso
   repetido nunca cierra la vuelta (corrección 1).
3. *(Cambiada, corrección 2.)* Los descansos cuentan para N, para el retraso **y para cerrar la
   vuelta**: se cierra cuando están hechas todas las rutinas. Si se olvida registrar uno, la cierra la
   regla de repetición al repetir un entreno, con «no registrado». La antigua regla 8 (descanso tras el
   cierre) queda eliminada.
4. La vuelta terminada se ve completa hasta el final de ese día.
5. Se puede desmarcar, solo dentro de la vuelta actual y con confirmación.
6. E2; las tablas nacen vacías. `completado_fecha` no se toca.
7. Marcas por ejercicio en el teléfono, por vuelta; manda el servidor.
8. Se muestra la posición en el ciclo («Día 4 de 7») con orden estable `(dia, id)`, no el número `dia`.
9. Borrar al abrir las claves `dorfin-completados-*` de días anteriores; la de hoy pasa a la vuelta
   actual.
10. *(Corrección 1.)* «Registrar descanso de hoy» sigue disponible todos los días. Un descanso de más
    crea el registro `ejercicio_id = 0` (racha), pero no cierra la vuelta ni resta retraso.
11. **B.** Desmarcar algo ya subido exige conexión; lo que sigue en la cola se puede quitar sin red.
12. **C.** Sin SQL para los datos actuales: el primer cambio desde la app normaliza `dia`. Se normaliza
    en crear, editar y borrar.
13. **D.** Se borra también `dorfin-ciclo-completado-u{usuario}`.
14. **E.** Sí a «a medias» (fechas de `training_logs`, sección 8).
15. **F.** Vueltas congeladas al cerrarse: tabla `vueltas` y número de vuelta en cada fila (sección 5).

### 10.2 Preguntas abiertas

Ninguna.

---

## 11. Consulta de solo lectura: tus rutinas

Ya ejecutada (resultado en la sección 2). Para repetirla tras normalizar (DBeaver: al terminar,
*Rollback*):

```sql
SELECT row_number() OVER (ORDER BY r.dia, r.id) AS posicion,
       r.id, r.dia, r.nombre, r.completado_fecha
FROM routines r
WHERE r.usuario_id = 1
ORDER BY r.dia, r.id;
```

---

## 12. Pruebas (fallan con `main`, pasan con la rama)

Backend, `tests/test_ciclo.py` y `tests/test_orden_rutinas.py` (pytest, `freezegun`, usuario ficticio con
un ciclo como el de la sección 2). Las de `/ciclo` fallan en `main` con 404; las marcadas con ★
comprueban además un comportamiento que hoy es distinto con los endpoints actuales.

| Prueba | `main` | Rama |
|---|---|---|
| ★ Completar Empuje el día 1 (vía `/completar`, el endpoint antiguo) y consultar el día 2: sigue hecha | `completado_hoy` false | hecha en la vuelta |
| Empezar en Jale: la vuelta empieza ahí y se cierra al completar Empuje | 404 | inicio Jale, cierre con Empuje |
| Faltar a Pierna: retraso 1, Pierna pendiente y «Siguiente» | 404 | como se describe |
| 2 días sin entrenar: retraso 2, ninguna rutina saltada, 2 fechas «sin entrenar» | 404 | como se describe |
| Día con series sin completar la rutina: «a medias» | 404 | a medias |
| Dos rutinas el mismo día: adelanto 1 | 404 | retraso −1 |
| Repetir un **entreno** ya hecho **en otra fecha**: cierra la vuelta; lo que faltaba, «no hecho» o «no registrado» | 404 | vuelta anterior con no hechas |
| Repetir un entreno **en la misma fecha**: no cierra nada | 404 | sigue abierta |
| ★ **Descanso de más en otra fecha** (Descanso 4 el jue y otra vez el vie): no cierra la vuelta, no resta retraso, sale «descanso de más» y **la racha se mantiene** (registro `ejercicio_id = 0` del vie) | racha sí; sin vuelta (404) | vuelta abierta, retraso +1, racha sí |
| Todos los entrenos hechos y un descanso sin registrar: la vuelta **sigue abierta** («Siguiente: Descanso») | 404 | abierta |
| Brazo el sáb y Descanso (7) el dom: la vuelta se cierra el dom como completa | 404 | completa |
| Brazo el sáb, sin Descanso, Empuje el lun: se cierra con «Descanso: no registrado» y Empuje abre la siguiente | 404 | cerrada por repetición |
| Vuelta cerrada hoy: `GET /ciclo` la devuelve hoy; mañana, una vuelta nueva vacía | 404 | como se describe |
| Añadir y borrar rutinas después de cerrar una vuelta no cambia su cierre, su retraso ni sus «no hechas» | 404 | congelada |
| Añadir una rutina a mitad: pendiente en la abierta; borrar la única rutina pendiente: se cierra | 404 | como se describe |
| ★ Completado sin red que llega hoy con la fecha de ayer: cuenta ayer | `completado_fecha = hoy` | ayer |
| Completado tardío con fecha dentro de una vuelta cerrada: va a esa vuelta, no la reabre | 404 | como se describe |
| Mismo `id_cliente` dos veces: una sola fila, misma respuesta | 404 | 1 fila |
| Desmarcar en la vuelta abierta: pendiente otra vez, la fila se conserva con `desmarcado_en` | 404 | como se describe |
| Desmarcar el que cerró la vuelta hoy: se reabre; desmarcar en una vuelta anterior: 409 | 404 | como se describe |
| ★ Descanso por la cola con fecha de ayer: registro `ejercicio_id = 0` de ayer, cuenta en la racha | `/descanso` usa hoy | ayer |
| Rutina de otro usuario: 404, y no ve sus vueltas | 404 (ruta) | 404 (rutina) |
| El SQL de `create_all` coincide con el bloque de 6.1 | no existen los modelos | coincide |
| ★ **Dos rutinas con el mismo `dia`** (Pierna id 7 y Descanso id 25 con `dia = 3`): posiciones 3 y 4, por `id` | sin `posicion`; las dos «Día 3» | 3 y 4 |
| ★ Crear una rutina con `dia = 2` en un ciclo 1…7: entra en la 2 y las demás bajan; `dia` = 1…8 | `dia` 2 repetido | 1…8 |
| ★ Borrar la rutina de la posición 3: `dia` = 1…6 sin huecos | hueco en 3 | 1…6 |
| ★ Editar `dia` de la 6 a 2 (mover): `dia` = 1…7 en el nuevo orden | `dia` 2 repetido | 1…7 |
| Reordenar no cambia qué está hecho en la vuelta abierta | 404 | igual |

Frontend, `dorfin-pwa/src/tests/ciclo.test.tsx` (vitest):

| Prueba | `main` | Rama |
|---|---|---|
| Completar el último ejercicio en modo avión: queda en `completados_pendientes` con `fechaLocal()` e `id_cliente` | no se guarda nada | en la cola |
| Completar con Render dormido (timeout): sigue en la cola y se reenvía | se pierde | se reenvía y sale con 200 |
| Rutinas sin red con un completado pendiente: tarjeta verde con «pendiente de subir» | sin verde | verde + reloj |
| Tras un envío correcto se invalida `['routines']` | solo `['precarga']` | `['routines']`, `['ciclo']`, `['precarga']` |
| Marcas a medias del día anterior siguen al día siguiente dentro de la vuelta | vacías (clave por fecha) | se conservan |
| Rutina hecha en el servidor, sin marcas locales (otro teléfono): todos los ejercicios hechos | sin marcar | marcados |
| Desmarcar y marcar el último ejercicio: una sola entrada en la cola | dos `POST` | una entrada |
| Desmarcar pide confirmación; cancelar no cambia nada | no existe | como se describe |
| Al abrir: la clave de hoy pasa a `-v{numero}`; las de otros días se borran; las de otra cuenta no | se quedan todas | como se describe |
| Tarjeta «Día 4 de 7» con la posición, no con `dia` | «Día 3» | «Día 4 de 7» |
| Con todas las rutinas `completado_hoy` y 5 h después no se llama a `/rutinas/reset-ciclo` | se llama | no se llama |
| Al abrir se borra `dorfin-ciclo-completado-u{usuario}` | se queda | se borra |
| Tarjeta de descanso ya hecha en la vuelta: sigue mostrando «Registrar descanso de hoy»; al pulsarlo se encola un descanso y la tarjeta sigue verde | (sin vuelta) | botón visible, se encola |
| Desmarcar sin red algo ya subido: botón desactivado con aviso; algo aún en la cola: se quita | (no existe) | como se describe |
| Cerrar sesión no borra `completados_pendientes` | (no existe) | se conserva |

Si cambia la forma de alguna respuesta guardada (`routines` con `posicion` y `n`, `precarga`), se sube
`VERSION_CACHE` (`src/lib/cacheConsultas.ts:25`); la prueba de `HUELLA_API` lo recordará.

---

## 13. División en PR

0. **Este documento** con tus decisiones, en una rama `docs/ciclo-entrenamiento`, cuando me lo digas.
1. **PR orden** `feat/orden-rutinas`: normalizar `dia` en crear, editar y borrar; `posicion` y `n` en las
   respuestas; «Día x de N» en la PWA. Sin esquema ni SQL. Va primero porque la vuelta usa la posición.
2. **SQL en Neon** (6.2), ejecutado por ti, con la comprobación desde el SQL Editor.
3. **PR backend** `feat/ciclo-servidor`: tablas, `POST`/`DELETE /ciclo/completados`, `GET /ciclo`,
   compatibilidad de `/completar` y `/descanso`, `ciclo` en la precarga. La PWA actual no cambia (y va
   llenando la tabla vía `/completar`).
4. **PR frontend** `feat/ciclo-pwa` (#18 y #26): cola `completados_pendientes`, Rutinas y detalle leen
   la vuelta, retraso y tira de días, marcas por vuelta y limpieza de claves, desmarcar, invalidaciones,
   quitar el reinicio de 5 h, descanso sin red, `VERSION_CACHE`.
5. **Fuera** (sección 9 y 1.6): racha con descansos de más, días de Inicio por vuelta, mesociclo por
   vueltas (#19), historial del navegador.

Cada PR con CI en verde y sin fusionar hasta que lo apruebes.
