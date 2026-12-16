# Mesociclo: cuándo termina, cómo empezar otro y qué medidas se ven (#49)

Estado: **diagnóstico y propuesta, para aprobar**. Sin código ni ramas hasta que decidas (sección 8).

Contexto: tu mesociclo activo es el **id 5** (inicio 2026-07-15, 4 semanas, semanal; mesociclo.md,
2.2). Hoy, 13-12-2026, es el **día 152**: `differenceInWeeks` da 21, así que sería la semana 22. El
ciclo terminó por tiempo el **11-08-2026** (día 28).

Relacionado: `docs/arquitectura/mesociclo.md` (#19: propuestas P1 frecuencia mensual real y P2 ver
mesociclos anteriores) y `docs/arquitectura/perfil.md` (1.4 y 9.3: grasa corporal en el servidor).

---

## 1. Diagnóstico: cada punto, confirmado

### 1.1 Semanas 1–3 vacías y la 4 en verde como «actual»

- `MesocicloPage.tsx:664`:
  `currentWeek = Math.min(differenceInWeeks(hoy, inicio) + 1, duracionSemanas)`. Con 22 → **4**. La
  pantalla no sabe que el ciclo terminó: solo deja de contar en la última semana.
- `renderSemanas` (`:846-905`) solo distingue cuatro estados: con medidas, actual y abierta
  (`esCurrent && puede`, círculo verde grande), abierta (`puede`, borde gris) y bloqueada (candado).
  Las semanas 1–3 ya pasaron, pero salen como **abiertas**, igual que una semana futura recién
  desbloqueada. No hay ningún estado de **pasada sin registrar**.
- La cabecera dice «Sem 4 • Mes 1» (`:974`) y «Día 152» (`:997`) a la vez.

### 1.2 No se puede crear un mesociclo nuevo

- «Crear mesociclo» solo aparece cuando `!meso` (`:931-941`).
- El banner «¡CICLO COMPLETADO!» y «¿Qué sigue?» (`:945-956`) dependen de `cicloTerminado`
  (`:667-669`): `semanasRegistradas = historial_medidas.length`,
  `progress = semanasRegistradas / duracion`, terminado si `progress >= 100`. Es decir, **solo**
  cuando hay tantas instantáneas como semanas. El tiempo no cuenta.
- Además, «¿Qué sigue?» (`:1268-1318`) solo **extiende** el mismo mesociclo (`POST /extender`: suma
  semanas y cambia la meta). No ofrece empezar uno nuevo. Extender el id 5 tampoco ayuda: la fecha
  de inicio sigue siendo el 15-07, así que las semanas nuevas también estarían ya en el pasado.
- **Consecuencia:** un mesociclo con alguna semana sin registrar bloquea para siempre la creación de
  otro desde la app. El servidor **sí** lo permite: `POST /mesociclos/` (`mesociclos.py:32-50`) no
  comprueba si hay otro. Lo que falta es el botón.
- Visto de paso: con el ciclo «terminado», la tarjeta «Mes N — Progresión» desaparece (`:1003`) y ya
  no se ven los círculos de las semanas.

### 1.3 `GET /mesociclos/activo` = el más reciente, aunque haya terminado

- `mesociclos.py:58-63`: `order_by(fecha_inicio.desc()).first()`, sin ningún filtro de fecha ni de
  estado. El modelo (`app/models/mesociclo.py:9-18`) no tiene `estado` ni `fecha_fin`.
- `fecha_inicio` es texto `YYYY-MM-DD`; ordenar como texto funciona. Pero **no hay desempate**: dos
  mesociclos con la misma fecha de inicio (crear uno nuevo el mismo día) devuelven cualquiera de los
  dos. Hay que añadir `id.desc()`.
- 404 solo si no existe ninguno (`:65-66`); la PWA lo convierte en `null` (`api/index.ts:162-170`).

### 1.4 La frecuencia no se ve en ningún sitio

