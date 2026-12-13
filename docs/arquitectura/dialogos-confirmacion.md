# Avisos de confirmación propios (incidencia #27)

**Objetivo:** sustituir los `window.confirm` por un aviso con el estilo de DORFIN. En el iPhone
salen como la alerta gris del sistema con «OK» en azul: no parecen de la app y el botón no dice
qué va a pasar.

**Estado:** aprobado el 13-12-2026 con las decisiones de la sección 9; se implementa en la rama
`fix/dialogos-confirmacion`.

---

## 1. Diagnóstico: dónde se usa `window.confirm`

Búsqueda de `confirm(` en `dorfin-pwa/src` (sin las pruebas), después del PR #31: **7 llamadas
en 4 archivos**, las mismas de la incidencia. No hay `window.alert` ni `window.prompt`.

| # | Acción | Llamada | Desde dónde se dispara | Qué hace al aceptar |
|---|---|---|---|---|
| 1 | Quitar ejercicio | `src/lib/borrado.ts:6` (`confirmarBorrarEjercicio`) | `src/pages/RutinaDetailPage.tsx:353`, papelera, dentro de `conRed(...)` | `deleteMutation.mutate(ej.id)` (`RutinaDetailPage.tsx:130`) |
| 2 | Borrar rutina | `src/lib/borrado.ts:11` (`confirmarBorrarRutina`) | `src/pages/RutinasPage.tsx:382`, papelera de la tarjeta (con `stopPropagation`), dentro de `conRed(...)` | `useDeleteRoutine().mutate(id)` (`src/lib/hooks/index.ts:184`) |
| 3 | Cerrar sesión con series en cola | `src/pages/PerfilPage.tsx:506` (solo si `enCola > 0`) | botón de `PerfilPage.tsx:699` | `logout.mutate()` |
| 4 | Descartar serie rechazada | `src/components/shared/SeriesPendientes.tsx:114` | desplegable de la píldora de pendientes (dentro de `BarraAvisos`, `z-[55]`) | `void descartar(id_cliente)` |
| 5 | Descartar día rechazado | `src/components/shared/SeriesPendientes.tsx:134` | mismo desplegable | `void descartar(id_cliente)` |
| 6 | Desmarcar día | `src/pages/RutinaDetailPage.tsx:220` (`desmarcarDia`, :218) | botón «Desmarcar día», `RutinaDetailPage.tsx:383` | quita de la cola o `cicloApi.desmarcar` |
| 7 | Repetir hoy | `src/pages/RutinaDetailPage.tsx:249` (`repetirHoy`, :243) | botón «Repetir hoy», `RutinaDetailPage.tsx:379` | `registrarCompletado(routine)` |

Fuera de alcance, anotado: «Eliminar cuenta» en los ajustes de Perfil (`PerfilPage.tsx:753`)
no usa `window.confirm`; tiene su propia confirmación en línea («¿Estás seguro?» +
«Sí, eliminar»). Ver decisión 9.

### 1.1 Lo que cambia de fondo: `window.confirm` congela la app

`window.confirm` es **síncrono y bloqueante**: mientras está abierto no corre nada de JavaScript
(ni el sincronizador de la cola, ni las respuestas de red, ni los refetch de TanStack Query).
Por eso hoy el código lee el estado antes de preguntar y actúa después sin volver a mirarlo.

Un aviso propio es **asíncrono**: mientras está abierto la app sigue viva. Esto abre ventanas
que hoy no existen (sección 4.2): la red puede caerse, la cola puede subirse, la página puede
cambiar. Cada sitio tiene que volver a comprobar lo que necesite **después** del `await`.

### 1.2 Lo que hoy pasa si la acción falla después de aceptar

