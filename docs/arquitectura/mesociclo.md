# Mesociclo: fecha de inicio, peso con decimales, meta, duración y frecuencia (#19)

**Objetivo:** que un mesociclo empiece el día en que lo creas (hora de Colombia), acepte un peso con
decimales y guarde y use la meta, la duración y la frecuencia de medidas que eliges al crearlo.

**Estado:** aprobado el 13-12-2026 (hora de Colombia) con las decisiones de la sección 7.
Implementación en la rama `fix/mesociclo` (sección 6). Diagnóstico sobre `main` en `9792ae6`.
Las afirmaciones marcadas **[sonda]** se comprobaron ejecutando el backend de `main` contra la BD
SQLite temporal de `tests/conftest.py` con datos ficticios (la sonda vive fuera del repo; no se tocó
Neon).

---

## 1. Diagnóstico

### 1.1 Un peso con decimales no se puede guardar (y si se guardara, rompería la lectura)

| Dónde | Qué dice | Efecto |
|---|---|---|
| `app/models/mesociclo.py:12` | `peso_inicial = Column(Float)`, admite nulos | La BD sí acepta 75,5 |
| `app/schemas/training.py:76` | `MesocicloCreate.peso_inicial: int` (obligatorio) | `POST` y `PUT` con 75,5 dan **422** |
| `app/schemas/training.py:87` | `MesocicloResponse.peso_inicial: int` (obligatorio) | Si la BD tiene 75,5 **o `NULL`**, `GET /mesociclos/activo`, `GET /mesociclos/` y `GET /mesociclos/{id}` fallan con **500** |
| `dorfin-pwa/src/lib/hooks/index.ts:230-239` | `useCreateMesociclo` no tiene `onError` | El 422 no avisa: pulsas «Crear mesociclo» y la hoja se queda abierta sin decir nada |
| `MesocicloPage.tsx:825` | `peso_inicial: Number(form.peso_inicial) \|\| 0` | Campo vacío → se guarda **0 kg** y se muestra «Peso inicial: 0 kg» |

Ejemplo **[sonda]**, usuario ficticio:

- `POST /mesociclos/` con `peso_inicial: 75.5` → `422 int_from_float` («got a number with a
  fractional part»). Con `75.0` → `201` y se devuelve `75`.
- Fila con `peso_inicial = 80.5` puesta directamente en la BD → `GET /mesociclos/activo` lanza
  `ResponseValidationError` (500 en producción). Con `peso_inicial = NULL`, lo mismo (`int_type`).
  Hoy no puede pasar desde la app (la entrada ya exige entero), pero sí si se corrige un dato a mano
  en Neon: por eso la corrección de 1.1 va antes que cualquier SQL que ponga decimales.

**Otros pesos o medidas declarados `int`** (revisado `app/schemas/` y `app/models/`):

| Campo | Esquema | Columna | ¿Del mesociclo? |
|---|---|---|---|
| `MesocicloCreate/Response.peso_inicial` | `int` | `Float` | Sí → se corrige en #19 |
| `UserCreate.altura`, `UserCreate.peso` (`app/schemas/auth.py:10-11`) y los de `UserResponse`/actualización (`:41-42`) | `int` | **`Integer`** (`app/models/user.py:12-13`) | No: es el perfil. **[sonda]** registrarse con 75,5 kg → 422. Arreglarlo exige cambiar el tipo de columna en Neon: propuesta aparte (P3) |
| `MedidaSnapshot` (`training.py:99-105`) | `semana: int`, `medidas: dict` | — | No se usa en ningún endpoint. Las medidas semanales entran por `POST /mesociclos/{id}/medidas` con `body: dict` (`mesociclos.py:82`), sin validar: los decimales ya se guardan bien |
| `MedicionGrasa.peso` (`app/schemas/grasa.py:24`) | `float` | `Double` | Bien |
| Peso de cada medición semanal (`peso_kg` dentro de `historial_medidas`) | JSON | JSON | Bien (`parseFloat`, `MesocicloPage.tsx:756-759`) |

### 1.2 La fecha de inicio se calcula en UTC

