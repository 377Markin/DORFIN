# Que se entienda cuándo una semana del mesociclo está registrada

**Objetivo único:** que los círculos de semana de `MesocicloPage` digan con texto visible en qué
estado está cada semana («Registrada», «Pendiente de subir»…), con el diseño actual de DORFIN.
**Solo presentación:** no cambia ninguna regla de estado ni la lógica de #49
(`mesociclo-ciclo-de-vida.md`).

**Estado:** aprobado; fase 2 implementada en `fix/mesociclo-semana-registrada`: D-S1, D-S2
(«Registrada», «Pendiente de subir», «Sin registrar» a 11 px debajo del círculo) y D-S4 (número
oscuro en la semana actual registrada, insignia con borde `border-dorfin-card`). Todos los
círculos van en un contenedor de 72 px alineado arriba: los círculos no se mueven y las etiquetas
quedan a la misma altura.

**Descartado** (decisión del 16-12-2026):

- **«En N días»:** se queda «En Nd», ahora a 11 px debajo del círculo. Las pruebas de #19
  (`mesociclo.test.tsx`, desbloqueo cada 7 días) buscan «En Nd», y este cambio no toca las
  pruebas existentes.
- **«Esta semana» (D-S3):** la semana actual ya se distingue sin texto (72 px, relleno verde con
  brillo y ampliada al 112 %).

Comprobado con Playwright (Chromium, DM Sans) a 320, 375 y 393 px: «Registrada» 1 línea;
«Sin registrar» 2 líneas a 320 y 1 a 375/393; «Pendiente de subir» 2 líneas en los tres; ninguna
se sale de su columna.

---

## 1. Diagnóstico

### 1.1 Dónde está

`renderSemanas(semanas, bloqueadas)` en `dorfin-pwa/src/pages/MesocicloPage.tsx:892–962`. Se usa
en dos sitios:

- `:1104`: el mes actual, en la tarjeta «Mes N — Progresión».
- `:1248`: el historial por meses, con `bloqueadas = mesHistorial !== currentMes`.

Cada círculo es un `motion.button` con «SEMANA» (8 px) y el número (Bebas Neue, 28 px; 32 px en la
semana actual). Las variables de las que depende, todas ya calculadas y que **no se tocan**:

| Variable | Definición |
|---|---|
| `tieneSnap` | Hay medidas de esa semana en `mesoConCola`: servidor + cola del teléfono (`conMedidasEnCola`, D9) |
| `enCola` | La semana tiene una medida `pendiente` en la cola (`semanasEnCola`) |
| `esCurrent` | `enCurso && semana === currentWeek` |
| `puede` | `!bloqueadas && puedeRegistrarSemana(semana)` |
| `faltante` | `!bloqueadas && sinRegistrar(semana, tieneSnap)`: sin medidas y (ciclo terminado o semana pasada) |
| `diasFaltan` | Días hasta que se abre la semana (solo en curso, sin medidas y sin poder registrar) |

Medidas del espacio: la página tiene `px-5` y la tarjeta `p-5`, 80 px en total, y hay 4 círculos
por fila (`SEMANAS_POR_MES = 4`, cada uno `flex-1`). Ancho de cada columna:

| Pantalla | Columna |
|---|---|
| 320 px | 60 px |
| iPhone SE, 375 px | 73,75 px |
| iPhone 15 Pro, 393 px | 78,25 px |

Círculo normal: 60 px, que con el borde de 3 px deja **54 px por dentro**. Círculo actual: 72 px
con `scale 1.12` (≈ 81 px visibles).

### 1.2 Estados posibles y cómo se ven hoy