| # | Hoy | Visible para el usuario |
|---|---|---|
| 1 | `deleteMutation` sin `onError` (`RutinaDetailPage.tsx:130`) | **Nada**: el ejercicio sigue ahí sin explicación |
| 2 | `useDeleteRoutine` sin `onError` (`hooks/index.ts:184`) | **Nada** |
| 3 | `useLogout` cierra en `onSettled` (`hooks/index.ts:74`) | Cierra igual; correcto |
| 4, 5 | `void descartar(...)`: un fallo de IndexedDB es una promesa rechazada sin manejar | **Nada** |
| 6 | `try/catch` con `toast.error('No se pudo desmarcar el día')` | Sí |
| 7 | `try/catch` con `toast.error('No se pudo guardar el día completado')` | Sí |

Con `window.confirm` 1 y 2 casi no fallan por red, porque `conRed` comprueba la conexión
justo antes y el diálogo bloquea; con un aviso asíncrono sí pueden (sección 4.2).

## 2. Boceto (aprobado: decisiones 2, 3, 4 y 10)

Hoja de borde a borde que sube desde abajo, como las demás hojas de la app (`rounded-t-3xl`,
`max-w-md` centrada), con el velo y la tarjeta de `ConsentModal.tsx`: velo `bg-black/80` con
`backdrop-blur-sm`, hoja `bg-dorfin-card border border-b-0 border-dorfin-border shadow-2xl`.
Título corto en `font-display` (Bebas Neue, siempre en mayúsculas); la pregunta completa va en
el texto.

```
┌──────────────────── iPhone 15 Pro, 393 px ─────────────────┐
│ 9:41        ▄▄▄▄▄▄▄▄▄▄▄          ▮▮▮  (velo encima)        │
│░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│
│░░  página detrás: oscurecida al 80 % y desenfocada  ░░░░░░░│
│░░  (también BarraAvisos, BottomNav, la banda superior  ░░░░│
│░░   y los avisos que lleguen mientras está abierto)   ░░░░░│
│░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░│
│╭──────────────────────────────────────────────────────────╮│
││  BORRAR RUTINA                                           ││ h2 · font-display text-2xl · text
││                                                          ││
││  ¿Borrar la rutina «Pierna»? Se borran la rutina y sus   ││ p · text-sm · muted
││  ejercicios.                                             ││
││                                                          ││
││  ┌────────────────────────────────────────────────────┐  ││
││  │ ✓  El historial de tus series se conserva.          │  ││ verde: text-dorfin-green,
││  └────────────────────────────────────────────────────┘  ││ bg-green/10, borde green/30
││                                                          ││ (solo en 1 y 2)
││  ┌────────────────────────────────────────────────────┐  ││
││  │                   Borrar rutina                    │  ││ acción · h-12 (48 px) · rojo
││  └────────────────────────────────────────────────────┘  ││
││  ┌────────────────────────────────────────────────────┐  ││
││  │                     Cancelar                       │  ││ foco al abrir · h-12
││  └────────────────────────────────────────────────────┘  ││ surface + borde, texto `text`
││         1,5 rem + env(safe-area-inset-bottom)            ││
││                       ──────────                         ││ indicador de inicio
╰┴──────────────────────────────────────────────────────────┴╯
```

**Colores (contraste calculado con la fórmula de WCAG):**

| Pieza | Colores | Contraste |
|---|---|---|
| Acción destructiva (relleno, decisión 4) | texto `dorfin-bg` #0F0B1E sobre `ROJO` #FF4444 (el de los avisos de error) | **5,67:1** ✅ |
| — con texto blanco (descartado) | #FFFFFF sobre #FF4444 | 3,41:1 ❌ |
| Acción no destructiva (relleno) | texto `dorfin-bg` sobre `dorfin-green` #39FF14 (como «Continuar» de `ConsentModal`) | > 15:1 ✅ |
| Cancelar | `dorfin-text` sobre `dorfin-surface`, borde `dorfin-purple` (3,81:1 frente a la tarjeta) | 13,8:1 ✅ |
| Nota «El historial…» | `dorfin-green` sobre `card` con `green/10` | > 10:1 ✅ |