`MesocicloPage.tsx:824`: `fecha_inicio: new Date().toISOString().split('T')[0]`. `toISOString()` da
la fecha en UTC: **de 19:00 a 24:00 en Colombia ya es el día siguiente.**

Ejemplo (comprobado con `date-fns` y `TZ=America/Bogota`): creas el mesociclo el **sábado 12-12-2026 a
las 20:00**.

| | `main` | Correcto |
|---|---|---|
| `fecha_inicio` guardada | `2026-12-13` | `2026-12-12` |
| «Inicio» en la cabecera | 13 dic | 12 dic |
| «Día» el sábado a las 20:00 | Día 1 | Día 1 |
| «Día» el domingo 13 | **Día 1** (otra vez) | Día 2 |
| Semana 2 se desbloquea (regla actual, 1.4) | viernes 18 | jueves 17 |

`differenceInDays` corta hacia cero: el sábado por la noche da 0 (y no −1), así que el error no se ve
ese día; se ve como un día de retraso en todo lo demás.

**Otros usos de fecha en el mesociclo** (revisados):

| Sitio | ¿Bien? |
|---|---|
| `MesocicloPage.tsx:659-661` (`parseISO(fecha_inicio)`, `differenceInDays/Weeks(new Date(), …)`) | Sí: hora local del teléfono |
| `MesocicloPage.tsx:684-685` (edad) | Sí: local |
| Fecha de cada medición semanal (`mesociclos.py:97`, `hoy_usuario`) | Sí desde #11 (12-12-2026). Las anteriores se guardaron con la fecha del servidor (UTC) |
| `Mesociclo.fecha_creacion` (`BaseModel`, `datetime.now()` del servidor) | UTC, pero no se muestra en ninguna pantalla. Fuera de alcance (ya anotado en zona-horaria.md, 9.4) |

No hay otro `toISOString()` en el mesociclo: `grep` en `MesocicloPage.tsx` solo encuentra la línea 824.

### 1.3 Meta, duración y frecuencia: qué se guarda, qué se ve y qué hace la app

**La causa:** `create_mesociclo` (`app/controllers/mesociclos.py:35-40`) construye el `Mesociclo` solo
con `usuario_id`, `fecha_inicio`, `peso_inicial` y `medidas`. El resto lo pone el constructor por
defecto (`app/models/mesociclo.py:21-22`). `PUT /mesociclos/{id}` (`:123-128`) y `POST
/{id}/extender` (`:149-153`) **sí** los guardan.

Ejemplo **[sonda]**: `POST` con `meta: "Fuerza", duracion_semanas: 12, frecuencia_medidas: "mensual"`
→ `201` con **`Hipertrofia, 4, semanal`**. El mismo cuerpo en `PUT` → `200` con `Fuerza, 12, mensual`.

| Campo | Lo que eliges (`MesocicloPage.tsx:1155-1194`) | Lo que se guarda | Dónde se ve | Qué hace la app con él |
|---|---|---|---|---|
| **Meta** | 7 opciones, por defecto Hipertrofia | Siempre `Hipertrofia` | Título grande de la tarjeta (`:949`), banner y hoja «¿Qué sigue?» (`:937`, `:1267`) | **Solo etiqueta.** No cambia nada más. Se puede cambiar después con «Guardar meta» de Perfil (`PerfilPage.tsx:527-539`, usa `PUT`) o con «¿Qué sigue?» |
| **Duración** | 8/12/16/24 semanas (o 3/6/9/12 meses × 4) | Siempre **4** | «Duración: 4 semanas» (`:956`) | Decide los meses (`totalMeses`, `:662`), la semana actual (tope, `:661`), el % (`:665`) y el banner «¡CICLO COMPLETADO!» (`:666`). Con 4: un solo mes y **no aparece «Historial de meses»** (`:1095`, solo si `totalMeses > 1`) |
| **Frecuencia** | Semanal / Mensual | Siempre `semanal` | En ninguna parte | **Nada.** Solo se usa al crear para multiplicar la duración × 4 si eliges meses (`:827-828`). Aunque se guardara, la pantalla pide medidas cada semana igual |