| # | Estado | Condición | Cómo se ve hoy | Al tocar |
|---|---|---|---|---|
| E1 | **Futura bloqueada** | en curso, `!tieneSnap && !puede && !faltante`, semana > 1 | 60 px, borde y fondo al 30 %, `opacity-50`, candado de 12 px, «En Xd» a **8 px** (`text-dorfin-faint`) | Desactivado |
| E2 | **Actual sin registrar** | `esCurrent && puede && !tieneSnap` | 72 px **relleno de verde** con brillo, ampliado al 112 %, «SEMANA» y número oscuros. Ningún texto dice qué hacer (solo el subtítulo de la tarjeta: «Toca una semana para registrar medidas») | Abre «Registrar medidas» |
| E3 | **Registrada** | `tieneSnap`, no es la actual | 60 px, borde verde, fondo verde al 15 %, «SEMANA» y número verdes, **insignia de 20 px con un Check de 10 px** arriba a la derecha. Ningún texto | Abre las medidas de esa semana |
| E4 | **Registrada y es la actual** | `esCurrent && puede && tieneSnap` (justo después de registrar) | Como E2 (relleno verde), con la insignia verde **sobre verde**. **El número se pinta verde sobre verde (contraste 1,00:1): no se ve.** El `span` recibe a la vez `text-dorfin-bg` y `text-dorfin-green`, y en el CSS compilado `.text-dorfin-green` va después, así que gana | Abre las medidas |
| E5 | **Pendiente de subir** | `enCola` (implica `tieneSnap`) | Como E3 o E4, más «Pendiente de subir» a **8 px** amarillo dentro del círculo, con `whitespace-nowrap`: mide ≈ 73 px y el círculo tiene 54 por dentro, así que **se sale del borde**. En la semana actual es amarillo sobre verde (1,03:1) | Abre las medidas |
| E6 | **Atrasada** | en curso, `faltante && puede` (semana pasada sin medidas) | Borde ámbar discontinuo, «Sin registrar» a **8 px** ámbar dentro | Abre «Registrar medidas» (D2) |
| E7 | **Ciclo terminado, sin registrar** | `cicloTerminado && !tieneSnap` | Igual que E6; solo cambia el cursor (`cursor-not-allowed`), que en el teléfono no se ve | Desactivado |
| E8 | **Ciclo terminado, registrada** | `cicloTerminado && tieneSnap` | Igual que E3 | Abre las medidas |
| E9 | **Otro mes en el historial** | `bloqueadas` | Con medidas, como E3; sin medidas, apagada al 50 % sin candado ni texto, tanto si es un mes pasado como uno futuro | Desactivado, incluso registrada |

Observaciones:

- **E3 se distingue de las demás solo por el color y una insignia de 10 px.** Es lo que pide
  arreglar este documento.
- **E4 es el peor caso, y el más frecuente:** justo después de registrar la semana actual, su
  número desaparece.
- Todos los textos de estado (E1, E5, E6, E7) miden **8 px**, por debajo de los 11 px que exige
  `textos-legibles.test.tsx` en otros sitios.
- Atrasada (E6) y terminada sin registrar (E7) dicen lo mismo; en el teléfono no hay forma de saber
  que E7 no se puede tocar.
- Con `enCurso`, «abierta, ni actual ni pasada» no se da: toda semana anterior a la actual es
  `faltante` o está registrada, y toda posterior está bloqueada.
- E9: que una semana registrada de otro mes no se pueda abrir es **lógica** (`disabled`). Queda
  anotado y **no se cambia** aquí.

## 2. Propuesta (solo presentación)

### 2.1 Dónde va el texto: debajo del círculo (D-S1)

El círculo se queda como está, con «SEMANA» y el número dentro, y **sin ningún texto de estado
dentro**. Por eso nunca pisa el número: hoy los textos de 8 px comparten esos 54 px con él. Debajo
de cada círculo va **una línea de estado**.

Para que la etiqueta forme parte del botón (nombre accesible «Semana 3 Registrada», zona de toque
mayor, y las pruebas actuales con `getAllByText('Sin registrar')[0].closest('button')` siguen
valiendo), el `motion.button` pasa a ser la columna entera. Dentro van el círculo (un `div` con las
mismas clases, la misma animación de escala y el mismo `active:scale-95`) y la etiqueta. Se
mantienen igual `onClick`, `disabled` y su expresión.

`opacity-50` (E1) pasa del botón al `div` del círculo: si no, apagaría también la etiqueta, y
`textos-legibles.test.tsx` prohíbe apagar texto con opacidad. La línea sigue coincidiendo con el
patrón permitido de esa prueba (`border-dorfin-border/30 bg-dorfin-surface/30 opacity-50`).

### 2.2 Tamaño, para que no se corte (medido)

La etiqueta va en **11 px, `font-medium`, `leading-tight`, centrada**, sin `truncate` ni
`whitespace-nowrap`, con un máximo de 2 líneas. Lleva siempre reservado el alto de 2 líneas
(`min-h-[28px]`), para que la fila no salte cuando aparece o desaparece «Pendiente de subir», y
`mt-2`.

Anchos medidos con DM Sans 500 a 11 px (fuente de `@fontsource/dm-sans`, Chromium y Playwright):

| Texto | Ancho | 320 px (60) | 375 px (73,75) | 393 px (78,25) |
|---|---|---|---|---|
| Registrada | 55 px | 1 línea | 1 línea | 1 línea |
| Sin registrar | 61 px | 2 líneas («Sin» / «registrar», 43 px) | 1 línea | 1 línea |
| Pendiente de subir | 96 px | 2 líneas («Pendiente» 51 / «de subir» 42) | 2 líneas | 2 líneas |
| En 6 días | 47 px | 1 línea | 1 línea | 1 línea |
| En 13 días | 51 px | 1 línea | 1 línea | 1 línea |
| Esta semana (D-S3) | 65 px | 2 líneas | 1 línea | 1 línea |