**Textos de cada aviso** (título · texto · botón · tono):

| # | Título | Texto | Botón | Tono |
|---|---|---|---|---|
| 1 | QUITAR EJERCICIO | ¿Quitar «Remo» de esta rutina? Se borra el ejercicio de la rutina. + nota verde | Quitar ejercicio | rojo |
| 2 | BORRAR RUTINA | ¿Borrar la rutina «Pierna»? Se borran la rutina y sus ejercicios. + nota verde | Borrar rutina | rojo |
| 3 | CERRAR SESIÓN | Tienes 3 series sin sincronizar. Se enviarán cuando vuelvas a entrar. ¿Cerrar sesión? | Cerrar sesión | verde |
| 4 | DESCARTAR SERIE | ¿Descartar esta serie de Press banca (80 kg × 8 · RIR 2 · 2026-12-12)? No se podrá recuperar. | Descartar serie | rojo |
| 5 | DESCARTAR DÍA | ¿Descartar «Torso A» del 2026-12-10? No se podrá recuperar. | Descartar día | rojo |
| 6 | DESMARCAR DÍA | ¿Desmarcar «Torso A»? Volverá a estar pendiente en esta vuelta. | Desmarcar día | rojo |
| 7 | REPETIR HOY | ¿Completar «Torso A» otra vez hoy? Esto cierra la vuelta 3 y empieza la siguiente con «Torso A». Quedarán sin hacer: Pierna, Torso B. | Repetir hoy | verde |

Los textos son los de hoy. En 4 se añaden los datos de la serie (hoy solo dice el nombre del
ejercicio) para saber cuál se descarta.

**Comportamiento:**

- **Cancelar** recibe el foco al abrir. `Enter` con el foco ahí cancela.
- **Tocar el velo** o pulsar **Escape** cancela.
- **Foco atrapado** en el aviso (Tab / Mayús+Tab solo pasa entre los dos botones) y, al cerrar,
  vuelve al botón que lo abrió (si sigue existiendo).
- **Protección contra el doble toque:** durante los primeros 300 ms se ignoran los toques en el
  velo y en los botones. Sin ella, un doble toque en la papelera abriría el aviso y el segundo
  toque lo cerraría al caer en el velo. Y como la hoja está abajo, un doble toque en un
  botón cercano al borde inferior podría caer directamente en la acción.
- **Orden de botones (decisión 3):** apilados, acción arriba y Cancelar abajo (como las hojas
  de acciones de iOS). Un toque «de más» cerca del borde inferior cae en Cancelar.
- **Desplazamiento del fondo bloqueado** mientras está abierto (`overflow: hidden` en `<html>`
  y `overscroll-behavior: contain` en el velo); en iOS, arrastrar sobre un velo fijo desplaza
  la página de detrás.
- **Animación:** velo con opacidad 0 → 1; hoja con `y: '100%'` → 0 (muelle como
  `ConsentModal`) y salida con `AnimatePresence`. Con «Reducir movimiento», `ProveedorMovimiento`
  (`reducedMotion="user"`) quita el desplazamiento y deja solo la opacidad.

**Accesibilidad:** `role="alertdialog"`, `aria-modal="true"`, `aria-labelledby` → el título,
`aria-describedby` → el texto y, si la hay, la nota del historial. El check de la nota es
`aria-hidden` (el texto ya lo dice). Botones `h-12` (48 px; el mínimo es 44).

### 2.1 Zonas seguras y altura

- Abajo: la hoja llega al borde y lleva `padding-bottom: calc(1.5rem + env(safe-area-inset-bottom))`,
  así que los botones quedan por encima del indicador de inicio (34 px en el 15 Pro; 0 en el SE).
- Arriba: `max-height: calc(100dvh - var(--alto-zona-superior) - 1rem)` para que la hoja nunca
  entre en la franja que iOS 27 difumina (visibilidad-movil.md, 10.1). Si el texto no cabe
  (repetir hoy con muchas rutinas sin hacer), se desplaza el texto y los botones quedan
  siempre visibles.