Consecuencia con los valores por defecto del formulario (12 semanas, semanal): el mesociclo queda de
**4 semanas**, la semana 4 se desbloquea el día 15 y, al registrar las 4, sale **«¡CICLO COMPLETADO!»
dos semanas después de empezar**, cuando esperabas 12.

Además (el formulario y el servidor no coinciden): si `duracion_semanas` llegara nulo, la PWA usa 12
(`:658`) y el servidor, 4.

### 1.4 El registro semanal va cada 5 días, pero las semanas son de 7

| Sitio | Regla |
|---|---|
| `MesocicloPage.tsx:736-738` `puedeRegistrarSemana` | Semana N se abre cuando `diasDesdeInicio ≥ 5·(N−1)` |
| `MesocicloPage.tsx:740-742` `diasParaDesbloquear` | «En Xd» con la misma regla de 5 |
| `MesocicloPage.tsx:661` `currentWeek` | `differenceInWeeks + 1`: semanas de **7** días, con tope en la duración |
| `MesocicloPage.tsx:664-666` | `progress` = semanas **registradas** / duración; «completado» = 100 % |
| `MesocicloPage.tsx:72` | `SEMANAS_POR_MES = 4`: un «mes» son 28 días |

Ejemplo, inicio martes 01-12-2026, duración 12 semanas (ya guardada bien):

- Viernes 11-12 (día 10): la cabecera dice **«Sem 2»**, pero la semana **3** ya se puede registrar
  (10 ≥ 10).
- La semana 12 se abre el día 55 (25-01-2027, en la semana 8 de calendario). Registrando cada vez que
  se abre, el banner **«¡CICLO COMPLETADO!»** sale el 25-01, cuando la semana 12 ni siquiera ha empezado (empieza el 16-02).
- Al revés: si pasan las 12 semanas sin registrar todas, `currentWeek` se queda en 12 y el ciclo nunca
  se da por terminado.

No sé si los 5 días fueron intencionados (margen para registrar antes de tiempo): no hay comentario ni
documento que lo explique. Lo trato como decisión (sección 3).

### 1.5 Visto de paso

- `PerfilPage.tsx:261-266` `MesocicloStats`: llama a `useState` **después** de un `return` condicional
  (`if (hist.length < 1) return null`). Si con Perfil abierto el historial pasa de 0 a 1, React lanza
  «Rendered more hooks than during the previous render» y Perfil deja de verse. ~~Entra en este PR
  (D7)~~.

  **Corrección (13-12-2026, al escribir la prueba):** el diagnóstico estaba mal. Con React 18.3.1 ese
  patrón no rompe Perfil: la rama corta no llama a **ningún** hook, y React solo detecta «menos
  hooks» si se llamó al menos a uno (`didRenderTooFewHooks = currentHook !== null && …`,
  `react-dom.development.js:15534`); al volver a tener mediciones, como el render anterior no tenía
  estado, monta los hooks de nuevo. Comprobado en las dos direcciones (1 → 0 y 0 → 1): ninguna
  lanza error; solo se reinicia qué semanas se comparan. Sin una prueba que falle con el código
  anterior, **no se cambia en este PR**. Sigue siendo una infracción de las reglas de los hooks: si
  alguien añade un hook antes del `return`, sí rompería.
- Los mesociclos anteriores siguen en Neon pero ninguna pantalla los muestra (`mesociclosApi.list` no
  se usa): ya anotado en perfil.md, 1.4.

---

## 2. Datos actuales

### 2.1 Consulta de solo lectura

Para el SQL Editor de Neon (o DBeaver; en modo Auto da igual, porque no escribe nada). La transacción
es `READ ONLY` y termina en `ROLLBACK`: PostgreSQL rechaza cualquier escritura dentro.

