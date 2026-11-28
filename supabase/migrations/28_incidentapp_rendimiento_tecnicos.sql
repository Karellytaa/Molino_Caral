-- Ranking de rendimiento de técnicos de IncidentApp.
-- Aplicar después de las migraciones 13 a 27.

BEGIN;

CREATE OR REPLACE FUNCTION public.inc_rendimiento_tecnicos(
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_sucursal_id UUID DEFAULT NULL,
  p_limite INTEGER DEFAULT 10
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_rol TEXT := public.inc_rol_actual();
  v_empresa_id UUID := public.inc_empresa_actual();
  v_sucursal_id UUID := p_sucursal_id;
  v_limite INTEGER := LEAST(GREATEST(COALESCE(p_limite, 10), 1), 10);
  v_resultado JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT public.inc_usuario_activo()
     OR COALESCE(v_rol, '') NOT IN ('ADMIN_GLOBAL', 'ADMIN_EMPRESA') THEN
    RAISE EXCEPTION 'Solo un administrador activo puede consultar estas estadísticas.';
  END IF;

  IF p_fecha_inicio IS NULL OR p_fecha_fin IS NULL OR p_fecha_fin < p_fecha_inicio THEN
    RAISE EXCEPTION 'El rango de fechas no es válido.';
  END IF;

  IF v_rol = 'ADMIN_EMPRESA' THEN
    IF v_empresa_id IS NULL THEN
      RAISE EXCEPTION 'La cuenta administradora no tiene una empresa asignada.';
    END IF;
    IF v_sucursal_id IS NULL THEN
      v_sucursal_id := public.inc_sucursal_actual();
    END IF;
    IF v_sucursal_id IS NULL
       OR NOT public.inc_es_admin_empresa(v_empresa_id, v_sucursal_id) THEN
      RAISE EXCEPTION 'No tiene permiso para consultar esta sucursal.';
    END IF;
  ELSIF v_sucursal_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.inc_sucursales s
    WHERE s.id = v_sucursal_id
      AND s.activa
  ) THEN
    RAISE EXCEPTION 'La sucursal indicada no existe o está inactiva.';
  END IF;

  WITH tecnicos AS (
    SELECT
      u.id AS tecnico_id,
      u.nombre,
      u.empresa_id,
      u.sucursal_id,
      s.nombre AS sucursal_nombre
    FROM public.inc_usuarios u
    JOIN public.inc_sucursales s
      ON s.empresa_id = u.empresa_id
     AND s.id = u.sucursal_id
    WHERE u.rol = 'TECNICO'
      AND u.activo
      AND (v_rol = 'ADMIN_GLOBAL' OR u.empresa_id = v_empresa_id)
      AND (v_sucursal_id IS NULL OR u.sucursal_id = v_sucursal_id)
      AND (v_rol = 'ADMIN_GLOBAL' OR public.inc_es_admin_empresa(u.empresa_id, u.sucursal_id))
  ),
  metricas AS (
    SELECT
      t.tecnico_id,
      t.nombre,
      t.sucursal_nombre,
      COALESCE(i.resueltos, 0) AS resueltos,
      COALESCE(i.asignados, 0) AS asignados,
      COALESCE(i.pendientes, 0) AS pendientes,
      i.tiempo_promedio_horas
    FROM tecnicos t
    CROSS JOIN LATERAL (
      SELECT
        COUNT(*) FILTER (
          WHERE x.estado IN ('Resuelto', 'Cerrado')
            AND x.fecha_resolucion >= (p_fecha_inicio::TIMESTAMP AT TIME ZONE 'America/Lima')
            AND x.fecha_resolucion < ((p_fecha_fin + 1)::TIMESTAMP AT TIME ZONE 'America/Lima')
        ) AS resueltos,
        COUNT(*) FILTER (
          WHERE x.fecha_registro >= (p_fecha_inicio::TIMESTAMP AT TIME ZONE 'America/Lima')
            AND x.fecha_registro < ((p_fecha_fin + 1)::TIMESTAMP AT TIME ZONE 'America/Lima')
        ) AS asignados,
        COUNT(*) FILTER (
          WHERE x.estado IN ('Abierto', 'En proceso')
        ) AS pendientes,
        ROUND(
          (
            AVG(EXTRACT(EPOCH FROM (x.fecha_resolucion - x.fecha_registro)) / 3600)
              FILTER (
              WHERE x.estado IN ('Resuelto', 'Cerrado')
                AND x.fecha_resolucion >= (p_fecha_inicio::TIMESTAMP AT TIME ZONE 'America/Lima')
                AND x.fecha_resolucion < ((p_fecha_fin + 1)::TIMESTAMP AT TIME ZONE 'America/Lima')
              )
          )::NUMERIC,
          2
        ) AS tiempo_promedio_horas
      FROM public.inc_incidentes x
      WHERE x.tecnico_id = t.tecnico_id
        AND x.empresa_id = t.empresa_id
        AND x.sucursal_id = t.sucursal_id
    ) i
  ),
  ranking AS (
    SELECT
      m.*,
      ROW_NUMBER() OVER (
        ORDER BY
          m.resueltos DESC,
          m.tiempo_promedio_horas ASC NULLS LAST,
          m.nombre ASC,
          m.tecnico_id ASC
      ) AS ranking_posicion
    FROM metricas m
  ),
  limites AS (
    SELECT
      COUNT(*)::INTEGER AS total_tecnicos,
      LEAST(v_limite, CEIL(COUNT(*) / 2.0)::INTEGER) AS top_n,
      LEAST(
        v_limite,
        COUNT(*)::INTEGER - LEAST(v_limite, CEIL(COUNT(*) / 2.0)::INTEGER)
      ) AS menor_n
    FROM ranking
  ),
  ranking_con_posiciones AS (
    SELECT
      r.*,
      ROW_NUMBER() OVER (ORDER BY r.ranking_posicion DESC) AS menor_posicion
    FROM ranking r
  )
  SELECT jsonb_build_object(
    'total_tecnicos', l.total_tecnicos,
    'top', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'posicion', r.ranking_posicion,
          'tecnico_id', r.tecnico_id,
          'nombre', r.nombre,
          'sucursal_nombre', r.sucursal_nombre,
          'resueltos', r.resueltos,
          'asignados', r.asignados,
          'pendientes', r.pendientes,
          'tiempo_promedio_horas', r.tiempo_promedio_horas
        )
        ORDER BY r.ranking_posicion
      )
      FROM ranking_con_posiciones r
      WHERE r.ranking_posicion <= l.top_n
    ), '[]'::JSONB),
    'menor', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'posicion', r.menor_posicion,
          'tecnico_id', r.tecnico_id,
          'nombre', r.nombre,
          'sucursal_nombre', r.sucursal_nombre,
          'resueltos', r.resueltos,
          'asignados', r.asignados,
          'pendientes', r.pendientes,
          'tiempo_promedio_horas', r.tiempo_promedio_horas
        )
        ORDER BY r.menor_posicion
      )
      FROM ranking_con_posiciones r
      WHERE r.menor_posicion <= l.menor_n
    ), '[]'::JSONB)
  )
  INTO v_resultado
  FROM limites l;

  RETURN v_resultado;
