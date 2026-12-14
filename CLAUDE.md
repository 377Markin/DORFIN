# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

DORFIN es un registro de entrenamiento de fuerza (series, repeticiones, RIR). El código, los comentarios, los mensajes de commit, las rutas de la API y los nombres de campos están en **español**: mantén esa convención.

## Comandos

Backend (raíz del repo, Python 3.11 — ver `.python-version`):

```bash
pip install -r requirements-dev.txt          # dependencias de ejecución + pytest/httpx
uvicorn main:app --reload --port 8000        # necesita .env (copia .env.example); Swagger en /docs salvo con ENV=production
python -m pytest tests -v                    # todas las pruebas del backend
python -m pytest tests/test_auth.py::nombre_de_la_prueba -v   # una sola prueba
python -m compileall -q main.py app config   # CI también lo ejecuta
```

Frontend PWA (`dorfin-pwa/`, Node 22 en CI):

```bash
npm ci
npm run dev                  # Vite en :5173; define VITE_API_URL (por defecto http://localhost:8000)
npx vitest run               # todas las pruebas (npm test = modo watch)
npx vitest run src/tests/session.test.tsx   # un archivo; añade -t "nombre" para una sola prueba
npm run build                # tsc + vite build; CI comprueba que existan dist/sw.js y dist/manifest.webmanifest
npm run lint                 # ESLint 9 (eslint.config.js): solo rules-of-hooks (error) y exhaustive-deps (aviso); en CI
```

CI (`.github/workflows/ci.yml`) también falla si hay en seguimiento algún archivo `.env*` distinto de `.env.example` (o `*.bak`/`*.backup`), o si aparece en el árbol algo parecido a una URL de BD de Neon, una clave de Resend o un `SECRET_KEY` hexadecimal.

## Arquitectura

**Backend** — FastAPI + SQLAlchemy, un solo proceso, sin migraciones:
- `main.py` crea las tablas con `Base.metadata.create_all(engine)` al importarse; los cambios de esquema en tablas existentes no se aplican solos (no hay Alembic). Un modelo debe importarse (directamente o vía un router) antes de esa llamada para que se cree su tabla; por eso `main.py` importa `rutina_ejercicio`.
- `config/__init__.py` crea el engine a partir de `DATABASE_URL` al importarse (PostgreSQL en producción, SQLite en pruebas).
- `app/controllers/` son los routers (`/auth`, `/rutinas`, `/rutinas/{rutina_id}/ejercicios`, `/training-logs`, `/mesociclos`, `/ejercicios`, `/mediciones-grasa`). La mayoría consulta la BD directamente con `Depends(get_db)` / `Depends(get_current_user)` de `app/utils/deps.py`; `app/services/` es delgado (CRUD heredado de usuarios y la consulta del catálogo de ejercicios de Wger).
- Los modelos heredan a la vez de una clase Python simple `BaseModel` (`app/models/base_model.py`, fija `fecha_creacion` como cadena `YYYY-MM-DD`) y de `Base` de SQLAlchemy, y definen `__init__` explícitos. Algunos guardan JSON en columnas de texto (p. ej. `RutinaEjercicio.rir_objetivo`) y exponen `to_dict()`.
- Autenticación: tokens JWT de acceso y de renovación (`app/utils/jwt.py`, se comprueba el claim `type`), además de inicio de sesión con Google y restablecimiento de contraseña por email (Resend/Gmail). Límite de peticiones con slowapi: 200/min global y límites más estrictos por endpoint en `controllers/auth.py`.
- `ENV=production` desactiva `/docs`, `/redoc` y `/openapi.json`. Los orígenes CORS salen de `ALLOWED_ORIGINS`.
- Grasa corporal (`docs/arquitectura/perfil.md`, 9.3): `localStorage` (`dorfin-grasa-u{id}-historial`) es la copia sin conexión y nunca se borra; `useGrasaSincronizada` (`src/lib/grasaServidor.ts`) sube lo que falta a `/mediciones-grasa`, idempotente por `id_cliente`, y muestra la unión. `creada_en` (momento de la medición en el teléfono) no es `fecha_creacion` (día en que el servidor guardó la fila).
- Los registros de entrenamiento guardan `nombre_ejercicio` para que el historial sobreviva al borrado del ejercicio de la rutina.
- «Hoy» nunca es `date.today()` (el servidor está en UTC; desde las 19:00 en Colombia ya es mañana): usa la dependencia `hoy_usuario` de `app/utils/zona_horaria.py`, que lee la zona IANA de la cabecera `X-Zona-Horaria` (America/Bogota si falta o no es válida, con registro en el log). El cliente la añade a cada petición en `src/lib/api/client.ts`; en el frontend, las fechas del usuario con `fechaLocal()`, nunca `toISOString()`. CORS permite solo `Authorization`, `Content-Type` y `X-Zona-Horaria`: una cabecera propia nueva hay que añadirla en `main.py` (`docs/arquitectura/zona-horaria.md`).