```sql
-- Mesociclos del usuario 1 (docs/arquitectura/mesociclo.md, 2.1). SOLO LECTURA.
BEGIN TRANSACTION READ ONLY;

SELECT
  m.id,
  m.fecha_inicio,
  to_char(m.fecha_inicio::date, 'TMDay')               AS dia_semana,
  m.fecha_creacion,                                     -- fecha del servidor (UTC) al crearlo
  m.peso_inicial,
  m.meta,
  m.duracion_semanas,
  m.frecuencia_medidas,
  h.semanas_registradas,
  h.primera_medida,                                     -- fecha de la medición más antigua
  -- Indicios (no certezas: no se guarda la hora de creación):
  m.fecha_inicio::date > (now() AT TIME ZONE 'America/Bogota')::date
                                                        AS empieza_en_el_futuro,
  h.primera_medida IS NOT NULL
    AND h.primera_medida::date < m.fecha_inicio::date   AS medida_antes_del_inicio,
  (m.meta, m.duracion_semanas, m.frecuencia_medidas)
    = ('Hipertrofia', 4, 'semanal')                     AS valores_por_defecto,
  m.peso_inicial IS NULL
    OR m.peso_inicial <> trunc(m.peso_inicial)          AS peso_rompe_la_lectura
FROM mesociclos m
LEFT JOIN LATERAL (
  SELECT count(*)                       AS semanas_registradas,
         min(s ->> 'fecha')             AS primera_medida
  FROM jsonb_array_elements(
         CASE WHEN jsonb_typeof(m.historial_medidas::jsonb) = 'array'
              THEN m.historial_medidas::jsonb ELSE '[]'::jsonb END) AS s
) h ON true
WHERE m.usuario_id = 1
ORDER BY m.fecha_inicio, m.id;

ROLLBACK;
```

Cómo leerla:

| Columna | Si sale `true` |
|---|---|
| `empieza_en_el_futuro` | Seguro desplazada: se creó de noche y aún no ha llegado ese día |
| `medida_antes_del_inicio` | Casi seguro desplazada: registraste medidas «antes» de empezar |
| `valores_por_defecto` | Meta, duración y frecuencia probablemente no son las que elegiste (1.3), salvo que de verdad eligieras Hipertrofia, 4 semanas, semanal (4 semanas no está entre las opciones del formulario) |
| `peso_rompe_la_lectura` | Ese mesociclo daría 500 hoy (1.1). Si es el más reciente, Mesociclo y Perfil no lo cargarían |

Si `fecha_inicio` cae al día siguiente de cuando recuerdas haberlo creado (y lo creaste después de las
19:00), está desplazada aunque los indicios den `false`.

Si la consulta falla con «column … does not exist» en `meta`, `duracion_semanas` o
`frecuencia_medidas`: la tabla se creó antes de que existieran esas columnas y `create_all` no las
añadió. Sería otro problema (y entonces el `PUT` tampoco funcionaría); avísame antes de seguir.

### 2.2 Resultado (13-12-2026) y decisión: no se corrigen datos

Consulta 2.1 ejecutada por ti en Neon:

| id | fecha_inicio | peso_inicial | meta | duracion_semanas | frecuencia_medidas |
|---|---|---|---|---|---|
| 2 | 2026-07-02 | 102 | Hipertrofia | 4 | semanal |
| 4 | 2026-07-09 | 105 | Hipertrofia | 4 | semanal |
| 5 | 2026-07-15 | 100 | Definición | 4 | semanal |

- Ningún peso con decimales ni nulo: ninguno rompe la lectura.
- Los tres tienen 4 semanas (el valor que impone el fallo de 1.3); el 5 cambió de meta después
  (por `PUT` o «¿Qué sigue?»).
- **No se corrigen**: son mesociclos terminados. Se quita del plan el SQL de corrección.
- **Nada de decimales en Neon hasta que el arreglo esté publicado** (1.1).
- Comprobación después de publicar: crearás un mesociclo nuevo desde el iPhone (sección 6).

Consecuencia para la implementación: el mesociclo activo (id 5) tiene **4 semanas**, que no es una
opción del formulario. «Guardar meta» de Perfil hace `PUT` con la duración guardada, así que la
validación de D3 no puede rechazarla (3.1).

---

## 3. Meta, duración y frecuencia: qué debería hacer la app

### 3.1 Lo que entra en #19 (corrección, sin funciones nuevas)