- Ancho: `max-w-md` centrada (el ancho de la app), de borde a borde en el teléfono.

## 3. API

### 3.1 Función `confirmar()` + un único anfitrión en `App` (decisión 1)

```ts
// src/lib/confirmacion.ts
export interface OpcionesConfirmacion {
  /** Corto, en font-display: «BORRAR RUTINA» (decisión 10). */
  titulo: string
  /** La pregunta completa: «¿Borrar la rutina «Pierna»? Se borran…». */
  texto: string
  /** Texto del botón: la acción, nunca «OK». */
  accion: string
  /** 'peligro' = rojo (borrar, quitar, descartar, desmarcar); 'normal' = verde. */
  tono: 'peligro' | 'normal'
  /** Muestra «✓ El historial de tus series se conserva.» en verde. */
  conservaHistorial?: boolean
}

/** Abre el aviso; true si se pulsa la acción, false si se cancela de cualquier forma. */
export function confirmar(opciones: OpcionesConfirmacion): Promise<boolean>
```

- El estado vive en un store de zustand (`useConfirmacionStore`: `{ abierto: { opciones,
  resolver } | null }`), como los demás stores de `src/lib/stores/`. `confirmar()` lo escribe
  y devuelve la promesa; el componente `DialogoConfirmacion`
  (`src/components/shared/DialogoConfirmacion.tsx`) lo lee, pinta el aviso y llama a
  `resolver(true | false)` al cerrar.
- `DialogoConfirmacion` se monta **una sola vez** en `App.tsx`, junto a `<Avisos />` y dentro de
  `BrowserRouter` (lo necesita para la regla de navegación de 4.3).
- **Sin anfitrión montado, `confirmar()` devuelve `false`** (y lo anota en la consola): si
  alguien olvida montarlo, la acción no se ejecuta, en vez de quedarse la promesa colgada.
- Por qué una función y no un hook (`useConfirmar()` con contexto): se puede llamar desde
  `borrado.ts` y desde cualquier manejador sin pasar nada, y el cambio en cada sitio es
  `window.confirm(...)` → `await confirmar(...)`.

### 3.2 Qué cambia en cada sitio

| # | Antes | Después |
|---|---|---|
| 1, 2 | `borrado.ts` devuelve `boolean`; `if (confirmarBorrarX(n)) mutate(id)` | `borrado.ts` devuelve `Promise<boolean>` (mismos textos, con `conservaHistorial: true`). En la página: `conRed(async () => { if (!(await confirmarBorrarX(n))) return; if (sinConexionAhora()) { avisarSinConexion(); return } mutate(id) })`. `exigirConexion` acepta la función asíncrona sin cambios (ignora la promesa). |
| 3 | `if (enCola > 0 && !window.confirm(...)) return` | `if (enCola > 0 && !(await confirmar({...}))) return`; `cerrarSesion` pasa a `async`. |
| 4, 5 | `onClick={() => { if (window.confirm(...)) void descartar(id) }}` | `onClick={async () => { if (await confirmar({...})) await descartarConAviso(id) }}`, con `try/catch` y `toast.error('No se pudo descartar')`. El desplegable se queda abierto detrás del velo y muestra la lista actualizada al cerrar. |
| 6 | `if (!window.confirm(...)) return` y sigue con el `enVuelta` leído antes | `if (!(await confirmar({...}))) return` y **vuelve a leer** si sigue en la cola antes de decidir entre quitarlo de la cola o llamar al servidor (4.2). |
| 7 | `if (!window.confirm(...)) return` | `if (!(await confirmar({...}))) return`; el resto igual. |

Ningún `window.confirm` queda en `src/` (lo comprueba una prueba, sección 6).

## 4. Casos difíciles

### 4.1 La acción falla después de confirmar