**Pruebas** — `tests/conftest.py` fija las variables de entorno (BD SQLite temporal, `SECRET_KEY` ficticio, `ENV=test`) *antes* de importar la app, porque la configuración y el JWT leen el entorno al importarse. El fixture `client` tiene alcance de sesión; el fixture `usuario` registra un usuario ficticio nuevo y devuelve sus tokens. Nunca apuntes las pruebas a una BD real.

**Frontend** (`dorfin-pwa/`) — React 18 + TypeScript + Vite + Tailwind + vite-plugin-pwa, publicado en Vercel (`vercel.json` reescribe todas las rutas a `index.html` y sirve `sw.js` sin caché). `@/` es un alias de `src/`.
- Estado del servidor: hooks de TanStack Query en `src/lib/hooks/index.ts`, que llaman al cliente axios de `src/lib/api/`.
- Estado del cliente: stores de zustand en `src/lib/stores/` — `authStore` (persistido; copia los tokens a las claves `access_token`/`refresh_token` de `localStorage`, que lee el interceptor de axios), `workoutStore` (ejercicio activo, series, temporizador de descanso), `consentStore`.
- `src/lib/api/client.ts`: ante un 401 hace una única renovación compartida (`refreshSession`) y reintenta; solo cierra la sesión si el propio endpoint de renovación responde 401/403 — errores de red, timeouts y 5xx conservan la sesión. Una renovación que llega después de cerrar sesión se descarta. Cerrar sesión borra solo las credenciales, no el resto de datos locales.
- `src/lib/queryClient.ts`: el backend corre en el plan gratuito de Render y tarda ~40–60 s en arrancar en frío. Las consultas reintentan solo errores transitorios (sin respuesta, 5xx, 408, 429) hasta 7 veces con espera creciente limitada (~2 min en total) y se vuelven a pedir al recuperar el foco tras un error; `warmUpApi()` llama a `GET /` al abrir la app. No acortes estos valores sin leer `docs/rendimiento-2026-12-12.md`.
- Lectura sin conexión (`docs/arquitectura/lectura-offline.md`): `ProveedorConsultas` guarda en IndexedDB (Dexie, `src/lib/db.ts`, tabla `cache_consultas`, una fila por usuario) las consultas de la lista `CLAVES_PERSISTIDAS` de `src/lib/cacheConsultas.ts` que tengan datos (aunque su última actualización fallara), 30 días; cada escritura se combina con la copia guardada en una transacción (gana el `dataUpdatedAt` más reciente: una sesión sin red nunca borra ni empeora la copia) y un fallo al leer IndexedDB no la borra; se borra al cerrar sesión (`cerrarSesionLocal`), la cola de series no. Si cambias la forma de una respuesta guardada, sube `VERSION_CACHE` (la prueba de `HUELLA_API` lo recuerda). `gcTime` es `Infinity` a propósito: 30 días en ms desbordan `setTimeout`. Con `navigator.onLine === false` no sale ninguna petición (interceptor de axios en `src/lib/api/client.ts`, `src/lib/red.ts`); `getUltimo`/`getActivo` solo dan `null` ante 404. `PrecargaSinConexion` pide `GET /rutinas/precarga` (rutinas, sus ejercicios y «la última vez» de cada ejercicio en una petición) y coloca cada pieza en las claves de las pantallas sin pisar datos más recientes; con el 422/404 de un backend sin ese endpoint no hace nada.
- Zonas seguras del iPhone (`docs/arquitectura/visibilidad-movil.md`): con `black-translucent` la web se pinta bajo la hora, y iOS 27 difumina además ~22 px por debajo de la zona segura (lo dibuja el sistema; no se puede quitar desde la web). Por eso `--alto-zona-superior` = zona segura + holgura (`index.css`): `FondoBarraEstado` la cubre con el fondo opaco y cabeceras (`pt-cabecera`/`pt-cabecera-compacta`) y `BarraAvisos` («Sin conexión» + series pendientes, publica `--alto-barra-avisos`) empiezan debajo. Pie con `pb-nav`; nunca `pt-14`/`pb-24` fijos. `Avisos` (react-hot-toast) salen abajo, encima de la barra inferior y de `TemporizadorDescanso` (publica `--alto-temporizador`). Grises: `muted`/`faint` son para texto (AA); `apagado`/`tenue` para decoración y estados desactivados; ningún texto se apaga con `opacity-NN` (lo comprueba `textos-legibles.test.tsx`). Colores en estilos en línea o SVG desde `src/lib/colores.ts`.
- Las rutas están en `src/App.tsx`; las protegidas pasan por `ProtectedRoute`. `src/tests/spa-routes.test.ts` comprueba que las rutas de la SPA como `/auth` y `/rutinas` no den 404 en Vercel.