- **Guardar los tres al crear** (`mesociclos.py:35-40`): pasar `meta`, `duracion_semanas` y
  `frecuencia_medidas` al constructor.
- **Peso** (D2, D3): `float` en los dos esquemas; obligatorio al crear y editar, `> 0` y `≤ 400`
  (como `grasa.py:24`). En la respuesta, `Optional[float]` (la columna admite nulos: leer nunca da 500).
- **Sin meta, duración o frecuencia en el `POST`**: lo que el formulario trae marcado (Hipertrofia,
  12 semanas, semanal), no 4 semanas, que no es una opción.
- **Validación** (D3), con un 422 y un mensaje en español en `detail[].msg` (sin el prefijo «Value
  error» de Pydantic):

  | Campo | Al crear (`POST`) | Al editar (`PUT`) | Al extender |
  |---|---|---|---|
  | `meta` | Una de las 7 de la PWA (`METAS`, igual en Mesociclo y Perfil) | Igual | Igual |
  | `frecuencia_medidas` | `semanal` o `mensual` | Igual | — |
  | `duracion_semanas` | Las opciones del formulario: semanal 8/12/16/24; mensual 3/6/9/12 meses = 12/24/36/48 semanas | Esas, **o la duración ya guardada** | — |
  | `semanas_extra` | — | — | 4/8/12/16 (las de «¿Qué sigue?») |

  **Por qué el `PUT` acepta la duración guardada:** «Guardar meta» de Perfil reenvía la duración
  actual. Tu mesociclo activo tiene 4 semanas (2.2) y uno extendido tendrá sumas como 28 o 40, que
  no son opciones del formulario. Si el `PUT` las rechazara, cambiar la meta en Perfil daría error.
  Las opciones se exigen para **cambiar** la duración; dejarla como está siempre se puede.
- **Avisos de error en la PWA** (D1): crear, extender («¿Qué sigue?») y «Guardar meta» muestran el
  mensaje del servidor si fallan (hoy crear y extender no dicen nada). Antes de enviar, crear comprueba
  el peso (vacío, ≤ 0 o > 400) y avisa sin hacer la petición.
- **Fecha:** `fechaLocal()` en `MesocicloPage.tsx:824`.
- **Desbloqueo cada 7 días** (D4): semana N se abre el día `7·(N−1)`.

### 3.2 Opciones para cada campo

**Meta**

| Opción | Qué es | |
|---|---|---|
| **M1. Solo guardarla** | Sigue siendo una etiqueta | **Recomendada.** Es lo que la pantalla ya promete |
| M2. Que cambie algo (p. ej. RIR o repeticiones sugeridas según la meta) | Función nueva | Fuera de #19; no la propongo |

`users.meta` y `mesociclos.meta` son dos campos distintos: «Guardar meta» de Perfil escribe los dos,
crear un mesociclo solo el segundo. No lo cambiaría en #19.

**Duración**

| Opción | Qué es | |
|---|---|---|
| **D-a. Guardarla y dejar todo lo demás como está** | El % y el fin de ciclo siguen contando semanas **registradas** | **Recomendada** junto con S1 (abajo) |
| D-b. Progreso por tiempo (semana actual / duración) | Cambia el significado del % y del banner | No lo recomiendo en #19: es otra decisión de diseño |

**Desbloqueo de la semana siguiente** (1.4)

| Opción | Regla | Efecto con inicio el martes 01-12 |
|---|---|---|
| **S1. Cada 7 días** | Semana N se abre el día `7·(N−1)`, igual que «Sem N» | Semana 2 el martes 08-12; ciclo de 12 semanas, como pronto el 16-02 (semana 12) |
| S2. Cada 7 días con margen de 1–2 días | Se abre el día `7·(N−1) − margen` | Permite medir el domingo si el ciclo empezó el martes |
| S3. Dejarlo en 5 | Sin cambios | La cabecera y los círculos siguen sin coincidir |

Recomiendo **S1**: es la única regla en la que «Sem N», «En Xd» y el desbloqueo dicen lo mismo. Si
mides siempre el mismo día de la semana y no coincide con el inicio, S2 con margen 2.

