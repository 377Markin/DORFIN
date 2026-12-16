# Zoom automático de iOS al tocar un campo de texto

**Objetivo único:** que el iPhone no amplíe la página al enfocar un campo (por ejemplo, la
circunferencia del brazo izquierdo en «Registrar medidas»), sin bloquear el zoom con los dedos.

**Estado:** aprobado el 15-12-2026 con las decisiones de la sección 6; se implementa en la rama
`fix/zoom-campos-ios`.

---

## 1. Diagnóstico

### 1.1 La causa

Safari y la PWA instalada (WebKit de iOS) amplían la página al enfocar un `input`, `select` o
`textarea` cuyo tamaño de letra **calculado** es menor de 16 px. Al salir del campo no deshacen el
zoom: hay que pellizcar para volver. Es un comportamiento conocido del sistema y no lo cita
ninguna documentación de Apple que yo haya leído, así que la comprobación final es la del iPhone
(sección 4).

Lo comprobado en el código:

- `dorfin-pwa/index.html:6` tiene `width=device-width, initial-scale=1.0, viewport-fit=cover`, sin
  `maximum-scale` ni `user-scalable`. **Así debe seguir** (decisión D-Z5).
- La raíz no cambia el tamaño de letra: no hay `font-size` en `html` ni en `body`
  (`src/index.css`), así que `1rem` = 16 px.
- `.input-field` (`src/index.css`, `@layer components`) aplica `text-base`. En el CSS compilado
  (`dist/assets/index-*.css`) es `font-size: 1rem`, es decir, **16 px**.
- `text-sm` compilado es `font-size: .875rem`, es decir, **14 px**.

**La hipótesis es correcta, pero se queda corta:** `CampoMedidaUnificado` no es el único campo
afectado. El campo «Peso» de la misma hoja también usa `text-sm`.

### 1.2 Inventario: todos los `input`, `select` y `textarea`

Búsqueda de `<input`, `<select` y `<textarea` en `dorfin-pwa/src`, sin las pruebas. La app no
tiene ningún `textarea` ni campos de contenido editable. Hay 30 `input` y 1 `select`.

| # | Archivo:línea | Campo | Clases de tamaño | Letra real | ¿Zoom? |
|---|---|---|---|---|---|
| 1 | `components/medidas/CampoMedidaUnificado.tsx:93` | Cada medida de «Registrar medidas» (brazo izquierdo, cintura…), usado en `MesocicloPage.tsx:549` y `:577` | `text-sm` | **14 px** | **Sí** |
| 2 | `pages/MesocicloPage.tsx:490` | «Peso» en la hoja «Registrar medidas» (`SheetMedidas`) | `text-sm` | **14 px** | **Sí** |
| 3 | `pages/MesocicloPage.tsx:294` | `CampoMedida` (función en `:254`) | `text-sm` | 14 px | No se ve: **no se renderiza en ninguna parte** (código sin uso) |
| 4 | `pages/MesocicloPage.tsx:1314` | Peso inicial (crear mesociclo) | `input-field` | 16 px | No |
| 5 | `pages/RutinaDetailPage.tsx:471` | Nombre del ejercicio | `input-field` | 16 px | No |
| 6 | `pages/RutinaDetailPage.tsx:499` | Músculo | `input-field` | 16 px | No |
| 7 | `pages/RutinasPage.tsx:427` | Día # | `input-field text-center` | 16 px | No |
| 8 | `pages/RutinasPage.tsx:433` | **select** «Grupo muscular» | `input-field` | 16 px | No |
| 9 | `pages/RutinasPage.tsx:441` | Nombre personalizado | `input-field` | 16 px | No |
| 10 | `pages/EjercicioPage.tsx:126` | Editar peso o repeticiones | `text-5xl` | 48 px | No |
| 11 | `pages/PerfilPage.tsx:441` | Código de 6 dígitos | `input-field text-2xl` | 24 px | No |
| 12–13 | `pages/PerfilPage.tsx:465`, `:472` | Nueva contraseña / confirmar | `input-field` | 16 px | No |
| 14 | `pages/PerfilPage.tsx:581` | Foto de perfil (`type="file"`, `sr-only`) | — | — | No: no es un campo de texto; abre el selector del sistema |
| 15 | `pages/AuthPage.tsx:73` | Código de 6 dígitos | `input-field text-2xl` | 24 px | No |
| 16–17 | `pages/AuthPage.tsx:91`, `:98` | Nueva contraseña / confirmar | `input-field` | 16 px | No |
| 18 | `pages/AuthPage.tsx:182` | Correo | `input-field` | 16 px | No |
| 19 | `pages/AuthPage.tsx:238` | Contraseña (entrar) | `input-field` | 16 px | No |
| 20 | `pages/AuthPage.tsx:290` | Nombre | `input-field` | 16 px | No |
| 21–23 | `pages/AuthPage.tsx:295`, `:297`, `:299` | Fecha de nacimiento (`date`), altura, peso | `input-field text-center` | 16 px | No |
| 24–25 | `pages/AuthPage.tsx:303`, `:310` | Contraseña / confirmar (registro) | `input-field` | 16 px | No |
| 26–27 | `pages/AuthPage.tsx:236`, `:274` | Correo (`type="hidden"`) | — | — | No: no se enfoca |
| 28–29 | `pages/AuthPage.tsx:280`, `:320` | Sexo / meta (`type="radio"`, `sr-only`) | — | — | No: no es de texto |
| 30 | `components/ConsentModal.tsx:126` | Casilla (`type="checkbox"`, `sr-only`) | — | — | No: no es de texto |