## Reglas de trabajo
- Responde siempre en español.
- DORFIN es una PWA personal (un solo usuario). Frontend en dorfin-pwa/ → Vercel publica desde main. Backend FastAPI → Render plan gratuito (se duerme a los 15 min). BD: PostgreSQL en Neon.
- Nunca muestres, copies ni subas valores de .env o credenciales. En pruebas usa solo datos ficticios.
- main = producción: nunca fusiones ni publiques sin preguntarme.
- No borres ramas, carpetas, archivos ni datos sin que te lo pida explícitamente.
- Cada corrección lleva una prueba que falla con el código anterior y pasa con el nuevo.
- Cambios grandes: primero un documento en docs/arquitectura/ que yo apruebe; después el código.
- Una rama por entrega, commits pequeños de un solo tema, PR con CI en verde.
- Nunca subas documentos académicos ni archivos con mis datos personales al repositorio (es público).
- No hay migraciones: cualquier cambio en el esquema de la BD debe incluir cómo se aplica en Neon sin perder datos, y esperar mi aprobación.

## Pendientes conocidos
Solo anotados; no corregirlos sin que se pida.
- `npm run lint` da avisos de `react-hooks/exhaustive-deps` (no rompen el CI); se revisan aparte.
- `frontback/` (prototipo HTML estático antiguo) y `test_db.py` (script manual en la raíz, fuera de la suite de pruebas) son restos sin uso.
- No hay migraciones de BD (sin Alembic): `create_all` solo crea tablas nuevas.
- `TrainingLog` (y otros modelos vía `BaseModel`) guarda fechas como texto `YYYY-MM-DD` en columnas `Date`: PostgreSQL las convierte, SQLite no (las pruebas de `/training-logs` usan un adaptador, ver `tests/test_registro_offline.py`).
- El `venv/` local es Python 3.14 sin dependencias instaladas; para las pruebas hace falta un entorno 3.11 con `requirements-dev.txt`.
