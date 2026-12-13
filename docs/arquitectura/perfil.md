# Perfil: historiales y foto de perfil

Estado: **aprobado el 12-12-2026** (decisiones en la sección 6). Se entrega en tres PR.

Cómo se ha comprobado: lectura del código (`PerfilPage.tsx`, `CuerpoDorfinPage.tsx`,
`MesocicloPage.tsx`, `controllers/auth.py`, `training_logs.py`, `rutina_ejercicios.py`,
`routines.py`, `mesociclos.py`), historial de git, y una sonda temporal con `TestClient` sobre
la BD SQLite de `tests/conftest.py` y datos ficticios (fuera del repo; no se ha tocado Neon ni
Render). Los resultados de la sonda se citan como **[sonda]**.

---

## 1. Qué guarda o muestra Perfil como historial

| # | Qué se ve en Perfil | De dónde sale | Dónde se guarda | ¿Funciona? |
|---|---|---|---|---|
| 1 | **Récords personales** y su modal **«Historial de progreso»** (peso × reps por fecha, flechas ↑↓) | `GET /training-logs/stats` y `GET /training-logs/ejercicio/nombre/{nombre}/historial` | Tabla `training_logs` en Neon | **No del todo: se borra al borrar el ejercicio o la rutina** (1.1) |
| 2 | **Stats del mes** (entrenos, «KG totales», PRs nuevos) | `GET /training-logs/stats` | `training_logs` en Neon | Se guarda; «KG totales» no es lo que dice (1.2) |
| 3 | **Volumen mensual** (gráfica S1…S4 y % de cambio) | `stats.volumen_semanal` | `training_logs` en Neon | Se guarda; la agrupación por semanas es incorrecta (1.3) |
| 4 | **Progreso del mesociclo** (comparar medidas semana a semana) | `GET /mesociclos/activo` → `historial_medidas` | Columna JSON `mesociclos.historial_medidas` en Neon | **Sí** **[sonda]**; solo se ve el mesociclo más reciente (1.4) |
| 5 | Foto de perfil | `users.foto_url` | Disco del servidor de Render | **No** (sección 2) |
| — | *(Fuera de Perfil, pero nació como «perfil»)* Historial de **grasa corporal** de «Cuerpo de DORFIN» | `useGrasaCorporal()` | Solo `localStorage` del teléfono (`dorfin-grasa-u{id}-historial`) | Se guarda, pero solo en ese teléfono (1.5) |

Mi hipótesis de cuál es «el historial que no se guarda»: **el 1** (se pierde de verdad, en el
servidor, con un solo toque y sin confirmación) o **el de grasa corporal** (no está en el
servidor). Dime cuál notabas; la propuesta cubre los dos.

### 1.1 Récords e «Historial de progreso»: borrar un ejercicio borra su historial

Qué se quería: el commit `83a1438` (07-06-2026, «Add exercise name persistence, cascade
deletes…») añadió `TrainingLog.nombre_ejercicio` y `_get_nombre_ejercicio()` usa primero ese
nombre «(sobrevive a borrados)», y CLAUDE.md lo dice así: *«Los registros de entrenamiento
guardan `nombre_ejercicio` para que el historial sobreviva al borrado del ejercicio de la
rutina»*. Después, `5c75367` (13-06-2026) añadió el historial **por nombre**, para que el mismo
ejercicio en dos rutinas comparta historial. La intención es clara: **el historial de un
ejercicio no debe depender de que el ejercicio siga en una rutina**.

Qué hace el código:

- `DELETE /rutinas/{rutina_id}/ejercicios/{id}` (`rutina_ejercicios.py:86`) ejecuta
  `db.query(TrainingLog).filter(TrainingLog.ejercicio_id == ejercicio_id).delete()` antes de
  borrar el ejercicio. `DELETE /rutinas/{id}` (`routines.py:174`) hace lo mismo con cada
  ejercicio de la rutina. Ambos vienen del primer commit de los controladores (`33289ac`), así
  que el «cascade delete» y la «persistencia del nombre» se contradicen desde el principio.
- **[sonda]** Dos series de «Sentadilla» (60 y 70 kg) → historial con 2 registros y un PR. Tras
  borrar el ejercicio de la rutina: historial 0, PRs `[]`, registros totales 0.
- En la PWA, el icono de papelera de `RutinaDetailPage.tsx:288` y de `RutinasPage.tsx:336`
  borra **con un toque, sin confirmación**.
- Agravante: el filtro no incluye `usuario_id`, y `ejercicio_id` puede ser el id de un
  `RutinaEjercicio` **o** de un `Exercise` del catálogo (son tablas distintas con ids que se
  solapan). Borrar el ejercicio de rutina 5 borra también los registros de quien hubiera
  registrado el ejercicio del catálogo 5. Con un solo usuario el efecto es el mismo: se pierden
  registros que no tocaban.
- Aunque no se borraran, `GET …/nombre/{nombre}/historial` busca por los **ids de los
  ejercicios que aún existen** con ese nombre (`ids_por_nombre`), no por
  `TrainingLog.nombre_ejercicio`: un ejercicio ya quitado de todas las rutinas devolvería
  `logs: []`. Lo mismo `PrecargaSinConexion` («la última vez»).

Lo que ya se borró en Neon no se recupera desde la app. Solo podría volver con una restauración
de Neon a un momento anterior, si el plan lo permite y la ventana de historial no ha pasado
(hay que mirarlo en el panel de Neon; no lo he comprobado).

