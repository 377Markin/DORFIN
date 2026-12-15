# Volumen por vuelta y recuperación de series perdidas — Fase 1 (diagnóstico)

**Objetivo:** saber, por ejercicio, cuántas series efectivas faltan en la vuelta actual respecto a lo
planificado y sugerir dónde recuperarlas en lo que queda de esa misma vuelta (en otra rutina pendiente
que tenga el mismo ejercicio), respetando un descanso mínimo.

**Estado:** revisado el 15-12-2026 (hora de Colombia), dos veces. Tras la consulta de 1.2 en Neon
(el campo `musculo` guarda rangos de repeticiones, no músculos), **la unidad pasa a ser el ejercicio**,
no el músculo: D1, D2 y D4 cambiadas; P1, P3 y P4 aprobados; P2 invertido. Aprobadas D3, D5, D6, D7,
D9, D10, D11 y D12. Quedan por confirmar P5 y P6 (sección 8.2). La fase 2 va en dos PR, 2a y 2b
(sección 9). Diagnóstico leído sobre `main` en `c0601fe` (worktree `docs/ideas-fase1`); sin código, sin
consultas a Neon por mi parte y sin cambios de esquema.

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
SQL Editor de Neon si quieres saberlo antes de decidir D1 y D2 (ya ejecutada, ver el resultado debajo):

```sql
SELECT r.dia, r.nombre AS rutina, re.id, re.nombre, re.musculo, re.series
FROM rutina_ejercicios re JOIN routines r ON r.id = re.rutina_id
WHERE r.usuario_id = 1
ORDER BY r.dia, r.id, re.id;
```

**Resultado (15-12-2026, consulta ejecutada por ti en Neon):** en tus 27 ejercicios, `musculo`
contiene rangos de repeticiones («6-8 reps», «9-12»), no músculos. Ninguno tiene músculo. Por eso la
fase 2 trabaja **por ejercicio** (D1) y el campo de músculo real queda como mejora futura (5.1).

**¿Hace falta cambio de esquema?** *(Escrito antes del resultado; con D1 por ejercicio, no hace falta.)*
Para un músculo principal por ejercicio y las series objetivo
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
  pueden atribuir a un músculo. (Con D1 por ejercicio sí cuentan, por su nombre: 2.2.)
- **El volumen actual** de Perfil es kg (peso × reps) por semana L–D (`semanas_de_volumen`,
  `training_logs.py:76-94`). No es por vuelta ni por músculo, y no se toca.
- **Vueltas congeladas:** `vueltas.rutinas` es un JSON de texto con `{rutina_id, nombre, posicion,
  tipo}` al cerrar (`_foto`, `ciclo.py:130-134`). No incluye los ejercicios ni sus series.

---

## 2. Cómo calcular el déficit por ejercicio

**La unidad es el ejercicio** (D1, nueva): un ejercicio es su **nombre normalizado** (D2, nueva):
minúsculas, sin tildes y sin espacios sobrantes (al principio, al final y repetidos). «Pec deck » y
«pec deck» son el mismo. El campo `musculo` no se usa en la fase 2 (1.2). El mismo ejercicio puede estar
en varias rutinas: p. ej. «Elevación lateral en polea» en Empuje y en Brazo, o «Pec deck» en Empuje y
en Pecho y espalda.

Para la vuelta visible `V` (la de `ciclo_actual`) y un ejercicio `E` (nombre normalizado):

### 2.1 Objetivo

```
objetivo(V, E) = Σ series de los rutina_ejercicios con nombre normalizado E
                 de las rutinas de entreno que CUENTAN en V
```

- **Cuentan** las rutinas **hechas** en V y la rutina **en curso**: la que tiene series registradas hoy
  en V aunque aún no esté completada. Sin la regla de «en curso», al hacer en Brazo sus propias series
  de Elevación lateral, esas series contarían como hecho sin que su objetivo contara, y el déficit de
  Empuje parecería recuperado antes de hacer las series de más.
- Una rutina pendiente sin series hoy no tiene déficit: simplemente toca más adelante. Una rutina
  `no_hecha` (cierre por repetición) no tiene ventana (D3); sus series se cuentan como perdidas en el
  resumen (sección 4).
- `series` se lee de `rutina_ejercicios`: los valores **actuales** en la vuelta abierta y los de la foto
  congelada en las cerradas (D7, sección 5).

### 2.2 Hecho