- `frecuencia_medidas` solo aparece en la hoja «Nuevo mesociclo» (`:1183-1197`). Después no se
  muestra, y el desbloqueo es siempre cada 7 días (`:741-749`), sea cual sea la frecuencia
  (mesociclo.md, D5: en #19 solo se guarda; P1 la usaría de verdad).
- No hay ningún «Próxima medición»: solo el «En Xd» de cada círculo bloqueado (`:896`).

### 1.5 «Sin medidas registradas» tras guardar, y Perfil no cambia

Ver la sección 6: son **dos cosas distintas** con el mismo aspecto. Causas confirmadas en el
código; cuál es la tuya lo dirán tus capturas o la consulta de 6.4.

---

## 2. Cuándo termina un mesociclo

| Opción | Regla | Ventaja | Problema |
|---|---|---|---|
| T1. Por semanas registradas (hoy) | `nº de registros ≥ duración` | Ninguna nueva | Uno abandonado no termina nunca (tu caso) |
| T2. Por tiempo | `hoy ≥ inicio + 7·duración` | Siempre termina; coincide con «Día N» | Termina aunque registres la última semana un día antes |
| **T3. Lo que llegue antes** | T1 **o** T2 | Termina solo, y también al registrar todo | Ninguno relevante |

**Recomiendo T3**, calculado con «hoy» del usuario (`hoy_usuario` en el servidor, `fechaLocal()` en
la PWA). No hace falta ninguna columna nueva.

Dos detalles de T1 que conviene corregir de paso:
- Contar **semanas distintas** con registro, no `historial_medidas.length`. El servidor añade sin
  comprobar si la semana ya tiene registro (`mesociclos.py:101-109`); la PWA lo evita
  (`abrirSemana`, `:752-753`), pero una petición repetida (doble toque, reintento) contaría dos veces.
- El porcentaje de la barra sigue siendo «semanas registradas / duración». Es lo que la pantalla
  promete y no lo cambiaría (mesociclo.md, D-a).

### Qué se ve en cada caso

| Estado | Cabecera | Círculos | Acción principal |
|---|---|---|---|
| En curso | «Sem N • Mes M» | Pasadas sin registrar: **«Sin registrar»** (borde ámbar o tachado, distinto de abierta), se pueden registrar tarde. Actual: verde. Futuras: candado y «En Xd» | Registrar la semana actual |
| Terminado por tiempo, con semanas sin registrar | «Terminó el 11 ago · 3 de 4 semanas registradas» (sin «Sem 22») | Todas visibles; las que faltan, «Sin registrar» | «Nuevo mesociclo» y, como secundaria, «Extender» |
| Terminado al registrar todas | «¡CICLO COMPLETADO!», como hoy | Todas con ✓, **visibles** (hoy se ocultan: `:1003`) | «¿Qué sigue?»: «Nuevo mesociclo» o «Extender» |

Decisión pendiente (D2): ¿se pueden registrar semanas pasadas **después** de que el ciclo haya
terminado? Recomiendo **sí mientras esté en curso, no después de terminar**, para que el historial de
un ciclo cerrado no cambie. Hoy se puede siempre.

---

## 3. Cómo empezar uno nuevo con otro activo

| Opción | Qué es | |
|---|---|---|
| N1. Botón «Nuevo mesociclo» siempre visible | Con confirmación si el actual sigue en curso: «Tu mesociclo de Definición va por la semana 2 de 4. Si empiezas otro, este se cierra y sus medidas quedan guardadas» | Flexible; un toque de más si el actual está en curso |
| N2. Solo cuando ha terminado (T3) | Sin confirmación | Sencillo; no permite abandonar a propósito un ciclo en curso (lesión, cambio de plan) |
| **N3. N2 + «Terminar ahora» en el menú del mesociclo en curso** | Botón principal al terminar; abandonar es una acción explícita con confirmación (diálogo de `dialogos-confirmacion.md`) | **Recomendada**: el caso normal es sencillo y el raro sigue siendo posible |

«Terminar ahora» necesita saber que un mesociclo está cerrado aunque no haya pasado el tiempo. Hay
dos formas (decisión D3):
- **Sin esquema nuevo:** «terminar» = crear el nuevo; el anterior deja de ser el activo porque el
  nuevo es más reciente (1.3, con desempate por `id`). Basta para N3 si «Terminar ahora» siempre va
  seguido de «Nuevo mesociclo» en el mismo paso.
- **Con columna `fecha_fin`** (texto `YYYY-MM-DD`, nula = no cerrado a mano). Permite cerrar sin
  empezar otro. Es un cambio de esquema; en Neon, sin pérdida de datos:
  ```sql
  -- Solo añade una columna que admite nulos: las filas existentes quedan con NULL (= «no cerrado a mano»).
  ALTER TABLE mesociclos ADD COLUMN IF NOT EXISTS fecha_fin VARCHAR;
  ```
  Se ejecuta **antes** de publicar el backend que la usa (con `create_all` no basta: la tabla ya
  existe), y solo con tu aprobación.

Recomiendo la **primera** (sin esquema): un mesociclo cerrado sin empezar otro no aporta nada hoy, y
evita tocar Neon.

---

## 4. Qué es «activo» en el servidor

| Opción | `GET /activo` devuelve | Efecto en la PWA |
|---|---|---|
| A1. El más reciente, como hoy | El id 5 | Hace falta T3 en la PWA para saber que terminó |
| A2. El más reciente **solo si no ha terminado**; si no, 404 | 404 | Sale «Crear mesociclo», pero se pierde el resumen del ciclo terminado y la opción de extenderlo |
| **A3. El más reciente + campos calculados** | El id 5 con `terminado: true`, `motivo_fin: "tiempo"`, `fecha_fin_prevista: "2026-08-12"`, `semana_actual: 4`, `semanas_registradas: [...]` | La regla T3 vive en **un solo sitio** (servidor, con `hoy_usuario`) y la PWA solo pinta |

**Recomiendo A3**: la respuesta solo **añade** campos, sin cambio de esquema; los clientes antiguos
los ignoran, y se añade el desempate `order_by(fecha_inicio.desc(), id.desc())`.

Como la respuesta de `mesociclo-activo` está en `CLAVES_PERSISTIDAS`, hay que **subir
`VERSION_CACHE`** (`cacheConsultas.ts`) para que la copia del teléfono no se quede sin los campos
nuevos. Sin conexión, la PWA debe recalcular `terminado` con `fechaLocal()`: el servidor lo calculó el
día que respondió, que puede no ser hoy.

Hay que decidir si P2 (ver los mesociclos anteriores) entra aquí (D5). Con un nuevo mesociclo, el id 5
desaparece de la pantalla, aunque sigue en Neon y en `GET /mesociclos/`. Recomiendo una lista mínima
«Mesociclos anteriores» (meta, fechas, semanas registradas) en un PR aparte, justo después.

---

## 5. «Próxima medición: en X días»

Con la frecuencia semanal (la tuya, y la única que hoy hace algo), la próxima medición es el día en
que se abre la siguiente semana sin registro: `7·(N−1) − díasDesdeInicio`, el mismo cálculo que el
«En Xd» (`:747-749`). Se mostraría en la cabecera: «Medidas: semanal · Próxima: en 3 días», «hoy» o
«semana 2 pendiente» si hay alguna pasada sin registrar.

Con la frecuencia mensual, el desbloqueo sigue siendo semanal (1.4), así que «Próxima medición»
mentiría hasta que exista P1. Mientras tanto, con «mensual» solo se mostraría «Medidas: mensual», sin
fecha.

**Recomiendo incluirlo en este cambio** (D4): es una línea de texto, sale del mismo cálculo que T3 y
es lo que da sentido a «Sin registrar». P1 (mensual real) sigue aparte.

---

## 6. Medidas del mesociclo y composición corporal: qué es cada cosa

### 6.1 Dos registros distintos

| | Medidas semanales del mesociclo | Composición corporal («Cuerpo de DORFIN») |
|---|---|---|
| Dónde se registran | Círculos de semana → hoja «Medidas de la semana» (`SheetMedidas`) | La misma hoja, o la página «Cuerpo de DORFIN» (botón de la cabecera) |
| Qué guardan | Una instantánea por semana: las medidas (cm) y el peso que escribas | El **% de grasa calculado** en el teléfono (US Navy, YMCA…: `bodyfat.ts:556`) con sus medidas |
| Dónde | Servidor: `mesociclos.historial_medidas` (JSON en Neon) | Teléfono (`localStorage`, `dorfin-grasa-u{id}-historial`) + servidor: tabla `mediciones_grasa` (perfil.md, 9.3) |
| Qué necesitan | Nada: se guarda con cualquier campo | Las 4 obligatorias (cuello, cintura, abdomen, cadera) **y** sexo, altura y peso en tu perfil |
| Dónde se ven | Círculos con ✓; Perfil → «Progreso del mesociclo» | Tarjeta «Cuerpo de DORFIN» en Mesociclo; página «Cuerpo de DORFIN» |

### 6.2 Por qué sigue saliendo «Sin medidas registradas»

El texto de `:1034-1038` sale cuando **no se puede calcular el % de grasa** (`!resultadoGrasa`), no
cuando faltan medidas semanales. Es un texto engañoso: puedes tener la semana guardada (círculo con
✓) y la tarjeta seguir diciendo «Sin medidas registradas». Causas, todas confirmadas en el código:

1. **Se puede guardar sin las 4 obligatorias.** La hoja avisa «Faltan obligatorias: …» (`:582-585`),
   pero el botón solo se desactiva mientras guarda (`disabled={isPending}`, `:589`; `puedeGuardar`
   de `:385` no se usa). La instantánea se guarda, pero sin esas cuatro no hay cálculo (`:696-697`) y
   no se escribe nada en el historial de grasa (`:785`).
2. **Perfil sin sexo, altura o peso.** Sin cualquiera de los tres, `resultadoGrasa` es `null` siempre
   (`:696`) y la hoja tampoco enseña la vista previa (`:318`), por muy completas que estén las medidas.
3. **El guardado falló.** Sale «Error al guardar medidas» (`hooks/index.ts:253`), sin el mensaje del
   servidor (el resto de acciones del mesociclo ya lo muestran desde #19).
4. **La tarjeta no lee lo que guarda su propio botón «Iniciar».** Esta es **tu causa** (D7,
   sección 9). Se confirmó después; está explicada en la sección 10.1.
5. (Visto de paso) El formulario de «Cuerpo de DORFIN» se rellena con la última instantánea
   **llamando a `setCuerpoForm` dentro de un `useMemo`** (`:730-737`), y solo si estaba vacío. Funciona
   casi siempre, pero `useMemo` no está pensado para efectos y React puede volver a ejecutarlo o no
   cuando quiera. Debería ser un `useEffect` o un cálculo derivado.

### 6.3 Por qué Perfil no cambia

Perfil **no tiene tarjeta de grasa**: solo «Progreso del mesociclo» (`PerfilPage.tsx:675`, con la
`key` de #48), que lee `historial_medidas`:
- Con **1** instantánea dice «Registra la semana 2 para ver comparativas» (`:305`).
- Con 2 o más compara solo las medidas que estén **en las dos** semanas elegidas y en su lista de
  nombres; si no coincide ninguna, «Sin medidas en común para comparar».

Así que guardar la primera semana, o una semana con campos distintos de la anterior, no cambia casi
nada en Perfil. Si guardaste y Perfil no muestra ni siquiera «Progreso del mesociclo», es que la
instantánea no llegó al servidor (causa 3).

### 6.4 Para saber cuál es tu caso (consulta de solo lectura, la ejecutas tú en Neon)

Devuelve solo **qué campos** tiene cada semana y si el perfil tiene sexo, altura y peso; ningún valor:

```sql
-- Semanas registradas del mesociclo 5 y qué campos tiene cada una (sin valores).
SELECT (h->>'semana')::int AS semana,
       h->>'fecha'          AS fecha,
       (SELECT string_agg(k, ', ' ORDER BY k) FROM json_object_keys(h->'medidas') AS k) AS campos
FROM mesociclos m, json_array_elements(m.historial_medidas) AS h
WHERE m.id = 5
ORDER BY semana;

-- ¿Tiene el perfil lo que necesita el cálculo de grasa? (solo sí/no)
SELECT u.sexo IS NOT NULL AS tiene_sexo,
       u.altura IS NOT NULL AS tiene_altura,
       u.peso IS NOT NULL AS tiene_peso
FROM users u
JOIN mesociclos m ON m.usuario_id = u.id
WHERE m.id = 5;
```

Si Neon responde «function json_array_elements(jsonb) does not exist», la columna es `jsonb`: cambia
`json_array_elements` y `json_object_keys` por `jsonb_array_elements` y `jsonb_object_keys`.

Lectura del resultado: si faltan `cuello`, `cintura`, `abdomen` o `cadera` en `campos`, es la causa 1;
si alguna columna del perfil sale `false`, la 2; si no aparece la semana que guardaste, la 3.

### 6.5 Propuesta

| Opción | Qué es | |
|---|---|---|
| **M1. Separar los textos** | La tarjeta dice «Sin análisis de grasa» y explica qué falta: «Faltan cuello y cadera» o «Completa sexo, altura y peso en tu perfil» | **Recomendada** |
| **M2. Avisar al guardar sin obligatorias** | Se puede seguir guardando (las medidas semanales valen solas), pero el aviso lo deja claro: «Guardar sin análisis de grasa» en vez de «Guardar medidas de la semana» | **Recomendada** con M1 |
| M3. Exigir las 4 obligatorias | Activar `puedeGuardar` | No: impide guardar solo el peso o los brazos de una semana |
| **M4. Mensaje del servidor al fallar** | Como en el resto del mesociclo (`mensajeDelServidor`) | **Recomendada** (es una corrección) |
| **M5. `useMemo` → `useEffect`** (`:730`) | Sin cambio visible | **Recomendada**, en su propio commit |

---

## 7. Alcance propuesto y pruebas

Recomiendo **dos PR**, cada uno con su rama y su «Closes»:

**PR A — Ciclo de vida (#49):** T3, A3, N3 sin esquema, estados de los círculos, cabecera de ciclo
terminado, «Próxima medición» (semanal), desempate por `id`, semanas distintas y `VERSION_CACHE`.

Pruebas que fallan con `main` y pasan con la rama (datos ficticios):
- Backend (`tests/test_mesociclo.py`):
  - Mesociclo de 4 semanas que empezó hace 152 días, con 0 registros → `terminado: true`,
    `motivo_fin: "tiempo"`.
  - Con 4 semanas registradas el día 20 → `terminado: true`, `motivo_fin: "registros"`.
  - Dos mesociclos con la misma `fecha_inicio` → `/activo` devuelve el de `id` mayor.
  - Dos registros de la misma semana cuentan como uno.
- PWA (`mesociclo.test.tsx`):
  - Ciclo terminado por tiempo con 0 registros → no sale «Sem 4» y sale «Nuevo mesociclo».
  - En curso en la semana 3 sin registros → las semanas 1 y 2 dicen «Sin registrar».
  - «Terminar ahora» pide confirmación y crea uno nuevo.
  - «Próxima: en X días» con el reloj fijado.

**PR B — Medidas y composición (#49 o incidencia propia):** M1, M2, M4 y M5.

Pruebas:
- Guardar una semana sin las 4 obligatorias → la tarjeta explica qué falta, no dice «Sin medidas
  registradas».
- Perfil sin altura → «Completa tu perfil».
- `POST /medidas` responde 422 → aparece el mensaje del servidor.

Comprobación en el iPhone después de publicar: el id 5 sale como terminado (11-08); creas un
mesociclo nuevo; registras la semana 1 con las 4 obligatorias y la tarjeta muestra el %.

---

## 8. Decisiones que necesito

1. **D1 — Fin del mesociclo:** T3 (tiempo o semanas registradas, lo que llegue antes). ¿De acuerdo?
2. **D2 — Registrar tarde:** semanas pasadas sí mientras está en curso, no después de terminar. ¿O
   siempre?
3. **D3 — Empezar otro:** N3 sin cambio de esquema («Terminar ahora» = cerrar y crear el nuevo en el
   mismo paso). ¿O prefieres la columna `fecha_fin` (SQL de la sección 3)?
4. **D4 — Frecuencia:** «Próxima medición» en este cambio, solo para semanal; P1 (mensual real) aparte.
5. **D5 — Mesociclos anteriores (P2):** PR aparte justo después, o dentro del PR A.
6. **D6 — Medidas y composición:** M1 + M2 + M4 + M5 en el PR B. ¿En esta misma incidencia o en una
   propia?
7. **D7 — Tu caso:** el resultado de la consulta 6.4 y las capturas, para confirmar cuál de las causas
   de 6.2 te pasó.

---

## 9. Decisiones (13-12-2026)

1. **D1 — Fin:** T3, por tiempo o al registrar todas las semanas, lo que llegue antes. Las semanas
   pasadas sin medidas se ven como «Sin registrar».
2. **D2 — Registrar tarde:** solo mientras el ciclo está en curso. Terminado, su historial no cambia.
3. **D3 — Empezar otro:** sin cambio de esquema. Crear el nuevo deja el anterior como historial.
4. **D4 — Frecuencia:** «Próxima medición» solo con frecuencia semanal; P1 (mensual real) aparte.
5. **D5 — Mesociclos anteriores:** aparte y más adelante → #50.
6. **D6 — Medidas y composición:** el PR B va en #49 («Closes #49» en el último PR; el PR A, «Refs
   #49»). No se bloquea guardar sin las 4 obligatorias (las medidas parciales sirven), pero el aviso es
   honesto **antes y después** de guardar: «Sin cuello, cintura, abdomen y cadera no se calcula tu %
   de grasa». Si el guardado falla, se muestra el mensaje del servidor (M4).
7. **D7 — Tu caso (capturas de Neon, 13-12-2026):**
   - Consulta 6.4: la 1 no devuelve filas (el mesociclo 5 no tiene ninguna semana guardada); en la 2,
     sexo, altura y peso salen los tres «sí». **Descartadas las causas 1 y 2.**
   - `mediciones_grasa` del usuario 1: 2 filas; la última con `fecha` 2026-12-13 y `creada_en`
     2026-12-14T00:45:37Z (19:45 en Colombia). Se guardó con «Iniciar» de la tarjeta, que abre Cuerpo de
     DORFIN: **el guardado funcionó** (descartada la 3).
   - **Causa: la 4** (6.2 y 10.1). La tarjeta calcula con las medidas semanales del mesociclo, que están
     vacías, y no lee el historial de grasa en el que guardó su propio botón. Por eso siempre dirá «Sin
     medidas registradas». Problema de fondo: tres sitios que no se comunican (sección 10).
8. **D8 — Un solo «Registrar medidas»** (10.3), con Cuerpo de DORFIN solo para ver (C1). Aprobada.
9. **D9 — Sin red: cola de medidas (R2).** Aprobada, con este ajuste: la **semana** a la que cuenta una
   medición y si el ciclo estaba **en curso** (D2) se deciden con la **fecha local de la medición**
   (`fechaLocal()`), no con el día en que llega al servidor. Una medición hecha sin red el último día del
   ciclo y subida después del cierre se acepta en su semana. Lleva su prueba (10.7).
10. **D10 — Semana ya registrada** desde el botón general: cuenta solo como medición de grasa, sin
    preguntar ni tocar la semana. Aprobada.
11. **D11 — Peso:** el peso escrito se usa en el cálculo y **se guarda dentro de la medición**, para poder
    recalcular el historial siempre igual: en la columna `mediciones_grasa.peso` (`double precision`,
    `app/models/medicion_grasa.py:32`) y en la instantánea (`historial_medidas[i].medidas.peso_kg`). No
    se escribe en `users.peso` (entero, P3). Hoy la hoja semanal ya guarda `peso_kg ?? user.peso`
    (`MesocicloPage.tsx:813`), pero Cuerpo de DORFIN guarda siempre `user.peso` (`CuerpoDorfinPage.tsx:565`),
    aunque escribas otro.
12. **D12 — PR B en dos:** B1 («Refs #49») y B2 («Closes #49»), antes de #37. El PR A lleva «Refs #49».
    Aprobada.
13. **Tarjeta: una sola fuente.** Lee la última fila de `mediciones_grasa` (unión del teléfono y del
    servidor: `getUltimaMedicion()`) y muestra su fecha. **No** se combina con `historial_medidas`: toda
    medición completa ya termina en `mediciones_grasa` (10.3, punto 1). Esto sustituye a la segunda frase
    de 10.4 (la de la medición parcial) y **no** se muestra el aviso de la última medida parcial.
14. **`setCuerpoForm` dentro de `useMemo`** (`MesocicloPage.tsx:729-737`): se corrige en **B1**, como
    `useEffect` o como valor derivado, con su prueba.

---

## 10. Medidas: un solo punto de registro (PR B, para aprobar)

### 10.1 Causa confirmada: la tarjeta no lee lo que guarda «Iniciar»

`MesocicloPage.tsx`:
- `cuerpoForm` (`:638-645`) se llena **solo** con la última instantánea semanal del mesociclo
  (`meso.historial_medidas`), al montar y en `:729-737`.
- `medidasCuerpo` y `resultadoGrasa` (`:695-727`) calculan únicamente con `cuerpoForm`. Sin las 4
  obligatorias, `resultadoGrasa` es `null` y la tarjeta dice «Sin medidas registradas» (`:1034-1038`).
- El historial de grasa (`grasaHistorial`, `:647`) solo se usa para la mini gráfica (`:1086`), **dentro**
  de la rama que exige `resultadoGrasa`. Ni `getUltimaMedicion` ni `getMedidas` se leen en esta
  pantalla.

`CuerpoDorfinPage.tsx` (lo que abre «Iniciar»):
- «Guardar y registrar» (`:557-566`, `:960`) escribe el formulario en `localStorage`
  (`dorfin-grasa-u{id}`, `saveMedidas`) y la medición en el historial de grasa (`saveHistorial`:
  `localStorage` + `/mediciones-grasa`, idempotente por `id_cliente`).
- **No** crea ninguna instantánea del mesociclo.

Resultado: con el mesociclo 5 sin semanas, la tarjeta dirá «Sin medidas registradas» aunque guardes
en Cuerpo de DORFIN cuantas veces quieras. Tus dos filas de `mediciones_grasa` están bien: no se ha
perdido nada.

Visto de paso: en `MesocicloPage.tsx`, `handleGuardarGrasa` (`:822-826`) y `cuerpoTab` (`:637`) no se
usan desde ningún sitio (restos de una versión anterior de la tarjeta).

### 10.2 Mapa de hoy: tres sitios que no se comunican

| | Semana del mesociclo (círculo → hoja) | Cuerpo de DORFIN (pestaña Medidas) | Perfil |
|---|---|---|---|
| Qué guarda | Instantánea en `mesociclos.historial_medidas` (servidor). **Además**, si están las 4 obligatorias, una medición de grasa (`:785`) | Formulario (`dorfin-grasa-u{id}`) + medición de grasa (`localStorage` + `mediciones_grasa`) | **Nada de medidas**. Muestra el peso y la altura del registro (`users`, enteros: P3) |
| Sin las 4 obligatorias | Se guarda (sin grasa) | No deja guardar (`CuerpoDorfinPage.tsx:960`) | — |
| Sin red | Bloqueado (`:763`) | Se guarda en el teléfono y sube después | — |
| Peso del cálculo | `peso_kg` de la hoja o, si falta, el del perfil (`:791`) | Siempre el del perfil (`user.peso`), aunque escribas otro | La PWA no deja cambiarlo (solo la meta, `PerfilPage.tsx:531`; el servidor sí lo admite) |
| Dónde se ve | Círculos ✓; Perfil → «Progreso del mesociclo» | Cuerpo de DORFIN → historial; tarjeta de Mesociclo: **no** (10.1) | — |

Según dónde guardes, la misma medición acaba en 0, 1 o 2 sitios. Guardar una semana completa y
**también** en Cuerpo de DORFIN el mismo día crea **dos** mediciones de grasa.

### 10.3 Propuesta: un solo «Registrar medidas»

**Un formulario** (la hoja semanal actual, `SheetMedidas`: ya tiene peso, obligatorias, recomendadas,
avanzadas y la vista previa del %) y **una función de guardado** con la que se abre siempre:
- desde un círculo de semana (como hoy);
- desde un botón «Registrar medidas» en la cabecera de Mesociclo;
- desde Cuerpo de DORFIN (10.5).

Al guardar, una sola medición con **un `id_cliente`** y **`creada_en`** (momento de la medición en el
teléfono):

1. **Composición corporal:** si están las 4 obligatorias, se calcula el % y se guarda en el historial
   de grasa: `localStorage` → `/mediciones-grasa`, como hoy (sin red ya funciona). Sin ellas, el aviso
   honesto de D6, antes y después de guardar.
2. **Semana del mesociclo:** si hay mesociclo **en curso** (D1) y la semana está abierta (la del
   círculo; desde el botón general, la semana actual), la misma medición se guarda como instantánea
   de esa semana, con el **mismo `id_cliente`**.
3. **Peso del cálculo:** el `peso_kg` de la medición si lo escribes; si no, el del perfil. Igual desde
   todos los sitios (hoy Cuerpo de DORFIN ignora el peso escrito).

**Sin duplicar:** las dos partes llevan el mismo `id_cliente`. `/mediciones-grasa` ya ignora los
repetidos. `POST /mesociclos/{id}/medidas` ignoraría una instantánea cuyo `id_cliente` ya esté en
`historial_medidas` y respondería 200 con el mesociclo. Es un campo más dentro del JSON: **sin cambio
de esquema**.

**Sin perder nada sin red** (opciones, D9):

| Opción | Qué es | |
|---|---|---|
| R1. La parte de la semana exige red, como hoy | Sin red se guarda la grasa y la semana no: «Tu % se guardó; la semana 2 necesita conexión» | Sencillo, pero obliga a volver a escribirla |
| **R2. Cola de medidas** | La instantánea entra en una cola en IndexedDB (Dexie, como la cola de series: `src/lib/sync/cola.ts`) y se envía al volver la red. Solo sale de la cola con un 2xx; es idempotente por `id_cliente`. La barra de avisos cuenta «medidas pendientes» | **Recomendada**: es lo que pediste («sin perder nada sin red») y repite un patrón que ya funciona |

Con R2 hay dos detalles:
- La instantánea viaja con su **semana** y su **`creada_en`**. Hoy el servidor pone `fecha` = el día de
  la subida (`mesociclos.py:101`); pasaría a usar el día de la medición, con `hoy_usuario` si no viene.
- D2 (no registrar en un ciclo terminado) se comprueba con el **momento de la medición**, no con el de
  la subida. Una medida tomada sin red el último día cuenta aunque llegue al día siguiente.

### 10.4 La tarjeta de composición corporal

Muestra la **última medición de grasa**, venga de donde venga: `getUltimaMedicion()`, la unión del
teléfono y del servidor. Lleva su fecha («Medido el 13 dic») y la mini gráfica, que ya existe.
- ~~Si la última medición no tiene grasa (parcial), enseña la última completa y debajo «Tu última
  medida (12 dic) no tenía cuello, cintura, abdomen y cadera».~~ Descartado (sección 9, punto 13):
  una sola fuente, `mediciones_grasa`.
- Sin ninguna: «Aún no hay % de grasa» + «Registrar medidas».
- `cuerpoForm`, el `useMemo` con efectos (`:729-737`) y el código sin uso de 10.1 desaparecen de la
  tarjeta.

### 10.5 Cuerpo de DORFIN como pantalla

| Opción | Qué es | |
|---|---|---|
| **C1. Solo para ver** | Cuerpo (zonas), historial, análisis y métodos, con los datos de la última medición. La pestaña «Medidas» deja de ser un formulario: un botón «Registrar medidas» abre la hoja única | **Recomendada** |
| C2. Mantener su formulario como segundo sitio | Llamaría a la misma función de guardado | Evita duplicados, pero sigue habiendo dos sitios y no resuelve el «¿dónde guardo?» |
| C3. Calculadora sin guardar | El formulario calcula pero no guarda | Confunde: parece que guarda |

### 10.6 Riesgos

- **Datos existentes:**
  - Las 2 filas de `mediciones_grasa` y el historial del teléfono se quedan como están (el
    `localStorage` nunca se borra: perfil.md, 9.3); la tarjeta las mostrará.
  - Las instantáneas antiguas del mesociclo no tienen `id_cliente`: solo las nuevas se protegen contra
    duplicados.
  - El formulario guardado `dorfin-grasa-u{id}` se sigue usando para rellenar la hoja con los últimos
    valores.
  - Sin cambio de esquema ni SQL en Neon.
- **Caché:** si la respuesta del mesociclo cambia (campos de A3, `id_cliente` en las instantáneas), hay
  que subir `VERSION_CACHE`, una sola vez para los dos PR si van seguidos.
- **Sin red:**
  - Con R2, una instantánea en cola es invisible para el servidor hasta que se sube. La pantalla debe
    mostrar la semana como «pendiente de subir», no como «Sin registrar».
  - Al cerrar sesión, la cola se conserva, como la de series.
- **Duplicados por el formulario antiguo:** si un teléfono con la PWA vieja guarda en Cuerpo de DORFIN
  después de publicar, sigue siendo una medición de grasa normal; no hay conflicto.
- **#37 (Cuerpo de DORFIN: zonas y silueta):** con C1, la pantalla queda para ver, y #37 trabaja sobre
  la última medición (tocar una zona → panel fijo con su valor y su evolución). Es compatible y además
  más sencillo. Pero las dos tocan `CuerpoDorfinPage.tsx`: **conviene hacer este PR antes que #37**
  para no rehacer la pestaña de medidas.
- **Tamaño:** el PR B crece (hoja única, cola, idempotencia en el servidor, tarjeta, Cuerpo de DORFIN).
  Propongo partirlo (D12):
  - **B1:** aviso honesto, mensaje del servidor, tarjeta con la última medición y peso escrito.
    Corrige ya lo que ves.
  - **B2:** hoja única, cola R2 e idempotencia; Cuerpo de DORFIN solo para ver. Con «Closes #49».

### 10.7 Pruebas (fallan con `main`, pasan con la rama; datos ficticios)

- Guardar en Cuerpo de DORFIN con el mesociclo sin semanas → la tarjeta muestra el % y la fecha. **Es
  tu caso:** con `main` dice «Sin medidas registradas».
- Guardar una semana con las 4 obligatorias → 1 instantánea y 1 medición de grasa con el mismo
  `id_cliente`. Reenviar lo mismo → sigue habiendo 1 de cada.
- Backend: `POST /medidas` dos veces con el mismo `id_cliente` → una sola instantánea.
- Sin red (R2): guardar → la medición queda en la cola y la semana sale «pendiente de subir». Con red
  → una instantánea, y la cola vacía.
- Sin red el último día del ciclo, subida al día siguiente (ya terminado) → se acepta en su semana
  (D9), porque cuenta la fecha local de la medición.
- `setCuerpoForm` fuera del `useMemo` (B1): la tarjeta y el formulario no cambian por volver a pintar.
- Medida parcial → se guarda; aviso «Sin cuello, cintura, abdomen y cadera no se calcula tu % de
  grasa» antes y después.
- `POST /medidas` responde 422 → mensaje del servidor.
- Cuerpo de DORFIN con un peso escrito distinto del perfil → el cálculo usa el escrito.

### 10.8 Decisiones que necesito

8. **D8 — Un solo «Registrar medidas»** (10.3), con Cuerpo de DORFIN solo para ver (C1).
9. **D9 — Sin red:** cola de medidas (R2) o exigir red para la parte de la semana (R1).
10. **D10 — Semana ya registrada** desde el botón general: ¿la medición cuenta solo como grasa (sin
    tocar la semana), o pregunta «¿Reemplazar la semana N?»? Recomiendo **solo grasa, sin preguntar**:
    la semana conserva su primer registro y no se pierde nada.
11. **D11 — Peso:** el de la medición para el cálculo, sin escribir en `users.peso` (entero: P3). ¿De
    acuerdo?
12. **D12 — PR B en dos (B1 y B2)**, con «Closes #49» en B2, y **antes de #37**.

---

## 11. PR A implementado (rama `fix/mesociclo-ciclo-de-vida`, «Refs #49»)

- **Servidor** (`app/utils/mesociclo_estado.py`, `app/controllers/mesociclos.py`): todas las respuestas
  de `/mesociclos` añaden `terminado`, `motivo_fin` (`"tiempo"`, `"registros"` o nulo), `ultimo_dia`,
  `semana_actual` y `semanas_registradas` (semanas distintas), calculados con `hoy_usuario`. `/activo`
  desempata por `id`. `POST /medidas` en un ciclo terminado → **409** con mensaje (D2). Sin esquema
  nuevo.
- **PWA** (`src/lib/mesociclo.ts`, `MesocicloPage.tsx`): la misma regla, calculada **siempre** con
  `fechaLocal()`. Los círculos tienen el estado «Sin registrar». Terminado: «Nuevo mesociclo». En curso:
  «Empezar otro mesociclo» con confirmación. «Medidas: semanal · Próxima: …» (D4).

Cambios respecto a lo propuesto:
1. **La PWA no lee los campos calculados del servidor**: los calcula ella. Sin conexión tendría que
   recalcularlos igualmente (la copia guardada es de otro día), y así hay una sola regla en la pantalla.
   Como `src/types` no cambia, **no se sube `VERSION_CACHE`**: la copia guardada sigue siendo válida y
   la primera apertura sin red después de publicar no se queda vacía (sección 4).
2. **«Extender» solo con el ciclo completado** (`motivo_fin = "registros"`). Terminado por tiempo,
   extender no sirve: la fecha de inicio no cambia y las semanas nuevas también estarían en el pasado
   (1.2). Solo se ofrece «Nuevo mesociclo».
3. El campo se llama `ultimo_dia` (último día del ciclo, `inicio + 7·duración − 1`) en lugar de
   `fecha_fin_prevista` (el día siguiente): es la fecha que se muestra («Terminó el 11 ago»).
4. Tras el 409, la PWA sigue mostrando «Error al guardar medidas». El mensaje del servidor llega en
   B1 (M4). La pantalla no deja llegar a ese caso: las semanas de un ciclo terminado están
   desactivadas.

### 11.1 Pendientes que deja el PR A (anotados el 15-12-2026)

Solo anotados; se deciden o resuelven en B1/B2 o aparte.

1. **`POST /mesociclos/{id}/extender` no comprueba en el servidor si el ciclo terminó por tiempo.** Hoy
   solo la PWA oculta «Extender» en ese caso (sección 11, punto 2), pero una petición directa lo
   extiende igual, y las semanas nuevas quedarían en el pasado. **Decidir en B1/B2** si el servidor
   responde 409 con mensaje, como `POST /medidas` (D2).
   **Resuelto en B1:** 409 con mensaje si terminó por tiempo; completado al registrarlo todo, se sigue
   extendiendo.
2. **`POST /mesociclos/{id}/medidas` no valida `semana`.** Acepta cualquier número (fuera de
   `1…duración` o futuro), y sin `semana` usa 1 (`body.get("semana", 1)`). **Se resuelve en B2 con D9**:
   la semana se calcula con la fecha local de la medición y el servidor la comprueba (1…duración y no
   posterior a la de esa fecha).
   **Resuelto en B2** (11.4).
3. **La regla de estado está duplicada** en Python (`app/utils/mesociclo_estado.py`) y TypeScript
   (`src/lib/mesociclo.ts`). Si una cambia y la otra no, la pantalla y el servidor dejan de coincidir:
   por ejemplo, la PWA ofrece registrar una semana y el servidor responde 409. Opciones:
   - **Tabla de casos compartida:** un JSON en el repositorio (inicio, duración, semanas registradas, hoy
     → terminado, motivo, último día, semana actual) que recorren `tests/test_mesociclo.py` y una prueba
     de vitest. Si una implementación cambia sin la otra, falla el CI.
   - **Aceptar el riesgo:** es una regla pequeña y las dos tienen pruebas con los mismos casos.

   Propuesta: la tabla compartida, en B1 o en un PR pequeño aparte. Pendiente de tu decisión.
   **Resuelto en B2** con la tabla compartida (11.4).

Nota de proceso: la descripción del PR A mencionaba «Closes #49» al hablar de B2, y GitHub cerró #49
al fusionarlo. Se reabrió. En las descripciones, la palabra clave de cierre solo aparece cuando de
verdad debe cerrar la incidencia.

### 11.2 B1 implementado (rama `fix/mesociclo-medidas-b1`, «Refs #49»)

Sin cambio de esquema ni de la forma de las respuestas guardadas (no se sube `VERSION_CACHE`).

- **Servidor:** `POST /mesociclos/{id}/extender` responde **409** con mensaje si el ciclo terminó por
  tiempo (11.1, punto 1) **o si con la duración nueva ya habría terminado**. Ejemplo: un ciclo de 4
  semanas completado hace meses, con +4 semanas, quedaría cerrado al instante y sin poder registrar las
  semanas nuevas. Se calcula con la misma regla de estado (`estado_tras_extender`).
- **«Extender» en la PWA:** solo con el ciclo completado y si con la menor extensión (4 semanas)
  quedaría en curso (`sePuedeExtender`, con `estadoMesociclo`). Si no, solo «Nuevo mesociclo».
- **Tarjeta (D7, sección 9 punto 13):** lee solo `getUltimaMedicion()` (teléfono + servidor) y muestra
  «Medido el 13 dic». Ya no calcula con las medidas semanales. Sin ninguna medición: «Aún no hay % de
  grasa» y «Registrar medidas», que abre Cuerpo de DORFIN en la pestaña Medidas. Desaparecen
  `cuerpoForm`, `resultadoGrasa`, `cuerpoTab` y `handleGuardarGrasa`.
- **Hoja semanal (D6):** la vista previa y el guardado usan la misma función (`medidasParaGrasa`):
  - Las 4 obligatorias y el peso salen **solo de esta medición**. Antes, la vista previa completaba las
    obligatorias con las de la semana anterior y enseñaba un % que luego no se guardaba.
  - El resto de medidas se completa con la última semana registrada, como antes.
  - Sin el cálculo, el pie dice por qué: «Sin cuello, cintura, abdomen y cadera no se calcula tu % de
    grasa (faltan: …)» o «Sin tu altura en el perfil…». El botón cambia a «Guardar sin análisis de
    grasa» y, al guardar, el aviso de éxito lo repite.
- **M4:** si guardar la semana falla, se muestra el mensaje del servidor (409, 422).
- **D11:** en la hoja semanal, el peso escrito basta para calcular aunque el perfil no tenga peso. Cuerpo
  de DORFIN tiene ahora un campo «Peso de hoy» (vacío = el del perfil). El peso escrito entra en el
  cálculo, en `mediciones_grasa.peso` y en `medidas.peso_kg`. `users.peso` no se toca. Un `peso_kg`
  antiguo del formulario guardado no se usa para rellenar ese campo.
  «Peso de hoy» admite 0 < peso ≤ 400, como el servidor y «Nuevo mesociclo». Fuera de rango avisa y no
  calcula ni guarda; antes, 0 o un negativo se cambiaban en silencio por el peso del perfil.
- **9.14:** las medidas previas de la hoja son un valor derivado del mesociclo (`useMemo` sin efectos).
  Siguen a la respuesta más reciente; antes se fijaban la primera vez. Ya no se acumulan durante la
  sesión: son las de la última semana registrada.
- Pruebas: `tests/test_mesociclo.py` (extender) y `dorfin-pwa/src/tests/medidas-b1.test.tsx`.

### 11.3 Pendiente para B2 (anotado el 15-12-2026)

1. **El peso de la hoja semanal no valida 0 < peso ≤ 400.** B2 (hoja única) debe usar la misma
   validación que «Peso de hoy» (una sola función compartida) y una prueba que lo cubra. Hoy, con 450,
   la subida lo convierte en 0 en `mediciones_grasa.peso`.
   **Resuelto en B2** (11.4): `validarPeso`.

### 11.4 B2 implementado (rama `fix/mesociclo-medidas-b2`)

Sin cambio de esquema ni SQL en Neon: `id_cliente` y la fecha de la medición van dentro del JSON
`mesociclos.historial_medidas`. La cola es una tabla nueva de IndexedDB en el teléfono (Dexie v4, solo
añade).

- **Servidor, `POST /mesociclos/{id}/medidas`** (D9, D10, 11.1 punto 2):
  - `semana` es obligatoria (antes, sin ella se guardaba la 1), entre 1 y la duración y no posterior a
    la semana de la fecha de la medición → si no, 422.
  - `fecha` (opcional): el día del teléfono al medir, `YYYY-MM-DD`. No puede ser futura ni anterior al
    inicio. Sin ella, `hoy_usuario`. Es la `fecha` que se guarda en la instantánea (antes, el día de la
    subida). **D2 se comprueba con esa fecha:** una medida del último día que llega al día siguiente se
    acepta en su semana.
  - `id_cliente` (opcional, ≤ 64): un reenvío con el mismo responde 200 sin duplicar, también si esa
    medida fue la que completó el ciclo.
  - **Cambio de comportamiento:** una semana ya registrada con **otra** medición → **409** («La semana
    N ya está registrada.»). Antes se añadía una segunda instantánea de la misma semana (contaba una sola
    vez). Es D10 en el servidor: la semana conserva su primer registro.
- **Tabla de casos compartida** (11.1 punto 3): `tests/casos_mesociclo_estado.json`, que recorren
  `tests/test_mesociclo_estado_casos.py` y `dorfin-pwa/src/tests/mesociclo-estado-casos.test.ts`. Al
  escribirla salieron dos diferencias reales, ya corregidas: el servidor contaba `2.5` como la semana 2
  (`int`) y la PWA contaba `true` y `[2]` como semanas 1 y 2 (`Number`). Ahora solo cuentan los enteros
  o su texto (`numero_de_semana` / `numeroDeSemana`).
- **Cola de medidas (D9, R2)** — `src/lib/sync/medidas.ts`, como la de días completados:
  - Se envía tras las series y los días.
  - Solo sale de la cola con un 2xx.
  - Un 4xx la aparta con el mensaje del servidor; se puede descartar desde la barra de avisos.
  - La barra cuenta «N medidas pendientes».
  - Al cerrar sesión se conserva, como la de series.
- **Hoja única (D8):** la misma `SheetMedidas` («Registrar medidas») y una sola función de guardado:
  - **Desde dónde se abre:** los círculos (esa semana), un botón «Registrar medidas» en la cabecera
    del mesociclo, el de la tarjeta (antes abría Cuerpo de DORFIN) y Cuerpo de DORFIN.
  - **Al guardar:** una medición, un `id_cliente`. La semana entra en la cola, también sin red (antes
    bloqueado). La grasa va al historial con el mismo `id_cliente` y el mismo momento.
  - **Mientras no sube:** la semana sale «Pendiente de subir» y cuenta como registrada.
  - **Si el servidor la rechaza (409/422):** se muestra su mensaje. La medición de grasa se conserva:
    ya está guardada en el teléfono. Antes, con el 409 no se guardaba nada.
- **Desde el botón general (D10):** cuenta para la semana actual si está abierta y sin registrar
  (tampoco en la cola). Si ya está registrada, el ciclo terminó, aún no empezó o no hay mesociclo,
  cuenta solo como medición de grasa: la hoja lo dice y el botón es «Guardar medición de grasa». Sin
  las 4 obligatorias, en ese caso no hay nada que guardar y el botón se desactiva.
- **Peso (11.3):** `src/lib/peso.ts` (`validarPeso`, 0 < peso ≤ 400, admite coma), usada por la hoja
  y por «Nuevo mesociclo». Fuera de rango, la hoja avisa, no calcula ni guarda.
- **Cuerpo de DORFIN (C1):** solo para ver.
  - La pestaña Medidas muestra la última medición y las medidas registradas, con un botón «Registrar
    medidas» que abre la hoja.
  - Desaparecen su formulario, «Peso de hoy» y los botones «Guardar medición» de la pestaña Cuerpo.
    Volvían a guardar el mismo formulario y creaban mediciones repetidas.
  - El peso del análisis es el de la última medición o, si no lo tiene, el del perfil.
- **Caché:** `MedidaSnapshot` gana `id_cliente?` (opcional). Una copia guardada sin él sigue siendo
  válida: se actualiza `HUELLA_API` y **no** se sube `VERSION_CACHE`.
- Pruebas: `tests/test_mesociclo.py` (B2), `tests/test_mesociclo_estado_casos.py`,
  `dorfin-pwa/src/tests/medidas-b2.test.tsx`, `mesociclo-estado-casos.test.ts` y la migración v3 → v4
  en `lectura-offline.test.tsx`. En `medidas-b1.test.tsx`:
  - La prueba del 409 ahora espera que la medición de grasa se conserve.
  - La del peso escrito pasa de Cuerpo de DORFIN a la hoja.
  - Los límites del peso (antes 4b) están en `medidas-b2.test.tsx`, sección 4.

#### Para comprobar en el iPhone

1. Modo avión → círculo de la semana actual → guardar con las 4 obligatorias: la semana sale
   «Pendiente de subir» y la barra dice «1 medida pendiente».
2. Quitar el modo avión: la barra se vacía y la semana queda ✓.
3. «Registrar medidas» de la cabecera otra vez: «La semana N ya está registrada: cuenta solo como
   medición de grasa»; al guardar, la tarjeta muestra la nueva medición.
4. Cuerpo de DORFIN → Medidas: sin formulario; «Registrar medidas» abre la hoja.
5. En la hoja, peso 450: aviso y botón desactivado.