El aviso **se cierra en cuanto se pulsa la acción** (la promesa se resuelve con `true`) y la
acción corre después, con el mismo manejo de errores que el resto de la app: un aviso
(`toast.error`) abajo. No se deja el aviso abierto con un indicador de carga: con el backend
dormido en Render (40–60 s en frío) el usuario se quedaría mirando una tarjeta bloqueada.

Para que el fallo **se vea**, se cubren en esta entrega (decisión 8) los huecos de 1.2:

- 1: `onError` en `deleteMutation` → «No se pudo quitar el ejercicio».
- 2: `onError` en `useDeleteRoutine` → «No se pudo borrar la rutina».
- 4, 5: `try/catch` en `descartar` → «No se pudo descartar».

### 4.2 Lo que cambia mientras el aviso está abierto

| Qué cambia | Dónde importa | Qué se hace |
|---|---|---|
| Se cae la red | 1, 2 (`conRed` solo miró **antes** de abrir) | Volver a comprobar la conexión después del `await` (`sinConexionAhora()` en `red.ts`: lo mismo que `useSinConexion` más `navigator.onLine`, leído en ese momento); si no hay red, el aviso «Sin conexión» de siempre (`MENSAJE_SIN_CONEXION`) y no se llama a la API. Sin esto, el interceptor de axios corta la petición y, sin `onError`, no se vería nada. |
| El sincronizador sube el día completado | 6 (el cierre recuerda `enVuelta.pendienteDeSubir = true`) | Hoy se haría `quitarCompletado` sobre algo que ya no está en la cola: no se desmarcaría en el servidor, pero sí se borrarían las marcas locales. Se vuelve a mirar la cola después del `await` y, si ya no está, se sigue por el camino del servidor (que exige red). |
| La cola cambia | 3 (el número del texto) | Sin efecto: se cierra sesión igual y la cola se conserva en el teléfono. |
| La serie ya no está en la cola | 4, 5 | `descartar` de algo que ya no está no hace nada (`delete` de Dexie sobre una clave inexistente). |

### 4.3 Dos avisos a la vez, y navegar con uno abierto

Con `window.confirm` era imposible. Con el aviso propio solo puede pasar por código (el velo
tapa todos los botones) o por un doble toque antes de que se pinte el velo.

- **Regla: el primero gana.** Si ya hay uno abierto, el nuevo `confirmar()` devuelve `false`
  enseguida y no cambia lo que se ve. Así un segundo toque nunca sustituye el texto que el
  usuario está leyendo. Sin cola (decisión 6).
- **Al cambiar de ruta se cancela** (`false`) y se cierra (decisión 7): por ejemplo, si el
  interceptor cierra la sesión y lleva a `/auth`, o con el botón «atrás» de Android. Así no
  queda una pregunta sobre una pantalla que ya no está.
- Si el componente que preguntó se desmonta sin cambiar de ruta, la promesa se resuelve igual y
  la acción usa funciones de módulo o mutaciones, que no dependen del componente montado.

### 4.4 Que nada quede por encima de la hoja

Capas actuales (de `visibilidad-movil.md`, 1 y 8.2, comprobadas en el código):

| Capa | z-index |
|---|---|
| `BottomNav` | `z-50` |
| `BarraAvisos` (con el desplegable de pendientes, desde donde se abren 4 y 5) | `z-[55]` |
| `FondoBarraEstado` | `z-[56]` |
| Hojas inferiores (Perfil, Mesociclo, Cuerpo) | velo `z-[60]`, hoja `z-[70]` |
| `ModalAyudaMedida` | `z-[80]` / `z-[90]` |
| `ConsentModal` | `z-[100]` / `z-[110]` |
| `Avisos` (react-hot-toast) | 9999 (por defecto) |