### 1.2 «KG totales» y «Volumen mensual» no son volumen

`get_stats` suma `_parse_peso(log.anotaciones)` de cada registro: **el peso de la barra, sin
multiplicar por repeticiones**. **[sonda]** 60 kg × 5 + 70 kg × 5 → `kg_totales_mes = 130`
(el volumen sería 650). El modal de récords sí usa peso × reps, así que las dos pantallas no
cuadran. Se guarda bien; lo que está mal es el cálculo. No es «historial que no se guarda»;
lo anoto y lo dejo fuera de la entrega salvo que digas lo contrario.

### 1.3 La gráfica semanal mezcla semanas

`volumen_semanal` toma los registros de las últimas 4 semanas (lunes a domingo), pero las
etiqueta con la «semana del mes» según el día (`(día - 1) // 7 + 1`) y las ordena como texto.
Si las 4 semanas cruzan un cambio de mes, el 20 de noviembre queda en «S3» y aparece **después**
del 2 de diciembre («S1»), y el % de cambio compara la etiqueta primera con la última, no la
semana más antigua con la más reciente. Tampoco es pérdida de datos; misma decisión que 1.2.

### 1.4 Progreso del mesociclo: se guarda, pero solo se ve el último

`POST /mesociclos/{id}/medidas` añade una instantánea a `historial_medidas` (JSON en Neon) y
Perfil la lee de `/mesociclos/activo`. **[sonda]**: guardar la semana 1 y luego cambiar la meta
(`PUT /mesociclos/{id}`, lo que hace «Guardar meta» de Perfil) conserva el historial (1
instantánea). Limitaciones, no fallos de guardado:

- «Activo» = el de `fecha_inicio` más reciente. Al crear un mesociclo nuevo, el historial del
  anterior sigue en Neon pero **ninguna pantalla lo muestra** (`mesociclosApi.list` no se usa).
  Puede *parecer* que se perdió.
- `POST /mesociclos/` ignora `meta`, `duracion_semanas` y `frecuencia_medidas` del cuerpo
  **[sonda]**: siempre crea «Hipertrofia, 4 semanas, semanal». Y `MesocicloCreate.peso_inicial`
  es `int`: un peso con decimales da 422 **[sonda]** (la columna es `Float`). Afecta a
  Mesociclo, no a Perfil; lo anoto.

### 1.5 Historial de grasa corporal: solo en el teléfono

`useGrasaCorporal()` (`src/lib/hooks/index.ts:229`) guarda cada cálculo en `localStorage`
(`dorfin-grasa-u{id}-historial`, máx. 200 entradas) desde «Cuerpo de DORFIN» (se abre desde
Mesociclo; los commits `8f7c007`/`33c4729` lo llamaron «feat(profile)»). No se envía al backend
(ya figura en «Pendientes conocidos» de CLAUDE.md). Funciona en el mismo teléfono y navegador;
se pierde al cambiar de teléfono, borrar los datos de Safari, o si iOS limpia el almacenamiento
de la web. Cerrar sesión no lo borra.

---

## 2. La foto de perfil

### 2.1 Dónde se guarda y por qué no se ve

`POST /auth/me/foto` (`controllers/auth.py:189`):

1. Escribe el archivo en `fotos/{id}_{uuid}.ext` **en el disco del proceso de Render** y guarda
   en `users.foto_url` la ruta **relativa** `/static/fotos/…`.
2. **`main.py` no monta `/static`** (ni lo ha montado nunca: `git log -S StaticFiles` solo
   aparece en un ejemplo de `dorfin-pwa/README.md` que monta `/images`). **[sonda]**: la subida responde 200 con
   `{"foto_url": "/static/fotos/1_….png"}` y `GET` de esa ruta da **404**.
3. La PWA pone esa ruta tal cual en `<img src>`. Al ser relativa, el navegador la pide a
   **Vercel**, no a la API; `vercel.json` reescribe todo a `index.html`, así que recibe HTML y
   la imagen sale rota. Aunque se pidiera a la API, daría 404 (punto 2).
4. Aunque se montara `/static`, el plan gratuito de Render tiene **sistema de archivos efímero**:
   el archivo desaparece al redesplegar, reiniciar o dormirse (a los 15 min sin uso).

Por qué «no se actualiza»: la subida sí funciona y el toast dice «Foto actualizada», pero la URL
que se guarda nunca da una imagen. Además: no hay límite de tamaño (una foto del iPhone son
varios MB por la red móvil), cada subida deja un archivo nuevo sin borrar el anterior, y elegir
**el mismo archivo** dos veces no dispara `onChange` (el `<input>` no se vacía).

Datos ya guardados: en Neon, `users.foto_url` contiene hoy una ruta `/static/fotos/…` que no
apunta a nada. Hay que tratarla como «sin foto» (ver 2.3).

### 2.2 Opciones

Tamaño de referencia: recortada en el teléfono a 256 × 256 px y JPEG calidad ~0,8, una foto de
cara ocupa del orden de **15–40 KB** (en base64, un tercio más).