```
hecho(V, E) = número de series efectivas registradas en V con nombre_ejercicio normalizado = E
```

- Se cuenta **por nombre** (`training_logs.nombre_ejercicio`, que se guarda al registrar,
  `_get_nombre_ejercicio` en `training_logs.py:24-35`), no por `ejercicio_id`. Así:
  - las series de un ejercicio borrado siguen contando (conservan el nombre, `rutina_ejercicios.py:84-86`);
  - el choque de ids de #21 no afecta: un id del catálogo que coincida con uno de rutina no aporta series
    a otro nombre (D12);
  - las series de Elevación lateral hechas en Brazo cuentan para el mismo `E` que las de Empuje, que es
    lo que hace funcionar la recuperación (3.2).
- Filas sin `nombre_ejercicio` (anteriores a que existiera la columna) no cuentan. Las vueltas existen
  desde el 13-12-2026 y las series desde entonces llevan nombre; no he comprobado en los datos que no
  haya ninguna sin él (sección 10).
- Una fila de `training_logs` = 1 serie si `series = 1` (lo que manda la PWA desde #20). Para filas
  antiguas con `series > 1` o reps «10,8,6», contar `max(series, nº de reps)` como hace
  `volumen_registro` (`training_logs.py:52-62`).
- **Qué filas son de V:** las de fechas entre el inicio de V y `hasta` (como `fechas_series` en
  `ciclo_actual`, `ciclo.py:346-355`). Excepción: el día del cierre `completa` puede tener filas de dos
  vueltas (`_se_queda_tras_el_cierre`, `ciclo.py:83-90`). Ese día, una fila va a la vuelta de la rutina
  de su `ejercicio_id` (`rutina_ejercicios.rutina_id` → su `dias_completados` de esa fecha); si el id ya
  no existe, a la vuelta cerrada.
- `ejercicio_id = 0` (descanso) nunca cuenta.
- Las series que estén en la cola del teléfono y aún no subidas se suman en el cliente (`cuerpo` de
  `series_pendientes` + el `nombre` de la cola, `cola.ts:62-71`), como ya hace `combinarCiclo()` con los
  completados.

### 2.3 Déficit

```
déficit(V, E) = max(0, objetivo(V, E) − hecho(V, E))
```

- Las series de más de un ejercicio **no** generan crédito para otro ejercicio ni para otra vuelta (D6).
  Dentro del mismo ejercicio sí se suman todas las sesiones de la vuelta (es como funciona la
  recuperación).
- Si repites una rutina a medias otro día, las dos sesiones suman: puede quedar `hecho > objetivo`
  (volumen real hecho; no es un error).
- Ejemplo: Empuje hecha con Elevación lateral en polea (3 series) a 1 serie → objetivo 3, hecho 1,
  déficit 2. Brazo, pendiente, también tiene Elevación lateral en polea (3): ahí se ofrecen +2 (3.2).
  Al empezar Brazo: objetivo 3 + 3 = 6; al terminar sus 3 + las 2 de más: hecho 6, déficit 0.

---

## 3. Regla de sugerencia

### 3.1 Candidatas

Las rutinas **pendientes** de la vuelta abierta, en orden desde `siguiente`, de entreno (los descansos
no), más la rutina **en curso** (2.1) si aún no está completada. Es exactamente lo que queda de la
vuelta. Si la vuelta está cerrada (se ve el día del cierre) no hay candidatas.

### 3.2 Dónde se suman las series (D4, reemplazada el 15-12)

**Solo en una rutina pendiente que ya tenga ese mismo ejercicio** (mismo nombre normalizado). Se
**suman series a ese ejercicio**, sin duplicarlo ni añadir ejercicios. Es el caso principal, no una
excepción (P2 invertido). Ejemplos de tus rutinas: Elevación lateral en polea (Empuje y Brazo); Pec deck
(Empuje y Pecho y espalda).

Para cada ejercicio `E` con déficit:

1. **Dónde:** la primera candidata `C` (3.1), en orden desde `siguiente`, que **tenga `E`** y cumpla el
   descanso mínimo (3.3).
2. **Cuánto:** `min(déficit(V, E), 3)`: tope de **+3 series por ejercicio y sesión** (P1, aprobado;
   sustituye al tope por músculo). Tus ejercicios tienen como mucho 4 series.
3. **Si queda déficit** después del tope, el resto se ofrece en la siguiente candidata que tenga `E`.
4. **Si ninguna candidata tiene `E`:** se pierde (3.4). Nunca se añade `E` a una rutina que no lo
   tiene.
5. **Cómo se registra:** son series del ejercicio `E` de `C`, con su `ejercicio_id` y su nombre: cuentan
   en 2.2 por el nombre. `rutina_ejercicios` no cambia.
6. Si `C` tiene `E` dos veces (mismo nombre normalizado, dos filas), las series se suman a la primera.

### 3.3 Descanso mínimo por ejercicio

Con resolución de un día (1.4); D5 aprobada, ahora por ejercicio:

- **Hacia atrás:** días desde la última fecha con series de `E` (servidor + cola) ≥ 2. Se comprueba
  **el día en que abres la rutina**, con fechas reales, no con una estimación.
- **Hacia delante:** la sesión no debe quedar a menos de 2 días de la siguiente vez que toque `E`
  según el plan. Como las fechas futuras no se conocen, se estima con «una rutina por día» (los
  descansos cuentan como un día): distancia = posiciones entre `C` y la próxima rutina con `E`, en esta
  vuelta o, si no hay, en la siguiente.
- Como `C` ya tiene `E` en el plan, el plan ya separa esas sesiones; la comprobación sobre todo evita
  ofrecer series de más cuando el orden real se ha apretado (p. ej. Empuje ayer y Brazo hoy).

### 3.4 Si no hay hueco

Ninguna candidata tiene `E`, ninguna cumple 3.3 o el déficit no cabe en los topes → **se pierde** (D10,
sección 4). Queda en el resumen de la vuelta al cerrarse: «Elevación lateral en polea: 2 series sin
recuperar». No se arrastra.

### 3.5 Cómo se vería (solo para orientar; la interfaz se diseña en 2b)

- **En el detalle de `C`**, en la fila del ejercicio, junto a «3 series»
  (`RutinaDetailPage.tsx:404-406`): «+2 para recuperar». No hay bloque aparte ni ejercicio nuevo: el
  contador de ejercicios de `C` no cambia (el problema de «6 de 5» de la versión anterior desaparece).
- **Al tocarlo**, `handleEjercicioClick` (`RutinaDetailPage.tsx:197-224`) pasa en `location.state` sus
  series de siempre y, aparte, `extra` = las de recuperación. Hoy `EjercicioPage` toma el total de
  `location.state.series` al empezar (`EjercicioPage.tsx:184`, `:254`) y marca el ejercicio como hecho
  al llegar a ese total (`allDone`, `:240`). Propuesta (**P5**, pendiente):
  - el ejercicio se marca **hecho al terminar sus series propias**, como hoy; completar el día no depende
    de las series de más;
  - después, «+2 series para recuperar» con «Hacer» o «Terminar»; si se hacen, son series normales
    (cola, `id_cliente`, mismo `ejercicio_id`);
  - `rir_objetivo` de las series de más: el de la última serie propia;
  - la copia del ejercicio en curso (#20) guarda el `extra` con `total_series`, para reanudarlo igual.
  Si `extra` se sumara sin más a `series`, el ejercicio no se marcaría hecho hasta hacer también las de
  más, y saltárselas obligaría a marcarlo a mano.
- **«La última vez»** ya se busca por nombre (`porNombre` en `resolverUltimaVez`,
  `src/lib/ultimaVez.ts`), así que la sesión con series de más se ve como una sesión normal de `E`.
- **Sin red:** la precarga ya trae los ejercicios de todas las rutinas (`GET /rutinas/precarga`) y el
  servidor manda las sugerencias dentro de `ciclo`; la cola de series se suma en el cliente.
- Es una **sugerencia**: si no haces las series de más, el déficit sigue y la siguiente candidata que
  tenga `E` las vuelve a ofrecer. No hace falta guardar «aceptada»: lo hecho ya está en `training_logs`
  y el cálculo de 2.2 lo recoge.

---

## 4. «Lo no recuperado se pierde y no se arrastra» (D10, aprobada)

**Decidido:** se pierde y no se arrastra, con las series perdidas por ejercicio en el resumen de la
vuelta.

| A favor | En contra |
|---|---|
| Coincide con tu definición: la ventana termina donde empieza la vuelta siguiente. | Una vuelta mala (enfermedad, viaje) deja ejercicios por debajo de lo planificado sin compensación. |
| Sin estado que crezca: el déficit de cada vuelta sale de sus propios datos; nada que guardar ni migrar. | Con D4 solo se recupera un ejercicio que esté en otra rutina: los que solo están en una rutina siempre se pierden. |
| Evita sesiones infladas: arrastrar suma déficit sobre una vuelta ya completa y empuja hacia volumen basura y peor recuperación. | Se pierde información útil si no se muestra (ver mitigación). |
| Fácil de probar y de explicar. | — |

**Mitigación (parte de 2a):** el resumen de la vuelta anterior (`_resumen_anterior`,
`ciclo.py:274-286`, que ya muestra «no hechas» y «no registrados») añade «series perdidas por
ejercicio», incluidas las de rutinas `no_hecha`. Así queda constancia sin arrastrarlas.

**Alternativas descartadas por ahora:** arrastrar todo (crece sin límite); arrastrar con tope a la
primera sesión de la vuelta siguiente (más estado y choca con la definición de ventana). Se pueden
retomar si al usarlo ves que siempre pierdes lo mismo.

---

## 5. Efecto en el modelo de datos

**Ningún cambio de esquema en la fase 2 (D11, aprobada).**

- Objetivo: `rutina_ejercicios.nombre` y `series`, columnas existentes. `musculo` no se usa.
- Hecho: `training_logs.nombre_ejercicio` y `fecha`, existentes.
- Vueltas y rutinas hechas: `vueltas` y `dias_completados` existentes.
- La sugerencia no se guarda: se calcula al pedirla.
- La normalización del nombre (D2) se hace al calcular; no se reescribe ningún nombre en Neon.

**Cálculo en el servidor (D9, aprobada)**, como `ciclo_actual`: un campo nuevo `volumen` dentro de
`GET /ciclo` (y por tanto de la precarga, para tenerlo sin red) y `series_perdidas` dentro de
`anterior`. El cliente suma la cola encima. **Cambia la forma de una respuesta guardada:** hay que subir
`VERSION_CACHE` (`src/lib/cacheConsultas.ts:25`; la prueba de `HUELLA_API` lo recuerda). Forma
orientativa:

    volumen: {
      ejercicios: [{ clave, nombre, objetivo, hecho, deficit }],          // clave = nombre normalizado
      sugerencias: [{ rutina_id, ejercicio_id, clave, extra }]           // solo en 2b
    }
    anterior.series_perdidas: [{ clave, nombre, series }] | null        // null = sin dato (P3)

**Congelar el objetivo al cerrar (D7, aprobada, en 2a):** al cerrar una vuelta, la foto JSON de
`vueltas.rutinas` (`_foto`, `ciclo.py:130-134`) añade los ejercicios de cada rutina: `{id, nombre,
series}`. Es texto JSON en una columna que ya existe: **sin DDL** ni SQL en Neon. La vuelta abierta se
sigue calculando con los valores actuales.

- Vueltas **cerradas antes de 2a** (sin ejercicios en la foto): «sin dato» (`series_perdidas: null`),
  sin recalcular con los valores actuales (**P3, aprobado**).
- `combinarCiclo()` (`lib/ciclo.ts`) cierra vueltas en el cliente con la cola; su resumen no tiene foto
  de ejercicios hasta que responda el servidor: «sin dato» mientras tanto.

### 5.1 Mejora futura, fuera de esta fase: un campo de músculo real

Con su propio documento en `docs/arquitectura/` antes de tocar nada. Incluiría:

- **Cambio de esquema:** un campo de músculo de verdad (y, si se quiere, músculos secundarios), con el
  SQL para Neon, respaldo previo y tu aprobación.
- **Endpoint de edición** de un ejercicio de rutina sin cambiar su `id` (hoy solo hay crear y borrar,
  1.2).
- **Rellenar tus ejercicios** con su músculo.
- Después, el déficit y las sugerencias podrían pasar a ser por músculo (la versión anterior de este
  documento).

**Pregunta abierta, sin respuesta tuya todavía: ¿usas `musculo` para las repeticiones a propósito?**

- `RutinaEjercicio` no tiene ningún campo para el rango de repeticiones objetivo
  (`app/models/rutina_ejercicio.py`: `nombre`, `musculo`, `descripcion`, `series`, `descanso`,
  `rir_objetivo`).
- La tarjeta del ejercicio muestra `musculo` delante de las series (`{ej.musculo} · {ej.series} series`,
  `RutinaDetailPage.tsx:404-406`), así que hoy se ve «6-8 reps · 4 series».
- **Hipótesis (sin confirmar):** usaste `musculo` para guardar las repeticiones objetivo porque es el
  campo de texto que la tarjeta muestra junto a las series.
- **Si se confirma:** un campo propio de repeticiones objetivo sería una mejora aparte, que iría junto
  con la del músculo real (mismo documento futuro, mismo cambio de esquema y mismo endpoint de edición).
  Hasta entonces no se toca `musculo`: la fase 2 no lo lee ni lo escribe.

---

## 6. Pruebas necesarias

Todas con SQLite y un usuario ficticio, o con `vitest`. Cada corrección con su prueba que falla antes y
pasa después, como pide CLAUDE.md.

### 6.1 PR 2a — déficit por ejercicio en la vuelta y series perdidas en el resumen

Backend (`tests/`):

1. Déficit 0 con todas las series hechas; déficit correcto con un ejercicio a medias.
2. Ejercicio marcado a mano sin series → déficit = sus series objetivo.
3. Normalización (D2): «Pec deck », «pec  deck» y «Pec Deck» son el mismo ejercicio; «Elevación» y
   «Elevacion» también.
4. El mismo ejercicio en dos rutinas: con las dos hechas, objetivo = suma de las dos; series hechas en
   cualquiera de ellas cuentan para el mismo ejercicio.
5. Rutina en curso (series hoy, sin completar): su objetivo cuenta desde la primera serie (2.1).
6. Series de más de un ejercicio no reducen el déficit de otro (D6).
7. Rutina pendiente sin series hoy no genera déficit; una `no_hecha` tras cierre por repetición cuenta
   sus series como perdidas en el resumen (D3).
8. Atribución el día de un cierre `completa` con un entreno de la vuelta siguiente esa misma fecha (va a
   la vuelta correcta por rutina + fecha).
9. Ejercicio borrado: sus series siguen contando por nombre; si su rutina ya no lo tiene, no aporta
   objetivo.
10. D12 / #21: una serie con un `ejercicio_id` que coincide con el de un ejercicio de rutina pero con
    otro `nombre_ejercicio` no cuenta para él.
11. `ejercicio_id = 0` nunca cuenta; filas sin `nombre_ejercicio` no cuentan; filas antiguas con
    `series > 1` o reps «10,8,6» cuentan bien.
12. Al cerrar una vuelta, la foto de `vueltas.rutinas` incluye los ejercicios con `nombre` y `series`;
    cambiar después las series de un ejercicio no cambia `series_perdidas` de esa vuelta (D7).
13. Vuelta cerrada con foto antigua (sin ejercicios) → `series_perdidas: null` (P3).
14. Una serie subida tarde con fecha de una vuelta cerrada cambia sus `series_perdidas` (se calculan al
    leer, no se guardan).
15. `musculo` con cualquier valor («6-8 reps») no cambia nada (D1).
16. Regresión: `GET /ciclo` y la precarga devuelven lo mismo que hoy más los campos nuevos.

Frontend (`vitest`):

17. La cola de series suma al `hecho` por nombre normalizado antes de subir; al subir no se cuenta dos
    veces (mismo `id_cliente`).
18. Sin conexión, con la copia guardada de la precarga, se ve el mismo déficit.
19. El resumen muestra el déficit de la vuelta en curso y las series perdidas de la anterior por
    ejercicio (P4), y «sin dato» con `null`.
20. `VERSION_CACHE` subido (prueba de `HUELLA_API`).

### 6.2 PR 2b — sugerencias: series de más en el mismo ejercicio de una rutina pendiente

Backend:

21. Empuje hecha con Elevación lateral en polea a 1 de 3 y Brazo pendiente con «Elevación lateral en
    polea » (espacio al final) → sugerencia en Brazo: +2 en su ejercicio (`ejercicio_id` de Brazo).
22. Ninguna rutina pendiente tiene el ejercicio → sin sugerencia; al cerrar la vuelta queda como
    perdido.
23. Una pendiente que no tiene el ejercicio nunca recibe series de más, aunque sea la siguiente.
24. Tope (P1): déficit de 4 → +3 en la primera candidata que lo tiene y +1 en la siguiente; si no hay
    siguiente, 1 se pierde.
25. Descanso mínimo (D5): candidata descartada si la última serie del ejercicio fue ayer; aceptada a los
    2 días; descartada hacia delante si la siguiente rutina con el ejercicio está pegada; pasa a la
    siguiente candidata.
26. `hoy` con `X-Zona-Horaria`: a las 20:00 de Colombia (01:00 UTC del día siguiente) el descanso
    mínimo se cuenta con el día de Colombia.
27. Hacer las series de más baja el déficit y la sugerencia desaparece; hacer solo las propias de `C`
    no la quita (regla de «en curso», 2.1).
28. `C` con el ejercicio dos veces → las series de más van a la primera fila.
29. Vuelta cerrada (la que se ve el día del cierre) → `sugerencias` vacía.

Frontend:

30. La fila del ejercicio en `C` muestra «+N para recuperar»; el número de ejercicios de `C` no cambia.
31. `EjercicioPage` recibe `series` (las propias) y `extra` aparte; el ejercicio se marca hecho al
    terminar las propias (P5) y completar el día no depende de las de más.
32. Las series de más se registran con el `ejercicio_id` de `C` y van a la cola; «Terminar» sin hacerlas
    no registra nada.
33. Reanudar (#20) conserva el `extra`.
34. Sin conexión, las sugerencias de la copia guardada se ven y se pueden hacer.

---

## 7. Riesgos

1. **Nombres distintos para el mismo ejercicio** («Pec deck» y «Pec-deck», o con otra palabra): la
   normalización de D2 no los une; se tratarían como ejercicios distintos y no habría dónde recuperar.
   Solo se ve con tus datos; renombrar desde la app no existe (no hay edición).
2. **Renombrar = borrar y crear:** cambia el nombre de las series nuevas; las de la vuelta con el
   nombre viejo ya no cuentan para el nuevo.
3. **Ejercicios que solo están en una rutina:** con D4 nunca tienen dónde recuperarse; su déficit
   siempre se pierde (sección 4). Con tus rutinas, la mayoría de ejercicios pueden estar en este caso.
4. **Objetivo de la vuelta abierta no congelado:** cambiar las series de un ejercicio a mitad de vuelta
   cambia el déficit de rutinas ya hechas. Las cerradas sí quedan congeladas (D7).
5. **Estimación de fechas futuras** con «una rutina por día»: si entrenas dos rutinas el mismo día o
   descansas de más, la comprobación hacia delante falla en un sentido u otro. Se recalcula cada vez
   que abres la rutina, así que el error no se acumula.
6. **Resolución de un día:** dos sesiones el mismo día (mañana y tarde) del mismo ejercicio no se pueden
   separar por horas.
7. **Sesión más larga y fatiga:** hasta +3 series en un ejercicio que ya hace 3–4. Tope de P1 y que sea
   solo sugerencia.
8. **Marcado del ejercicio con series de más** (P5): si se suman al total sin separarlas, el ejercicio
   no se marca hecho hasta hacerlas todas.
9. **Rendimiento:** `GET /ciclo` ya hace varias consultas y está en la precarga, con Render en frío.
   Las filas de una vuelta son pocas; hay que hacerlo con una consulta por tabla, no por ejercicio.
10. **Una rutina entera saltada no tiene ventana** con el modelo actual (1.1); aceptado en D3.

---

## 8. Decisiones

### 8.1 Estado (15-12-2026)

- **D1. Unidad** — **cambiada:** el **ejercicio**, identificado por su nombre normalizado. `musculo` no
  se usa en la fase 2 (en tus 27 ejercicios contiene rangos de repeticiones, no músculos). Déficit y
  sugerencias son por ejercicio.
- **D2. Normalización** — **cambiada:** del nombre del ejercicio: minúsculas, sin tildes, sin espacios
  sobrantes. Sin cambio de esquema.
- **D3. Rutina no hecha** — **aprobada:** sin ventana; sus series cuentan como perdidas al cerrar.
- **D4. Dónde se recupera** — **reemplazada:** solo en una rutina pendiente que ya tenga ese mismo
  ejercicio; se suman series a ese ejercicio, sin duplicarlo. Si ninguna pendiente lo tiene, se pierde.
- **D5. Descanso mínimo** — **aprobada:** 2 días de calendario, ahora por ejercicio, hacia atrás con
  fechas reales y hacia delante con «una rutina por día».
- **D6. Series de más** — **aprobada:** no generan crédito para otro ejercicio ni para otra vuelta.
- **D7. Objetivo por vuelta** — **aprobada:** vuelta abierta con los valores actuales; al cerrar, se
  congela en la foto JSON de `vueltas.rutinas`.
- **D8. Topes** — sustituida por P1.
- **D9. Dónde se calcula** — **aprobada:** en el servidor, en `GET /ciclo` y la precarga; el cliente
  suma la cola; `VERSION_CACHE` subido.
- **D10. Lo no recuperado se pierde** — **aprobada**, con series perdidas por ejercicio en el resumen.
- **D11. Sin cambio de esquema en la fase 2** — **aprobada.**
- **D12. Atribución con #21** — **aprobada;** con D1 queda resuelta por construcción: se cuenta por
  `nombre_ejercicio`.
- **D13. Issue** — #53.
- **P1. Tope** — **aprobado:** +3 series por ejercicio y sesión (sustituye al tope por músculo).
- **P2. Mismo ejercicio en la candidata** — **invertido:** es el caso principal (D4).
- **P3. Vueltas cerradas antes de 2a** — **aprobado:** «sin dato».
- **P4. Alcance de 2a** — **aprobado:** las dos cosas (déficit de la vuelta en curso y series perdidas
  de la anterior), por ejercicio.

### 8.2 Puntos por confirmar

- **P5. Series de más en `EjercicioPage`** (3.5): el ejercicio se marca hecho al terminar sus series
  propias; las de más se ofrecen después, con «Hacer» o «Terminar», con el RIR de la última serie
  propia. *Propuesta: sí.* Se decide antes de 2b; no afecta a 2a.
- **P6. Rutina en curso** (2.1): su objetivo cuenta desde su primera serie de hoy, aunque aún no esté
  completada. *Propuesta: sí;* sin ella la sugerencia desaparece antes de tiempo. Afecta a 2a.
- **Pregunta abierta, sin respuesta todavía** (5.1): `rutina_ejercicios` no tiene campo para el rango
  de repeticiones objetivo; la hipótesis es que usaste `musculo` para eso. Si se confirma, un campo
  propio de repeticiones sería una mejora aparte, junto con la del músculo real. No bloquea la fase 2.

---

## 9. Fase 2 en dos PR

Una rama y un PR por entrega, commits pequeños, CI en verde y sin fusionar sin preguntarte.

### 9.1 PR 2a — déficit por ejercicio en la vuelta y series perdidas en el resumen (sin sugerencias)

- **Requisitos para empezar:** este documento aprobado, con P6.
- **Backend:** cálculo de 2.1–2.3 en `app/services/ciclo.py` (normalización, objetivo con hechas + en
  curso, hecho por nombre, déficit); `volumen.ejercicios` en `GET /ciclo` y en la precarga; ejercicios
  en la foto de `_foto` al cerrar (D7); `series_perdidas` en `_resumen_anterior`.
- **Frontend:** tipos nuevos; `combinarCiclo()` suma la cola de series al `hecho`; el resumen muestra
  el déficit de la vuelta en curso y las series perdidas de la anterior; `VERSION_CACHE` subido.
- **Pruebas:** 6.1.
- **Sin** sugerencias y sin cambios en `RutinaDetailPage` (salvo el resumen) ni en `EjercicioPage`.
- Sirve por sí solo: ves qué ejercicios se quedan cortos en cada vuelta y cuáles se pierden siempre
  (riesgo 3), y con datos reales se pueden ajustar P1 y D5 antes de 2b.

### 9.2 PR 2b — sugerencias (después de fusionar 2a)

- **Requisitos:** 2a fusionado y comprobado en el iPhone; P5 confirmado.
- **Backend:** candidatas (3.1), elección (3.2), descanso mínimo (3.3) y tope;
  `volumen.sugerencias`.
- **Frontend:** «+N para recuperar» en la fila del ejercicio de `C`; `extra` en `location.state`;
  `EjercicioPage` y la copia del ejercicio en curso con las series de más (P5).
- **Pruebas:** 6.2.

---

## 10. Lo que no pude verificar leyendo el código

- Si hay series en las vueltas sin `nombre_ejercicio` (2.2): depende de los datos.
- Si dos de tus ejercicios son el mismo con nombres que la normalización no une (riesgo 1): necesita
  mirar tus 27 nombres.
- Cuántas filas antiguas tienen `series > 1` (anteriores a #20): depende de los datos.
- El comportamiento en el iPhone de la interfaz de sugerencias: no existe todavía.