**Frecuencia de medidas**

| Opción | Qué es | |
|---|---|---|
| **F1. Guardarla y nada más** | Se guarda lo que eliges. «Mensual» solo cambia las unidades del formulario de duración, como hoy | **Recomendada para #19** (es la corrección) |
| F2. Quitar el selector | Menos opciones que no hacen nada | Cambia la pantalla; no lo haría sin que lo pidas |
| F3. Usarla de verdad | Con «mensual», un solo círculo por mes (semanas 1, 5, 9…) y el % sobre esos registros | **Función nueva → propuesta aparte P1** |

### 3.3 Propuestas aparte (no entran en #19)

- **P1. Frecuencia mensual real** (F3): `renderSemanas` muestra solo las semanas de medida
  (`1 + 4·k`); el desbloqueo pasa a cada 28 días; `progress` = registros / número de meses. Hay que
  decidir qué pasa con mesociclos mensuales ya creados con registros semanales. Documento propio.
- **P2. Ver los mesociclos anteriores** (perfil.md, 1.4).
- **P3. Peso y altura con decimales en el perfil** (`users.peso`, `users.altura`): cambio de esquema
  (`ALTER TABLE users ALTER COLUMN peso TYPE double precision`, sin pérdida de datos: un entero cabe en
  un `double`), con su procedimiento en Neon y tu aprobación. Toca registro, Perfil y el cálculo de
  grasa, que usa `user.peso`.

---

## 4. Relación con el ciclo por vueltas (#26) — solo anotado

El mesociclo cuenta semanas de 7 días desde `fecha_inicio` (`differenceInWeeks`, «Sem N»,
`SEMANAS_POR_MES = 4`) y no sabe nada de las vueltas del ciclo (`docs/arquitectura/ciclo-entrenamiento.md`,
sección 9). Hoy tu ciclo dura 7 días, así que una semana del mesociclo y una vuelta coinciden en
duración, pero **no en el día de inicio** (la vuelta empieza cuando terminas la anterior; el mesociclo,
el día que lo creas) ni ante retrasos (una vuelta con retraso dura más de 7 días). Si el ciclo pasa a 8
días, o si te retrasas, «semana N» y «vuelta N» se separan.

Cuando haga falta: decidir si el mesociclo se mide en vueltas (registrar medidas al cerrar una vuelta)
o sigue en semanas de calendario. No se resuelve aquí; S1 (sección 3.2) es compatible con ambas,
porque solo alinea el desbloqueo con la semana que ya se muestra.

---

## 5. Pruebas (fallan con `main`, pasan con la rama)

### 5.1 Backend — `tests/test_mesociclo.py`

| Prueba | `main` | Rama |
|---|---|---|
| `POST` con `peso_inicial: 75.5` | 422 | 201, devuelve 75.5 |
| `PUT` con `peso_inicial: 80.5` | 422 | 200, 80.5 |
| Fila con `peso_inicial = 80.5` puesta en la BD → `GET /mesociclos/activo` | `ResponseValidationError` (500) | 200, 80.5 |
| Fila con `peso_inicial = NULL` → `GET /mesociclos/activo` | `ResponseValidationError` (500) | 200, `null` |
| `POST` con `meta: Fuerza, duracion_semanas: 12, frecuencia_medidas: mensual`; luego `GET /activo` | Hipertrofia, 4, semanal | Fuerza, 12, mensual |
| `POST` con peso 0, −5 o 400,5 | 201 (0 y −5) / 422 | 422 con mensaje en español |
| `POST` con duración 10 (semanal) o 8 (mensual), meta «Volumen», frecuencia «diaria» | 201 | 422 con mensaje en español |
| `PUT` que reenvía la duración guardada (4, mesociclo antiguo) cambiando solo la meta | 200 | 200 (control: Perfil sigue funcionando) |
| `PUT` que cambia la duración a 10 | 200 | 422 |
| Extender con `semanas_extra: 5` o meta fuera de la lista | 200 | 422 |
| Extender con 8 semanas y meta válida | 200 | 200 (control) |

