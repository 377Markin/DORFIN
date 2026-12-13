# «Hoy» y «esta semana» en la zona horaria del usuario

**Objetivo:** que la racha, «Esta semana», «completado hoy», el descanso registrado y la fecha
de la grasa corporal usen el día del usuario (Colombia), no el del servidor (UTC).

**Estado:** propuesta, pendiente de aprobación. Las pruebas ya están escritas y fallan con el
código actual (sección 6); no hay nada implementado.

---

## 1. El problema

Captura del 12-12-2026 (sábado) a las 20:26 en Colombia, con series del sábado ya
sincronizadas: la racha muestra **0 días**.

### 1.1 Dos causas que se suman

1. **El servidor calcula «hoy» en UTC.** `date.today()` se ejecuta en Render, que corre en UTC,
   y el repositorio no fija ninguna zona horaria. Colombia es UTC − 5 sin horario de verano:
   **de 19:00 a 24:00, «hoy» en el servidor ya es mañana.** Las series, en cambio, llevan la
   fecha del teléfono (`fechaLocal()` en `src/lib/sync/cola.ts`): sábado 12.
2. **La racha solo cuenta si hoy ya hay series.** En `app/controllers/training_logs.py`
   (`get_streak`), si el día de hoy no tiene series el bucle termina en la primera vuelta y la
   racha vale 0, aunque se haya entrenado todos los días hasta ayer.

A las 20:26 del sábado el servidor está en el domingo 13 (causa 1), no ve series «de hoy» y la
racha vale 0 (causa 2). Cada causa por separado ya basta para que salga 0.

Comprobado con el bucle copiado tal cual: series jueves, viernes y sábado → consultado el
sábado da 3; consultado el domingo da 0.

### 1.2 Dónde se usa la fecha del servidor

| Sitio | Qué hace | Efecto de 19:00 a 24:00 en Colombia |
|---|---|---|
| `training_logs.py` `get_streak`: `today` | Racha | 0 (causas 1 y 2) |
| `training_logs.py` `get_streak`: semana | «Esta semana» (L–D) | El domingo por la noche la semana salta al lunes: lo de esa semana desaparece de las barras |
| `models/routine.py` `to_dict()`: `completado_hoy` | Rutina hecha hoy | Una rutina completada a las 18:00 deja de verse completada a las 19:00 |
| `routines.py` `completar_rutina` | Guarda `completado_fecha` | Se guarda la fecha de mañana: al día siguiente sigue «completada hoy» |
| `routines.py` `registrar_descanso` | Guarda el registro de descanso (cuenta para la racha) y `completado_fecha` | Descanso registrado con la fecha de mañana |
| Frontend `src/lib/hooks/index.ts` `saveHistorial` | Fecha de la medición de grasa corporal (`toISOString()`) | Medición fechada mañana. No pasa por el servidor: el historial vive en `localStorage` |

Usos que también dependen de la fecha del servidor, **fuera de lo pedido** (sección 7):
`get_stats` (inicio del mes), `mesociclos.py` `agregar_medidas` (fecha de las medidas
semanales), `TrainingLog.__init__` (fecha por defecto si no llega ninguna: la PWA siempre la
envía) y `BaseModel` (`fecha_creacion`).

### 1.3 Hallazgo al escribir las pruebas: SQLite y `func.distinct`

`get_streak` lee las fechas con `db.query(func.distinct(TrainingLog.fecha))`. PostgreSQL las
devuelve como fechas; SQLite, como **cadenas**. Por eso con SQLite la racha da siempre 0 y
ninguna prueba podía cubrirla. La implementación usará `db.query(TrainingLog.fecha).distinct()`,
que devuelve fechas en los dos. Para separar esto del problema de la zona horaria, ejecuté las
pruebas nuevas con **solo** ese cambio en la consulta: las 14 siguen fallando, ahora por la fecha.

## 2. Propuesta

### 2.1 El cliente envía su zona IANA

- `src/lib/api/client.ts`: un interceptor de peticiones añade
  `X-Zona-Horaria: <Intl.DateTimeFormat().resolvedOptions().timeZone>` (p. ej.
  `America/Bogota`) a **todas** las peticiones. Si el navegador no da ninguna zona, no se envía
  la cabecera.
- CORS: `allow_headers=["*"]` ya la admite. No añade peticiones previas (preflight): las
  peticiones con `Authorization` ya las hacen, y el navegador las guarda en caché.

### 2.2 El servidor calcula «hoy» con ella

Nuevo `app/utils/zona_horaria.py`:

```python
ZONA_POR_DEFECTO = "America/Bogota"
CABECERA = "X-Zona-Horaria"

def zona_de(valor: str | None) -> ZoneInfo:
    """Zona IANA validada; America/Bogota si falta o no es válida (nunca un error)."""
    # Solo [A-Za-z0-9_+-] separados por «/» (máx. 3 partes), ≤ 64 caracteres, y que
    # ZoneInfo la conozca. Descarta rutas («../»), desplazamientos («UTC+5»), vacías,
    # con espacios o en minúsculas que no existen.

def hoy_usuario(request: Request) -> date:   # dependencia de FastAPI
    return datetime.now(zona_de(request.headers.get(CABECERA))).date()
```

- Una cabecera inválida **no** da 400: se usa America/Bogota. Una app de un solo usuario no
  debe romperse por una cabecera rara.
- `datetime.now(zona)` usa el reloj del servidor con la zona del usuario: no depende de la hora
  del teléfono, solo de su zona.
