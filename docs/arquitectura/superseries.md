# Superseries (incidencia #52) — fase 1: diagnóstico y propuesta

**Objetivo:** poder alternar dos ejercicios de la rutina (A1 → B1 → descanso → A2 → B2 → …) sin
que la app obligue a terminar uno antes de empezar el otro, conservando lo que ya funciona: cola sin
conexión con `id_cliente`, ejercicio en curso que sobrevive al cierre de iOS (#20) y descanso por
hora de fin.

**Estado:** diagnóstico sobre `main` (c0601fe), solo leyendo el código. **Aprobado el
15-12-2026:** D1 a D13 (sección 9); D1 y D12 cambiadas en la revisión y D13 aprobada con dos
condiciones (4.2). B1 y B2 de #49 ya están en `main`.

**Implementación (17-12-2026), PR 1** (rama `feat/superseries-foto-v2`): foto v2 en
`src/lib/ejercicioEnCurso.ts` con migración desde v1; la función de escritura se llama
`cambiarEjercicio(f, indice, cambios)` y los campos de un ejercicio suelto salen de
`superserieDeUno()` (así `workoutStore.empezar` no nombra `companeros`). Pruebas en
`src/tests/superseries.test.tsx` (las 9 de la sección 7, más 1b y 5b). Sin cambio de conducta:
`ejercicio-en-curso.test.tsx` y el resto pasan sin tocarlas. Fusionado en `main` (#60).

**Implementación (17-12-2026), PR 2** (rama `feat/superseries-pantalla`): pantalla de superserie
y «Saltar turno». Las reglas de 6.1 están en `src/lib/superserie.ts`; el store actúa sobre el
ejercicio del turno y la pantalla de siempre muestra el del turno. Lo que la sección 6 dejaba
para la fase 2 queda así:

- **Ruta:** `/ejercicio/:id` (el id de A) con `state.superserie` (los datos de B). Un ejercicio
  suelto es una superserie de 1 en la misma pantalla. Sin `superserie` en la ruta se abre lo que
  esté en curso de ese ejercicio (suelto o en par); con `superserie`, solo si es el mismo par.
- **Formar el par:** botón «Superserie con…» en cada ejercicio no hecho del detalle de la rutina;
  se elige el segundo entre los demás no hechos. Funciona sin red (D2).
- **Descanso al cerrar la ronda:** el mayor `descanso_s` de quienes completaron serie en ella. Con
  los dos es el mayor de los dos (D5); si solo queda uno, el suyo (D10). Si alguien salta y el otro
  completa, el del que completó.
- **«Saltar turno» con un descanso en marcha:** no lo corta; solo cambia el turno.
- **Serie que ni la cola ni el servidor guardan** (`deshacerSerie`): vuelve a tocarle a ese
  ejercicio. Si con ella se había cerrado la ronda, el número de ronda ya avanzó (solo cambia la
  etiqueta «Ronda N»; las series siguen numeradas por ejercicio).
- **Avisos solapados (riesgos, 8):** en superserie, el aviso de serie registrada lleva un id fijo:
  cada uno sustituye al anterior.
- **«La última vez» de B (riesgos, 8):** se espera a tener la de los dos antes de empezar; sin red
  y sin copia, B empieza con «peso sin dato» como un ejercicio suelto.
- **Textos del par:** «Superserie · Ronda N», «le toca», «en espera», «hecho», «Saltar turno»;
  la tarjeta, «Retomando…» y el aviso de D5 dicen «superserie … sin terminar», nunca «a medias».

Pruebas 10 a 25 en `src/tests/superseries.test.tsx`, más 10b (formar el par desde la rutina).

Relación con otros documentos:

- `ejercicio-en-curso.md` (#20): la «foto» del ejercicio en curso, su caducidad (D4), «a medias»
  (D5) y el cruce con la cola (6.1). Es lo que más cambia.
- `registro-offline.md`: la cola `series_pendientes` y la idempotencia por `id_cliente`. No cambia.
- `ciclo-entrenamiento.md` (7.2): marcas por ejercicio, por **vuelta**. Esa palabra ya está tomada.
- `lectura-offline.md`: «la última vez» y `VERSION_CACHE`/`HUELLA_API`.
- `zona-horaria.md`: `fechaLocal()`.

---

## 1. Estado actual (con evidencia)

### 1.1 Cómo se registra hoy una serie

1. `EjercicioPage.handleCompleteSet` (`dorfin-pwa/src/pages/EjercicioPage.tsx:310-345`) arma
   `datos` con `ejercicio_id`, `series: 1`, `repeticiones`, `rir`, `descanso: "${DESCANSO}s"` y el
   **peso en `anotaciones`** (`:316-323`).
2. `cuerpoSerie(datos)` (`src/lib/sync/cola.ts:53-55`) añade `fecha: fechaLocal(ahora)` y un
   `id_cliente` nuevo (`nuevoIdCliente`, `:40-48`).
3. `useWorkoutStore.marcarSerie` (`src/lib/stores/workoutStore.ts:168-176`) marca la serie como
   completada con ese `id_cliente`, la mete en `registrando`, **arranca el descanso** y escribe la
   copia al momento (condición 1 de #20).
4. `registrarSerie` (`src/lib/sync/index.ts:127-143`) la encola en IndexedDB con el **mismo cuerpo**
   (`encolarSerie`, `cola.ts:62-71`) y dispara `sincronizarAhora()` en segundo plano. Si IndexedDB
   falla, la envía directamente; si eso también falla, `deshacerSerie` (`EjercicioPage.tsx:330-337`).
5. `confirmarRegistro` la saca de `registrando` (`workoutStore.ts:178-180`).

Cada serie es **una fila** de `training_logs` (`app/models/traininglog.py`), siempre de **un solo**
`ejercicio_id`. No hay ningún campo que agrupe series entre ejercicios.

### 1.2 La cola sin conexión e idempotencia

- Dexie, base `dorfin`, tabla `series_pendientes` con clave `&id_cliente` (`src/lib/db.ts:29-39`).
- `pasada()` (`cola.ts:103-127`) envía en orden de `creada_en`, de una en una; solo borra tras un
  2xx; transitorio → se detiene; 4xx → `rechazada` (no bloquea a las demás).
- Backend: `create_log` (`app/controllers/training_logs.py:131-174`) devuelve la fila existente con
  200 si ya hay una con ese `(usuario_id, id_cliente)`; el índice único parcial
  `ux_training_logs_usuario_id_cliente` (`traininglog.py:12-16`) resuelve dos envíos simultáneos.
- Estados visibles de una serie: `pendiente` / `sincronizada` / `error` (`estadoDeSerie`,
  `sync/index.ts:185-191`; estilos en `SeriesPendientes.tsx:183-187`). La foto añade
  `registrando` (interno; se pinta como `pendiente`, `SeriesPendientes.tsx:213`).

**Conclusión:** la cola no sabe nada de ejercicios ni de orden entre ellos; alternar A y B solo
produce filas intercaladas. **La cola no necesita cambios.**

### 1.3 El ejercicio en curso (#20): todo supone **uno solo**

| Supuesto «uno solo» | Dónde |
|---|---|
| El store tiene `enCurso: EjercicioEnCurso \| null` | `workoutStore.ts:31` |
| `empezar` **sustituye y borra** del teléfono cualquier otro | `workoutStore.ts:125-153` |
| Una clave por usuario: `dorfin-ejercicio-en-curso-u{id}` | `src/lib/ejercicioEnCurso.ts:16` |
| Una copia de otra versión **se borra** al leerla | `leerEnCurso`, `ejercicioEnCurso.ts:61-77` (`esFoto` exige `version === VERSION_EN_CURSO`, `:53-58`) |
| La pantalla solo usa la foto si es de *su* ejercicio (`propio`) | `EjercicioPage.tsx:181-182`, `esElMismo` (`ejercicioEnCurso.ts:106-107`) |
| Al entrar en otro ejercicio con uno a medias se pregunta y se **descarta** el anterior (D5) | `RutinaDetailPage.handleEjercicioClick`, `RutinaDetailPage.tsx:198-213` |
| Al volver con `ejercicioCompletado` se marca **un** ejercicio y se descarta la foto si es ese | `RutinaDetailPage.tsx:54-66` |
| Ejercicio borrado de la rutina → se descarta la foto | `RutinaDetailPage.tsx:114-117` |
| La tarjeta «a medias» y «Retomando…» describen un ejercicio | `EjercicioAMedias.tsx:21-22`, `:62-70` |
| `serieActual` = la primera sin completar | `ejercicioEnCurso.ts:102-103` |
| La ruta es `/ejercicio/:id` y lee `location.state` de un ejercicio | `EjercicioPage.tsx:164-186` |

Lo que **sí** generaliza bien a varios ejercicios:

- `cruzarConLaCola` (`src/lib/cruceConLaCola.ts:14-45`) re-encola `registrando` por `id_cliente` y
  adopta series de la cola filtrando por `ejercicio_id` y `creada_en >= iniciado_en`. Aplicado a
  cada ejercicio del par por separado, sigue siendo correcto.
- «La última vez» se congela por ejercicio en la foto (`ultima_vez`, `ejercicioEnCurso.ts:41`) y
  `enColaPrevia` excluye las series del propio ejercicio en curso (`EjercicioPage.tsx:217-220`).

### 1.4 El temporizador de descanso

- El descanso es parte de la foto: `{ tipo: 'aproximacion' | 'serie', inicio_en, fin_en }`
  (`ejercicioEnCurso.ts:18-22`); lo que queda se calcula (`segundosRestantes`, `:119-123`), no se
  descuenta.
- `marcarSerie` arranca **siempre** el descanso de la serie con `descanso_s` del ejercicio
  (`workoutStore.ts:174`). En una superserie, tras A1 no se descansa: hoy eso obligaría a pulsar
  «Saltar» cada vez.
- El fin del descanso lo detecta `EjercicioPage` (`:296-298`) y `terminarDescanso` (`:289-293`)
  vuelve a la rutina si era la última serie. `TemporizadorDescanso`
  (`src/components/shared/TemporizadorDescanso.tsx`) solo se pinta dentro de `EjercicioPage`
  (`:570-576`).
- Las aproximaciones son fijas, 4 series a 20/50/70/85 % del último peso (`WARMUP_SETS`,
  `EjercicioPage.tsx:27-32`), por ejercicio.

### 1.5 Rutina y backend

- `rutina_ejercicios` (`app/models/rutina_ejercicio.py`): `id, rutina_id, nombre, musculo,
  descripcion, series, descanso, rir_objetivo`. **No hay campo de orden ni de grupo.**
- Rutas de `/rutinas/{rutina_id}/ejercicios`: solo `GET`, `POST` y `DELETE`
  (`app/controllers/rutina_ejercicios.py`). **No se puede editar** un ejercicio existente.
- `list_ejercicios` no tiene `ORDER BY` (`rutina_ejercicios.py:27-29`); la precarga sí ordena por
  `id` (`app/controllers/routines.py`, función `precarga`). En PostgreSQL, sin `ORDER BY` el orden
  no está garantizado (en la práctica suele ser el de inserción; no lo he comprobado en Neon).
- El `descanso` que se guarda en cada serie (`"90s"`) **no se usa** en ningún cálculo: no aparece en
  `volumen_registro` (`training_logs.py:52-63`) y no encontré lecturas en el frontend fuera del
  formulario y la foto (búsqueda con `grep` en `dorfin-pwa/src`).
- «La última vez» del servidor: `ORDER BY fecha DESC, id DESC` (`training_logs.py:308`). Con
  series intercaladas cada ejercicio sigue teniendo su última serie bien; el `id` lo asigna el
  servidor en el orden de la cola (`creada_en`).

---

## 2. Opciones de diseño

### 2.1 ¿Superserie explícita o alternancia libre?

| | **E. Superserie explícita** (eliges A+B; la app marca el turno: A → B → descanso) | **L. Alternancia libre** (desde un ejercicio, «cambiar a…» cualquier otro; vuelves cuando quieras) |
|---|---|---|
| Qué ve el usuario | Una pantalla con el par, «Ronda 2 · le toca B» | La pantalla de siempre, con un acceso a los otros ejercicios en curso |
| Descanso | Claro: transición sin descanso dentro de la ronda, descanso al cerrarla | Ambiguo: la app no sabe si tras A vas a B (sin descanso) o vas a descansar |
| Estado | Un objeto con 2 ejercicios y un turno | N fotos independientes en paralelo |
| Encaja con #20 | Sí: una sola «cosa en curso» (el par); D5 se mantiene | Rompe D5: varios «a medias» a la vez, tarjeta con lista |
| Flexibilidad | Media: el orden es fijo (se puede permitir «saltar turno») | Máxima |
| Riesgo de errores | Bajo | Alto (qué descanso, qué serie toca, qué se reanuda tras un cierre) |

**¿Dónde se define la superserie explícita?** Tres variantes:

- **E1 — En el momento** (al entrenar: «Hacer en superserie con…»). Solo vive en la foto del
  teléfono. Sin backend, sin esquema, funciona sin red. Hay que volver a formarla cada día.
- **E2 — Guardada en la rutina, solo en el teléfono** (localStorage por rutina, como las marcas).
  Sin esquema, pero no va a otro dispositivo ni sobrevive a borrar los datos de Safari.
- **E3 — Guardada en la rutina, en el servidor** (columna nueva en `rutina_ejercicios`). Requiere
  cambio de esquema en Neon, una ruta nueva para editar (no existe `PUT`/`PATCH`), cambia la forma
  de `GET /rutinas/{id}/ejercicios/` y de la precarga → subir `VERSION_CACHE` y `HUELLA_API`.

### 2.2 ¿Dos ejercicios o circuito?

| | **2 ejercicios** | **Circuito (3+)** |
|---|---|---|
| Interfaz en iPhone | Cabe: dos tarjetas o pestañas | Lista; más toques para ver qué toca |
| Series distintas (A 4, B 3) | Una regla simple: cuando B se acaba, A sigue solo | Combinatoria: quién sale del circuito y cuándo |
| Aproximaciones | 2 bloques de aproximación | 3+ bloques antes de empezar: poco práctico |
| Coste | Bajo | Medio-alto |

El modelo de datos puede ser una **lista** desde el principio (para no rehacer la foto), con la
interfaz limitada a 2.

---

## 3. Nombre del estado intermedio

Hace falta nombrar (a) el conjunto, (b) cada pasada A+B y (c) el ejercicio del par al que **no**
le toca ahora pero tiene series por hacer. Términos que **no** se pueden usar porque ya significan
otra cosa:

| Término | Ya significa | Dónde |
|---|---|---|
| «pendiente» | serie en la cola, sin sincronizar | `estadoDeSerie`, `IndicadorPendientes`, `BarraAvisos` |
| «registrando» | serie en la foto aún no confirmada en la cola | `ejercicioEnCurso.ts:24-29` |
| «a medias» | ejercicio que dejaste (saliste o caducó) | `EjercicioAMedias.tsx`, D5 de #20 |
| «vuelta» | vuelta del ciclo de rutinas | `ciclo-entrenamiento.md`, `src/lib/ciclo.ts` |
| «en curso» | la foto entera | `ejercicio-en-curso.md` |

`grep -w` en `dorfin-pwa/src`, `app` y `docs/arquitectura`: «superserie», «turno» y «en espera» no
aparecen; «ronda» solo en `visibilidad-movil.md` (no como término del dominio).

**Propuesta:**

- (a) **superserie** (en código `superserie`);
- (b) **ronda** («Ronda 2», sin «de M»: con «Saltar turno» puede haber más rondas que series);
- (c) **en espera** (en código `en_espera`): «Remo · en espera · 1 de 4». El que toca: «le toca».

Así un ejercicio puede estar «en espera» y tener a la vez series «pendientes» de sincronizar, sin
confusión.

---

## 4. Efecto en el modelo de datos

### 4.1 Servidor (BD)

| Opción | ¿Cambia el esquema? |
|---|---|
| E1 o E2 o L | **No.** Cada serie sigue siendo una fila de su ejercicio con su `id_cliente`. El backend no se toca. |
| E3 | **Sí**: `rutina_ejercicios.grupo` (texto nullable). Más una ruta para editarlo. |
| Ver en el historial que dos series fueron superserie | **Sí**: `training_logs.superserie_id` (texto nullable). No lo propongo ahora. |

Si en el futuro se aprueba E3, el SQL para Neon sería aditivo y sin pérdida de datos (columna
nullable, sin valor por defecto, filas existentes intactas):

```sql
ALTER TABLE rutina_ejercicios ADD COLUMN IF NOT EXISTS grupo VARCHAR(36) NULL;
```

Se ejecutaría a mano en el SQL Editor de Neon **antes** de publicar el backend (un backend nuevo
contra una tabla sin la columna fallaría al leer). **No se ejecuta nada en esta fase.**

Nota: el backend usa pydantic 2.8.2 (`requirements.txt`), que por defecto **ignora** campos
desconocidos; un frontend que enviara un campo nuevo a un backend viejo no daría 422, simplemente se
perdería. No lo he probado contra Render.

### 4.2 Teléfono: la foto del ejercicio en curso

Restricción (D12): el PR 1 cambia la foto **sin cambiar la conducta** y con **todas las pruebas
actuales sin tocarlas**. Eso descarta la forma anidada que proponía la primera versión de este
documento (`ejercicios: [...]` con todos los datos dentro), porque las pruebas dependen de la forma
plana:

- `fotoDe()` (`src/tests/ejercicio-en-curso.test.tsx:172-196`) escribe a mano una foto con
  `version: VERSION_EN_CURSO` y los campos de v1 en el primer nivel (`series`, `registrando`,
  `descanso`, `fase`…). Si subimos la versión y la forma cambia, `esFoto` la rechaza y la borra.
- Las pruebas leen `useWorkoutStore.getState().enCurso!.series` y `leerFoto()?.series`,
  `.registrando`, `.en_pantalla`, `.descanso` (p. ej. `:241-252`, `:408-440`, `:465-497`).
- La prueba de `:543-548` espera que una foto con `version: 99` se borre.

**Propuesta (D13):** v2 = v1 **más** campos nuevos; el primer ejercicio sigue en el primer nivel.

```ts
// VERSION_EN_CURSO = 2
interface EjercicioEnCurso {            // todo lo de v1, sin cambios: es el ejercicio 0
  version: 2
  /* …usuario_id, rutina_id, ejercicio, total_series, descanso_s, rir_objetivo, iniciado_en,
     ultima_vez, actualizado_en, en_pantalla, tocado, fase, aproximacion, peso_sin_dato,
     series, registrando, descanso (UNO solo, compartido)… */
  companeros: EjercicioDeLaFoto[]       // [] = superserie de 1 (lo de hoy). Con D3, como mucho 1.
                                        // Cada uno: ejercicio, total_series, descanso_s,
                                        // rir_objetivo, iniciado_en, ultima_vez, fase,
                                        // aproximacion, peso_sin_dato, series, registrando
  turno: number                         // 0 = el del primer nivel; 1.. = companeros[turno-1]
  ronda: number                         // empieza en 1
  hicieron: number[]                    // índices que completaron serie en esta ronda
  saltaron: number[]                    // índices que saltaron turno en esta ronda (6.1)
}
```

- **Migración v1 → v2 al leer** (`leerEnCurso`): una foto `version: 1` con forma válida se completa
  con `companeros: []`, `turno: 0`, `ronda: 1`, `hicieron: []`, `saltaron: []`, `version: 2` y se
  vuelve a escribir. Hoy una foto de otra versión **se borra** (`ejercicioEnCurso.ts:69-76`): sin
  migración, quien actualice la app a mitad de un ejercicio perdería la pantalla (las series no,
  están en la cola).
- Una foto `version: 2` a la que le falten los campos nuevos (como la que escribe `fotoDe()` en las
  pruebas al importar `VERSION_EN_CURSO`) se completa igual: así las pruebas actuales pasan sin
  tocarlas. Cualquier otra versión (p. ej. 99) se sigue borrando.
- Con `companeros: []` el store se comporta exactamente como hoy: ese es el PR 1.
- **Misma clave** `dorfin-ejercicio-en-curso-u{id}`: sigue habiendo una sola cosa en curso, y D5 de
  #20 («¿empezar otro?») sigue valiendo, aplicado al par.
- Precio de esta forma: es asimétrica (el ejercicio 0 está fuera de la lista). Se esconde detrás de
  dos funciones, `ejercicioDelTurno(f)` y `ejerciciosDe(f)`, para que la pantalla de superserie no
  dependa de ella.

**Condiciones de la aprobación de D13 (15-12-2026):**

1. **Acceso solo por funciones.** `ejerciciosDe(f)` y `ejercicioDelTurno(f)` se crean en el **PR 1**
   (en `src/lib/ejercicioEnCurso.ts`), y todo el código nuevo lee la foto a través de ellas. Fuera de
   ese módulo no hay ningún acceso directo a `companeros` (lo comprueba la prueba 9). Para
   **escribir** un ejercicio del par hace falta también una función del mismo módulo (p. ej.
   `cambiarEjercicio(f, indice, cambios)`, nombre a fijar en el PR 1); es el único otro sitio que
   toca `companeros`.
2. **Rellenar solo lo que falta.** El relleno de una foto v2 solo se aplica a campos **ausentes**
   (`undefined`). Un campo presente con tipo o valor inválido convierte la foto en **corrupta** y se
   descarta igual que hoy una foto ilegible (`borrarEnCurso`). Es corrupta si:
   - `companeros` no es una lista, o alguno de sus elementos no tiene la forma de un ejercicio
     (`ejercicio.id` numérico, `series` y `registrando` listas);
   - `turno` no es un entero entre `0` y `companeros.length`;
   - `ronda` no es un entero ≥ 1;
   - `hicieron` o `saltaron` no son listas, o tienen índices fuera de `0..companeros.length`.
   La v1 se migra (no tiene ninguno de esos campos); una v2 con todos se lee tal cual.
- No es una respuesta del servidor: **no** sube `VERSION_CACHE`. Si se toca `src/types/index.ts`,
  la prueba de `HUELLA_API` lo pedirá y habrá que decidir (en principio no hace falta: los tipos
  nuevos viven en `ejercicioEnCurso.ts`).
- Dexie no cambia (ni versión ni tablas).

---

## 5. Idempotencia y fechas locales

- **Idempotencia:** cada serie de A y de B lleva su propio `id_cliente` creado en `cuerpoSerie` y
  escrito en la foto antes de encolarla (condición 1 de #20). Nada nuevo: el servidor deduplica por
  `(usuario_id, id_cliente)`. El cruce con la cola al restaurar se hace **por ejercicio del par**
  (filtrando por `ejercicio_id` e `iniciado_en` de cada uno).
- **Orden:** la cola envía por `creada_en`; las filas llegan intercaladas A1, B1, A2… y el
  servidor les da `id` crecientes en ese orden. «La última vez» de cada ejercicio no se ve afectada.
- **Fechas:** cada serie toma `fechaLocal()` del momento en que se completa (`cola.ts:53-55`), como
  hoy. Una superserie que cruza la medianoche reparte sus series entre dos días; pasa igual hoy con
  un ejercicio suelto. Propongo **no cambiarlo** (D8). Nada usa `toISOString()` ni `date.today()`.
- **Descanso por hora de fin:** se mantiene; solo cambia **cuándo** se arranca (sección 6).

---

## 6. Comportamiento propuesto (E1, 2 ejercicios)

1. En el detalle de la rutina, en un ejercicio no hecho: **«Superserie con…»** → eliges el segundo
   de la misma rutina. Se navega a una pantalla de superserie (ruta nueva, p. ej.
   `/superserie?a=…&b=…`, o `/ejercicio/:id` con `state.superserie`; a decidir en la fase 2).
2. Aproximaciones: primero las de A, luego las de B, cada una saltable (como hoy).
3. Ronda: serie de A → **sin descanso** → le toca B → serie de B → descanso de la ronda. Se puede
   «Saltar turno» (6.1).
4. Descanso de la ronda: el **mayor** de los dos `descanso_s` (D5).
5. Si un ejercicio tiene más series que el otro, cuando el corto se acaba el largo sigue solo con
   su descanso normal.
6. Al terminar los dos: vuelve a la rutina y marca **ambos** (`ejercicioCompletado` pasa a admitir
   dos ids).
7. «Volver», cierre de iOS y caducidad de 3 h: como #20, aplicados al par.
8. Si se borra de la rutina uno de los dos: la superserie se deshace y el otro sigue solo.
9. El `descanso` que se envía en cada serie sigue siendo el del ejercicio (`"90s"`), aunque en la
   superserie la transición sea 0 s: no lo usa ningún cálculo (1.5) y así el backend no cambia.

### 6.1 «Saltar turno» (D1)

Caso típico: la máquina de B está ocupada. «Saltar turno» deja al ejercicio del turno **en espera**
sin perder nada: no se marca ninguna serie, ni se crea ni se borra ninguna fila, y la serie que
le tocaba se hace en una ronda posterior.

Reglas (los índices son 0 = A, 1 = B):

1. Las series se numeran **por ejercicio**, no por ronda: la «serie 2 de A» es la segunda que A
   completa, en la ronda que sea. Saltar no cambia `total_series` ni las series hechas.
2. Al completar o saltar, el turno pasa al siguiente ejercicio, en orden, que **no** haya actuado
   en esta ronda (ni `hicieron` ni `saltaron`) y que aún tenga series. Si no queda ninguno, la ronda
   se cierra.
3. Al cerrarse una ronda:
   - si alguien completó serie en ella (`hicieron` no vacío) → descanso de la ronda (D5) y `ronda + 1`;
   - si todos saltaron → no hay descanso y **no** avanza `ronda` (no se hizo nada que contar);
   - en ambos casos se vacían `hicieron` y `saltaron` y el turno vuelve al primero, en orden, que
     tenga series.
4. Un ejercicio que saltó vuelve a tener turno en la **siguiente** ronda, en su orden normal, y hace
   **una** serie por ronda, como siempre. Lo que haya quedado atrás por los saltos se completa al
   final, con la regla de D10: cuando el otro ejercicio se acaba, el que queda sigue solo con su
   descanso normal.
5. «Saltar turno» no se ofrece si el del turno es el **único** con series por hacer (no hay a quién
   pasar): entonces se sigue como un ejercicio suelto.
6. Durante las aproximaciones (D7) no hay turno: se pueden saltar con el «Saltar aproximación» de
   hoy.
7. Saltar es una acción discreta: se escribe la foto al momento (`guardarYa(true)`, como
   `marcarSerie`) y cuenta para la caducidad de 3 h.
8. Pantalla: el que saltó se ve «en espera» con su contador normal («Remo · en espera · 1 de 4»).
   Nunca «pendiente» (eso es la cola) ni «a medias».

Ejemplo, A y B de 3 series, B salta en la ronda 2:

| Ronda | Acciones | Al cerrar |
|---|---|---|
| 1 | A1, B1 | descanso |
| 2 | A2, B salta | descanso (A completó) |
| 3 | A3, B2 | descanso |
| — | A terminado: B sigue solo, B3 | fin, se marcan los dos |

---

## 7. Pruebas a escribir (fase 2)

Frontend (vitest): pruebas nuevas en un archivo nuevo, `src/tests/superseries.test.tsx`.

Las pruebas actuales de `ejercicio-en-curso.test.tsx` no se tocan en ningún PR: son la prueba de
que el PR 1 no cambia la conducta.

**PR 1** (foto v2):

| # | Prueba | Falla hoy porque… |
|---|---|---|
| 1 | Foto `version: 1` guardada → se lee como v2 con `companeros: []`, `turno: 0`, `ronda: 1` y las mismas series, `registrando` y descanso; queda reescrita como v2. | `leerEnCurso` borra la foto si `version !== VERSION_EN_CURSO`; con `VERSION_EN_CURSO = 2` la v1 se borraría. Hoy la prueba ni compila: no existen los campos. |
| 2 | Foto `version: 2` sin los campos nuevos → se completa, no se borra. | Los campos nuevos no existen. |
| 3 | Foto con `version: 99` o ilegible → se sigue borrando. | **No falla hoy**: es una prueba de no regresión de la migración (que no acepte cualquier versión). Ya la cubre en parte `ejercicio-en-curso.test.tsx:543-548`; se añade el caso de una v1 de otro usuario. |
| 4 | Con `companeros: []`, completar una serie arranca el descanso como hoy y el turno no cambia. | **No falla hoy**: comprueba que el PR 1 no cambia la conducta. Lo exige la regla de D12. |
| 5 | Ida y vuelta: leer una v1 → v2; guardarla y volver a leerla → **idéntica** (igualdad profunda) a la primera lectura; leerla una tercera vez no la cambia. | La v1 se borra al leerla con `VERSION_EN_CURSO = 2`; no hay migración. |
| 6 | v2 corrupta: `companeros` presente pero no lista (`{}`, `"x"`, `null`), o con un elemento sin `ejercicio.id` numérico → se **descarta** (se borra) y no se rellena. | No existe `companeros` ni su validación. |
| 7 | v2 corrupta: `turno` fuera de rango (`-1`, `companeros.length + 1`, `1.5`, `"0"`) → se descarta. | No existe `turno`. |
| 8 | v2 corrupta: `ronda` < 1 o no entera; `hicieron`/`saltaron` no listas o con índices fuera de rango → se descarta. En cambio, la misma foto con esos campos **ausentes** se rellena (contraste con la prueba 2). | No existen esos campos. |
| 1b | La migración y el relleno no tocan `actualizado_en` ni `iniciado_en` (v1 y v2, a 1 min de caducar y ya caducada): `caducado()` da lo mismo antes y después. | Añadida en el PR 1 a petición de la revisión. Falla con el código anterior porque la v2 se borra; con una migración que renueve `actualizado_en` falla por la fecha. |
| 5b | `leerEnCurso` reescribe una sola vez: la primera lectura de una v1 escribe 1 vez; la segunda y la tercera, 0; una v2 completa, 0. | Añadida en el PR 1. Falla con el código anterior (no migra: 0 escrituras) y con una lectura que reescriba siempre. |
| 9 | Acceso solo por funciones: ningún archivo de `src/` fuera de `lib/ejercicioEnCurso.ts` (y de `src/tests/`) contiene `companeros` (lectura de código, como `textos-legibles.test.tsx`). `ejerciciosDe` y `ejercicioDelTurno` existen y, con `companeros: []`, devuelven `[f]` y el ejercicio del primer nivel. | La parte estática **no falla hoy** (`companeros` no aparece en ningún sitio): protege la condición 1 desde el PR 1. La parte de las funciones falla porque no existen. |

**PR 2** (pantalla de superserie):

| # | Prueba | Falla hoy porque… |
|---|---|---|
| 10 | Completar A1 **no** arranca descanso y el turno pasa a B; completar B1 arranca el descanso de la ronda con `max(descanso_s)`. | `marcarSerie` arranca siempre el descanso (`workoutStore.ts:174`). |
| 11 | Cada serie de A y B se encola con un `id_cliente` distinto, igual al que tiene la foto. | No hay forma de tener dos ejercicios en curso: `empezar` borra el anterior. |
| 12 | Cierre de iOS entre escribir la foto y encolar la serie de B → al restaurar se encola con el **mismo** `id_cliente`; una sola fila (como la prueba 11 de #20). | `cruzarConLaCola` solo mira `f.registrando` del primer nivel; no ve el `registrando` de B. |
| 13 | `cruzarConLaCola` con una serie de B en la cola que la foto no tiene → se adopta en B, no en A. | Solo cruza `f.ejercicio.id` (`cruceConLaCola.ts:39`). |
| 14 | Series desiguales (A 4, B 3): tras B3, A4 sigue solo con su descanso normal. | No existe el par ni la regla de D10. |
| 15 | Al terminar el par, la rutina marca **los dos** ejercicios y se descarta la foto. | `ejercicioCompletado` es un solo id (`RutinaDetailPage.tsx:55`). |
| 16 | Entrar en un tercer ejercicio con la superserie a medias → aviso de D5 con el texto del par; «Cancelar» conserva la foto. | El texto del aviso habla de un ejercicio (`RutinaDetailPage.tsx:206`); `esElMismo` no sabe de compañeros. |
| 17 | Recargar en mitad del descanso de la ronda → el tiempo restante sale de `fin_en`. | No existe el descanso de la ronda. (El cálculo por `fin_en` ya funciona para un ejercicio; esto comprueba que el par lo conserva.) |
| 18 | Fechas: serie de A a las 23:59 y de B a las 00:01 (hora local simulada) → cada `fecha` es la de su momento. | No existe el par. Con un ejercicio suelto ya pasa así; la prueba fija D8 para que nadie «arregle» la fecha al inicio de la superserie. |
| 19 | Textos: «en espera», «le toca» y «Ronda N» aparecen; ningún texto de la superserie usa «pendiente», «a medias» ni «vuelta»; ninguno con `opacity-NN` (`textos-legibles.test.tsx`). | No existen esos textos. |
| 20 | Borrar B de la rutina con la superserie en curso → A sigue solo con sus series hechas. | Hoy se descarta la foto entera si su ejercicio ya no está (`RutinaDetailPage.tsx:117`); un compañero borrado no se mira. |
| 21 | «Saltar turno» en A: no se crea ni se marca ninguna serie, A queda «en espera», le toca B, la cola no cambia. | No existe «Saltar turno». |
| 22 | Ejemplo de 6.1 (A y B de 3, B salta en la ronda 2): rondas 1-3 con descanso, B3 solo al final, se marcan los dos. | Ídem. |
| 23 | Saltan los dos en la misma ronda → sin descanso, `ronda` no avanza, vuelve a tocarle a A. | Ídem. |
| 24 | «Saltar turno» no aparece si el del turno es el único con series por hacer. | Ídem. |
| 25 | Saltar turno y cerrar la app → al reabrir, el turno, `ronda`, `hicieron` y `saltaron` se conservan. | Ídem; además la foto v1 no tiene esos campos. |

Backend: con E1 **ninguna** (no cambia). Con E3: prueba de que `POST`/`PATCH` guardan `grupo`, de
que `GET` y la precarga lo devuelven y de que una rutina sin `grupo` responde como hoy.

---

## 8. Riesgos

| Riesgo | Mitigación |
|---|---|
| Actualizar la app a mitad de un ejercicio borra la foto v1. | Migración v1 → v2 (pruebas 1 y 5). |
| La forma v2 es asimétrica (el ejercicio 0 fuera de la lista) para no tocar las pruebas actuales. | Acceso solo por `ejercicioDelTurno`/`ejerciciosDe` (4.2, D13). |
| «Saltar turno» deja series atrás y el entrenamiento se alarga en rondas de un solo ejercicio. | Es la regla de D10; el contador por ejercicio («1 de 4») lo muestra siempre. |
| Romper #20 (es el código más delicado de la PWA). | El caso «un ejercicio» es una superserie de 1 y va en un PR propio (PR 1) en el que las pruebas de `ejercicio-en-curso.test.tsx` pasan sin tocarlas. |
| Avisos solapados: hoy cada serie lanza un toast a los 2 s (`EjercicioPage.tsx:341-344`); alternando rápido salen dos seguidos. | Decidir en fase 2 (p. ej. un aviso por ronda). |
| «La última vez» de B: hoy solo se calcula para el ejercicio de la URL (`EjercicioPage.tsx:174-229`). Si B aún está «cargando» al formar el par, no hay peso sugerido. | Esperar a tener el dato de los dos (la precarga lo trae sin red) o usar el `peso_sin_dato` actual. |
| `list_ejercicios` sin `ORDER BY`: si la interfaz depende del orden para sugerir el par. | No depender del orden en E1 (se elige a mano). |
| Ids compartidos catálogo/rutina en `training_logs` (#21): el cruce con la cola filtra por `ejercicio_id`. | Ya existe con un ejercicio; dentro de una rutina dos ejercicios no comparten id. No empeora. |
| E3 más adelante: cambio de esquema y `VERSION_CACHE`. | Fase aparte, con SQL aprobado (4.1). |
| No he podido verificar en iPhone ni en Neon nada de lo anterior: este documento solo lee el código. | Comprobación en iPhone al cerrar la fase 2. |

---

## 9. Recomendación y decisiones

Superserie **explícita formada en el momento (E1), de 2 ejercicios, sin cambios en el backend ni en
la BD**, extendiendo la foto de #20 en lugar de crear un sistema paralelo. Guardarla en la rutina
(E3) queda para después, si de verdad repites siempre los mismos pares.

| | Decisión | Estado (15-12-2026) |
|---|---|---|
| **D1** | Superserie **explícita**, orden A → B por defecto, con «Saltar turno»: el ejercicio queda en espera sin perder su serie, que se hace en una ronda posterior (6.1). | Aprobada (cambiada en la revisión) |
| **D2** | Se forma **en el momento** desde el detalle de la rutina (E1); no se guarda en la rutina ni en el servidor. | Aprobada |
| **D3** | **2 ejercicios** en la interfaz; la foto guarda una lista para no rehacerla si algún día hay circuitos. | Aprobada |
| **D4** | Nombres: «superserie», «ronda», «en espera» / «le toca». Nunca «pendiente», «a medias» ni «vuelta» para esto. | Aprobada |
| **D5** | Sin descanso entre A y B; descanso de la ronda = el mayor de los dos `descanso_s`. | Aprobada |
| **D6** | Foto v2 con la **misma clave** y migración desde v1 (no se borra). Una sola cosa en curso; D5 de #20 se aplica al par. | Aprobada |
| **D7** | Aproximaciones de A y luego de B, antes de la primera ronda, cada una saltable. | Aprobada |
| **D8** | Fecha de cada serie = `fechaLocal()` de su momento (como hoy), aunque la superserie cruce la medianoche. | Aprobada |
| **D9** | Cada serie se envía como hoy (mismo `TrainingLogCreate`, su `id_cliente`, `descanso` del ejercicio). Sin campo de superserie en `training_logs`. | Aprobada |
| **D10** | Series desiguales: el ejercicio largo sigue solo al acabarse el corto. Borrar uno de la rutina deshace el par. | Aprobada |
| **D11** | Al terminar se marcan los **dos** ejercicios en la rutina. | Aprobada |
| **D12** | Dos PR. **PR 1:** foto v2 con migración desde v1, un ejercicio = superserie de 1, sin cambio de conducta, todas las pruebas actuales pasan sin tocarlas; solo **referencia** #52 (`Refs #52`). **PR 2:** pantalla de superserie y «Saltar turno»; es el **único** texto (descripción del PR 2) que lleva la palabra clave de GitHub que cierra #52 al fusionar. Ningún commit, otro PR ni documento la lleva. | Aprobada (cambiada en la revisión) |
| **D13** | Forma de la foto v2: la de v1 **más** `companeros`, `turno`, `ronda`, `hicieron` y `saltaron`; el primer ejercicio sigue en el primer nivel; una v2 sin esos campos se completa (4.2). Es lo que permite cumplir D12 sin tocar las pruebas. Con las dos condiciones de 4.2: acceso solo por `ejerciciosDe`/`ejercicioDelTurno` (creadas en el PR 1) y relleno solo de campos ausentes; una v2 con campos inválidos se descarta (pruebas 5-9). | Aprobada con condiciones |

Sin cambios en el backend ni en la BD. No sube `VERSION_CACHE`.

**Orden:** el PR 1 no empieza hasta que terminen B1 y B2 de #49 (ciclo de vida del mesociclo).