END;
$$;

REVOKE ALL ON FUNCTION public.inc_rendimiento_tecnicos(DATE, DATE, UUID, INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_rendimiento_tecnicos(DATE, DATE, UUID, INTEGER)
  TO authenticated;

COMMIT;

-- Pruebas SQL manuales. Reemplaza los UUID por los usuarios y sucursales reales.
-- Ejecuta cada bloque por separado desde SQL Editor.

-- ADMIN_GLOBAL: puede consultar cualquier sucursal activa.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_ADMIN_GLOBAL>', TRUE);
-- SELECT public.inc_rendimiento_tecnicos(
--   DATE '2025-01-01', CURRENT_DATE, '<UUID_SUCURSAL_ACTIVA>'::UUID, 10
-- );
-- ROLLBACK;

-- ADMIN_EMPRESA: usa su sucursal principal o una sucursal con membresía activa.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_ADMIN_EMPRESA>', TRUE);
-- SELECT public.inc_rendimiento_tecnicos(
--   DATE '2025-01-01', CURRENT_DATE, '<UUID_SUCURSAL_AUTORIZADA>'::UUID, 10
-- );
-- ROLLBACK;

-- EMPLEADO: debe fallar con "Solo un administrador activo puede consultar estas estadísticas."
-- El bloque captura únicamente el error de autorización esperado.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_EMPLEADO>', TRUE);
-- DO $$
-- BEGIN
--   PERFORM public.inc_rendimiento_tecnicos(DATE '2025-01-01', CURRENT_DATE, NULL, 10);
--   RAISE EXCEPTION 'La prueba falló: el empleado no recibió error de autorización.';
-- EXCEPTION
--   WHEN raise_exception THEN
--     IF SQLERRM <> 'Solo un administrador activo puede consultar estas estadísticas.' THEN
--       RAISE;
--     END IF;
-- END;
-- $$;
-- ROLLBACK;

-- Verificación de listas para ámbitos con exactamente 1, 3 y 25 técnicos.
-- Reemplaza cada UUID de sucursal por una sucursal que tenga ese número de
-- técnicos activos. El usuario debe ser ADMIN_GLOBAL.

-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_ADMIN_GLOBAL>', TRUE);
-- DO $$
-- DECLARE
--   v_resultado JSONB;
-- BEGIN
--   v_resultado := public.inc_rendimiento_tecnicos(
--     DATE '2025-01-01', CURRENT_DATE, '<UUID_SUCURSAL_CON_1_TECNICO>'::UUID, 10
--   );
--   IF (v_resultado->>'total_tecnicos')::INTEGER <> 1
--      OR jsonb_array_length(v_resultado->'top') <> 1
--      OR jsonb_array_length(v_resultado->'menor') <> 0
--      OR EXISTS (
--        SELECT 1
--        FROM jsonb_array_elements(v_resultado->'top') AS top_item(value)
--        JOIN jsonb_array_elements(v_resultado->'menor') AS lower_item(value)
--          ON top_item.value->>'tecnico_id' = lower_item.value->>'tecnico_id'
--      )
--      OR (
--        SELECT COUNT(DISTINCT item.value->>'tecnico_id')
--        FROM jsonb_array_elements(v_resultado->'top') AS item(value)
--      ) <> jsonb_array_length(v_resultado->'top')
--      OR (
--        SELECT COUNT(DISTINCT item.value->>'tecnico_id')
--        FROM jsonb_array_elements(v_resultado->'menor') AS item(value)
--      ) <> jsonb_array_length(v_resultado->'menor')
--      THEN
--     RAISE EXCEPTION 'Falló la prueba de listas para 1 técnico.';
--   END IF;
-- END;
-- $$;
-- ROLLBACK;

-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_ADMIN_GLOBAL>', TRUE);
-- DO $$
-- DECLARE
--   v_resultado JSONB;
-- BEGIN
--   v_resultado := public.inc_rendimiento_tecnicos(
--     DATE '2025-01-01', CURRENT_DATE, '<UUID_SUCURSAL_CON_3_TECNICOS>'::UUID, 10
--   );
--   IF (v_resultado->>'total_tecnicos')::INTEGER <> 3
--      OR jsonb_array_length(v_resultado->'top') <> 2
--      OR jsonb_array_length(v_resultado->'menor') <> 1
--      OR EXISTS (
--        SELECT 1
--        FROM jsonb_array_elements(v_resultado->'top') AS top_item(value)
--        JOIN jsonb_array_elements(v_resultado->'menor') AS lower_item(value)
--          ON top_item.value->>'tecnico_id' = lower_item.value->>'tecnico_id'
--      )
--      OR (
--        SELECT COUNT(DISTINCT item.value->>'tecnico_id')
--        FROM jsonb_array_elements(v_resultado->'top') AS item(value)
--      ) <> jsonb_array_length(v_resultado->'top')
--      OR (
--        SELECT COUNT(DISTINCT item.value->>'tecnico_id')
--        FROM jsonb_array_elements(v_resultado->'menor') AS item(value)
--      ) <> jsonb_array_length(v_resultado->'menor')
--      THEN
--     RAISE EXCEPTION 'Falló la prueba de listas para 3 técnicos.';
--   END IF;
-- END;
-- $$;
-- ROLLBACK;

-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_ADMIN_GLOBAL>', TRUE);
-- DO $$
-- DECLARE
--   v_resultado JSONB;
-- BEGIN
--   v_resultado := public.inc_rendimiento_tecnicos(
--     DATE '2025-01-01', CURRENT_DATE, '<UUID_SUCURSAL_CON_25_TECNICOS>'::UUID, 10
--   );
--   IF (v_resultado->>'total_tecnicos')::INTEGER <> 25
--      OR jsonb_array_length(v_resultado->'top') <> 10
--      OR jsonb_array_length(v_resultado->'menor') <> 10
--      OR EXISTS (
--        SELECT 1
--        FROM jsonb_array_elements(v_resultado->'top') AS top_item(value)
--        JOIN jsonb_array_elements(v_resultado->'menor') AS lower_item(value)
--          ON top_item.value->>'tecnico_id' = lower_item.value->>'tecnico_id'
--      )
--      OR (
--        SELECT COUNT(DISTINCT item.value->>'tecnico_id')
--        FROM jsonb_array_elements(v_resultado->'top') AS item(value)
--      ) <> jsonb_array_length(v_resultado->'top')
--      OR (
--        SELECT COUNT(DISTINCT item.value->>'tecnico_id')
--        FROM jsonb_array_elements(v_resultado->'menor') AS item(value)
--      ) <> jsonb_array_length(v_resultado->'menor')
--      THEN
--     RAISE EXCEPTION 'Falló la prueba de listas para 25 técnicos.';
--   END IF;
-- END;
-- $$;
-- ROLLBACK;