| Opción | Ventajas | Riesgos | Límites |
|---|---|---|---|
| **A. En la BD, en la columna que ya existe** (`users.foto_url` = `data:image/jpeg;base64,…`) | Sin cambio de esquema ni migración. Sobrevive a Render. Funciona sin conexión gratis: `authStore` ya persiste `user`. Mismo teléfono y otros. | `/auth/me` y la respuesta de login crecen ~50 KB. Hay que validar en el servidor (tamaño, tipo, que decodifique). | Límite que pondría: **≤ 150 KB** de cadena. `VARCHAR` sin longitud en PostgreSQL no limita. Neon gratuito: almacenamiento total del orden de 0,5 GB (comprobar en el panel) → irrelevante para una foto. `localStorage` ~5 MB: cabe. |
| **B. En la BD, tabla nueva** `fotos_perfil(usuario_id PK, datos BYTEA, tipo, actualizada)` + `GET /auth/me/foto` | Respuestas de `/auth/me` ligeras. `create_all` crea la tabla sola (no es un `ALTER`). | `<img>` no envía `Authorization`: la PWA tendría que pedirla con axios y crear un `blob:`; y añadirla a la caché sin conexión. Más código. | Igual que A. |
| **C. Solo en el teléfono** (IndexedDB/Dexie) | Cero servidor; privacidad máxima. | Se pierde al cambiar de teléfono o borrar datos; no se ve en otro dispositivo. Mismo problema que el historial de grasa. | Sin límite práctico. |
| **D. Almacenamiento externo gratuito** (Cloudinary, Supabase Storage, Cloudflare R2…) | Pensado para imágenes, CDN, redimensionado. | Otra cuenta, otra clave en Render, otra dependencia que puede cambiar sus condiciones; para una foto de 30 KB es desproporcionado. Datos personales en un tercero (habría que mencionarlo en Privacidad). | Cuotas de cada proveedor: **no las he comprobado**; habría que verificarlas en su web si se elige. |

**Recomendación: A.** Es una PWA de un usuario, la foto es pequeña y A no toca el esquema.
Si algún día la foto pesa más o hay más usuarios, pasar a B es sencillo.

### 2.3 Cómo quedaría A (para aprobar; no implementado)

- **PWA**: al elegir el archivo, `createImageBitmap` + `<canvas>` recorta al cuadrado central,
  reduce a 256 px y exporta JPEG (`toBlob`, que Safari soporta); se envía como data URL en
  `PUT /auth/me/foto` (JSON). Vaciar el `<input>` tras cada elección. Mostrar `foto_url` solo
  si empieza por `data:image/`; cualquier otro valor (las rutas `/static/…` viejas) = sin foto.
  Sin conexión: el botón se desactiva como «Guardar meta» (`exigirConexion`).
