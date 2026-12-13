# Visibilidad y alineación en el iPhone (PWA instalada)

**Objetivo:** que DORFIN se lea bien instalada en la pantalla de inicio del iPhone: avisos
siempre por debajo de la barra de estado, opacos y con buen contraste; franja «Sin conexión» y
píldora de series pendientes legibles; textos secundarios con contraste AA; tarjetas del
detalle de rutina alineadas. **No** es el rediseño: se mantiene la estética (morado oscuro y
verde neón).

**Estado:** aprobado el 12-12-2026 con las decisiones de la sección 7; implementado en la rama
`fix/visibilidad-movil` (PR #8). Segunda ronda, con capturas reales del iPhone (iOS 27.2.1):
sección 10, rama `fix/visibilidad-movil-2`.

---

## 0. Cómo se reprodujo

- Playwright 1.x con **Chromium** (Chrome Headless Shell 160), emulando un iPhone 15 Pro
  (393×852, DPR 3, zonas seguras 59 px arriba y 34 px abajo) y un iPhone SE (375×667, DPR 2,
  20 px / 0 px). Las zonas seguras se emulan de verdad con
  `Emulation.setSafeAreaInsetsOverride` (CDP): `env(safe-area-inset-top)` vale 59 px dentro de
  la página. Modo standalone: `display-mode: standalone` y `navigator.standalone = true`.
- Como el navegador no dibuja la barra de estado de iOS, el script la **dibuja encima** de la
  captura (hora, isla dinámica, batería e indicador de inicio, en blanco como hace iOS con
  `black-translucent`) con una línea discontinua amarilla en el límite de la zona segura.
- Backend simulado con `page.route` y datos ficticios (usuario «Atleta Prueba», rutina
  «Torso A» con 6 ejercicios, uno con nombre largo). Las series de la cola se meten en
  IndexedDB con el mismo módulo `src/lib/db.ts` de la app y se sincronizan con
  `sincronizarAhora()`, así que el aviso «✓ 3 series sincronizadas» es el real.
- **Limitación:** WebKit de Playwright no arranca en este equipo (Arch: le faltan ICU 74 y
  libxml2 de Ubuntu). Chromium no reproduce rarezas propias de Safari (ritmo de animación en
  modo ahorro, suavizado de texto). Lo que sigue es geometría y color, que no dependen del
  motor; la comprobación final tiene que hacerse en el iPhone.
- **No había capturas tuyas:** `~/DORFIN-capturas/` no existía. Las capturas «antes» están en
  `~/DORFIN-capturas/antes/` (fuera del repositorio), con `medidas.json` (posiciones, colores y
  transformaciones medidos en cada captura). El script está en
  `~/DORFIN-capturas/capturar.mjs` para repetirlo en la fase 2.

## 1. Lo que hay hoy en la configuración

| Pieza | Valor | Consecuencia |
|---|---|---|
| `index.html` viewport | `width=device-width, initial-scale=1.0, viewport-fit=cover` | Correcto: la web ocupa toda la pantalla, también bajo la barra de estado y el indicador de inicio. |
| `apple-mobile-web-app-status-bar-style` | `black-translucent` | La barra de estado es **transparente**: iOS pinta hora y batería en blanco **encima** de lo que la web dibuje en los primeros 47–59 px. La web tiene que reservar ese hueco ella misma. |
| `theme-color` | `#0F0B1E` | iOS lo ignora en standalone con `black-translucent`. Inofensivo. |
| Manifiesto (`vite.config.ts`) | `display: standalone`, `theme_color`/`background_color` `#0F0B1E` | Correcto. El manifiesto no controla la barra de estado de iOS; eso solo lo hace la meta de `index.html`. |
| `env(safe-area-inset-*)` | Solo en `IndicadorSinConexion` (arriba) y `IndicadorPendientes` (arriba) | Ni el `Toaster`, ni las cabeceras (`pt-14` fijo = 56 px), ni `BottomNav` lo usan. |
| `safe-area-pb` en `BottomNav` | La clase **no existe** (ni en `index.css` ni en Tailwind) | `padding-bottom` medido: **0 px**. Los iconos y textos quedan pegados al indicador de inicio. |
| `backdrop-blur` | Solo en `ConsentModal` (velo del modal) y la etiqueta de zona de `CuerpoDorfinPage` | **Ninguno** afecta a avisos, franja, píldora ni tarjetas. |
| z-index | franja `z-40`, píldora y `BottomNav` `z-50`, hojas inferiores `z-60/70`, `ModalAyudaMedida` `z-80/90`, `ConsentModal` `z-100/110`, `Toaster` `9999` (por defecto) | La píldora (`z-50`) se monta **encima** de la franja (`z-40`). |

## 2. Causa de cada problema, con evidencia

### 2.1 Avisos sobre la hora y la batería, «borrosos y casi transparentes»

**Causa:** el `<Toaster position="top-center">` de `App.tsx` no tiene `containerStyle`, así
que react-hot-toast lo coloca a **16 px** del borde superior. Con `black-translucent`, esos
16 px están dentro de la barra de estado.

- Medido (`medidas.json`, `iphone15pro-1b-aviso-visible`): el aviso ocupa **y = 16–60 px**;
  la zona segura llega a 59 px. En el iPhone 15 Pro la **isla dinámica** (y ≈ 11–48 px) tapa
  el centro del texto y la hora se superpone a la izquierda: en la captura solo se lee
  «✓ … adas». En el iPhone SE (barra de 20 px) el aviso empieza en 16 px y la hora y los
  iconos se cruzan con su borde superior (`iphonese-1b-aviso-visible.png`).
- «Borroso»: no hay `backdrop-filter` en el aviso (medido: fondo `rgb(26,21,48)` opaco,
  opacidad 1). Lo que se ve borroso es la **superposición** de los glifos blancos de iOS sobre
  el texto del aviso, más la animación de entrada de react-hot-toast (escala 0,6 → 1 y
  opacidad 0,5 → 1 desde arriba), que transcurre justo detrás de la isla.
- «Casi transparente»: el fondo del aviso (`#1A1530`) frente al de la página (`#0F0B1E`)
  tiene un contraste de **1,10:1**, y el borde (`#3A3060`) **1,63:1**. WCAG 1.4.11 pide 3:1
  para los límites de un componente. El aviso no se distingue de la página: parece que flota
  sin fondo.

### 2.2 Franja «Sin conexión · datos de hace…» y píldora de pendientes

**Causa:** las dos son `fixed` y se pisan entre sí y con la cabecera de la página, y la
franja no se distingue del fondo.

- Franja (`IndicadorSinConexion.tsx`): `top: 0` con `padding-top: env(safe-area-inset-top) + 4px`,
  así que su texto queda en y ≈ 63–80 px, justo debajo de la isla. Texto de **11 px** en
  `dorfin-muted` sobre `dorfin-card/95`: 5,02:1, pasa AA por poco, pero es el texto más pequeño
  de la app. El fondo frente a la página: **1,09:1**; además es translúcido (95 %) y deja ver
  la cabecera de detrás («DORFIN» se transparenta en `iphone15pro-2a-…`).
- La franja **no empuja el contenido**: tapa la cabecera de la página (título y botón
  «Historial» de Rutinas).
- Píldora (`IndicadorPendientes`): `top: 12px + env(safe-area-inset-top)` → medida en
  **y = 71–101 px**, dentro de la franja (0–84,5 px) y con z-index mayor: **tapa el final del
  texto de la franja** («datos de hace un mom…»). Su texto amarillo sobre `dorfin-card` sí
  contrasta (13,3:1), pero su borde `yellow-300/30` frente a la tarjeta da 2,29:1 (< 3:1).
- En el iPhone SE pasa lo mismo a menor escala (franja 0–45 px, píldora 32–62 px).

### 2.3 «‹ Mis rutinas» y otros textos casi ilegibles

**Causa:** dos cosas distintas.

1. **Posición.** Las cabeceras usan `pt-14` (56 px) fijo. En el iPhone 15 Pro la zona segura
   mide 59 px: «‹ Mis rutinas» empieza en **y = 56** (medido), 3 px **dentro** de la barra de
   estado. Y como la barra de estado es transparente y nada pinta debajo, al hacer scroll todo
   el contenido pasa **por debajo de la hora**: en `iphone15pro-4d-detalle-final-y-nav.png` el
   título «TORSO A» y la barra de progreso se mezclan con «9:41».
2. **Color.** «‹ Mis rutinas» es `dorfin-muted` (#8B84A8) de 14 px sobre el fondo: **5,49:1**,
   pasa AA pero justo, en un enlace de tamaño pequeño y con zona táctil de 20 px de alto (Apple
   pide 44). Lo que de verdad suspende es `dorfin-faint` (#4A4468), que se usa como color de
   texto en **159 sitios**:

| Texto | Colores | Contraste | AA |
|---|---|---|---|
| Texto del aviso | `#F0EEF8` sobre `#1A1530` | 15,32:1 | ✅ |
| Fondo del aviso vs página (1.4.11) | `#1A1530` vs `#0F0B1E` | 1,10:1 | ❌ (mín. 3) |
| Borde del aviso vs página (1.4.11) | `#3A3060` vs `#0F0B1E` | 1,63:1 | ❌ (mín. 3) |
| Franja sin conexión, 11 px | `muted` sobre `card/95` | 5,02:1 | ✅ por poco |
| Fondo de la franja vs página | — | 1,09:1 | ❌ (mín. 3) |
| Píldora pendientes, 12 px | `yellow-300` sobre `card` | 13,34:1 | ✅ |
| Borde de la píldora | `yellow-300/30` sobre `card` | 2,29:1 | ❌ (mín. 3) |
| «‹ Mis rutinas», 14 px | `muted` sobre `bg` | 5,49:1 | ✅ por poco |
| «Pectoral · 4 series», 12 px | `faint` sobre `card` | **1,94:1** | ❌ |
| Contador «0/6», 12 px | `faint` sobre `bg` | **2,13:1** | ❌ |
| Etiquetas inactivas de la barra inferior, 10 px | `faint` sobre `card` | **1,94:1** | ❌ |
| Icono de papelera (1.4.11) | `faint` sobre `card` | 1,94:1 | ❌ (mín. 3) |
| «esperando conexión» (lista de pendientes) | `faint` sobre `surface` | **1,75:1** | ❌ |
| «Agregar ejercicio», 16 px | `muted` sobre `card` | 5,00:1 | ✅ |
| Borde de tarjeta `purple/30` vs página (1.4.11) | — | 1,52:1 | ❌ (mín. 3) |
| Nombre de ejercicio hecho | `green` sobre `green/5` | 11,89:1 | ✅ |

### 2.4 Tarjetas del detalle de rutina desalineadas y con anchos distintos

**Causa:** la animación de entrada de cada tarjeta (`RutinaDetailPage.tsx`, `motion.div` con
`initial={{ x: -20, opacity: 0 }}` y `delay: i * 0.05`) **combinada con la clase
`transition-all`** en el mismo elemento.

- Medido 150 ms después de abrir la rutina (`iphone15pro-4a-detalle-animando.png`): las seis
  tarjetas están desplazadas en escalera (`translateX` de −1,7 a −17,2 px) y las últimas con
  opacidad 0,71–0,97. Como todas se desplazan a la izquierda una cantidad distinta, sus bordes
  derechos quedan a alturas distintas y **parecen de anchos distintos** (el ancho real es el
  mismo: 353 px).
- `transition-all` hace que Safari aplique además una transición CSS de 150 ms a **cada**
  `transform` que framer-motion escribe en cada fotograma: la tarjeta va siempre por detrás de
  la animación y tarda más en llegar. En el iPhone, con «Ahorro de batería» (fotogramas a
  30 Hz) o al hacer scroll mientras entra, el efecto escalonado dura lo bastante para verse.
- En Chromium, al terminar todas quedan alineadas (x = 20, ancho 353, `transform: none`); no
  he podido reproducir un desalineado **permanente**. Si en tu iPhone se queda torcido después
  de un par de segundos, mándame una captura: sería otra causa (p. ej. específica de WebKit) y
  la añadiría aquí antes de tocar código.
- Lo mismo pasa en `RutinasPage.tsx` (tarjetas de días: `y: 20` + `transition-all`).
- El contenedor de cada página (`AppLayout`, `motion.div` con `y: 8`) también lleva
  `transform` mientras anima (~200 ms); medido: vuelve a `none` al terminar, así que no deja
  los `fixed` de dentro descolocados de forma permanente.

### 2.5 «En general, el blur tapa cosas»

No hay `backdrop-blur` en ninguno de los elementos afectados. La sensación de «blur» la
producen, juntas:

1. Los glifos blancos de iOS sobre avisos y contenido (barra de estado transparente, nada
   pinta debajo).
2. Fondos translúcidos o casi iguales al de la página (franja al 95 %, aviso a 1,10:1,
   tarjetas hechas con `bg-dorfin-green/5`).
3. Texto `faint` a ~2:1, que en un OLED con brillo bajo se ve como una mancha.
4. Animaciones de entrada con opacidad parcial en la lista.

Los dos `backdrop-blur-sm` que existen (velo de `ConsentModal` y etiqueta de zona en
`CuerpoDorfinPage`) son intencionados y no tapan texto; no propongo tocarlos.

### 2.6 Hallazgo añadido: barra inferior sobre el indicador de inicio

`BottomNav` usa la clase `safe-area-pb`, que no está definida: `padding-bottom` medido 0 px en
el iPhone 15 Pro. Las etiquetas («Inicio», «Rutinas»…) quedan a ~8 px del indicador de
inicio, que además captura los toques de esa franja. Si se corrige sin más, la barra crece
34 px y el `pb-24` de las páginas (96 px) se queda corto, así que van juntos. El temporizador
de descanso de `EjercicioPage` (`fixed bottom-20`) también quedaría debajo de la barra.

## 3. Corrección propuesta

Todo en el frontend; sin cambios de backend ni de esquema.

### 3.1 Fondo opaco bajo la barra de estado

Nuevo componente `FondoBarraEstado` en `App.tsx`: un `div` `fixed` arriba, alto
`env(safe-area-inset-top)`, fondo `dorfin-bg` opaco, `z-[55]` (por encima de páginas, franja y
barra inferior; por debajo de hojas y modales, `z-60+`). El contenido que sube al hacer scroll
desaparece bajo una banda del color del fondo, en vez de cruzarse con la hora. Mantengo
`black-translucent` en `index.html`: cambiarlo a `black` obligaría a desinstalar y reinstalar
la PWA (iOS lee esa meta al instalar) y pintaría la barra de negro puro, no del morado de la
app.

### 3.2 Avisos (react-hot-toast)

Se extrae la configuración a `src/components/shared/Avisos.tsx`:

- `containerStyle={{ top: 'calc(env(safe-area-inset-top) + 8px)' }}`: el aviso empieza
  siempre 8 px por debajo de la barra de estado (67 px en el 15 Pro, 28 px en el SE).
- Fondo **opaco** `dorfin-surface` (#241E3A), texto `dorfin-text` de 15 px y peso 500
  (15,3:1), **borde de 1 px con contraste ≥ 3:1 frente a la página** (verde neón en los de
  éxito, `#FF4444` en los de error, `dorfin-purple` #7C5CBF = 3,81:1 en el resto) y sombra
  `0 8px 24px rgba(0,0,0,.6)` para separarlo del contenido. Sin `backdrop-filter`.
- Ancho máximo `calc(100vw - 32px)`, y el contenedor con `z-index` por encima del fondo de la
  barra de estado (el de react-hot-toast, 9999, ya lo es).

### 3.3 Una sola «barra de avisos de la app» para franja y píldora

`IndicadorSinConexion` e `IndicadorPendientes` dejan de ser `fixed` cada uno por su cuenta y
se colocan dentro de un contenedor común `BarraEstadoApp`:

- `fixed`, `top: env(safe-area-inset-top)` (justo debajo de la barra de estado, nunca dentro),
  `z-[55]`, `max-w-md` centrado, fondo **opaco** `dorfin-surface` con borde inferior
  `dorfin-purple` (3,81:1 frente a la página).
- Una fila: a la izquierda «Sin conexión · datos de hace X» (12 px, `dorfin-text`, icono en
  amarillo); a la derecha la píldora de pendientes. Sin solaparse; si no cabe, el texto de la
  franja se trunca con «…», nunca la píldora. El desplegable de pendientes se abre debajo.
- Borde de la píldora con `yellow-300/60` (≥ 3:1).
- El contenedor mide su alto con `ResizeObserver` y lo publica en la variable CSS
  `--alto-barra-avisos` (0 cuando no muestra nada), para que el contenido baje en vez de
  quedar tapado (3.4).
- Las pruebas actuales de ambos componentes (`registro-offline`, `lectura-offline`) siguen
  valiendo: el texto y el comportamiento no cambian, solo dónde se colocan.

### 3.4 Cabeceras y pie respetando las zonas seguras

En `index.css` (capa `components`):

```css
.pt-cabecera {
  padding-top: calc(max(3.5rem, env(safe-area-inset-top) + 0.75rem) + var(--alto-barra-avisos, 0px));
}
.pb-nav { padding-bottom: calc(6rem + env(safe-area-inset-bottom)); }
.safe-area-pb { padding-bottom: env(safe-area-inset-bottom); }
```

- `pt-cabecera` sustituye a `pt-14`/`pt-12` en las cabeceras de Inicio, Ciclo, Rutinas,
  detalle de rutina, Ejercicio, Perfil, Cuerpo, Legal, Privacidad y Términos (11 sitios). En
  pantallas sin isla queda igual que hoy (56 px); en el 15 Pro, 71 px.
- `pb-nav` sustituye a `pb-24`/`pb-28` en las páginas con barra inferior.
- `safe-area-pb` pasa a existir: la barra inferior queda por encima del indicador de inicio.
- El temporizador de descanso pasa de `bottom-20` a
  `bottom: calc(5rem + env(safe-area-inset-bottom))`.
- «‹ Mis rutinas» con zona táctil de 44 px de alto (`min-h-11`), mismo aspecto.

### 3.5 Contraste de los grises (tokens de Tailwind)

Cambiar el valor de dos colores en `tailwind.config.js`, sin tocar los 159 usos:

| Token | Hoy | Propuesta | Sobre `bg` | Sobre `card` | Sobre `surface` |
|---|---|---|---|---|---|
| `muted` | #8B84A8 | **#A39CC0** | 7,43 | 6,76 | 6,11 |
| `faint` | #4A4468 | **#8780A8** | 5,23 | 4,76 | 4,30 |

Así todo el texto `faint` sobre el fondo y las tarjetas pasa AA, y se mantienen dos niveles
de gris distinguibles. Sobre `surface`, `faint` queda en 4,30: en los pocos textos `faint`
sobre `surface` (lista de pendientes) se usa `muted`. Los bordes de las tarjetas de ejercicio
pasan de `purple/30` a `purple/60` para que el límite se vea (≥ 3:1 frente a la página).

### 3.6 Animaciones de las listas

- Tarjetas del detalle de rutina y de Rutinas: quitar `transition-all` (queda
  `transition-colors`, que es lo único que se quería animar con CSS: el cambio a «hecho»).
- Entrada solo con opacidad y un `y` pequeño (6 px), sin desplazamiento horizontal, y retraso
  limitado: `delay: Math.min(i, 5) * 0.03`. Ninguna tarjeta queda desplazada respecto a otra
  más de un instante.
- `<MotionConfig reducedMotion="user">` en `App.tsx`: con «Reducir movimiento» activado en el
  iPhone, framer-motion no anima desplazamientos.

### 3.7 Pruebas (vitest) y capturas

Cada corrección lleva una prueba que falla con el código actual:

1. El contenedor de avisos (`[data-rht-toaster]`) tiene `top` con
   `env(safe-area-inset-top)`, y el aviso tiene fondo opaco (sin canal alfa) y borde.
2. `BarraEstadoApp`: `top` con `env(safe-area-inset-top)`, fondo opaco, y la píldora y la
   franja dentro del mismo contenedor (no dos `fixed` superpuestos).
3. `BottomNav` con `padding-bottom` de la zona segura (`.safe-area-pb` definida en
   `index.css`).
4. Contraste: los tokens `text`, `muted` y `faint` frente a `bg` y `card` ≥ 4,5:1 y
   `border` de componentes ≥ 3:1 (calculado con la fórmula de WCAG a partir de
   `tailwind.config.js`).
5. Detalle de rutina: ninguna tarjeta de ejercicio lleva `transition-all` ni empieza con
   desplazamiento horizontal.

jsdom no evalúa `env()` ni dibuja, así que las pruebas comprueban estilos y clases; la
geometría la comprueban las capturas «después» (`~/DORFIN-capturas/despues/`, mismo script,
mismas pantallas), comparando `medidas.json`: aviso con `top ≥ 59` en el 15 Pro, franja y
píldora sin solaparse, `padding-bottom` de la barra = 34 px, tarjetas con la misma `x`.

## 4. Riesgos

- **Grises más claros en toda la app.** Cambiar `muted` y `faint` afecta a 159 + N textos,
  placeholders y estados deshabilitados en todas las pantallas. La jerarquía se mantiene
  (dos niveles), pero el conjunto se verá algo más claro. Si algún texto decorativo debe seguir
  apagado a propósito, se le pone opacidad en vez de usar `faint`.
- **El contenido baja cuando aparece la franja.** Al quedarse sin red o tener pendientes, la
  página se desplaza hacia abajo el alto de la barra (~28 px). Es el precio de que no tape
  nada.
- **Más alto ocupado arriba y abajo** en iPhones con isla: 15 px más arriba y 34 px más
  abajo. Se pierde algo de espacio útil.
- **Solo probado en Chromium** con zonas seguras emuladas; Safari puede diferir en detalles
  (animación, redondeo de `env()`). Hay que mirarlo en el iPhone antes de fusionar.
- **Actualización en el iPhone.** El service worker es `autoUpdate`: la versión nueva entra al
  reabrir la app (a veces hace falta cerrarla del todo y abrirla dos veces). No hay que
  reinstalarla porque no se toca la meta de la barra de estado.
- **Hojas y modales.** Con el fondo de la barra de estado en `z-[55]`, los velos de las hojas
  (`z-60`) lo cubren, como ahora cubren todo. Varias hojas inferiores no tienen alto máximo
  (`ModalAyudaMedida`, dos de `MesocicloPage`, `CuerpoDorfinPage`): si su contenido es muy
  alto podrían subir hasta la barra de estado. No lo he visto en las capturas; si pasa, se les
  pone `max-h-[85vh]` como a las demás.
- **Pruebas existentes** que buscan la franja o la píldora por texto o rol siguen valiendo;
  si alguna depende de la clase `fixed` de cada uno, se ajusta.

## 5. Fuera de alcance (anotado)

- `apple-touch-icon` y pantallas de arranque (`apple-touch-startup-image`): iOS muestra un
  fondo blanco o negro al abrir; no lo pediste.
- Modo horizontal (`orientation: portrait` en el manifiesto) y zonas seguras laterales.
- Revisar el contraste de las pantallas de Ciclo y Cuerpo en detalle: se benefician del cambio
  de tokens, pero no las he medido una a una.

## 6. Para aprobar

1. ¿Cambio global de `muted` y `faint` (3.5), o prefieres que solo se aclaren los textos de
   las pantallas afectadas?
2. ¿Una barra común para franja y píldora que empuja el contenido (3.3), o mantenerlas
   flotando (sin empujar, pero sin solaparse entre sí)?
3. ¿Me mandas una captura del problema 4 si las tarjetas se quedan torcidas después de que
   termine la animación?

## 7. Decisiones (12-12-2026)

1. **Grises:** se cambian en toda la app, pero solo donde son **texto** (o iconos con
   significado). Lo que es borde, separador, fondo, decoración o estado desactivado a
   propósito pasa a tokens aparte que conservan los valores anteriores: `apagado` (#4A4468) y
   `tenue` (#8B84A8).
2. **Franja y píldora:** juntas en una sola barra, justo debajo de la barra de estado, que
   empuja el contenido (3.3).
3. **Tarjetas:** sin `transition-all` y sin desplazamiento horizontal al entrar. La captura del
   problema 4 casi seguro las cazó a mitad de la animación: no hace falta otra.
4. Se incluyen también la banda opaca bajo la barra de estado, los avisos 8 px por debajo de
   la zona segura (opacos, AA), `safe-area-pb` en la barra inferior, «Reducir movimiento» y
   `max-h-[85vh]` en las hojas inferiores.

**Corrección a la sección 4:** `ModalAyudaMedida` (88dvh) y la hoja de medidas semanales de
`MesocicloPage` (92dvh) ya tenían un alto máximo en línea. Las que no tenían ninguno eran la
hoja «¿Cómo funciona?» de `MesocicloPage` y la de `CuerpoDorfinPage`. Las cuatro pasan a
`max-h-[85vh]` para que se comporten igual.

## 8. Lo implementado (fase 2)

Rama `fix/visibilidad-movil`, un commit por tema. Solo frontend; sin cambios de backend ni de
esquema.

| Tema | Archivos | Prueba (falla con `main`, pasa con la rama) |
|---|---|---|
| Grises de texto AA; tokens aparte para lo que no es texto | `tailwind.config.js`, `src/lib/colores.ts`, 6 páginas/componentes | `visibilidad-movil.test.tsx` §1 |
| Zonas seguras: banda opaca, cabeceras, pie, barra inferior, temporizador, «‹ Mis rutinas» a 44 px | `index.css`, `FondoBarraEstado.tsx`, 10 páginas | §2 |
| Avisos bajo la zona segura, opacos, borde ≥ 3:1 | `Avisos.tsx`, `App.tsx` | §3 |
| «Sin conexión» y pendientes en una barra que empuja el contenido | `BarraAvisos.tsx`, `IndicadorSinConexion.tsx`, `SeriesPendientes.tsx`, `App.tsx` | §4 |
| Tarjetas sin `transition-all` ni entrada horizontal; borde ≥ 3:1 | `RutinaDetailPage.tsx`, `RutinasPage.tsx` | `tarjetas-alineadas.test.tsx` |
| «Reducir movimiento» | `ProveedorMovimiento.tsx`, `App.tsx` | `movimiento-reducido.test.tsx` |
| Hojas inferiores ≤ 85vh | `ModalAyudaMedida.tsx`, `MesocicloPage.tsx` (2), `CuerpoDorfinPage.tsx` | `visibilidad-movil.test.tsx` §5 |

Suite completa: 125 pruebas (antes 102), `npm run build` correcto.

### 8.1 Grises: cuántos usos quedaron en cada grupo

Revisados uno a uno los 327 usos de `faint` y `muted` (clases de Tailwind y colores en
hexadecimal en estilos en línea y SVG):

| Grupo | `faint` (antes #4A4468) | `muted` (antes #8B84A8) | Total | Valor ahora |
|---|---|---|---|---|
| **Texto** (incluye iconos con significado: papelera, mostrar contraseña, chevrons de listas; opciones no elegidas; placeholder) | 156 (152 clases, 1 `placeholder`, 3 SVG/en línea) | 162 (160 clases, 2 en línea) | **318** | `faint` #8780A8, `muted` #A39CC0 |
| **No es texto**: decoración y estados desactivados a propósito → `apagado` (#4A4468, sin cambios) | 7 | — | **7** | igual que antes |
| **No es texto**: bordes de un spinner → `tenue` (#8B84A8, sin cambios) | — | 2 | **2** | igual que antes |

- Los 162 de `muted` incluyen uno que era `faint` y se pasó a `muted`: «esperando conexión»
  en la lista de pendientes va sobre `surface`, donde `faint` se queda en 4,30:1.
- `apagado` (7): botón «Aceptar» desactivado del consentimiento, botón de semana base
  desactivado en Perfil (`/30`), candado de semanas bloqueadas, icono de calendario junto a
  «Inicio:», ilustración de gráfico vacío en Cuerpo, signo «×» entre kg y reps, y el relleno
  de las barras de métodos no elegidos en Cuerpo (en línea).
- `tenue` (2): `border-…/40` y `border-t-…` del spinner de Perfil.
- ~~Texto deliberadamente sutil que se queda en el grupo de texto: «toca el cuerpo para ver
  medidas» (Cuerpo) conserva su `opacity-50`.~~ **Error:** con la opacidad daba 2,16:1. Este
  recuento solo miró los tokens, no la opacidad que se les aplica encima. Corregido en la
  sección 10.2, junto con los demás textos apagados con opacidad.

### 8.2 Cambios respecto a la sección 3

- **Borde de las tarjetas de ejercicio: `purple/90`, no `purple/60`.** Con `/60` las capturas
  midieron 2,10:1 frente a la página (la sección 3.5 suponía ≥ 3:1 y era incorrecto). Con `/90`:
  3,30:1 frente a la página y 3,05:1 frente a la tarjeta. La prueba calcula el contraste de la
  opacidad usada.
- La banda bajo la barra de estado va en `z-[56]` (la barra de avisos en `z-[55]`).
- Fondo del aviso y de la barra de avisos frente a la página: 1,22:1. El límite visible lo da
  el borde (aviso: 14,25:1 en verde, 3,81:1 en morado; barra: borde inferior morado,
  3,81:1), que es lo que pide el criterio 1.4.11.
- `IndicadorPendientes` refresca la cola al montarse, así que `BarraAvisos` monta siempre los
  dos indicadores y solo se oculta (`hidden`).

### 8.3 Capturas y medidas antes/después

Mismo script, pantallas y dispositivos que en la fase 1 (Chromium con zonas seguras
emuladas; barra de estado dibujada encima). «Antes» se volvió a medir sobre `main` con el
script actualizado (`~/DORFIN-capturas/antes/medidas-comparables.json`, las imágenes de la
fase 1 no se tocaron). «Después» en `~/DORFIN-capturas/despues/`. El contraste se calcula
con los colores que mide el navegador, mezclando las transparencias sobre el fondo real.

| Dispositivo | Medida | Antes | Después |
|---|---|---|---|
| 15 Pro | Aviso: borde superior (zona segura 59 px) | 16 px | 67 px |
| 15 Pro | Aviso: texto sobre su fondo | 15.32:1 | 13.84:1 |
| 15 Pro | Aviso: fondo frente a la página | 1.10:1 | 1.22:1 |
| 15 Pro | Aviso: borde frente a la página | 1.63:1 | 14.25:1 |
| 15 Pro | Franja: contenedor (top–bottom) | 0–84.5 px | 59–98 px |
| 15 Pro | Franja: texto (tamaño, contraste) | 11px, 5.02:1 | 12px, 13.84:1 |
| 15 Pro | Franja: fondo frente a la página | 1.09:1 | 1.22:1 |
| 15 Pro | Píldora: posición (top–bottom) | 71–101 px | 65–91 px |
| 15 Pro | ¿Franja y píldora se solapan? | sí | no |
| 15 Pro | Píldora: texto | 13.34:1 | 13.34:1 |
| 15 Pro | Título de la página (top) con la franja | 56 px | 110 px |
| 15 Pro | «‹ Mis rutinas»: top / alto táctil | 56 px / 20 px | 59 px / 44 px |
| 15 Pro | «‹ Mis rutinas»: contraste | 5.49:1 | 7.43:1 |
| 15 Pro | «Pectoral · 4 series» | 1.94:1 | 4.76:1 |
| 15 Pro | Contador «0/6» | 2.13:1 | 5.23:1 |
| 15 Pro | Etiqueta inactiva de la barra inferior | 1.94:1 | 4.76:1 |
| 15 Pro | Borde de tarjeta frente a la página | 1.36:1 | 3.30:1 |
| 15 Pro | Barra inferior: padding-bottom | 0px | 34px |
| 15 Pro | Tarjetas a 150 ms: posiciones x distintas | 6 (7–20 px) | 1 (20–20 px) |
| 15 Pro | Banda opaca bajo la barra de estado | no hay | 0–59 px |
| SE | Aviso: borde superior (zona segura 20 px) | 16 px | 28 px |
| SE | Aviso: texto sobre su fondo | 15.32:1 | 13.84:1 |
| SE | Aviso: fondo frente a la página | 1.10:1 | 1.22:1 |
| SE | Aviso: borde frente a la página | 1.63:1 | 14.25:1 |
| SE | Franja: contenedor (top–bottom) | 0–45.5 px | 20–59 px |
| SE | Franja: texto (tamaño, contraste) | 11px, 5.02:1 | 12px, 13.84:1 |
| SE | Franja: fondo frente a la página | 1.09:1 | 1.22:1 |
| SE | Píldora: posición (top–bottom) | 32–62 px | 26–52 px |
| SE | ¿Franja y píldora se solapan? | sí | no |
| SE | Píldora: texto | 13.34:1 | 13.34:1 |
| SE | Título de la página (top) con la franja | 56 px | 95 px |
| SE | «‹ Mis rutinas»: top / alto táctil | 56 px / 20 px | 44 px / 44 px |
| SE | «‹ Mis rutinas»: contraste | 5.49:1 | 7.43:1 |
| SE | «Pectoral · 4 series» | 1.94:1 | 4.76:1 |
| SE | Contador «0/6» | 2.13:1 | 5.23:1 |
| SE | Etiqueta inactiva de la barra inferior | 1.94:1 | 4.76:1 |
| SE | Borde de tarjeta frente a la página | 1.36:1 | 3.30:1 |
| SE | Barra inferior: padding-bottom | 0px | 0px |
| SE | Tarjetas a 150 ms: posiciones x distintas | 6 (0.2–7.9 px) | 1 (20–20 px) |
| SE | Banda opaca bajo la barra de estado | no hay | 0–20 px |

Lo que no cambia y es correcto: en el SE (sin indicador de inicio) el `padding-bottom` de la
barra inferior sigue en 0 y las cabeceras quedan a 56 px como antes. «Mis rutinas» empieza
a 59 px en el 15 Pro: es la zona táctil de 44 px, que llega justo al borde de la zona segura;
el texto queda en y ≈ 72–90 px.

### 8.4 Visto de paso, fuera de alcance (anotado, sin corregir)

- En Rutinas, el botón «✓ Registrar descanso de hoy» de la tarjeta de descanso usa
  `text-dorfin-bg` sobre la tarjeta oscura: casi invisible (se ve en
  `iphone15pro-2a-sin-conexion-y-pendientes.png`). Pensado para la tarjeta verde «hecha»,
  no para la normal.

## 9. Cómo comprobarlo en el iPhone

Los pasos detallados están en el PR. Dos cosas condicionan la prueba:

- **Hay que probarlo instalado.** En una pestaña de Safari la barra de estado no se superpone
  a la web (`env(safe-area-inset-top)` vale 0): los problemas solo aparecen en modo
  standalone. La vista previa del PR se añade a la pantalla de inicio como una app aparte
  (otro dominio, no toca la instalada) y se borra al terminar.
- **La vista previa necesita la API.** Las vistas previas de Vercel piden iniciar sesión en
  Vercel y su dominio no está en `ALLOWED_ORIGINS` de Render: sin añadirlo (temporalmente)
  solo se ve la pantalla de acceso. Alternativa: revisarlo en producción después de
  fusionar, cerrando la PWA del todo y abriéndola dos veces para que entre la versión nueva.

## 10. Segunda ronda: capturas reales del iPhone (iOS 27.2.1)

Con el PR #8 en producción, en el iPhone (PWA instalada, iOS 27.2.1) quedaban tres
problemas. Las capturas reales están fuera del repositorio (`~/DORFIN-capturas/iphone/`, WebP
de 724×1568; 1 px CSS ≈ 1,84 px de imagen).

### 10.1 Franja borrosa justo debajo de la barra de estado

«Hola,» (Inicio), «CUERPO DE DORFIN» (Cuerpo) y «‹ Volver» (Ejercicio) se veían borrosos,
todos a la misma altura. Lo que estaba más abajo se veía nítido.

**Causa: la dibuja iOS, no la web.** No se puede quitar ni tapar desde HTML o CSS.

Evidencia:

1. **La prueba decisiva, en el iPhone:** con *Ajustes › Accesibilidad › Pantalla y tamaño de
   texto › Reducir transparencia* la franja desaparece. Ese ajuste no cambia nada del CSS
   de la app.
2. **Nitidez medida por filas en las capturas** (gradiente horizontal máximo / rango de
   luminancia, en bandas de 6 px de imagen):

   | Zona (px CSS) | Contenido | Nitidez |
   |---|---|---|
   | ≈ 33 | hora de la barra de estado (iOS) | 0,75 |
   | ≈ 55–80 | «Hola,», «CUERPO DE DORFIN», «‹ Volver» | **0,26–0,45** |
   | ≈ 85 | «Composición corporal estimada» (10 px de letra) | 0,83 |
   | 85–108 | nombre del usuario (título de Inicio) | 0,73–0,80 |

   La franja empieza en la zona segura (59 px) y termina en **≈ 81 px**, unos 22 px por
   debajo. Un texto de 10 px a 85 px sale nítido, así que no depende del tamaño de letra sino
   de la altura.
3. **Código:** no hay nada que difumine esa zona. `backdrop-blur` solo en el velo de
   `ConsentModal` y la etiqueta de zona del cuerpo; `filter` solo en el `drop-shadow` de la
   imagen del cuerpo; ni `mask` ni `text-shadow`; el degradado de la cabecera de Cuerpo es un
   fondo detrás del texto; la transición de página (`App.tsx`) acaba en `opacity: 1` y
   `transform: none` a los 200 ms.
4. **WebKit real** (WebKit 27.2 de la imagen oficial `mcr.microsoft.com/playwright:v1.66.0-noble`
   en Docker): «‹ Volver» y «CUERPO DE DORFIN» salen nítidos. `elementsFromPoint` en esos textos
   y toda su cadena de ancestros: ningún `filter`, `backdrop-filter`, `mask`, `text-shadow` ni
   opacidad < 1.

**Por qué no lo mostraron Chromium ni WebKit:** el desenfoque es una capa del sistema que iOS
pone encima de la vista web en las apps de la pantalla de inicio. No forma parte del motor, así
que ningún navegador de escritorio la tiene. La emulación de la fase 1 solo reproducía el
valor de `env(safe-area-inset-*)`. En WebKit de Linux, además, `env(safe-area-inset-top)` vale 0.

**Fuente externa, con su alcance exacto.** El [bug 301994 de WebKit](https://bugs.webkit.org/show_bug.cgi?id=301994)
(«REGRESSION (iOS 26.1): Status bar remains visible in fullscreen mode in Home Screen Web
apps») trata de **otra cosa**: la barra de estado visible y opaca en pantalla completa desde
iOS 26.1. No es un informe del desenfoque. Lo que sí coincide con lo nuestro son **comentarios
añadidos después**, todos de iOS 27.2 / 27.2.1:

- Comentario 17: una barra «translucent, frosted» sobre la parte superior de una PWA instalada;
  con «Reducir transparencia» desaparece, pero el contenido de arriba queda recortado.
- Comentario 19: «A blurry bar on full screen PWA launched from the Home Screen».
- Comentario 20 (iOS 27.2.1, PWA mínima con `viewport-fit=cover` y `black-translucent`, sin
  filtros ni elementos fijos): «a dark blur extending below the system status bar into the
  page». El propio autor pregunta si debería ir en un bug aparte.
- Comentario 21: lo mismo en otra PWA instalada; en Safari a pantalla completa no pasa.

Son informes de terceros sin respuesta de Apple. La causa de DORFIN la confirman los puntos 1
a 4, no ese bug.

**Corrección (implementada).** Como no se puede quitar, que ningún texto quede debajo y que lo
que iOS difumine sea un color liso:

- `index.css`: `--holgura-barra-estado: min(env(safe-area-inset-top), 1.5rem)` y
  `--alto-zona-superior: calc(env(safe-area-inset-top) + var(--holgura-barra-estado))`. Sin
  zona segura (navegador, Android) la holgura es 0 y nada cambia.
- `FondoBarraEstado` mide `--alto-zona-superior` (antes, solo la zona segura) con el color de
  fondo opaco.
- `.pt-cabecera`, `.pt-cabecera-compacta` y `BarraAvisos` empiezan por debajo de
  `--alto-zona-superior`.

Medido con Chromium y zona segura de 59/34 px (iPhone 15 Pro): banda opaca 0–83 px (la franja
acaba en ≈ 81); «Hola,» y «‹ Volver» empiezan en 96 px (antes 71). En el iPhone SE (zona
segura 20 px) la holgura es 20 px. No hay capturas del SE con iOS 27, así que no sé si allí
también aparece la franja; si no aparece, se pierden 20 px sin necesidad.

**Riesgo:** si una versión futura de iOS agranda la franja más allá de 24 px, volvería a verse
algo. Basta con subir el `1.5rem`; la prueba usa el fin medido (81 px) como límite.

### 10.2 Textos apagados con opacidad

La revisión de grises (8.1) contó tokens, pero no la **opacidad** aplicada encima. Recorridas
todas las `opacity-NN`, los colores con alfa y los grises fuera de los tokens, suspendían AA:

| Texto | Archivo | Antes | Ahora |
|---|---|---|---|
| «toca el cuerpo para ver medidas» (faint al 50 %, 10 px) | `CuerpoDorfinPage.tsx` | 2,16:1 | 5,23:1 (faint, 11 px) |
| Plan de aproximación, series siguientes (al 60 %): etiqueta / % | `EjercicioPage.tsx` | 3,26 / 2,53 | 6,76 / 4,76 |
| Plan de aproximación, series hechas (al 40 %) | `EjercicioPage.tsx` | 2,15 / 1,81 | 4,76 (faint, tachado y con check) |
| Tarjeta de descanso (al 70 %): «Día N» | `RutinasPage.tsx` | 3,91 | 6,76 |
| «✓ Registrar descanso de hoy» (`text-dorfin-bg` sobre tarjeta oscura) | `RutinasPage.tsx` | ≈ 1,05 | 13,84 (text sobre surface, borde morado) |
| Etiqueta de zona del cuerpo (al 70 %): morado / azul / rosa | `CuerpoDorfinPage.tsx` | 3,77 / 3,98 / 3,85 | ≥ 6,31 |

Quedan con opacidad, a propósito: botones desactivados (`disabled:opacity-*`, la semana
bloqueada de Ciclo, la semana base de Perfil), las acciones no disponibles sin conexión
(`sinConexion ? 'opacity-50'`) e imágenes. WCAG 1.4.3 no exige contraste a componentes
inactivos. Pasan sin cambios: `green/70` en Ciclo (6,42), `yellow-300/90`, los textos SVG
`faint` y el nombre de la tarjeta de descanso.

En el plan de aproximación la serie actual va recuadrada en naranja; las hechas, con check,
tachadas y con «Hecha:» para lectores de pantalla; las siguientes, con sus colores normales.

### 10.3 Avisos abajo

Arriba, el aviso tapaba «‹ Volver» y el título mientras estaba visible, y su sombra oscurecía
el título (la mitad inferior de «DOMINADAS» en la captura). Además caía en la franja de 10.1.

**Corrección (implementada).** `Avisos` pasa a `bottom-center`, con el contenedor a
`calc(5rem + env(safe-area-inset-bottom) + var(--alto-temporizador, 0px) + 8px)` del borde
inferior. El temporizador de descanso (extraído a `TemporizadorDescanso.tsx`) publica su alto
en `--alto-temporizador`, como `BarraAvisos` publica el suyo, y lo devuelve a 0 al cerrarse.

Medido (iPhone 15 Pro, Chromium): aviso 602–648 px, temporizador 656–738 px, barra inferior
desde 744 px. Sin temporizador, el aviso queda ≈ 14 px por encima de la barra inferior.

Alternativa descartada: dejarlo arriba, por debajo de la cabecera. Taparía contenido distinto
en cada pantalla y necesitaría una posición por página.

### 10.4 Alternativa evaluada (no implementada): `black` en vez de `black-translucent`

`apple-mobile-web-app-status-bar-style` admite `default`, `black` y `black-translucent`.

- **¿Quitaría el desenfoque?** Probablemente lo reduciría, pero **no está comprobado**. Con
  `black` iOS reserva la barra de estado: la web empieza debajo y `env(safe-area-inset-top)`
  vale 0. Todos los informes de la franja usan `black-translucent` + `viewport-fit=cover`, y
  nadie ha probado `black`. Los comentarios 17 y 21 del bug 301994 indican que la zona del
  sistema es más alta que la zona segura: con «Reducir transparencia» se vuelve opaca y
  **recorta** la parte superior de la app. Si con `black` la franja sigue bajando ~22 px, taparía
  igualmente el principio del contenido.
- **Color de la barra:** negro puro (#000000) con texto blanco, no el morado de la app
  (#0F0B1E): se vería una franja negra distinta del fondo. `default` la pinta clara, peor
  con este tema.
- **App ya instalada:** iOS toma esa meta al añadir la app a la pantalla de inicio. En la
  práctica, para que el cambio se aplique hay que **borrar el icono y volver a añadirla**.
  Apple no lo documenta; se puede comprobar sin riesgo instalando una vista previa de Vercel
  como app aparte (la pantalla de acceso basta, no necesita la API).
- **Datos que se pierden al reinstalar:** el almacenamiento de una app de la pantalla de inicio
  es suyo, separado del de Safari, y se borra con el icono. En el servidor no se pierde nada
  (rutinas, series sincronizadas, mesociclos). En el teléfono:
  - `dorfin-grasa-u{id}-historial` y `dorfin-grasa-u{id}`: **historial de grasa corporal y
    últimas medidas.** Solo viven en el teléfono (ver «Pendientes conocidos» en `CLAUDE.md`):
    se perderían **para siempre**.
  - IndexedDB `series_pendientes`: series aún sin sincronizar. Se perderían si no se
    sincronizan antes.
  - `dorfin-auth` y `dorfin-consent`: habría que iniciar sesión y aceptar los términos otra vez.
  - `dorfin-completados-u…` (ejercicios marcados hoy) y `dorfin-ciclo-completado-u…`.
  - IndexedDB `cache_consultas`: se reconstruye sola al abrir con red.

**Recomendación: mantener `black-translucent` con la holgura de 10.1.** `black` no está
comprobado que resuelva la franja, pinta la barra de un negro distinto del fondo y obliga a
reinstalar, con lo que se perdería el historial de grasa corporal. Solo merecería probarse (en
una vista previa instalada aparte) si una versión futura de iOS hace que la holgura no baste;
y antes de cambiarlo en producción habría que llevar el historial de grasa al backend.

### 10.5 Pruebas

Todas fallan con `main` y pasan con la rama:

| Prueba | Qué comprueba |
|---|---|
| `visibilidad-movil.test.tsx` §6 | Evalúa las expresiones de `index.css` con zona segura 59 px: las cabeceras empiezan en ≥ 85 px (fin medido de la franja + 4) y la banda opaca cubre ≥ 81 px; sin zona segura, todo queda como antes (0, 56 y 48 px). La barra de avisos empieza bajo la banda. |
| `visibilidad-movil.test.tsx` §2 | La banda usa `--alto-zona-superior`. |
| `textos-legibles.test.tsx` | Ninguna `opacity-NN` en páginas y componentes salvo estados desactivados o no disponibles e imágenes; «toca el cuerpo…» en faint a ≥ 11 px; etiquetas de zona ≥ 4,5:1; aproximación con check y tachado; en Rutinas, el botón de descanso con texto claro sobre `surface` y la tarjeta sin opacidad. |
| `visibilidad-movil.test.tsx` §3 | Avisos anclados abajo; con 34 px de zona inferior y un temporizador de 82 px, el aviso queda por encima de los dos; el temporizador publica su alto y lo devuelve a 0. |

### 10.6 Cómo comprobarlo en el iPhone

Tras fusionar y desplegar, cierra DORFIN del todo y ábrela dos veces para que entre la versión
nueva (no hace falta reinstalar: no cambia ninguna meta). Con «Reducir transparencia»
**desactivado**:

1. Inicio, Cuerpo y Ejercicio: «Hola,», «CUERPO DE DORFIN» y «‹ Volver» nítidos. Arriba se
   verá una banda lisa del color del fondo, algo más alta que antes.
2. Cuerpo: «toca el cuerpo para ver medidas» legible.
3. Ejercicio: al registrar una serie, el aviso sale abajo, encima del temporizador, sin tapar
   «‹ Volver» ni el título.
4. Rutinas: «✓ Registrar descanso de hoy» legible en la tarjeta de descanso.
