-- Descansos que pudieron guardarse con la fecha de MAÑANA (docs/arquitectura/zona-horaria.md, 2.4).
--
-- SOLO LECTURA: la transacción es READ ONLY (PostgreSQL rechaza cualquier escritura dentro)
-- y termina en ROLLBACK. No corrige nada.
--
-- Antes del arreglo, el servidor (UTC) guardaba el descanso con su fecha: registrado entre las
-- 19:00 y las 24:00 en Colombia, quedaba con la fecha del día siguiente. Las series no tienen
-- este problema (siempre llevaron la fecha del teléfono).
--
-- No se guarda la hora del registro, así que no hay certeza: la consulta da indicios.
--   series_mismo_dia      series (no descansos) con la misma fecha que el descanso.
--   registros_dia_antes   series o descansos el día anterior.
--   diagnostico:
--     'segura: fecha futura'          la fecha aún no ha llegado en Colombia.
--     'probable'                      ese día también entrenaste y el día anterior está vacío:
--                                     el descanso seguramente era del día anterior.
--     'revisar: entrenó ese día'      entrenaste ese día, pero el anterior tiene registros.
--     'posible: día anterior vacío'   no entrenaste ese día, pero el anterior está vacío.
--     'probablemente correcta'        nada lo indica.
--
-- Uso: en el editor SQL de Neon, pega todo el archivo y ejecútalo. Si hay más de un usuario,
-- filtra con «AND d.usuario_id = <tu id>» en la última consulta.

BEGIN TRANSACTION READ ONLY;

WITH descansos AS (
  SELECT id, usuario_id, fecha
  FROM training_logs
  WHERE ejercicio_id = 0
),
por_dia AS (
  SELECT usuario_id, fecha,
         COUNT(*) FILTER (WHERE ejercicio_id <> 0) AS series,
         COUNT(*)                                  AS registros
  FROM training_logs
  GROUP BY usuario_id, fecha
),
hoy_colombia AS (
  SELECT (now() AT TIME ZONE 'America/Bogota')::date AS hoy
)
SELECT d.id,
       d.usuario_id,
       d.fecha,
       (ARRAY['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'])[EXTRACT(ISODOW FROM d.fecha)::int] AS dia,
       COALESCE(mismo.series, 0)     AS series_mismo_dia,
       COALESCE(antes.registros, 0)  AS registros_dia_antes,
       CASE
         WHEN d.fecha > h.hoy                                                  THEN 'segura: fecha futura'
         WHEN COALESCE(mismo.series, 0) > 0 AND COALESCE(antes.registros, 0) = 0 THEN 'probable'
         WHEN COALESCE(mismo.series, 0) > 0                                    THEN 'revisar: entrenó ese día'
         WHEN COALESCE(antes.registros, 0) = 0                                 THEN 'posible: día anterior vacío'
         ELSE 'probablemente correcta'
       END AS diagnostico
FROM descansos d
CROSS JOIN hoy_colombia h
LEFT JOIN por_dia mismo ON mismo.usuario_id = d.usuario_id AND mismo.fecha = d.fecha
LEFT JOIN por_dia antes ON antes.usuario_id = d.usuario_id AND antes.fecha = d.fecha - 1
ORDER BY d.fecha DESC;

ROLLBACK;