**Resultado:** el zoom lo producen **2 campos vivos**, ambos en la hoja «Registrar medidas»:
`CampoMedidaUnificado` (todas las medidas) y «Peso». El n.º 3 tiene el mismo defecto, pero no se
usa (decisión D-Z3).

## 2. La forma correcta de arreglarlo

Requisitos: letra de 16 px en los campos y **ni `maximum-scale=1` ni `user-scalable=no`**, porque
bloquean el zoom de accesibilidad (en Android lo bloquean del todo).

### 2.1 ¿Una regla global gana a las clases de Tailwind?

El CSS se genera en este orden: `@tailwind base`, `components` y `utilities` (Tailwind 3.4, sin
`important` en `tailwind.config.js`). En CSS **la especificidad manda sobre el orden**:

| Regla global | Especificidad | Frente a `.text-sm` (0,1,0) | Efecto secundario |
|---|---|---|---|
| `@layer base { input, select, textarea { font-size: 16px } }` | (0,0,1) | **Pierde** | Ninguno, pero no arregla nada |
| La misma regla sin capa, después de `@tailwind utilities` | (0,0,1) | **Pierde** (el orden no compensa la especificidad) | — |
| `input, select, textarea { font-size: 16px !important }` | `!important` | Gana | **Rompe** los campos grandes: el código de 6 dígitos (24 px, n.º 11 y 15) y el peso de `EjercicioPage` (48 px, n.º 10) pasarían a 16 px |
| `important: true` en `tailwind.config.js` | todo `!important` | — | Cambia la cascada de toda la app. Descartada |
| `:is(input, select, textarea):is(.text-xs, .text-sm)` | (0,1,1) | Gana | Solo cubre las clases de la lista: `text-[14px]` o un `style={{ fontSize }}` se escapan. Además, el JSX dice `text-sm` y se pinta a 16 px, una regla oculta que engaña al que lee el código |

CSS no tiene un «tamaño mínimo» que respete un valor mayor puesto por otra regla: `max(16px, …)`
no puede leer el valor que daría `.text-2xl`. **Ninguna regla global da a la vez «mínimo 16 px» y
«los campos grandes siguen grandes»**, salvo la de clases concretas, que es frágil.

### 2.2 Propuesta (D-Z1, recomendada: A)

**A. Clases explícitas + prueba que lo vigila.**
1. En los campos n.º 1 y 2, `text-sm` → `text-base`. El n.º 3 se borra (D-Z3).
2. Una prueba estática (sección 5) falla si algún `input`, `select` o `textarea` de texto lleva
   `text-xs`, `text-sm` o `text-[Npx]` con N < 16. Es lo que impide que vuelva a pasar, y no una
   regla CSS escondida.
3. Opcional (D-Z4): `input, select, textarea { font-size: 1rem }` en `@layer base`, como valor por
   defecto para un campo futuro sin clase de tamaño. Pierde frente a cualquier clase, que es lo que
   queremos: la clase explícita manda y la prueba vigila que no baje de 16 px.

**B. Regla global con `:is(...)`** (tabla anterior). Descartada por frágil y engañosa.

**C. `!important` global.** Descartada: rompe los campos de 24 y 48 px.

## 3. Cómo se verán los campos pequeños

Medido con la fuente real (DM Sans 400 de `@fontsource/dm-sans`, Chromium y Playwright):

| Texto a 16 px | Ancho |
|---|---|
| `120.5` (peso) | 37 px |
| `100.5` | 39 px |
| `100.25` | 48 px |
| `1000.5` | 50 px |
| `—` (placeholder) | 14 px |

Espacio para el texto hoy:

- **Medidas** (`CampoMedidaUnificado`): `style={{ width: 64 }}`, `px-2` y borde de 1 px, así que
  quedan **46 px**.
- **Peso** (`SheetMedidas`): `w-16`, pero el `style={{ width: 60 }}` lo pisa: quedan **42 px**.

Consecuencias de pasar a 16 px:

- **Ancho:** los valores reales (circunferencias de 2–3 cifras con un decimal, peso de 2–3 cifras
  con un decimal) caben: ≤ 39 px. Con dos decimales (`100.25`, 48 px) no caben y se desplazan
  dentro del campo, como ya pasa hoy con valores largos a 14 px.
- **Alto:** el interlineado pasa de 20 a 24 px, así que el campo pasa de 34 a **38 px** (`py-1.5` +
  borde). La fila mide lo que mida lo más alto: la etiqueta con su ayuda ronda los 32 px, de modo
  que cada fila crece unos **4 px** y la hoja, unos 60 px con ~15 campos. Se sigue leyendo
  compacta.