- **API**: `PUT /auth/me/foto` acepta `{foto: "data:image/(jpeg|png|webp);base64,…"}`,
  rechaza > 150 KB, base64 inválido o bytes que no empiecen por la firma del tipo declarado
  (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF…WEBP`); guarda en `users.foto_url`.
  `DELETE /auth/me/foto` la quita. `POST /auth/me/foto` (multipart a disco) se retira.
  Sin Pillow: no hace falta, el redimensionado lo hace el teléfono.
- **Neon**: sin cambio de esquema. Opcional, tras tu aprobación, limpiar las rutas muertas.
  Primero solo lectura:
  `SELECT id, left(foto_url, 30) FROM users WHERE foto_url LIKE '/static/%';`
  y después `UPDATE users SET foto_url = NULL WHERE foto_url LIKE '/static/%';`.
  No es imprescindible: la PWA ya las trataría como «sin foto».
- **Caché sin conexión**: `foto_url` va en `user` (zustand), no en una consulta de
  `CLAVES_PERSISTIDAS`; no hay que subir `VERSION_CACHE`.

---

## 3. Propuesta para el historial (para aprobar; no implementado)

Sin cambios de esquema en ninguno de estos puntos.

1. **No borrar registros al borrar un ejercicio o una rutina.** `DELETE` de ejercicio y de rutina
   dejan `training_logs` intactos (el `ejercicio_id` queda huérfano; el nombre ya está en
   `nombre_ejercicio`). Es lo que CLAUDE.md dice que pasa hoy.
2. **Historial por nombre también por `nombre_ejercicio`.** `…/nombre/{nombre}/historial`,
   los PR y «la última vez» de la precarga incluyen los registros cuyo
   `lower(trim(nombre_ejercicio))` coincide, existan o no sus ejercicios. Sin duplicar los que
   ya salen por id.
3. **Confirmación al borrar** en las dos papeleras («¿Quitar Sentadilla de la rutina? Su
   historial se conserva.»).
4. Opcional, decide tú: corregir «KG totales/Volumen» a peso × reps (1.2) y la agrupación
   semanal (1.3). Cambian números que ya ves; por eso no los incluyo sin que lo digas.
5. Historial de grasa corporal al servidor (1.5): sería una tabla nueva
   (`mediciones_grasa`, la crea `create_all`) más subir lo que haya en `localStorage` la primera
   vez. Es un cambio mayor; propongo dejarlo para otra entrega con su propio documento.

## 4. Pruebas (fallarían con `main`, pasarían con la rama)

Backend (`tests/test_perfil.py`, BD SQLite de `conftest`, datos ficticios):

- Borrar un ejercicio de la rutina conserva sus registros, su PR en `/stats` y su historial por
  nombre (hoy: 0 registros).
- Borrar una rutina conserva los registros de sus ejercicios.
- Borrar el ejercicio de rutina con id N no toca los registros del ejercicio de catálogo con id N.
- Historial por nombre de un ejercicio que ya no está en ninguna rutina devuelve sus registros.
- `PUT /auth/me/foto` con data URL válida guarda y `/auth/me` la devuelve; > 150 KB, tipo no
  permitido, base64 roto o firma que no coincide → 400/413; `DELETE` la quita.

PWA (vitest):

- Perfil con `foto_url = '/static/fotos/x.png'` muestra el icono, no un `<img>` roto.
- Elegir una imagen llama a la API con una data URL ≤ 150 KB y 256 × 256 (canvas simulado).
- La papelera pide confirmación y no borra si se cancela.

## 5. Para aprobar

1. ¿Cuál era el historial que notabas: récords/historial de ejercicio (1.1), grasa corporal
   (1.5) u otro?
2. ¿Opción A para la foto (data URL en `users.foto_url`, ≤ 150 KB, recortada en el teléfono)?
3. ¿Puntos 1–3 de la sección 3? ¿Y el 4 (corregir volumen y semanas)?
4. ¿Limpiar en Neon las rutas `/static/…` con la consulta de 2.3, o dejarlas?
5. Entrega propuesta: rama `fix/perfil` desde `main`, commits separados (pruebas → registros
   que sobreviven → historial por nombre → confirmación → foto), PR con CI en verde.

## 6. Decisiones (12-12-2026)

Aprobado, en tres PR y en este orden:

1. **PR 1 (urgente): dejar de perder historial** — rama `fix/historial-perfil`.
   - Borrar un ejercicio o una rutina nunca borra sus `training_logs`; se quedan con su
     `nombre_ejercicio`.
   - Historial y récords se buscan también por `nombre_ejercicio`: el de un ejercicio borrado
     sigue visible.
   - Confirmación en las dos papeleras que diga qué se borra y qué se conserva («el historial
     de tus series se conserva»).
   - Comprobar que la precarga, «La última vez» y el peso sugerido siguen funcionando con
     registros cuyo ejercicio ya no existe.
2. **PR 2: foto de perfil**, opción A de 2.2–2.3: recorte en el teléfono a 256 × 256 JPEG,
   data URL de máximo 150 KB en `users.foto_url`, validación de tipo y tamaño en el backend,
   una `foto_url` antigua con ruta relativa = «sin foto», y elegir el mismo archivo dos veces
   funciona.
3. **PR 3: estadísticas y grasa corporal**: «KG totales» como volumen real (peso × reps),
   gráfica semanal por semanas reales, e historial de grasa corporal en el servidor subiendo
   la primera vez el del teléfono. **Cambia el esquema: antes, su propia sección de diseño y
   aprobación.**

La limpieza de rutas `/static/…` en Neon (2.3) no se ha decidido; la PWA las tratará como
«sin foto» de todos modos.

## 7. PR 1 implementado (rama `fix/historial-perfil`)

- `DELETE /rutinas/{id}/ejercicios/{id}` y `DELETE /rutinas/{id}` ya no tocan `training_logs`.
- `GET /training-logs/ejercicio/nombre/{nombre}/historial` devuelve los registros por id (de
  los ejercicios que existen con ese nombre) **o** por `lower(trim(nombre_ejercicio))`, nunca
  los de descanso (`ejercicio_id = 0`). «La última vez» y el peso sugerido de `EjercicioPage`
  salen de ese endpoint, así que funcionan sin cambios en la PWA.
- `GET /rutinas/precarga` aplica la misma regla en la misma consulta (dos `row_number`, por id y
  por nombre guardado): sigue con un número fijo de consultas (≤ 6, lo comprueba su prueba).
- Los récords de `/stats` ya agrupaban por el nombre del registro: vuelven a verse en cuanto
  los registros dejan de borrarse.
- Papeleras: `window.confirm` con el nombre, qué se borra y «El historial de tus series se
  conserva» (`src/lib/borrado.ts`).

Límites que quedan (anteriores a este cambio, no corregidos):

- Lo ya borrado en Neon no vuelve (ver 1.1).
- `ejercicio_id` no distingue ejercicio de rutina y de catálogo: si un ejercicio del catálogo
  tiene el mismo id que uno de rutina borrado y el nombre buscado es el del catálogo, el
  historial por id incluye las series del borrado. Ya pasaba antes con ejercicios vivos.
- SQLite (solo pruebas) reutiliza el id más alto tras borrarlo; PostgreSQL no. Las pruebas
  evitan depender de ello.
- PostgreSQL `lower` trata bien las mayúsculas acentuadas; SQLite solo las ASCII.

## 8. PR 2 implementado (rama `fix/foto-perfil`)

- **API** (`app/utils/foto_perfil.py`): `PUT /auth/me/foto` con `{"foto": "data:image/…;base64,…"}`.
  Más de 150 KB (150 × 1024 caracteres de la data URL) → 413. Tipo distinto de JPEG, PNG o
  WebP (SVG tampoco: puede llevar scripts), base64 inválido o bytes sin la firma del tipo
  declarado → 400. `DELETE /auth/me/foto` la quita. El `POST` multipart que escribía en el
  disco de Render ya no existe (405). Sin cambios de esquema.
- **PWA** (`src/lib/fotoPerfil.ts`): `prepararFoto` recorta el cuadrado central, lo reduce a
  256 × 256 y lo exporta en JPEG con calidad 0,85; si no cabe en 150 KB, baja a 0,7, 0,55 y
  0,4, y si aun así no cabe, falla sin enviar nada. `fotoVisible` solo acepta data URL de
  JPEG, PNG o WebP: las rutas `/static/…` que ya hay en Neon se ven como «sin foto». El input
  se vacía tras cada elección, así que el mismo archivo se puede volver a elegir. Sin conexión
  no se intenta subir.
- **Orden de despliegue**: la PWA nueva usa `PUT` y la API vieja solo tiene `POST`, y al
  revés pasa lo mismo. Hasta que Render publique, subir una foto da «Error al subir la foto»;
  no se pierde nada.

**Publicado (12-12-2026, hora de Colombia).** PR #13 fusionado a las 22:14 y PR #14 a las
22:22, ambos con commit de fusión y sin borrar la rama. Vercel publicó cada uno en ~1 min.
Render: `PUT /auth/me/foto` sin sesión dio 405 a las 22:23:26 y **403 a las 22:23:56**, así
que ese backend ya era el de `d3ebc85`, que incluye el del PR #13. `/`, `/auth`, `/rutinas`,
`/rutinas/1` y `/perfil` devuelven 200 con HTML al recargar.

---

## 9. Diseño del PR 3: estadísticas y grasa corporal en el servidor

Estado: **aprobado el 12-12-2026 con las decisiones de la sección 10.** 9.3 cambia el esquema (una tabla nueva).
Ramas: `fix/volumen-semanas` (9.1 y 9.2, sin cambios de esquema) y otra para 9.3
(sección 10).

### 9.1 «KG totales» = volumen real

Hoy `get_stats` suma solo el peso de cada registro (1.2). Propuesta:

- Volumen de un registro = **peso × repeticiones**. Si `repeticiones` trae varios valores
  separados por comas (`"10,8,6"`, una serie cada uno), se suman. Si trae uno solo, se
  multiplica por `max(series, 1)`.
- La PWA actual registra siempre `series = 1` con un único valor (`EjercicioPage.tsx:257`).
  Puede haber registros antiguos con otra forma. **Antes de implementar**, esta consulta de
  solo lectura en Neon dice si los hay, y así sabemos si la regla de `series` importa:

  ```sql
  SELECT series, (repeticiones LIKE '%,%') AS varias, count(*)
  FROM training_logs WHERE ejercicio_id <> 0
  GROUP BY 1, 2 ORDER BY 1, 2;
  ```
- Los registros de descanso (`ejercicio_id = 0`) y los de peso 0 aportan 0.
- `kg_totales_mes` mantiene su nombre y su tipo: cambia el valor, no la forma. Los récords y
  «PRs nuevos» no cambian.

### 9.2 Gráfica semanal por semanas reales

- Semanas de **lunes a domingo** en la zona del usuario (`hoy_usuario`). Se devuelven las
  **4 anteriores + la actual**, en orden cronológico y **también las semanas sin entrenar**
  (volumen 0).
- Etiqueta = el lunes de esa semana, en corto y en español (`"1 dic"`, `"8 dic"`). La actual
  lleva además `en_curso: true` (campo nuevo y opcional, así un cliente viejo lo ignora).
- El % de cambio compara **la última semana completa con la anterior**: una semana a medias
  siempre parecería una bajada. Si la anterior es 0, no se muestra %.
- Misma forma de respuesta (`{semana, volumen}` + un campo opcional), así que no hace falta
  subir `VERSION_CACHE`. Una copia guardada de `stats` muestra las etiquetas viejas hasta que
  la app vuelve a pedirla.

### 9.3 Grasa corporal en el servidor

#### Tabla nueva `mediciones_grasa`

Es una tabla **nueva**: no se modifica ninguna tabla existente ni se toca ningún dato.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | `SERIAL PRIMARY KEY` | |
| `usuario_id` | `INTEGER NOT NULL` | índice |
| `id_cliente` | `VARCHAR(36) NOT NULL` | id que pone el teléfono; único por usuario (`usuario_id, id_cliente`) |
| `fecha` | `VARCHAR(10)` | `YYYY-MM-DD` del teléfono, o `NULL` si la entrada vieja no tenía una válida |
| `fecha_original` | `VARCHAR` | lo que había en el teléfono tal cual, para no perder nada |
| `peso`, `grasa`, `margen_error`, `confianza` | `DOUBLE PRECISION` | `grasa NOT NULL` |
| `categoria` | `VARCHAR` | |
| `masa_muscular`, `masa_grasa`, `masa_libre_grasa` | `DOUBLE PRECISION` | `masa_muscular` es una estimación (como hoy) |
| `medidas` | `JSON` | todas las medidas del formulario, `{clave: número}` |
| `creada_en` | `VARCHAR` | momento de la medición en el teléfono, ISO 8601 con hora y zona; `NULL` en las antiguas |
| `fecha_creacion` | `VARCHAR` | como el resto de modelos (`BaseModel`) |

`creada_en` y `fecha_creacion` no son lo mismo:

- `creada_en` es el **momento de la medición en el teléfono** (`2026-12-13T13:05:00.000Z`), con
  hora y zona (`Z` o desfase). Lo pone la PWA al guardar. Las mediciones antiguas no lo tienen.
- `fecha_creacion` es el **día en que el servidor guardó la fila**, con el reloj del servidor
  (`BaseModel`, `YYYY-MM-DD`). En la primera subida, todas las antiguas llevan ese día.

Las fechas van como texto, igual que `mesociclos.fecha_inicio`. Así se evita el problema de
`Date` con SQLite de las pruebas (pendiente conocido de `TrainingLog`).

#### Cómo se aplica en Neon sin perder datos

`create_all` crearía la tabla sola al arrancar Render. Propongo **crearla a mano antes de
fusionar**: así se comprueba con calma y `create_all` ya no hace nada (solo crea tablas que no
existen).

1. **Rama de respaldo en Neon** (consola → Branches → *Create branch*), desde la rama de
   producción y en el momento actual. Nombre: `respaldo-antes-pr3-2026-12-13`. No cambia
   nada en producción. No borrarla hasta que lo decidas tú. Los límites de ramas del plan
   gratuito no los he comprobado: mira en el panel que quepa una más.
2. **Recuento previo**, en el SQL Editor de producción (solo lectura). Anota el resultado:

   ```sql
   SELECT (SELECT count(*) FROM users)             AS usuarios,
          (SELECT count(*) FROM training_logs)     AS registros,
          (SELECT count(*) FROM mesociclos)        AS mesociclos,
          (SELECT count(*) FROM routines)          AS rutinas,
          (SELECT count(*) FROM rutina_ejercicios) AS ejercicios_de_rutina,
          (SELECT count(*) FROM exercises)         AS ejercicios_catalogo;
   ```
3. **Crear la tabla**, en una transacción:

   ```sql
   BEGIN;
   CREATE TABLE IF NOT EXISTS mediciones_grasa (
       id               SERIAL PRIMARY KEY,
       usuario_id       INTEGER NOT NULL,
       id_cliente       VARCHAR(36) NOT NULL,
       fecha            VARCHAR(10),
       fecha_original   VARCHAR,
       peso             DOUBLE PRECISION,
       grasa            DOUBLE PRECISION NOT NULL,
       margen_error     DOUBLE PRECISION,
       confianza        DOUBLE PRECISION,
       categoria        VARCHAR,
       masa_muscular    DOUBLE PRECISION,
       masa_grasa       DOUBLE PRECISION,
       masa_libre_grasa DOUBLE PRECISION,
       medidas          JSON,
       creada_en        VARCHAR,
       fecha_creacion   VARCHAR
   );
   CREATE INDEX IF NOT EXISTS ix_mediciones_grasa_usuario_id ON mediciones_grasa (usuario_id);
   CREATE UNIQUE INDEX IF NOT EXISTS uq_mediciones_grasa_usuario_cliente
       ON mediciones_grasa (usuario_id, id_cliente);
   COMMIT;
   ```
   El modelo SQLAlchemy lleva exactamente estas columnas e índices.
   `tests/test_mediciones_grasa.py` compara el SQL que genera `create_all` (dialecto
   PostgreSQL) con este bloque, `creada_en` incluida, para que no se desvíen.
4. **Comprobación** (solo lectura):

   ```sql
   SELECT column_name, data_type, is_nullable
   FROM information_schema.columns WHERE table_name = 'mediciones_grasa'
   ORDER BY ordinal_position;                                        -- 16 columnas
   SELECT indexname FROM pg_indexes WHERE tablename = 'mediciones_grasa';  -- pkey + 2
   SELECT count(*) FROM mediciones_grasa;                            -- 0
   ```
   Y repetir el recuento del paso 2: tiene que dar **lo mismo**.
5. Fusionar; Render y Vercel publican. Tras la primera subida desde el iPhone (ver abajo):

   ```sql
   SELECT count(*), min(fecha), max(fecha) FROM mediciones_grasa WHERE usuario_id = <tu id>;
   SELECT id_cliente, count(*) FROM mediciones_grasa GROUP BY 1 HAVING count(*) > 1;  -- 0 filas
   ```
   El primer número tiene que coincidir con las entradas de «Historial» en Cuerpo de DORFIN.

**Cómo deshacerlo**, de menos a más:

- **Solo el código:** `git revert -m 1 <commit de fusión>` en un PR. La PWA vuelve a leer solo
  `localStorage`, que **nunca se borra** en este diseño. La tabla queda sin uso y no molesta.
- **También la tabla:** después del revert, exportar primero (SQL Editor → resultado de
  `SELECT * FROM mediciones_grasa` → descargar CSV) y luego `DROP TABLE mediciones_grasa;`.
  Solo se perderían mediciones hechas en otro dispositivo después de la subida; las del
  iPhone siguen en su `localStorage`.
- **Si algo saliera mal en otras tablas** (no debería: solo hay `CREATE`): restaurar desde la
  rama `respaldo-antes-pr3-2026-12-13` (Neon → Branches → *Restore*), que vuelve todo al
  momento del respaldo.

#### API

- `GET /mediciones-grasa` → las del usuario, por `fecha` (las `NULL` primero) y luego `id`.
- `POST /mediciones-grasa` con `{"mediciones": [...]}` (de 1 a 200, el mismo máximo que el
  teléfono). **Idempotente por `id_cliente`**: inserta solo las que no existen, ignora las
  repetidas (también si llegan dos envíos a la vez: índice único + `IntegrityError`, como en
  `POST /training-logs`) y devuelve la lista completa.
- Validación: `id_cliente` de 8 a 36 caracteres `[A-Za-z0-9-]`; `fecha` `YYYY-MM-DD` o
  `null`; `creada_en` `null` o ISO 8601 con hora y zona (`Z` o desfase), como mucho 40
  caracteres; `grasa` entre 1 y 75; `peso` entre 0 y 400 (0 = el teléfono no tenía peso);
  `medidas` con como mucho 60 claves de ≤ 40 caracteres y valores numéricos entre 0 y 400.
  Añadido al implementar (no estaba en el diseño): `margen_error` y `confianza` entre 0 y 100;
  masas entre 0 y 400; `categoria` ≤ 60 caracteres; `fecha_original` ≤ 64; sin `NaN` ni
  infinitos. Si otro envío guarda las mismas a la vez, se reintenta hasta 3 veces y después 409.
- `DELETE /auth/me` también borrará las mediciones del usuario. Las demás tablas siguen
  igual: hoy borrar la cuenta tampoco borra registros ni mesociclos. Es un pendiente aparte
  que solo anoto.

#### Subida de lo que ya está en el teléfono, sin duplicar

El `localStorage` (`dorfin-grasa-u{id}-historial`) **no se borra nunca**. Queda como copia
sin conexión y como respaldo. La subida es la misma operación la primera vez y todas las
demás:

1. **Cada entrada lleva un `id_cliente`.**
   - Las nuevas: `crypto.randomUUID()` al guardarlas, y `creada_en` con la fecha y la hora
     (`toISOString()`).
   - Las viejas, que no lo tienen: un id **determinista**, el SHA-256 de la entrada normalizada
     (JSON con las claves ordenadas: fecha original, peso, grasa, margen, confianza, categoría,
     masas y medidas) con forma de UUID.
   - Si hay dos entradas viejas idénticas, se añade su número de aparición (1.ª, 2.ª…), para
     que no se fundan.
   - El id calculado se escribe en la propia entrada del `localStorage`. Así no cambia aunque
     cambie el código de normalización.
2. **Sincronizar** = pedir `GET /mediciones-grasa` y enviar en `POST` las entradas locales cuyo
   `id_cliente` no está en el servidor. Se hace al abrir Cuerpo de DORFIN o Mesociclo, después
   de cada «Guardar», y al recuperar la conexión. Sin red no se envía nada (como el resto
   de la app).
3. **Por qué no duplica:**
   - una entrada da siempre el mismo id;
   - el servidor ignora los ids que ya tiene, gracias al índice único por usuario;
   - si la subida se corta a medias, la siguiente envía solo lo que falta;
   - otro teléfono ve las del servidor y solo sube las suyas.
4. **Fechas viejas:**
   - `YYYY-MM-DD` se queda igual.
   - Una ISO con hora (las primeras versiones guardaban `toISOString()`, en UTC) se pasa a
     la fecha del teléfono con `fechaLocal(new Date(iso))`.
   - Cualquier otra cosa (`"Sin fecha"`) → `fecha = null`.
   - En todos los casos el texto original va en `fecha_original`.

#### PWA

- `medicionesGrasaApi.list()` y `.subir(lote)` en `src/lib/api/index.ts`. Consulta
  `['mediciones-grasa']` añadida a `CLAVES_PERSISTIDAS`, para leerla sin conexión. Es una
  clave nueva, no cambia la forma de ninguna guardada: se actualiza `HUELLA_API` sin subir
  `VERSION_CACHE`.
  Implementado como `['mediciones-grasa', id]`. Sin conexión o con el 404 de un backend sin el
  endpoint, la consulta falla a propósito, sin reintentos, en vez de devolver `null`. Así
  conserva su último dato bueno y su `dataUpdatedAt`, y la copia del teléfono no empeora.
- Implementado: `useGrasaCorporal()` sigue igual, solo con el `localStorage`.
  `useGrasaSincronizada()` le añade la consulta y la unión, y es el que usan las dos pantallas.
- `useGrasaCorporal()` mantiene sus funciones (`getHistorial`, `saveHistorial`,
  `getUltimaMedicion`, `getEvolucion`), así que `CuerpoDorfinPage` y `MesocicloPage` apenas
  cambian. Pero el historial pasa a ser **la unión** de las del servidor y las locales aún no
  subidas, sin repetir `id_cliente` y ordenada por fecha.
- La página de Privacidad ya dice que la composición corporal se guarda «tanto en tu
  dispositivo como en nuestro servidor» (`PrivacyPage.tsx:124`). Hoy no es cierto; con este
  PR sí lo será, y no hay que cambiar el texto.

### 9.4 Pruebas (fallarían con `main`, pasarían con la rama)

Backend:

- `/stats`:
  - 60 kg × 5 + 70 kg × 5 → `kg_totales_mes = 650`;
  - `"10,8,6"` con 50 kg → 1200;
  - los registros de descanso no suman.
- Semanas:
  - con registros que cruzan de noviembre a diciembre, 5 semanas en orden cronológico,
    etiquetas por lunes y semanas vacías a 0;
  - la actual lleva `en_curso`;
  - en la zona del usuario: el domingo a las 20:00 en Bogotá sigue siendo esa semana.
- Mediciones:
  - subir 3, volver a subir las mismas 3 más 1 nueva → 4 en total;
  - dos envíos simultáneos con el mismo id → 1;
  - nunca devuelve las de otro usuario;
  - la validación rechaza lo que está fuera de rango, y un `creada_en` sin hora o sin zona da 422;
  - borrar la cuenta borra las suyas.
- Esquema: el `CREATE TABLE` que genera SQLAlchemy para PostgreSQL tiene las mismas columnas,
  tipos e índices que el SQL de 9.3.

PWA:

- El id determinista es el mismo para la misma entrada, distinto para dos entradas idénticas,
  y se guarda en el `localStorage`.
- Mismos valores en momentos distintos (ISO completa distinta) → ids distintos. Las nuevas
  llevan id aleatorio y `creada_en`.
- La primera apertura sube todo el historial local; la segunda no envía nada. Una subida
  cortada a medias, al repetirse, envía solo lo que falta.
- Una fecha ISO con hora (las 23:30 en Bogotá) queda como ese día, no el siguiente.
  `"Sin fecha"` → `null` sin perder el original.
- Sin conexión no hay petición y el historial se ve con lo local.
- El historial mostrado es la unión, sin duplicados.

### 9.5 Para aprobar

1. ¿Tabla `mediciones_grasa` como en 9.3, creada a mano en Neon con los pasos 1–4 **antes** de
   fusionar?
2. ¿Regla de volumen de 9.1? Antes, ¿ejecutas la consulta de solo lectura y me pasas el
   resultado?
3. ¿Semanas de 9.2: 4 completas + la actual, etiqueta por lunes, % entre las dos últimas
   completas?
4. ¿Subida con id determinista y `localStorage` conservado como copia (9.3)?
5. ¿Un solo PR con las tres partes, o 9.1 + 9.2 en un PR y 9.3 en otro?

## 10. Decisiones sobre la sección 9 (12-12-2026)

- La foto de perfil (PR #14) funciona en el iPhone.
- **Dos PR**:
  1. Volumen (9.1) y semanas (9.2), sin cambios de esquema, en `fix/volumen-semanas`.
  2. Grasa corporal (9.3) con la tabla nueva.
- **Volumen** = peso × repeticiones con la regla de 9.1. El resultado de la consulta de solo
  lectura no llegó en el mensaje. La regla cubre los dos casos (varios valores con comas, o
  uno solo × `series`), así que se implementa tal cual. Con el resultado se comprobará si hay
  formas de datos no previstas.
- **Semanas** de lunes a domingo en la zona del usuario. % entre las dos últimas semanas
  completas.
- **Tabla `mediciones_grasa`** creada a mano en Neon antes de fusionar, con la rama de respaldo
  `respaldo-antes-pr3-2026-12-13` (fecha de Colombia). Cuando llegue ese PR, el SQL se entrega
  y se espera la confirmación de que se ejecutó antes de seguir.
- **Subida** con id calculado y `localStorage` conservado como copia. **Condición:** el id
  incluye la fecha y hora completas originales de cada medición. Así, dos mediciones con los
  mismos valores en momentos distintos no se toman como la misma. Hace falta una prueba de
  ese caso. Cómo se cumple:
  - **Entradas antiguas con ISO completa** (`2026-06-15T23:10:00.000Z`): ese texto entra
    entero en el hash.
  - **Entradas guardadas solo con día** (`fechaLocal()`, `YYYY-MM-DD`): el teléfono nunca
    guardó la hora, así que no se puede recuperar. Entra el día, y dos mediciones iguales del
    mismo día se distinguen por su número de aparición, como en 9.3.
  - **Entradas nuevas:** llevan `id_cliente` aleatorio y además `creada_en` con fecha y hora
    ISO completas, así que ya no vuelve a pasar.

### Ejecución en Neon y decisiones (13-12-2026)

- **Columna nueva `creada_en`** (opción A): la tabla tiene **16 columnas**. Es el momento de la
  medición en el teléfono; `fecha_creacion` es el día en que el servidor guardó la fila (ver 9.3).
  `creada_en` se valida: `null` o ISO 8601 con hora y zona, como mucho 40 caracteres.
- **Rama de respaldo:** `respaldo-antes-pr3-2026-12-13` (padre: producción, sin caducidad),
  creada el 13-12-2026 a las 08:05, fecha de Colombia.
- **Recuento** (se añadió `exercises`, la única tabla de los modelos que faltaba aparte de
  `password_reset_codes`):

  | | usuarios | registros | mesociclos | rutinas | ejercicios_de_rutina | ejercicios_catalogo |
  |---|---|---|---|---|---|---|
  | antes | 3 | 199 | 5 | 19 | 78 | 0 |
  | después | 3 | 199 | 5 | 19 | 78 | 0 |

- **Comprobación:** 16 columnas (`creada_en` la 15.ª, `fecha_creacion` la 16.ª); índices
  `mediciones_grasa_pkey`, `ix_mediciones_grasa_usuario_id` y
  `uq_mediciones_grasa_usuario_cliente`; 0 filas. Desde otra sesión (SQL Editor de Neon),
  `count(*) = 0`: el `COMMIT` quedó guardado.
- Se ejecutó desde DBeaver en modo de confirmación manual. En el `BEGIN` avisó «there is
  already a transaction in progress»; el `COMMIT` cerró la transacción sin errores.
- **Consulta de solo lectura de 9.1** (resultado pendiente desde el 12-12): 193 registros, todos
  con `series = 1` y un solo valor de repeticiones. La regla de 9.1 los cubre con el caso «uno
  solo × `series`». (El recuento del 13-12 da 199 registros en total.)
