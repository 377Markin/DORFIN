# Volumen por vuelta y recuperación de series perdidas — Fase 1 (diagnóstico)

**Objetivo:** saber, por músculo, cuántas series efectivas faltan en la vuelta actual respecto a lo
planificado y sugerir dónde recuperarlas en lo que queda de esa misma vuelta, respetando un descanso
mínimo por músculo.

**Estado:** revisado el 15-12-2026 (hora de Colombia). **Aprobadas** D3, D5, D6, D7, D8, D9, D10, D11
y D12. **D4 cambiada** (sección 3.2: se ofrece el ejercicio que faltó, entero, como extra de una sesión
pendiente que trabaje ese músculo). **D1 y D2 pendientes** del resultado de la consulta de 1.2 en Neon.
Quedan por confirmar los puntos P1–P4 de la sección 8.2. La fase 2 va en dos PR, 2a y 2b (sección 9).
Diagnóstico leído sobre `main` en `c0601fe` (worktree `docs/ideas-fase1`); sin código, sin consultas a
Neon y sin cambios de esquema.

**Issue:** #53.

**Definición ya decidida (por ti):** «semana» = una vuelta de la rutina. La ventana de recuperación son
los días restantes de la vuelta, hasta antes de que ese ejercicio o músculo vuelva a tocar en la vuelta
siguiente.