La palabra más larga («Registrada», 55 px) cabe en la columna más estrecha (60 px): **ningún texto
se corta** en pantallas de 320 px o más. La tarjeta crece unos 36 px (8 de margen + 28 de
etiqueta). La línea discontinua (`top-[52px]`) no se mueve, porque los círculos siguen en la misma
posición.

### 2.3 Textos y colores (D-S2)

Contraste calculado sobre el fondo de la tarjeta (`#1A1530`); la etiqueta queda fuera del círculo,
así que nunca va sobre verde:

| Estado | Texto | Color | Contraste |
|---|---|---|---|
| E3, E4, E8 | **Registrada** | `text-dorfin-green` | 12,97:1 |
| E5 | **Pendiente de subir** (sustituye a «Registrada») | `text-yellow-300` (el de hoy) | 13,34:1 |
| E6, E7 | **Sin registrar** (el de hoy; las pruebas lo buscan) | `text-amber-400` (el de hoy) | 10,54:1 |
| E1 | **En 6d** (se propuso «En 6 días»; descartado, ver Estado) | `text-dorfin-faint` | 4,76:1 (AA) |
| E2 | (nada; «Esta semana», D-S3, descartado) | — | — |
| E9 sin medidas | (nada, como hoy) | — | — |

Si se cumple más de una condición, la prioridad es «Pendiente de subir» > «Registrada» > «Sin
registrar» > «En Nd». Hoy E5 y E6 no pueden coincidir, porque la cola cuenta
como registrada.

### 2.4 Otros retoques de presentación

- **E4, número invisible (D-S4):** en la semana actual rellena de verde, el número va siempre
  oscuro (`text-dorfin-bg`, 14,25:1), también si está registrada. La insignia del Check lleva un
  borde `border-2 border-dorfin-card` para que se separe del círculo verde.
- La insignia del Check se queda (20 px, Check de 10 px): ahora acompaña al texto en lugar de ser
  la única señal.
- «SEMANA» dentro del círculo se queda en 8 px: va siempre junto al número y no comunica estado. Si
  quieres subirlo, 9 px cabe (≈ 35 px en 54).

## 3. Qué no cambia

No cambian `estadoMesociclo`, `conMedidasEnCola`, `semanasEnCola`, `puedeRegistrarSemana`,
`sinRegistrar`, `diasParaDesbloquear`, `abrirSemana` ni `abrirHojaGeneral`, ni la expresión de
`disabled` ni el `onClick`. Tampoco cambian el servidor, la cola, la caché ni las decisiones de #49.
Solo cambian el JSX y las clases dentro de `renderSemanas`.

**Pruebas:**

- Las actuales deben pasar sin tocarlas: `mesociclo.test.tsx` («Sin registrar», número de
  apariciones y si el botón está desactivado) y `medidas-b2.test.tsx` («Pendiente de subir»).
- Pruebas nuevas, que fallan con el código actual:
  1. Una semana registrada muestra el texto «Registrada», dentro de su botón.
  2. La semana actual registrada no lleva `text-dorfin-green` en el número.
  3. Ningún texto de estado del círculo mide menos de 11 px ni usa `whitespace-nowrap`.
  4. El botón de una semana pendiente tiene «Pendiente de subir» en su nombre accesible.

**En el iPhone:**

1. Registrar la semana actual: el número sigue visible y debajo pone «Registrada».
2. En modo avión, registrar: debajo pone «Pendiente de subir» en 2 líneas, sin salirse.
3. Una semana futura pone «En Nd».
4. Con un ciclo que tenga semanas pasadas sin medidas, pone «Sin registrar».

## 4. Decisiones pendientes

| # | Decisión | Recomendación |
|---|---|---|
| D-S1 | Dónde va el texto | **Debajo del círculo, dentro del mismo botón** (columna entera), nada de estado dentro del círculo |
| D-S2 | Textos | «Registrada», «Pendiente de subir», «Sin registrar», «En N días», a 11 px con los colores de 2.3. **Decidido:** se mantiene «En Nd» (pruebas de #19) |
| D-S3 | ¿Etiqueta «Esta semana» en la actual sin registrar? | Sí: hoy es la única que no dice nada y es la que hay que tocar. **Decidido: no**, ya se distingue por tamaño y relleno |
| D-S4 | Arreglar el número invisible de E4 y separar la insignia | Sí; es presentación (colores), no lógica |
| D-S5 | Distinguir E7 (terminada, no se puede tocar) de E6 | No en este cambio: mismo texto que hoy. Si lo quieres, otra etiqueta («No registrada») sería solo texto |
| D-S6 | E9: semanas registradas de otros meses no se pueden abrir | **Fuera de alcance** (es lógica). Solo anotado |