- **Unidad** («cm», «kg»): no es un campo; sigue a 11–12 px.

**D-Z2 (aprobado):** mantener `py-1.5` y unificar los dos campos en **64 px** (el de peso pasa
de 60 a 64, así quedan 46 px para el texto). Si quieres que quepan dos decimales, que sean 72 px
(54 px útiles); recorta la etiqueta, que ya tiene `truncate`, 8 px.

## 4. Cómo probarlo en el iPhone (PWA instalada)

**Antes del cambio (producción actual), para ver el fallo:**
1. Abre DORFIN desde la pantalla de inicio → Mesociclo → «Registrar medidas».
2. Toca el campo del brazo izquierdo: la página se amplía y la hoja se sale de los bordes.
3. Toca «Peso»: lo mismo.

**Después** (solo cuando tú fusiones; las vistas previas de Vercel están detrás del SSO y su
dominio no está en `ALLOWED_ORIGINS` de Render, así que en una vista previa no podrías entrar
con la cuenta sin añadirlo temporalmente, cosa que decides tú):
1. Cierra la PWA del todo (deslizar hacia arriba en el selector de apps) y ábrela dos veces, para
   que el service worker nuevo tome el control.
2. «Registrar medidas»: toca cada medida y «Peso». **No debe haber zoom**, y el teclado decimal
   debe salir igual que antes.
3. Comprueba que los campos siguen alineados y que un valor como `102.5` se ve entero.
4. Pellizca para ampliar en cualquier pantalla: **tiene que seguir funcionando** (no hemos
   bloqueado el zoom).
5. Repaso rápido de los demás campos (ya tenían 16 px y no deberían cambiar): crear rutina
   (select «Grupo muscular»), añadir ejercicio, editar el peso en el ejercicio y el código de 6
   dígitos de «Cambiar contraseña».

## 5. Pruebas automáticas

**Se pueden escribir (Vitest, `src/tests/campos-sin-zoom.test.ts`):**

1. **Letra de los campos (la que falla hoy).** Se leen todos los `.tsx` de `src/` (menos
   `tests/`) y se localiza cada etiqueta `<input`, `<select` y `<textarea` hasta su cierre (puede
   ocupar varias líneas y llevar `className` con plantilla). Se excluyen `type="hidden" | "radio" |
   "checkbox" | "file"`. Cuenta como tamaño declarado `input-field` (16 px), `text-xs` … `text-9xl`,
   `text-[N px | rem | em]` y `fontSize` en `style`. **Falla si el campo no declara tamaño o si
   alguno de los declarados baja de 16 px.** Unos casos sintéticos comprueban el detector
   (`text-[14px]`, `style={{ fontSize: 14 }}`, sin tamaño, plantilla con `text-sm` condicional,
   etiqueta de varias líneas con `=>`). Con el código anterior al cambio fallaba exactamente en
   `CampoMedidaUnificado.tsx:93`, `MesocicloPage.tsx:294` y `:490`; pasa con el cambio.
2. **Viewport.** `index.html` no contiene `maximum-scale` ni `user-scalable`, para que nadie
   «arregle» esto bloqueando el zoom.
3. **`.input-field` mantiene `text-base`** (se lee `src/index.css`).

**No se pueden automatizar aquí:**

- **El zoom en sí.** Lo decide WebKit de iOS al enfocar. Ni jsdom (no aplica el CSS de Tailwind:
  `getComputedStyle` no da los 14 o 16 px reales) ni Chromium lo reproducen, y WebKit de
  Playwright en Linux (solo funciona con Docker) no es el de iOS. Se comprueba a mano (sección 4).
- **El tamaño calculado real** necesitaría un navegador con el CSS compilado (Playwright no es
  dependencia del repo). La prueba estática 1 cubre la causa sin ese coste.

**Las pruebas automáticas no sustituyen la comprobación en el iPhone (sección 4).** Vigilan la
causa conocida (letra menor de 16 px en el código), no el comportamiento de iOS: si iOS cambiara
su regla, o un campo recibiera el tamaño por un camino que la prueba no lee (una clase en una
variable, CSS de un componente externo), solo el iPhone lo diría.

## 6. Decisiones (aprobadas el 15-12-2026)

| # | Decisión | Recomendación |
|---|---|---|
| D-Z1 | Cómo forzar 16 px | **A**: `text-base` en los campos + prueba estática, que también falla con campos sin tamaño declarado y con `style` en línea. Sin `!important` ni reglas globales que ganen a las clases |
| D-Z2 | Ancho de los campos de medidas y peso | **64 px los dos** (el de peso pasa de 60 a 64) |
| D-Z3 | `CampoMedida` sin uso (`MesocicloPage.tsx:254`) | **Se borra** en este PR (autorizado), con los iconos que solo usaba él |
| D-Z4 | Regla por defecto `input, select, textarea { font-size: 1rem }` en `@layer base` | **No se añade**: la prueba ya obliga a declarar el tamaño |
| D-Z5 | Viewport | **Sin cambios**: nada de `maximum-scale` ni `user-scalable=no` |