**Velo `z-[10000]` y hoja `z-[10001]`**, por encima de todo, avisos incluidos (decisión 5).
Motivo: los avisos salen abajo a `5rem + zona inferior + 8 px` (≈ 122 px del borde en el 15 Pro)
y miden ≈ 46 px: un «✓ 3 series sincronizadas» que llegue con el aviso abierto quedaría
**justo encima del botón de la acción** durante 2–4 s. Bajo el velo no estorba.
No hace falta tocar `Avisos.tsx`.

El aviso se monta fuera del `div max-w-md` de la app (como `Avisos` y `FondoBarraEstado`),
así que ningún `transform` de la transición de página le afecta. Al estar fuera del árbol
de la tarjeta de rutina, el toque en el velo tampoco llega al `onClick` de la tarjeta (que
navega).

## 5. Riesgos

- **Nombres largos:** con el título corto (decisión 10) el nombre va en el texto, en DM Sans;
  «Press inclinado con mancuernas» ocupa como mucho dos líneas.
- **Foco en iOS:** Safari no muestra el anillo de foco al tocar, y VoiceOver respeta
  `aria-modal` desde iOS 13. Lo que de verdad se nota en el teléfono es la protección de 300 ms
  y el bloqueo del desplazamiento; jsdom no lo reproduce, así que se mira en el iPhone.
- **Un sitio nuevo con `window.confirm`** en el futuro volvería a sacar la alerta gris: lo
  evita la prueba de la sección 6.

## 6. Pruebas

Todas con datos ficticios. «Falla con el código anterior» = falla en `main` hoy.

### 6.1 Pruebas que cambian

| Archivo | Hoy | Después |
|---|---|---|
| `src/tests/confirmar-borrado.test.tsx` (4 pruebas) | `vi.spyOn(window, 'confirm')` y lee el texto de la primera llamada | `abrir()` monta `DialogoConfirmacion`; se busca `getByRole('alertdialog')`, se comprueba el título corto, el nombre en el texto, «sus ejercicios» (rutina) y «El historial de tus series se conserva»; se pulsa «Cancelar» o «Quitar ejercicio» / «Borrar rutina» por su nombre accesible. Mismas comprobaciones sobre la API. |
| `src/tests/ciclo.test.tsx:279` y `:294` («Desmarcar un día») | espía `window.confirm` | Su `abrir()` (`:136`) monta `DialogoConfirmacion`; se pulsa «Cancelar» y luego «Desmarcar día» dentro del `alertdialog`. |

No hay más pruebas que espíen `window.confirm` (búsqueda en `src/tests`).

### 6.2 Pruebas nuevas

`src/tests/dialogo-confirmacion.test.tsx` (unitarias del aviso; todas fallan hoy porque el
componente no existe):

1. `confirmar()` muestra un `alertdialog` con `aria-modal`, `aria-labelledby` → título y
   `aria-describedby` → texto (y nota, si la hay).
2. El botón de la acción dice el texto pedido; no hay ningún botón «OK» ni «Aceptar».
3. Tono: `peligro` → relleno rojo con texto oscuro; `normal` → verde. Contraste ≥ 4,5:1
   calculado desde `colores.ts`.
4. Cancelar tiene el foco al abrir; Tab y Mayús+Tab no salen del aviso; al cerrar, el foco
   vuelve al botón que lo abrió.
5. Escape → `false`; toque en el velo → `false`; «Cancelar» → `false`; acción → `true`. Cada
   vez el aviso desaparece.
6. Doble toque: un toque en el velo o en la acción dentro de los primeros 300 ms se ignora
   (temporizadores falsos); después cuenta.
7. Dos a la vez: el segundo `confirmar()` devuelve `false` y el texto visible sigue siendo el
   del primero.
8. Cambiar de ruta con el aviso abierto → `false` y se cierra.
9. Sin anfitrión montado → `false`.
10. `conservaHistorial` → nota verde con el check (`aria-hidden`) y el texto.
11. Botones con alto ≥ 44 px (`min-h-11` o `h-12`).
12. Capas: el `z-index` del velo y de la tarjeta es mayor que el de `BottomNav`,
    `BarraAvisos`, `FondoBarraEstado`, hojas, `ModalAyudaMedida`, `ConsentModal` y avisos
    (leídos de sus clases y de `Avisos.tsx`, para que la prueba se rompa si alguno sube).