Relación con otros documentos: `ciclo-entrenamiento.md` (vueltas), `ejercicio-en-curso.md` (#20),
`registro-offline.md` (cola de series), `lectura-offline.md` (precarga y caché), `zona-horaria.md`,
`perfil.md` 9.1–9.2 (volumen en kg por semana L–D, que no es esto).

---

## 1. Estado actual, con evidencia

### 1.1 La vuelta se mide por rutinas completadas, no por días de calendario

- Una vuelta empieza con el primer día completado y se cierra cuando están hechas **todas** las rutinas
  del usuario (`completa`), o cuando se completa otra vez un **entreno** ya hecho en una fecha distinta
  (`repeticion`): `app/services/ciclo.py`, docstring (líneas 1-14) y `_tramos()` (93-118).
- Lo que cuenta es la rutina (`DiaCompletado.rutina_id`), una vez por vuelta (`_Tramo.contar`, 78-80;
  `_contadas`, 121-127). No hay ningún «N días» de calendario que cierre la vuelta.
- El calendario solo entra en el **retraso**: `_retraso(inicio, hasta, hechos)` = días transcurridos
  − rutinas hechas (`ciclo.py:269-271`); `hasta` es ayer, u hoy si hoy ya hay algo
  (`ciclo_actual`, 340-344). En el cliente, lo mismo en `retrasoDe()` (`dorfin-pwa/src/lib/ciclo.ts`).
- **Consecuencia para este diseño:** «los días restantes de la vuelta» no son fechas conocidas: son las
  **rutinas pendientes** de la vuelta abierta (`estado == "pendiente"`), en el orden del ciclo a partir
  de `siguiente` (`ciclo_actual`, 375-386; `siguienteDe()` en `lib/ciclo.ts`). Cuándo se hará cada una
  depende de ti; el servidor no lo sabe de antemano.

**«Día x de N»:**

- `etiquetaDia()` (`dorfin-pwa/src/lib/ciclo.ts:9-11`) muestra `Día {posicion} de {n}` si el servidor
  los manda; si no, `Día {dia}`.
- `posicion` y `n` los calcula el backend al servir rutinas: orden `(dia, id)` en
  `servicio_ciclo.rutinas_en_orden()` (`ciclo.py:42-49`), numerado 1…N en `_con_posicion()` y
  `_una_con_posicion()` (`app/controllers/routines.py:45-54`). `Routine.to_dict()` los incluye
  (`app/models/routine.py`).
- Es la posición en el **orden** del ciclo, no un contador de días vividos ni de la vuelta: «Día 4 de 7»
  es «la cuarta rutina de la lista», se haga cuando se haga. El progreso de la vuelta es otra cosa:
  `{hechos} de {n}` en `RutinasPage.tsx:192`.
- Tipo de rutina: descanso si el nombre contiene «descanso» (`es_descanso`, `ciclo.py:34-39`; igual en
  `listaActual()` de `lib/ciclo.ts`). Los descansos cuentan para N y para cerrar la vuelta.

**Hallazgo importante: dentro de la vuelta abierta una rutina nunca se «pierde».** Si no haces Pierna,
sigue «pendiente» y sigue siendo `siguiente`. Solo pasa a `no_hecha` cuando la vuelta se cierra por
repetición (`_tramos`, 105-110; `estado()` en `ciclo_actual`, 332-337), y en ese momento ya empezó la
vuelta siguiente: según tu definición, **su ventana ya terminó**. Así que con el modelo actual:

| Origen del déficit | ¿Se sabe mientras la vuelta está abierta? | ¿Hay ventana? |
|---|---|---|
| Rutina hecha con un ejercicio a medias (menos series que el objetivo) | Sí | Sí: las rutinas pendientes |
| Ejercicio marcado a mano sin hacer sus series (ver 1.3) | Sí | Sí |
| Rutina entera no hecha | No: solo al cerrar por repetición | **No** (la vuelta ya se cerró) |

No existe una acción «saltar esta rutina» que la marque como no hecha dejando la vuelta abierta.
Ver D3.

### 1.2 Mapeo ejercicio → músculo y series objetivo: existen, pero flojos

- `RutinaEjercicio` (`app/models/rutina_ejercicio.py`) tiene `musculo = String(100), nullable=True` y
  `series = Integer, default=4`. Es **un** músculo por ejercicio, texto libre y opcional.
- En el formulario: campo «Músculo (ej: Pectoral) — opcional», sin lista cerrada
  (`RutinaDetailPage.tsx:500-504`), y series de 1 a 8 con botones (`:506-519`).
- API: solo crear y borrar (`app/controllers/rutina_ejercicios.py`: `POST /` y `DELETE /{id}`; esquema
  `RutinaEjercicioCreate` en `app/schemas/training.py:235-241`). **No hay endpoint para editar** un
  ejercicio de rutina: cambiar sus series o su músculo hoy obliga a borrarlo y crearlo otra vez, con un
  `id` nuevo (y los registros antiguos quedan con el `id` viejo).
- El catálogo `Exercise` (`app/models/exercise.py`) también tiene `musculo`, pero los registros del
  entrenamiento de rutina apuntan a `rutina_ejercicios.id` (ver 1.3).
- No hay músculos secundarios (p. ej. press banca → pecho + tríceps + hombro anterior).

**No puedo verificar leyendo el código** si tus ejercicios reales tienen `musculo` relleno ni cómo está
escrito («Pectoral», «pecho», «Pecho superior»…). Consulta de solo lectura para que la ejecutes tú en el
SQL Editor de Neon si quieres saberlo antes de decidir D1 y D2:

```sql
SELECT r.dia, r.nombre AS rutina, re.id, re.nombre, re.musculo, re.series
FROM rutina_ejercicios re JOIN routines r ON r.id = re.rutina_id
WHERE r.usuario_id = 1
ORDER BY r.dia, r.id, re.id;
```

**¿Hace falta cambio de esquema?** Para un músculo principal por ejercicio y las series objetivo
actuales, **no**: ya están las columnas. Haría falta si se quiere (a) músculos secundarios con peso
(p. ej. 0,5 series), (b) congelar el objetivo por vuelta en una tabla propia, o (c) un `rutina_id` o
un origen en `training_logs` (eso es #21). Ver sección 5.

### 1.3 Cómo cuenta #20 las series de un ejercicio a medias

- Cada serie efectiva se registra **sola**, como un `training_logs` con `series: 1`,
  `ejercicio_id = id del ejercicio de rutina`, reps, RIR y el peso en `anotaciones`
  (`EjercicioPage.tsx`, `handleCompleteSet`, 310-330). Primero va a la copia del ejercicio en curso y a
  la cola de IndexedDB con el mismo `id_cliente` (`cuerpoSerie`, `encolarSerie`,
  `src/lib/sync/cola.ts:53-71`); el servidor deduplica por `(usuario_id, id_cliente)`
  (`training_logs.py`, `create_log`, 131-175).
- Las aproximaciones **no se guardan** (`ejercicio-en-curso.md` 1.2).
- «A medias» en #20 = la copia local tiene alguna serie con `completada` y no todas:
  `seriesHechas()` (`src/lib/ejercicioEnCurso.ts:99`) frente a `total_series`. Esa copia caduca a las 3 h
  sin tocarla (`CADUCIDAD_EN_CURSO_MS`, :14) o se descarta al empezar otro ejercicio con confirmación
  («Las series hechas se conservan», `RutinaDetailPage.tsx:198-215`). En los dos casos **las series ya
  registradas se quedan en `training_logs`**; lo que se pierde es solo la pantalla.
- La marca «ejercicio hecho» de la rutina solo se pone sola si terminas todas las series
  (`allDone = completedCount >= TOTAL_SERIES`, `EjercicioPage.tsx:240`, y `volverALaRutina(true)`,
  :285-293). **Pero también se puede marcar a mano** tocando el ejercicio
  (`marcarCompletado`, `RutinaDetailPage.tsx:226-233`), y con todas las marcas puestas el día se completa
  (`marcasCompletas` → `registrarCompletado`, :235-246).
- **Conclusión:** «rutina hecha» no garantiza «series hechas». El déficit hay que calcularlo con los
  `training_logs` (y la cola del teléfono), nunca con las marcas ni con `dias_completados`.

Un día con series pero sin rutina completada ya existe como estado de la tira: `a_medias`
(`ciclo_actual`, 346-371). Es por fecha, no por ejercicio.

### 1.4 Fechas: `fechaLocal()` y `hoy_usuario`

- `fechaLocal()` (`src/lib/sync/cola.ts:35-38`) da `YYYY-MM-DD` del teléfono. La usan la fecha de cada
  serie (`cuerpoSerie`, :53-55), la del día completado (`encolarCompletado` en
  `src/lib/sync/completados.ts:47` y el envío directo de `src/lib/sync/index.ts:166`) y el «hoy» del
  detalle (`RutinaDetailPage.tsx:311`).
- `hoy_usuario` (`app/utils/zona_horaria.py`) lo reciben `GET /ciclo`, `POST /ciclo/completados` y
  `DELETE …` (`app/controllers/ciclo.py`), la precarga (`routines.py:165-166`), la racha y las
  estadísticas (`training_logs.py:181`, `:223`).
- **Resolución: un día.** `training_logs.fecha` y `dias_completados.fecha` son `DATE`. En el servidor no
  hay hora de la serie: `creada_en` existe solo en la cola del teléfono (`cola.ts:28`, `:67`), y `momento`
  solo en `dias_completados`. Por eso un descanso mínimo solo se puede medir en **días de calendario**,
  no en horas (ver D5).
- **Riesgo visto de paso (no lo corrijo):** si un cliente manda una serie sin `fecha`,
  `TrainingLog.__init__` usa `datetime.now()` del servidor (`app/models/traininglog.py:47`), que en
  Render es UTC: desde las 19:00 en Colombia sería mañana. La PWA siempre manda `fecha`
  (`cuerpoSerie`), así que hoy no pasa con la app; solo con otros clientes o con Swagger.
- Pendiente conocido (CLAUDE.md): `TrainingLog.fecha` se guarda como texto en una columna `Date`; las
  pruebas con SQLite necesitan el adaptador de `tests/test_registro_offline.py`. `ciclo_actual` ya
  normaliza (`date.fromisoformat(str(d))`, 347-355).

### 1.5 Otras piezas que afectan

- **#21:** `training_logs.ejercicio_id` puede ser un `rutina_ejercicios.id` o un `exercises.id`, con ids
  que se solapan. Unir registros con `rutina_ejercicios` por id puede atribuir series del catálogo a un
  ejercicio de rutina. Ver riesgos.
- **Ejercicios borrados:** sus registros se quedan con `nombre_ejercicio`
  (`rutina_ejercicios.py:84-86`), pero ya no hay fila con `musculo` ni `rutina_id`. Esas series no se
  pueden atribuir a un músculo.
- **El volumen actual** de Perfil es kg (peso × reps) por semana L–D (`semanas_de_volumen`,
  `training_logs.py:76-94`). No es por vuelta ni por músculo, y no se toca.
- **Vueltas congeladas:** `vueltas.rutinas` es un JSON de texto con `{rutina_id, nombre, posicion,
  tipo}` al cerrar (`_foto`, `ciclo.py:130-134`). No incluye los ejercicios ni sus series.

---

## 2. Cómo calcular el déficit por músculo

Para la vuelta visible `V` (la de `ciclo_actual`):

### 2.1 Objetivo

```
objetivo(V, M) = Σ series  de los ejercicios con músculo M
                 de las rutinas de entreno HECHAS en V
```

- Solo rutinas **hechas** (o hechas y luego vueltas a hacer el mismo día): una pendiente todavía no
  tiene déficit; simplemente toca más adelante. Ver D3 para las no hechas.
- `series` y `musculo` se leen de `rutina_ejercicios` **actuales** (no hay versión por vuelta). Ver D7.
- `M` normalizado (minúsculas, sin tildes ni espacios sobrantes) si se aprueba D2. Ejercicios sin
  músculo: fuera, y se listan aparte como «sin músculo» para que los completes (D1, pendiente).
- Por ejercicio también: `deficit(V, E) = max(0, series de E − series hechas de E en V)`. Es lo que
  usa la sugerencia (3.2) para saber **qué** ejercicio ofrecer. **Cuánto** se ofrece de un músculo lo
  limita su déficit de 2.3, que se calcula por músculo: series de más en un ejercicio de `M` sí
  compensan a otro ejercicio de `M` (D6 solo impide compensar entre músculos o entre vueltas).

### 2.2 Hecho

```
hecho(V, M) = número de series efectivas registradas en V cuyo ejercicio tiene músculo M
```

- Una fila de `training_logs` = 1 serie si `series = 1` (lo que manda la PWA desde #20). Para filas
  antiguas con `series > 1` o reps «10,8,6», contar `max(series, nº de reps)` como hace
  `volumen_registro` (`training_logs.py:52-62`).
- **Qué filas son de V:** por `ejercicio_id → rutina_ejercicios.rutina_id` y la `fecha`:
  - si esa rutina tiene un `dias_completados` vigente en V con esa fecha → de V;
  - si no (día `a_medias`), → la vuelta cuya `[inicio, fin]` contiene la fecha, o la abierta si es
    posterior al último cierre.
  - Hace falta la rutina y no solo la fecha porque el día de un cierre puede tener filas de dos
    vueltas (`_se_queda_tras_el_cierre`, `ciclo.py:83-90`).
- `ejercicio_id = 0` (descanso) nunca cuenta.
- Las series que estén en la cola del teléfono y aún no subidas se suman en el cliente, como ya hace
  `combinarCiclo()` con los completados.

### 2.3 Déficit

```
déficit(V, M) = max(0, objetivo(V, M) − hecho(V, M))
```

- Las series de más en un músculo **no** generan crédito para otro ni para otra vuelta (D6).
- Si repites una rutina a medias otro día, las dos sesiones suman: puede quedar `hecho > objetivo`
  (volumen real hecho; no es un error).
- Ejemplo: Empuje hecha con Press banca (pecho, 4) completo y Aperturas (pecho, 3) con 1 serie →
  objetivo pecho 7, hecho 5, déficit 2.

---

## 3. Regla de sugerencia

### 3.1 Candidatas

Las rutinas **pendientes** de la vuelta abierta, en orden desde `siguiente`, de entreno (los descansos
no). Es exactamente lo que queda de la vuelta. Si la vuelta está cerrada (se ve el día del cierre) no hay
candidatas.

### 3.2 Qué se ofrece: el ejercicio que faltó, entero, como extra (D4, cambiada el 15-12)

Se ofrece **el ejercicio que faltó**, no series de más en los ejercicios de la candidata. Ejemplo:
Empuje hecha sin los Vuelos laterales (hombro, 3 series) → en Brazo, si trabaja hombro, aparece
«Vuelos laterales · 3 series» como ejercicio extra de esa sesión.

Para cada músculo `M` con déficit (2.3), y cada ejercicio `E` de `M` con déficit propio (2.1), en el
orden del ciclo de su rutina `R` y luego en el orden de `E` dentro de `R`:

1. **Dónde:** la primera candidata `C` (3.1), en orden desde `siguiente`, que **trabaje `M`** (tiene
   al menos un ejercicio con músculo `M`) y cumpla el descanso mínimo (3.3).
2. **Qué:** `E` entero, como **ejercicio extra de esa sesión**, con las series que le faltan en la
   vuelta, su descanso y su `rir_objetivo`. **No se edita `C`** ni ningún ejercicio: `rutina_ejercicios`
   no cambia y los ejercicios propios de `C` se hacen igual que siempre.
3. **Cómo se registra:** las series del extra llevan el `ejercicio_id` de `E` (no de `C`). Así cuentan
   como hecho de `M` en 2.2 y «la última vez» es la de `E`. Como `R` no tiene `dias_completados` en esa
   fecha, la fila va a la vuelta por su rango de fechas (2.2, segundo caso): la abierta.
4. **Si ninguna candidata trabaja `M`:** se pierde (3.4). Nunca se ofrece en una rutina que no trabaje
   `M`.

**Topes (D8, aprobada: +2 series por ejercicio y +3 por músculo en una sesión).** Con el cambio de D4
ya no se suman series a ejercicios existentes, y «el ejercicio entero» choca con «+2 por ejercicio»
cuando a `E` le faltan 3 series. Propuesta, pendiente de confirmar (**P1**, sección 8.2):

- El extra lleva **todas** las series que le faltan a `E`, sin el tope de +2 por ejercicio.
- Se mantiene el tope de **+3 series de `M` por sesión**, sumando todos los extras de `M` en `C`.
- Un extra se ofrece entero o pasa entero a la siguiente candidata que trabaje `M`. Solo si a `E` le
  faltan más de 3 se parte: 3 en esta sesión y el resto en la siguiente candidata.
- Lo ofrecido de `M` nunca supera el déficit de `M` (2.3). Lo que no quepa en ninguna candidata se
  pierde.

**Si `C` ya tiene un ejercicio con el mismo nombre normalizado que `E`** (p. ej. Vuelos laterales en
Empuje y en Brazo): propuesta, pendiente (**P2**): no se ofrece un extra duplicado en `C`; se prueba
con la siguiente candidata, y si no hay otra, se pierde.

### 3.3 Descanso mínimo por músculo

Con resolución de un día (1.4):

- **Hacia atrás:** días desde la última fecha con series de `M` (servidor + cola) ≥ `descanso_min(M)`.
  Se comprueba **el día en que abres la rutina**, con fechas reales, no con una estimación.
- **Hacia delante:** la sesión no debe quedar a menos de `descanso_min(M)` de la siguiente vez que
  toque `M` según el plan. Como las fechas futuras no se conocen, se estima con «una rutina por día»
  (los descansos cuentan como un día): distancia = posiciones entre `C` y la próxima rutina con `M`,
  en esta vuelta o, si no hay, en la siguiente.
- Valor aprobado (D5): **2 días** para todos los músculos (p. ej. lunes → miércoles),
  igual para todos al principio; uno por músculo sería configurable más adelante.

### 3.4 Si no hay hueco

Ninguna candidata trabaja `M`, ninguna cumple 3.3 o no caben en los topes → **se pierde** (D10,
sección 4). Queda en el resumen de la vuelta al cerrarse: «Hombro: 3 series sin recuperar
(Vuelos laterales)». No se arrastra.

### 3.5 Cómo se vería (solo para orientar; la interfaz se diseña en 2b)

- **En el detalle de `C`**, debajo de sus ejercicios, un bloque aparte «Para recuperar»:
  «Vuelos laterales · 3 series · de Empuje (hombro)». No se mezcla con la lista de `C`.
- **No cuenta para completar `C`:** el día se completa con los ejercicios propios de `C`
  (`marcasCompletas`, `RutinaDetailPage.tsx:235-237`), haya o no hecho el extra. Debe seguir así.
- **Al tocarlo**, se abre `EjercicioPage` con el mismo `location.state` que un ejercicio normal
  (`handleEjercicioClick`, `RutinaDetailPage.tsx:216-224`), pero con los datos de `E`:
  `exercise` = `E`, `series` = las que le faltan, `descanso` y `rir_objetivo` de `E`, y `rutinaId` =
  `C` (para volver al detalle de `C`).
- **Al terminar**, `volverALaRutina(true)` (`EjercicioPage.tsx:285-286`) manda `ejercicioCompletado: E.id`
  al detalle de `C`, que hoy lo añade a las marcas de `C` (`RutinaDetailPage.tsx:54-60`). La marca no
  rompe el completado (`E` no está en la lista de `C`), pero el contador `hechos = completados.length`
  (`:239`) mostraría «6 de 5». En 2b, la marca de un extra no se guarda en las marcas de `C` (o se
  filtra al contar).
- **El ejercicio en curso (#20)** guarda `rutina_id` = `C`; reanudar vuelve a `C`. Sin cambios en
  `ejercicioEnCurso.ts`.
- **Sin red:** la precarga ya trae los ejercicios de todas las rutinas y «la última vez» de cada uno
  (`GET /rutinas/precarga`), así que `E` se puede hacer sin conexión.
- Es una **sugerencia**: si no haces el extra, el déficit sigue igual y la siguiente candidata que
  trabaje `M` lo vuelve a ofrecer. No hace falta guardar «aceptada»: lo hecho ya está en
  `training_logs` y el cálculo de 2.2 lo recoge.

---

## 4. «Lo no recuperado se pierde y no se arrastra» (D10, aprobada)

**Decidido:** se pierde y no se arrastra, con las series perdidas por músculo en el resumen de la
vuelta.

| A favor | En contra |
|---|---|
| Coincide con tu definición: la ventana termina donde empieza la vuelta siguiente. | Una vuelta mala (enfermedad, viaje) deja el músculo por debajo de lo planificado sin compensación. |
| Sin estado que crezca: el déficit de cada vuelta sale de sus propios datos; nada que guardar ni migrar. | Si un músculo solo se trabaja en una rutina por vuelta (p. ej. piernas), no hay otra candidata que lo trabaje y su déficit siempre se perderá (3.2, punto 4). |
| Evita sesiones infladas: arrastrar suma déficit sobre una vuelta ya completa y empuja hacia volumen basura y peor recuperación. | Se pierde información útil si no se muestra (ver mitigación). |
| Fácil de probar y de explicar. | — |

**Mitigación (parte de 2a):** el resumen de la vuelta anterior (`_resumen_anterior`,
`ciclo.py:274-286`, que ya muestra «no hechas» y «no registrados») añade «series perdidas por músculo».
Así queda constancia sin arrastrarlas.

**Alternativas descartadas por ahora:** arrastrar todo (crece sin límite); arrastrar con tope a la
primera sesión de la vuelta siguiente (más estado y choca con la definición de ventana). Se pueden
retomar si al usarlo ves que siempre pierdes lo mismo.

---

## 5. Efecto en el modelo de datos

**Ningún cambio de esquema en la fase 2 (D11, aprobada).**

- Objetivo y músculo: columnas existentes de `rutina_ejercicios`.
- Hecho: `training_logs` existentes.
- Vueltas y rutinas hechas: `vueltas` y `dias_completados` existentes.
- La sugerencia no se guarda: se calcula al pedirla.

**Cálculo en el servidor (D9, aprobada)**, como `ciclo_actual`: un campo nuevo `volumen` dentro de
`GET /ciclo` (y por tanto de la precarga, para tenerlo sin red) y `series_perdidas` dentro de
`anterior`. El cliente suma la cola encima. **Cambia la forma de una respuesta guardada:** hay que subir
`VERSION_CACHE` (`src/lib/cacheConsultas.ts:25`; la prueba de `HUELLA_API` lo recuerda). Forma
orientativa:

```
volumen: {
  musculos: [{ musculo, objetivo, hecho, deficit }],
  sin_musculo: [{ ejercicio_id, nombre, rutina_id }],
  sugerencias: [{ rutina_id, ejercicio_id, nombre, musculo, series, de_rutina_id }]   ← solo en 2b
}
anterior.series_perdidas: [{ musculo, series, ejercicios: [nombre] }] | null           ← null = sin dato (P3)
```

**Congelar el objetivo al cerrar (D7, aprobada, en 2a):** como el resumen de series perdidas (D10) sí
se hace, al cerrar una vuelta la foto JSON de `vueltas.rutinas` (`_foto`, `ciclo.py:130-134`) añade los
ejercicios de cada rutina: `{id, nombre, musculo, series}`. Es texto JSON en una columna que ya existe:
**sin DDL** ni SQL en Neon. La vuelta abierta se sigue calculando con los valores actuales.

- Las vueltas **cerradas antes de 2a** no tienen ejercicios en la foto. Propuesta, pendiente (**P3**):
  se muestran «sin dato» (`series_perdidas: null`), no se recalculan con los valores actuales.
- `combinarCiclo()` (`lib/ciclo.ts`) cierra vueltas en el cliente con la cola; su resumen no tendrá
  foto de ejercicios hasta que responda el servidor. Se muestra «sin dato» mientras tanto.

Fuera de la fase 2, cada una con su decisión:

- **Editar series y músculo de un ejercicio sin cambiar su `id`** (`PUT /rutinas/{id}/ejercicios/{eid}`):
  sin cambio de esquema; hace falta para que rellenar `musculo` no rompa el historial por id.
- **Lista cerrada de músculos (D2):** se puede validar en el esquema Pydantic y en el formulario sin
  tocar la columna `String(100)`. Normalizar los valores existentes sería un `UPDATE` en Neon: con
  respaldo previo y tu aprobación, como en `ciclo-entrenamiento.md` 6.2.
- **Músculos secundarios:** necesitarían columna o tabla nueva.
- **«Saltar esta rutina»** (D3): cambiaría las reglas de `ciclo-entrenamiento.md`; documento propio.

---

## 6. Pruebas necesarias

Todas con SQLite y un usuario ficticio, o con `vitest`. Cada corrección con su prueba que falla antes y
pasa después, como pide CLAUDE.md.

### 6.1 PR 2a — déficit por músculo en el resumen de la vuelta

Backend (`tests/`):

1. Déficit 0 con todas las series hechas; déficit correcto con un ejercicio a medias.
2. Ejercicio marcado a mano sin series → déficit = sus series objetivo.
3. Series de más en un ejercicio de `M` compensan a otro de `M`, pero no a otro músculo (D6).
4. Rutina pendiente no genera déficit; una `no_hecha` tras cierre por repetición no tiene sugerencias y
   sus series cuentan como perdidas en el resumen (D3).
5. Atribución de filas el día de un cierre `completa` con un entreno de la vuelta siguiente esa misma
   fecha (va a la vuelta correcta por rutina + fecha).
6. Ejercicio sin músculo → en `sin_musculo`, no en el déficit; normalización según D2.
7. Ejercicio borrado: sus series no se atribuyen a ningún músculo y no rompen el cálculo.
8. D12: una serie con `ejercicio_id` igual al de un ejercicio de rutina pero con otro `nombre_ejercicio`
   (caso #21) no cuenta.
9. `ejercicio_id = 0` nunca cuenta; filas antiguas con `series > 1` o reps «10,8,6» cuentan bien.
10. Al cerrar una vuelta, la foto de `vueltas.rutinas` incluye los ejercicios con `musculo` y `series`;
    cambiar después las series de un ejercicio no cambia `series_perdidas` de esa vuelta (D7).
11. Vuelta cerrada con foto antigua (sin ejercicios) → `series_perdidas: null` (P3).
12. Una serie subida tarde con fecha de una vuelta cerrada cambia sus `series_perdidas` (se calculan al
    leer, no se guardan).
13. Regresión: `GET /ciclo` y la precarga devuelven lo mismo que hoy más los campos nuevos; sin
    ejercicios con músculo, `volumen.musculos` vacío.

Frontend (`vitest`):

14. La cola de series suma al `hecho` antes de subir; al subir no se cuenta dos veces (mismo
    `id_cliente`).
15. Sin conexión, con la copia guardada de la precarga, se ve el mismo déficit.
16. El resumen de la vuelta anterior muestra las series perdidas por músculo, y «sin dato» con `null`.
17. `VERSION_CACHE` subido (prueba de `HUELLA_API`).

### 6.2 PR 2b — sugerencias: el ejercicio que faltó como extra

Backend:

18. Empuje hecha sin Vuelos laterales (hombro, 3) y Brazo pendiente con un ejercicio de hombro →
    sugerencia en Brazo: Vuelos laterales, 3 series, `ejercicio_id` de Vuelos laterales, `de_rutina_id`
    Empuje.
19. Ninguna rutina pendiente trabaja hombro → sin sugerencia; el déficit sigue informado y al cerrar la
    vuelta queda como perdido.
20. Una pendiente que no trabaja `M` nunca recibe un extra de `M`, aunque sea la siguiente.
21. Descanso mínimo (D5): candidata descartada si la última serie de `M` fue ayer (`descanso_min = 2`);
    aceptada a los 2 días; descartada hacia delante si la siguiente rutina con `M` está pegada; la
    sugerencia pasa a la siguiente candidata que trabaje `M`.
22. `hoy` con `X-Zona-Horaria`: a las 20:00 de Colombia (01:00 UTC del día siguiente) el descanso
    mínimo se cuenta con el día de Colombia.
23. Topes (D8 según P1): dos extras de `M` de 2 series cada uno → uno en la primera candidata (2 ≤ 3) y
    el otro, entero, en la siguiente; a `E` le faltan 5 → 3 y 2 en dos candidatas; lo ofrecido nunca
    supera el déficit de `M`.
24. P2: la candidata ya tiene un ejercicio con el mismo nombre normalizado → no se ofrece ahí.
25. Hacer el extra (series con el `ejercicio_id` de `E` y fecha del día de `C`) baja el déficit de `M` y
    la sugerencia desaparece; `C` no cambia en `rutina_ejercicios`.
26. Vuelta cerrada (la que se ve el día del cierre) → `sugerencias` vacía.

Frontend:

27. El detalle de `C` muestra el bloque «Para recuperar» con `E`, aparte de los ejercicios de `C`.
28. Tocar el extra abre `EjercicioPage` con `exercise` = `E`, `series` = las que faltan, descanso y
    `rir_objetivo` de `E`, y `rutinaId` = `C`.
29. Completar `C` no depende del extra; al terminar el extra, el contador de `C` no pasa a «6 de 5».
30. Sin conexión, el extra se puede hacer con los datos de la precarga y sus series van a la cola.

---

## 7. Riesgos

1. **Datos de músculo incompletos o heterogéneos:** si la mayoría de ejercicios no tienen `musculo`, el
   déficit dice poco. No lo puedo saber sin la consulta de 1.2 (D1 y D2 pendientes).
2. **#21:** unir `training_logs` con `rutina_ejercicios` por id puede contar series de un ejercicio del
   catálogo con el mismo id. Mitigación aprobada (D12): contar solo filas cuyo `nombre_ejercicio`
   coincide (normalizado) con el del ejercicio de rutina, como el historial por nombre
   (`clave_nombre`, `training_logs.py:378`).
3. **Borrar y recrear un ejercicio** (no hay edición) cambia su id: las series ya hechas en la vuelta
   quedan huérfanas y el déficit sube de golpe.
4. **Objetivo de la vuelta abierta no congelado:** cambiar las series de un ejercicio a mitad de vuelta
   cambia el déficit de rutinas ya hechas. Las cerradas sí quedan congeladas (D7).
5. **Estimación de fechas futuras** con «una rutina por día»: si entrenas dos rutinas el mismo día o
   descansas de más, la comprobación hacia delante falla en un sentido u otro. Se recalcula cada vez
   que abres la rutina, así que el error no se acumula.
6. **Resolución de un día:** dos sesiones el mismo día (mañana y tarde) con el mismo músculo no se
   pueden separar por horas.
7. **Sesión más larga:** un ejercicio entero de más alarga la sesión de `C`. Tope por músculo (P1) y
   que sea solo sugerencia.
8. **Músculos de una sola rutina:** con D4 no hay dónde recuperarlos; su déficit siempre se pierde
   (sección 4).
9. **Marca del extra en `C`** (3.5): si 2b no la separa, el contador de `C` se descuadra.
10. **Rendimiento:** `GET /ciclo` ya hace varias consultas y está en la precarga, con Render en frío.
    Las filas de una vuelta son pocas; hay que hacerlo con una consulta por tabla, no por ejercicio.
11. **Una rutina entera saltada no tiene ventana** con el modelo actual (1.1); aceptado en D3.

---

## 8. Decisiones

### 8.1 Estado (15-12-2026)

- **D1. Músculo por ejercicio** — **pendiente** de la consulta de 1.2. Propuesta: usar
  `rutina_ejercicios.musculo` tal cual (uno, el principal); los ejercicios sin músculo quedan fuera y se
  listan como «sin músculo».
- **D2. Normalización** — **pendiente** de la consulta de 1.2. Propuesta: agrupar en minúsculas, sin
  tildes ni espacios sobrantes; la lista cerrada en el formulario, en un PR aparte.
- **D3. Rutina no hecha** — **aprobada:** su déficit se pierde al cerrarse la vuelta; «saltar esta
  rutina» queda fuera.
- **D4. Qué se ofrece** — **cambiada:** si una rutina pendiente trabaja el músculo, se ofrece el
  ejercicio que faltó, entero, como ejercicio extra de esa sesión, sin editar la rutina (3.2). Si
  ninguna pendiente trabaja ese músculo, se pierde.
- **D5. Descanso mínimo** — **aprobada:** 2 días de calendario para todos los músculos, hacia atrás con
  fechas reales y hacia delante con «una rutina por día».
- **D6. Series de más** — **aprobada:** no generan crédito para otro músculo ni para otra vuelta.
- **D7. Objetivo por vuelta** — **aprobada:** la vuelta abierta, con los valores actuales; al cerrar, se
  congela en la foto JSON de `vueltas.rutinas` porque el resumen de series perdidas (D10) sí se hace.
- **D8. Topes por sesión** — **aprobada** (+2 por ejercicio, +3 por músculo); su lectura con el nuevo D4
  está en P1.
- **D9. Dónde se calcula** — **aprobada:** en el servidor, en `GET /ciclo` y la precarga; el cliente
  suma la cola; `VERSION_CACHE` subido.
- **D10. Lo no recuperado se pierde** — **aprobada**, con series perdidas por músculo en el resumen.
- **D11. Sin cambio de esquema en la fase 2** — **aprobada.**
- **D12. Atribución con #21** — **aprobada:** solo cuentan las series cuyo `nombre_ejercicio`
  normalizado coincide con el del ejercicio de rutina.
- **D13. Issue** — creada: #53.

### 8.2 Puntos nuevos por confirmar

- **P1. Topes con el nuevo D4:** el extra lleva todas las series que le faltan a `E` (sin el «+2 por
  ejercicio», que con D4 ya no tiene a qué aplicarse); se mantiene **+3 series de `M` por sesión**; un
  extra pasa entero a la siguiente candidata si no cabe, y solo se parte si a `E` le faltan más de 3
  (3.2).
- **P2. Mismo ejercicio en la candidata:** si `C` ya tiene un ejercicio con el mismo nombre normalizado
  que `E`, no se ofrece ahí; se prueba la siguiente candidata (3.2).
- **P3. Vueltas cerradas antes de 2a:** sin ejercicios en su foto → series perdidas «sin dato», sin
  recalcular con los valores actuales (5).
- **P4. Alcance de 2a:** entiendo «el déficit por músculo en el resumen de la vuelta» como las dos
  cosas: el déficit en curso de la vuelta que se ve **y** las series perdidas por músculo en el resumen
  de la vuelta anterior. Si solo quieres lo segundo, 2a queda más pequeño (sin `volumen` en la vuelta
  abierta).

---

## 9. Fase 2 en dos PR

Una rama y un PR por entrega, commits pequeños, CI en verde y sin fusionar sin preguntarte.

### 9.1 PR 2a — déficit por músculo en el resumen de la vuelta (sin sugerencias)

- **Requisitos para empezar:** D1 y D2 decididas (consulta de 1.2) y P3 y P4 confirmados.
- **Backend:** cálculo de 2.1–2.3 en `app/services/ciclo.py` (objetivo, hecho con la atribución de
  2.2 y D12, déficit); `volumen` (`musculos`, `sin_musculo`) en `GET /ciclo` y en la precarga;
  ejercicios en la foto de `_foto` al cerrar (D7); `series_perdidas` en `_resumen_anterior`.
- **Frontend:** tipos nuevos; `combinarCiclo()` suma la cola de series al `hecho`; el resumen de la
  vuelta muestra el déficit por músculo y las series perdidas; `VERSION_CACHE` subido.
- **Pruebas:** 6.1.
- **Sin** sugerencias, sin bloque «Para recuperar», sin cambios en `EjercicioPage`.
- Sirve por sí solo: ves qué músculos se quedan cortos en cada vuelta, y con datos reales se pueden
  ajustar P1 y D5 antes de 2b.

### 9.2 PR 2b — sugerencias (después de fusionar 2a)

- **Requisitos:** 2a fusionado y comprobado en el iPhone; P1 y P2 confirmados.
- **Backend:** candidatas (3.1), elección del extra (3.2), descanso mínimo (3.3) y topes;
  `volumen.sugerencias`.
- **Frontend:** bloque «Para recuperar» en el detalle de `C`, apertura de `EjercicioPage` con los datos
  de `E` (3.5), marca del extra separada de las de `C`.
- **Pruebas:** 6.2.

---

## 10. Lo que no pude verificar leyendo el código

- Qué músculos tienen tus ejercicios reales y cómo están escritos (necesita la consulta de 1.2 en Neon).
- Si hay registros en `training_logs` con `ejercicio_id` del catálogo que choquen con ids de rutina
  (#21): depende de los datos.
- Cuántas filas antiguas tienen `series > 1` (anteriores a #20): depende de los datos.
- El comportamiento en el iPhone de la interfaz de sugerencias: no existe todavía.