- **Dependencia nueva:** `tzdata` en `requirements.txt` (paquete oficial de Python con la base
  de datos de zonas horarias, sin código nativo). Render probablemente ya la trae en el
  sistema, pero así no dependemos de eso y funciona igual en Windows o en contenedores
  mínimos. Para las pruebas, `freezegun` en `requirements-dev.txt` (ya añadido).

### 2.3 Dónde se aplica

| Sitio | Cambio |
|---|---|
| `get_streak` | `hoy = Depends(hoy_usuario)`. La racha empieza en hoy si hoy hay series, si no en **ayer**; cuenta hacia atrás mientras haya días seguidos. Semana: del lunes al domingo de `hoy`. Consulta con `.distinct()` tipado (1.3). |
| `Routine.to_dict(hoy=None)` | `completado_hoy = completado_fecha == hoy`. Todos los endpoints de `routines.py` que devuelven rutinas reciben `hoy` (listar, ver, crear, actualizar, completar, descanso, reiniciar ciclo y precarga). Con `hoy=None` usa America/Bogota, por si algún sitio no lo pasa. |
| `completar_rutina` | `completado_fecha = hoy`. |
| `registrar_descanso` | Registro de descanso con `fecha = hoy`; `completado_fecha = hoy`. |
| Grasa corporal (frontend) | `fecha: fechaLocal()` (la misma función que ya usan las series). No hace falta el servidor: el teléfono sabe su fecha. |

Sin cambios de esquema ni de datos.

### 2.4 Datos ya guardados

No se tocan. Los descansos y rutinas completadas registrados entre las 19:00 y las 24:00
tienen la fecha del día siguiente. Las series no (siempre llevaron la fecha del teléfono).
Si quieres revisarlos, puedo preparar una consulta de solo lectura para Neon que liste los
registros de descanso (`ejercicio_id = 0`) por fecha. No corregiría nada sin tu aprobación.

## 3. Riesgos

- **Zona del teléfono cambiada** (viaje): «hoy» pasa a ser el del lugar donde estás. Es lo
  esperado. Una serie registrada justo al cambiar de zona puede caer en el día de antes o el
  de después.
- **Versiones de la PWA en caché sin la cabecera:** el servidor usa America/Bogota, que es
  justo tu zona. No hace falta coordinar el despliegue de Vercel y el de Render.
- **Render dormido:** sin impacto; la cabecera no añade peticiones.

## 4. Lo que no cambia

La fecha de cada serie sigue siendo la del teléfono (`fechaLocal()`), como hasta ahora. La caché
sin conexión no cambia de forma (no hace falta subir `VERSION_CACHE`).

## 5. Rama y entrega

Rama `fix/zona-horaria` desde `main`, aparte del PR #9. Con la aprobación: un commit por tema
(utilidad de zona + racha, rutinas, cliente, grasa), PR con CI en verde, sin fusionar.

## 6. Pruebas (escritas; fallan con el código actual)

`tests/test_zona_horaria.py` (backend, reloj congelado con `freezegun`; token emitido en el
instante congelado):

| Prueba | Antes | Después |
|---|---|---|
| Racha el sábado a las 20:26 en Colombia con series jue–sáb | 0 | 3 |
| Racha el domingo por la mañana sin series aún | 0 | 3 (desde ayer) |
| Racha con solo el jueves, consultada el domingo | 0 | 0 (control: se corta) |
| Sin cabecera → America/Bogota | 0 | 3 |
| Cabeceras inválidas (`Marte/Olimpo`, `../../etc/passwd`, `UTC+5`, vacía, 300 caracteres, `america/bogota `) → America/Bogota, sin error | 0 | 3 |
| Misma hora UTC: Madrid ya es domingo, Bogotá aún sábado (serie solo el domingo) | Madrid 1, Bogotá 1 | Madrid 1, Bogotá 0 |
| «Esta semana» el domingo a las 21:00 en Colombia | semana siguiente, vacía | S y D marcados |
| Rutina completada a las 18:00 y consultada a las 20:26 | no completada | completada hoy |
| Rutina completada a las 20:26 y consultada al día siguiente | completada hoy | no completada |
| Descanso a las 20:26: fecha del registro y racha | 2026-12-13, racha 0 | 2026-12-12, racha 1 |

`dorfin-pwa/src/tests/zona-horaria.test.tsx` (frontend; el entorno de la prueba se pone en
America/Bogota y lo comprueba antes, para que también falle en el CI, que está en UTC):

| Prueba | Antes | Después |
|---|---|---|
| Cada petición lleva `X-Zona-Horaria: America/Bogota` | sin cabecera | con cabecera |
| Sin zona en el navegador, no se envía la cabecera | pasa (control) | pasa |
| Grasa corporal guardada el sábado a las 20:26 | fecha 2026-12-13 | 2026-12-12 |

## 7. Para aprobar

1. ¿Cabecera `X-Zona-Horaria`, con America/Bogota por defecto y sin error ante valores
   inválidos (2.1–2.2)?
2. ¿Añadir `tzdata` a `requirements.txt` (y `freezegun` a `requirements-dev.txt`, ya hecho)?
3. ¿Incluyo también los usos de la sección 1.2 que quedaban fuera: `get_stats` (inicio del
   mes) y la fecha de las medidas semanales de `mesociclos.py`? Son el mismo error y el mismo
   arreglo (`Depends(hoy_usuario)`); sin pruebas que lo pidan, los dejaría fuera.
4. ¿Preparo la consulta de solo lectura de la sección 2.4?