13. Zona segura: la hoja usa `env(safe-area-inset-bottom)` abajo y `--alto-zona-superior`
    en el alto máximo; es de borde a borde (`rounded-t-3xl`, sin margen lateral).
14. Reducir movimiento: con la preferencia activada (como `movimiento-reducido.test.tsx`, en
    archivo propio porque framer-motion la lee una vez por proceso), la tarjeta no tiene
    `translateY` distinto de 0 a los 150 ms.
15. El desplazamiento del fondo se bloquea al abrir y se restaura al cerrar.

Sitios que hoy **no tienen prueba** de su confirmación (nuevas, en los archivos de cada pantalla):

16. Perfil, cerrar sesión con 2 series en cola: el aviso dice «2 series sin sincronizar»;
    Cancelar no cierra la sesión; «Cerrar sesión» la cierra y la cola sigue en IndexedDB. Sin
    cola, no pregunta.
17. Pendientes, serie rechazada: «Descartar serie» la quita de la cola; Cancelar la deja.
18. Pendientes, día rechazado: lo mismo con «Descartar día».
19. Repetir hoy: Cancelar no encola nada; «Repetir hoy» encola el completado y el texto nombra
    las rutinas que quedan sin hacer.

Casos de 4.1 y 4.2 (decisión 8):

20. Borrar rutina / quitar ejercicio con la API respondiendo 500: aparece el aviso de error.
21. Se pierde la red con el aviso abierto: al confirmar no sale ninguna petición y aparece
    «Sin conexión».
22. Desmarcar: el día se sube mientras el aviso está abierto → al confirmar se llama a
    `DELETE /ciclo/completados/{id}` (y no solo se quita de la cola).
23. Descartar con IndexedDB fallando: aviso de error, sin promesa rechazada sin manejar.

Y una de guarda:

24. `sin-window-confirm.test.ts`: ningún archivo de `src/` (salvo las pruebas) contiene
    `window.confirm(` ni `confirm(` suelto. Hoy encuentra 7.

## 7. Plan de entrega

Rama `fix/dialogos-confirmacion`, un commit por tema, PR con CI en verde y sin fusionar sin
tu visto bueno. Primero las pruebas, en su propio commit (fallan con `main`); después la
implementación, que las hace pasar:

1. Este documento.
2. Pruebas del aviso y de los 7 sitios: `dialogo-confirmacion.test.tsx`, el archivo aparte de
   «Reducir movimiento», `confirmar-borrado.test.tsx` y `ciclo.test.tsx` adaptados, pruebas
   16–19, 21, 22 y la de guarda 24.
3. `confirmacion.ts` + `DialogoConfirmacion.tsx` + montaje en `App.tsx`.
4. Papeleras (1, 2): `borrado.ts`, `RutinasPage`, `RutinaDetailPage`, con la comprobación de
   red después de confirmar.
5. Cerrar sesión (3).
6. Descartar (4, 5).
7. Desmarcar y repetir (6, 7), con la nueva lectura de la cola después de confirmar.
8. Pruebas de los fallos que hoy no avisan (20, 23).
9. Avisar cuando falla borrar rutina, quitar ejercicio o descartar.

Solo frontend: sin cambios de backend, de esquema ni de dependencias (framer-motion, zustand y
lucide-react ya están).

**En el iPhone**, tras desplegar (cerrar DORFIN del todo y abrirla dos veces): los 7 avisos se
ven con el estilo de la app y por encima de la barra inferior, la tarjeta no toca el indicador
de inicio, un doble toque en la papelera no cierra el aviso, arrastrar sobre el velo no mueve
la página, y con «Reducir movimiento» el aviso aparece sin subir.