### 5.2 PWA — `dorfin-pwa/src/tests/mesociclo.test.tsx`

Con `process.env.TZ = 'America/Bogota'` y su comprobación previa (como `zona-horaria.test.tsx`), para
que también falle en el CI, que está en UTC; reloj falso solo para `Date`.

| Prueba | `main` | Rama |
|---|---|---|
| Crear el sábado 12-12-2026 a las 20:00 (`2026-12-13T01:00:00Z`): el `POST` lleva `fecha_inicio: '2026-12-12'` | `'2026-12-13'` | `'2026-12-12'` |
| Crear (con un peso válido) y que el servidor responda 422 con un mensaje: se muestra ese mensaje | sin aviso | aviso con el mensaje |
| Crear con el peso vacío: no sale ninguna petición y se avisa | envía 0 | aviso, sin petición |
| Extender y que el servidor responda 422: se muestra el mensaje | sin aviso | aviso |
| «Guardar meta» de Perfil y que el `PUT` del mesociclo responda 422: se muestra el mensaje | «Error al actualizar» | el mensaje |
| Inicio 01-12, hoy 11-12 (día 10, «Sem 2»): la semana 3 dice «En 4d» | semana 3 abierta | «En 4d» |
| Inicio 01-12, hoy 08-12 (día 7): la semana 2 está abierta (control) | pasa | pasa |

`VERSION_CACHE`: no hace falta subirlo. La forma de `mesociclo-activo` no cambia (`peso_inicial` ya
era `number`; ahora puede traer decimales).

---

## 6. Entrega

Rama `fix/mesociclo` desde `main`. Primero las pruebas (fallan), después cada arreglo:

1. Documento.
2. Backend: prueba; peso `float`, validaciones con mensaje (D2, D3) y `POST` que guarda meta,
   duración y frecuencia (`app/schemas/training.py`, `app/controllers/mesociclos.py`).
3. PWA: pruebas (7, todas fallan con `main`).
4. PWA: `fechaLocal()` al crear.
5. PWA: avisos de error al crear, extender y guardar meta (`src/lib/api/errores.ts`, fuera de los
   archivos de `HUELLA_API`); peso comprobado antes de enviar (D1).
6. PWA: desbloqueo cada 7 días (D4).

Resultado: backend 180 pruebas, PWA 310; `npm run build` con `sw.js` y manifiesto.

Un solo PR con «Closes #19», CI en verde, sin fusionar hasta que lo apruebes. **Sin cambios de
esquema ni de datos.** Orden de despliegue: la PWA nueva con el backend anterior sigue funcionando
(envía lo mismo; solo los mensajes de error serán los antiguos); el backend nuevo con la PWA anterior,
también (la PWA anterior no deja elegir valores fuera de las listas, salvo el peso vacío → 0, que
ahora da 422 en vez de guardar 0 kg).

Después de publicar: crear un mesociclo nuevo en el iPhone y comprobar que muestra la meta, la
duración y el «Inicio» de hoy (mejor después de las 19:00) y que acepta un peso con decimales.


## 7. Decisiones (13-12-2026)

1. **D1 — Alcance:** el de 3.1 en un solo PR, más avisos de error en la PWA si crear o editar el
   mesociclo falla.
2. **D2 — Peso:** obligatorio, mayor que 0.
3. **D3 — Validación:** peso > 0 y ≤ 400; duración, meta y frecuencia solo entre las opciones del
   formulario; lo que no cumpla, 422 con un mensaje claro que la PWA muestre. (El `PUT` acepta además
   la duración ya guardada: ver 3.1.)
4. **D4 — Desbloqueo:** cada 7 días (S1).
5. **D5 — Frecuencia:** en #19 solo se guarda (F1); usarla de verdad queda como propuesta P1.
6. **D6 — Datos:** resultado en 2.2. No se corrigen; nada de decimales en Neon hasta publicar.
7. **D7 — Aparte:** incidencia nueva para el peso y la altura enteros del perfil (P3, cambio de
   esquema). El fallo de `MesocicloStats` iba a entrar en este PR, pero no se reproduce (1.5): queda
   fuera hasta que decidas.
