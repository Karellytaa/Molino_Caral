-- Reportes complementarios de IncidentApp para el ERP.
-- Aplicar después de las migraciones 13 a 28.

BEGIN;

CREATE OR REPLACE FUNCTION public.inc_reportes_incidentes(
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_sucursal_id UUID DEFAULT NULL,
  p_tecnico_id UUID DEFAULT NULL,
  p_estado TEXT DEFAULT NULL,
  p_prioridad TEXT DEFAULT NULL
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
  v_inicio TIMESTAMPTZ := p_fecha_inicio::TIMESTAMP AT TIME ZONE 'America/Lima';
  v_fin TIMESTAMPTZ := (p_fecha_fin + 1)::TIMESTAMP AT TIME ZONE 'America/Lima';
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

  IF p_estado IS NOT NULL AND p_estado NOT IN ('Abierto', 'En proceso', 'Resuelto', 'Cerrado') THEN
    RAISE EXCEPTION 'El estado solicitado no es válido.';
  END IF;

  IF p_prioridad IS NOT NULL AND p_prioridad NOT IN ('Alta', 'Media', 'Baja') THEN
    RAISE EXCEPTION 'La prioridad solicitada no es válida.';
  END IF;

  IF p_tecnico_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.inc_usuarios u
    WHERE u.id = p_tecnico_id
      AND u.rol = 'TECNICO'
      AND u.activo
      AND (v_rol = 'ADMIN_GLOBAL' OR u.empresa_id = v_empresa_id)
      AND (v_sucursal_id IS NULL OR u.sucursal_id = v_sucursal_id)
  ) THEN
    RAISE EXCEPTION 'El técnico indicado no existe o no está disponible en el ámbito consultado.';
  END IF;

  WITH base AS (
    SELECT i.*
    FROM public.inc_incidentes i
    WHERE (v_rol = 'ADMIN_GLOBAL' OR i.empresa_id = v_empresa_id)
      AND (v_sucursal_id IS NULL OR i.sucursal_id = v_sucursal_id)
      AND (p_tecnico_id IS NULL OR i.tecnico_id = p_tecnico_id)
      AND (p_estado IS NULL OR i.estado = p_estado)
      AND (p_prioridad IS NULL OR i.prioridad = p_prioridad)
      AND i.fecha_registro >= v_inicio
      AND i.fecha_registro < v_fin
      AND public.inc_puede_ver_incidente(i.id)
  ),
  por_sucursal AS (
    SELECT
      b.sucursal_id,
      s.nombre AS sucursal_nombre,
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE b.estado IN ('Resuelto', 'Cerrado')) AS resueltos,
      COUNT(*) FILTER (WHERE b.estado IN ('Abierto', 'En proceso')) AS pendientes,
      COUNT(*) FILTER (WHERE b.estado = 'Abierto') AS abiertos,
      COUNT(*) FILTER (WHERE b.estado = 'En proceso') AS en_proceso,
      ROUND(AVG(
        EXTRACT(EPOCH FROM (b.fecha_resolucion - b.fecha_registro)) / 3600
      ) FILTER (
        WHERE b.estado IN ('Resuelto', 'Cerrado')
          AND b.fecha_resolucion IS NOT NULL
          AND b.fecha_resolucion >= b.fecha_registro
      )::NUMERIC, 2) AS tiempo_promedio_horas
    FROM base b
    JOIN public.inc_sucursales s
      ON s.id = b.sucursal_id
     AND s.empresa_id = b.empresa_id
    GROUP BY b.sucursal_id, s.nombre
  ),
  por_categoria AS (
    SELECT
      b.categoria,
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE b.estado IN ('Resuelto', 'Cerrado')) AS resueltos,
      COUNT(*) FILTER (WHERE b.estado IN ('Abierto', 'En proceso')) AS pendientes
    FROM base b
    GROUP BY b.categoria
  ),
  pendientes AS (
    SELECT
      b.id,
      b.titulo,
      b.categoria,
      b.prioridad,
      b.estado,
      b.fecha_registro,
      b.fecha_resolucion,
      b.sucursal_id,
      s.nombre AS sucursal_nombre,
      b.tecnico_id,
      u.nombre AS tecnico_nombre,
      ROUND(
        (EXTRACT(EPOCH FROM (NOW() - b.fecha_registro)) / 3600)::NUMERIC,
        2
      ) AS antiguedad_horas
    FROM base b
    JOIN public.inc_sucursales s
      ON s.id = b.sucursal_id
     AND s.empresa_id = b.empresa_id
    LEFT JOIN public.inc_usuarios u ON u.id = b.tecnico_id
    WHERE b.estado IN ('Abierto', 'En proceso')
  ),
  detalle AS (
    SELECT
      b.id,
      b.titulo,
      b.descripcion,
      b.categoria,
      b.prioridad,
      b.estado,
      b.fecha_registro,
      b.fecha_resolucion,
      b.solicitante_id,
      solicitante.nombre AS solicitante_nombre,
      b.tecnico_id,
      tecnico.nombre AS tecnico_nombre,
      b.sucursal_id,
      s.nombre AS sucursal_nombre,
      CASE
        WHEN b.estado IN ('Resuelto', 'Cerrado')
         AND b.fecha_resolucion IS NOT NULL
         AND b.fecha_resolucion >= b.fecha_registro
        THEN ROUND(
          (EXTRACT(EPOCH FROM (b.fecha_resolucion - b.fecha_registro)) / 3600)::NUMERIC,
          2
        )
        ELSE NULL
      END AS tiempo_resolucion_horas
    FROM base b
    JOIN public.inc_sucursales s
      ON s.id = b.sucursal_id
     AND s.empresa_id = b.empresa_id
    LEFT JOIN public.inc_usuarios solicitante ON solicitante.id = b.solicitante_id
    LEFT JOIN public.inc_usuarios tecnico ON tecnico.id = b.tecnico_id
  )
  SELECT jsonb_build_object(
    'por_sucursal', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'sucursal_id', sucursal_id,
          'sucursal_nombre', sucursal_nombre,
          'total', total,
          'resueltos', resueltos,
          'pendientes', pendientes,
          'abiertos', abiertos,
          'en_proceso', en_proceso,
          'tiempo_promedio_horas', tiempo_promedio_horas
        ) ORDER BY sucursal_nombre
      )
      FROM por_sucursal
    ), '[]'::JSONB),
    'por_categoria', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'categoria', categoria,
          'total', total,
          'resueltos', resueltos,
          'pendientes', pendientes
        ) ORDER BY total DESC, categoria
      )
      FROM por_categoria
    ), '[]'::JSONB),
    'pendientes', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', id,
          'titulo', titulo,
          'categoria', categoria,
          'prioridad', prioridad,
          'estado', estado,
          'fecha_registro', fecha_registro,
          'fecha_resolucion', fecha_resolucion,
          'sucursal_id', sucursal_id,
          'sucursal_nombre', sucursal_nombre,
          'tecnico_id', tecnico_id,
          'tecnico_nombre', tecnico_nombre,
          'antiguedad_horas', antiguedad_horas
        ) ORDER BY antiguedad_horas DESC, fecha_registro DESC
      )
      FROM pendientes
    ), '[]'::JSONB),
    'detalle', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', id,
          'titulo', titulo,
          'descripcion', descripcion,
          'categoria', categoria,
          'prioridad', prioridad,
          'estado', estado,
          'fecha_registro', fecha_registro,
          'fecha_resolucion', fecha_resolucion,
          'solicitante_id', solicitante_id,
          'solicitante_nombre', solicitante_nombre,
          'tecnico_id', tecnico_id,
          'tecnico_nombre', tecnico_nombre,
          'sucursal_id', sucursal_id,
          'sucursal_nombre', sucursal_nombre,
          'tiempo_resolucion_horas', tiempo_resolucion_horas
        ) ORDER BY fecha_registro DESC, id
      )
      FROM detalle
    ), '[]'::JSONB),
    'tiempos', jsonb_build_object(
      'promedio_resolucion_horas', (
        SELECT ROUND(
          AVG(tiempo_resolucion_horas)::NUMERIC,
          2
        )
        FROM detalle
        WHERE tiempo_resolucion_horas IS NOT NULL
      ),
      'promedio_antiguedad_pendientes_horas', (
        SELECT ROUND(AVG(antiguedad_horas)::NUMERIC, 2)
        FROM pendientes
      )
    )
  )
  INTO v_resultado;

  RETURN v_resultado;
END;
$$;

REVOKE ALL ON FUNCTION public.inc_reportes_incidentes(DATE, DATE, UUID, UUID, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_reportes_incidentes(DATE, DATE, UUID, UUID, TEXT, TEXT)
  TO authenticated;

COMMIT;

-- Pruebas SQL:
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_ADMIN_GLOBAL>', TRUE);
-- SELECT public.inc_reportes_incidentes(
--   DATE '2026-11-01', DATE '2026-11-28', NULL, NULL, NULL, NULL
-- );
-- ROLLBACK;