## 8. Fuera de alcance (anotado)

- **Pendiente aparte: «Eliminar cuenta»** (confirmación en línea en los ajustes de Perfil,
  `PerfilPage.tsx:753`). No usa `window.confirm` y se queda como está en esta entrega
  (decisión 9): borra la cuenta y todos sus datos en el servidor, así que merece una
  confirmación más fuerte que estos avisos (por ejemplo, escribir algo para confirmar). Va en
  una incidencia propia.
- Deshacer en vez de confirmar (borrar y ofrecer «Deshacer» en un aviso): necesitaría borrado
  diferido en el backend.

## 9. Decisiones (13-12-2026)

1. **Mecanismo:** función `confirmar()` con store de zustand; devuelve `false` si el aviso no
   está montado.
2. **Forma:** hoja de borde a borde, como las demás hojas de la app.
3. **Botones:** apilados, la acción arriba y Cancelar abajo.
4. **Rojo:** relleno #FF4444 con texto oscuro.
5. **El aviso va por encima de los toasts.**
6. **Dos a la vez:** gana el primero; el segundo devuelve `false` (sin cola).
7. **Navegar con el aviso abierto lo cancela** (devuelve `false`).
8. **Los fallos que hoy no avisan** (borrar rutina, quitar ejercicio, descartar) se arreglan
   en esta entrega, en commits propios con sus pruebas. Volver a comprobar después de
   confirmar (red, cola ya subida, pantalla cambiada) se aprueba tal como se propone en 4.2 y
   4.3, con sus pruebas.
9. **«Eliminar cuenta» queda fuera**, como pendiente aparte (sección 8): merece una
   confirmación más fuerte.
10. **Título corto** en `font-display` («BORRAR RUTINA») y la pregunta completa en el texto.

## 10. Lo implementado

Rama `fix/dialogos-confirmacion`, en el orden de la sección 7. Solo frontend; sin
dependencias nuevas.

| Tema | Archivos |
|---|---|
| `confirmar()` y el aviso | `src/lib/confirmacion.ts`, `src/components/shared/DialogoConfirmacion.tsx`, `App.tsx`, `index.css` (`.pb-hoja`, `.max-h-hoja`) |
| Papeleras + red comprobada al confirmar | `src/lib/borrado.ts`, `src/lib/red.ts` (`sinConexionAhora`, `avisarSinConexion`), `RutinasPage.tsx`, `RutinaDetailPage.tsx` |
| Cerrar sesión | `PerfilPage.tsx` |
| Descartar serie / día | `SeriesPendientes.tsx` |
| Desmarcar (cola leída de IndexedDB al confirmar) y repetir hoy | `RutinaDetailPage.tsx` |
| Avisar de los fallos | `hooks/index.ts` (`useDeleteRoutine`), `RutinaDetailPage.tsx`, `SeriesPendientes.tsx` |

Pruebas nuevas o adaptadas: `dialogo-confirmacion.test.tsx` (20),
`dialogo-confirmacion-movimiento.test.tsx` (1), `confirmar-borrado.test.tsx` (4 adaptadas + 4),
`ciclo.test.tsx` (2 adaptadas + 3), `cerrar-sesion-cola.test.tsx` (3),
`descartar-pendientes.test.tsx` (6) y `sin-window-confirm.test.ts` (1). Suite: 263 pruebas
(antes 225). La prueba del desmarcado con la cola ya subida se comprobó también a la inversa:
con la lógica anterior (usar lo leído antes de abrir el aviso), falla.

**Visto de paso, fuera de alcance (anotado, sin corregir):** en `lectura-offline.test.tsx`,
E1 y F5 fallan de vez en cuando con la suite completa, igual en `main` que en la rama. F5 falla
siempre si se ejecuta sola (`-t F5`), también en `main`: depende del estado que dejan pruebas
anteriores del archivo.

