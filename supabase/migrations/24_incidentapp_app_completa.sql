BEGIN;

CREATE OR REPLACE FUNCTION public.inc_nombre_usuario_incidente(
  p_incidente_id UUID,
  p_usuario_id UUID
)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.nombre
  FROM public.inc_usuarios u
  WHERE u.id = p_usuario_id
    AND public.inc_puede_ver_incidente(p_incidente_id)
    AND EXISTS (
      SELECT 1
      FROM public.inc_incidentes i
      WHERE i.id = p_incidente_id
        AND (
          i.solicitante_id = p_usuario_id
          OR i.tecnico_id = p_usuario_id
          OR p_usuario_id = auth.uid()
          OR EXISTS (
            SELECT 1
            FROM public.inc_historial_estados h
            WHERE h.incidente_id = i.id
              AND h.usuario_id = p_usuario_id
          )
          OR EXISTS (
            SELECT 1
            FROM public.inc_fotos_incidente f
            WHERE f.incidente_id = i.id
              AND f.subido_por = p_usuario_id
          )
        )
    );
$$;


REVOKE ALL ON FUNCTION public.inc_nombre_usuario_incidente(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_nombre_usuario_incidente(UUID, UUID) TO authenticated;

CREATE OR REPLACE VIEW public.inc_v_incidentes
WITH (security_invoker = true)
AS
SELECT
  i.id,
  i.empresa_id,
  i.sucursal_id,
  s.nombre AS sucursal_nombre,
  i.activo_id,
  a.nombre AS activo_nombre,
  a.codigo_qr AS activo_codigo_qr,
  i.solicitante_id,
  public.inc_nombre_usuario_incidente(i.id, i.solicitante_id) AS solicitante_nombre,
  i.tecnico_id,
  CASE
    WHEN i.tecnico_id IS NULL THEN NULL
    ELSE public.inc_nombre_usuario_incidente(i.id, i.tecnico_id)
  END AS tecnico_nombre,
  i.titulo,
  i.descripcion,
  i.categoria,
  i.prioridad,
  i.estado,
  i.fecha_registro,
  i.fecha_resolucion
FROM public.inc_incidentes i
LEFT JOIN public.inc_sucursales s
  ON s.empresa_id = i.empresa_id
 AND s.id = i.sucursal_id
LEFT JOIN public.inc_activos_ti a
  ON a.empresa_id = i.empresa_id
 AND a.sucursal_id = i.sucursal_id
 AND a.id = i.activo_id;

REVOKE ALL ON public.inc_v_incidentes FROM anon;
GRANT SELECT ON public.inc_v_incidentes TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_obtener_incidente_detalle(p_incidente_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_incidente JSONB;
  v_fotos JSONB;
  v_historial JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT public.inc_puede_ver_incidente(p_incidente_id) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar este incidente.';
  END IF;

  SELECT to_jsonb(i)
  INTO v_incidente
  FROM public.inc_v_incidentes i
  WHERE i.id = p_incidente_id;

  IF v_incidente IS NULL THEN
    RAISE EXCEPTION 'El incidente no existe o no está disponible.';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', f.id,
        'ruta_archivo', f.ruta_archivo,
        'subido_por', f.subido_por,
        'subido_por_nombre', public.inc_nombre_usuario_incidente(f.incidente_id, f.subido_por),
        'creado_en', f.creado_en
      )
      ORDER BY f.creado_en, f.id
    ),
    '[]'::JSONB
  )
  INTO v_fotos
  FROM public.inc_fotos_incidente f
  WHERE f.incidente_id = p_incidente_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', h.id,
        'estado_anterior', h.estado_anterior,
        'estado_nuevo', h.estado_nuevo,
        'comentario', h.comentario,
        'usuario_id', h.usuario_id,
        'usuario_nombre', public.inc_nombre_usuario_incidente(h.incidente_id, h.usuario_id),
        'creado_en', h.creado_en
      )
      ORDER BY h.creado_en, h.id
    ),
    '[]'::JSONB
  )
  INTO v_historial
  FROM public.inc_historial_estados h
  WHERE h.incidente_id = p_incidente_id;

  RETURN v_incidente || jsonb_build_object(
    'fotos', v_fotos,
    'historial', v_historial
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inc_obtener_incidente_detalle(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_obtener_incidente_detalle(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_perfil_usuario_actual()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT jsonb_build_object(
    'id', u.id,
    'nombre', u.nombre,
    'correo', u.correo,
    'rol', u.rol,
    'rol_movil', u.rol,
    'empresa_id', u.empresa_id,
    'empresa_nombre', e.nombre,
    'sucursal_id', u.sucursal_id,
    'sucursal_nombre', s.nombre,
    'activo', u.activo,
    'puede_gestionar_incidentes', u.puede_gestionar_incidentes,
    'roles_erp', COALESCE((
      SELECT jsonb_agg(r.codigo ORDER BY r.codigo)
      FROM public.usuario_roles ur
      JOIN public.roles r ON r.id = ur.rol_id
      WHERE ur.usuario_id = u.id
    ), '[]'::JSONB),
    'areas_autorizadas', COALESCE((
      SELECT jsonb_agg(area.area ORDER BY area.area)
      FROM (
        SELECT DISTINCT role_area.area
        FROM (VALUES
          ('gerente_operaciones', 'OPERACIONES'),
          ('gerente_general', 'OPERACIONES'),
          ('gerente_general', 'COMERCIAL'),
          ('gerente_general', 'FINANZAS'),
          ('gerente_comercial', 'COMERCIAL'),
          ('gerente_finanzas', 'FINANZAS')
        ) AS role_area(codigo, area)
        JOIN public.usuario_roles ur ON ur.usuario_id = u.id
        JOIN public.roles r
          ON r.id = ur.rol_id
         AND r.codigo = role_area.codigo
      ) area
    ), '[]'::JSONB)
  )
  FROM public.inc_usuarios u
  LEFT JOIN public.inc_empresas e ON e.id = u.empresa_id
  LEFT JOIN public.inc_sucursales s
    ON s.empresa_id = u.empresa_id
   AND s.id = u.sucursal_id
  WHERE u.id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.inc_perfil_usuario_actual() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_perfil_usuario_actual() TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_estadisticas_admin(
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_sucursal_id UUID DEFAULT NULL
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

  WITH filtrados AS (
    SELECT i.*
    FROM public.inc_incidentes i
    WHERE (v_rol = 'ADMIN_GLOBAL' OR i.empresa_id = v_empresa_id)
      AND (v_sucursal_id IS NULL OR i.sucursal_id = v_sucursal_id)
      AND public.inc_puede_ver_incidente(i.id)
      AND i.fecha_registro >= p_fecha_inicio::TIMESTAMPTZ
      AND i.fecha_registro < (p_fecha_fin + 1)::TIMESTAMPTZ
  ),
  por_prioridad AS (
    SELECT prioridad, COUNT(*) AS total
    FROM filtrados
    GROUP BY prioridad
  ),
  por_estado AS (
    SELECT estado, COUNT(*) AS total
    FROM filtrados
    GROUP BY estado
  ),
  resueltos_dia AS (
    SELECT i.fecha_resolucion::DATE AS fecha, COUNT(*) AS total
    FROM public.inc_incidentes i
    WHERE (v_rol = 'ADMIN_GLOBAL' OR i.empresa_id = v_empresa_id)
      AND (v_sucursal_id IS NULL OR i.sucursal_id = v_sucursal_id)
      AND public.inc_puede_ver_incidente(i.id)
      AND i.fecha_resolucion >= p_fecha_inicio::TIMESTAMPTZ
      AND i.fecha_resolucion < (p_fecha_fin + 1)::TIMESTAMPTZ
      AND i.estado IN ('Resuelto', 'Cerrado')
    GROUP BY i.fecha_resolucion::DATE
  )
  SELECT jsonb_build_object(
    'total_incidentes_periodo',
      (SELECT COUNT(*) FROM filtrados),
    'total_resueltos_periodo',
      (SELECT COUNT(*)
       FROM public.inc_incidentes i
       WHERE (v_rol = 'ADMIN_GLOBAL' OR i.empresa_id = v_empresa_id)
         AND (v_sucursal_id IS NULL OR i.sucursal_id = v_sucursal_id)
         AND public.inc_puede_ver_incidente(i.id)
         AND i.fecha_resolucion >= p_fecha_inicio::TIMESTAMPTZ
         AND i.fecha_resolucion < (p_fecha_fin + 1)::TIMESTAMPTZ
         AND i.estado IN ('Resuelto', 'Cerrado')),
    'tiempo_promedio_resolucion_horas',
      (SELECT ROUND(
        AVG(EXTRACT(EPOCH FROM (i.fecha_resolucion - i.fecha_registro)) / 3600)::NUMERIC,
        2
      )
       FROM public.inc_incidentes i
       WHERE (v_rol = 'ADMIN_GLOBAL' OR i.empresa_id = v_empresa_id)
         AND (v_sucursal_id IS NULL OR i.sucursal_id = v_sucursal_id)
         AND public.inc_puede_ver_incidente(i.id)
         AND i.fecha_resolucion >= p_fecha_inicio::TIMESTAMPTZ
         AND i.fecha_resolucion < (p_fecha_fin + 1)::TIMESTAMPTZ
         AND i.estado IN ('Resuelto', 'Cerrado')
         AND i.fecha_resolucion >= i.fecha_registro),
    'por_prioridad',
      COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object('prioridad', prioridad, 'total', total)
          ORDER BY CASE prioridad WHEN 'Alta' THEN 1 WHEN 'Media' THEN 2 ELSE 3 END
        )
        FROM por_prioridad
      ), '[]'::JSONB),
    'por_estado',
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('estado', estado, 'total', total) ORDER BY estado)
        FROM por_estado
      ), '[]'::JSONB),
    'resueltos_por_dia',
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('fecha', fecha, 'total', total) ORDER BY fecha)
        FROM resueltos_dia
      ), '[]'::JSONB)
  )
  INTO v_resultado;

  RETURN v_resultado;
END;
$$;

REVOKE ALL ON FUNCTION public.inc_estadisticas_admin(DATE, DATE, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_estadisticas_admin(DATE, DATE, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_datos_ubicacion_visible(
  p_tecnico_id UUID,
  p_incidente_id UUID
)
RETURNS TABLE (
  tecnico_nombre TEXT,
  incidente_titulo TEXT,
  sucursal_nombre TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.nombre, i.titulo, s.nombre
  FROM public.inc_ubicaciones_tecnicos ut
  JOIN public.inc_usuarios u ON u.id = ut.tecnico_id
  JOIN public.inc_incidentes i
    ON i.empresa_id = ut.empresa_id
   AND i.id = ut.incidente_id
  JOIN public.inc_sucursales s
    ON s.empresa_id = ut.empresa_id
   AND s.id = ut.sucursal_id
  WHERE ut.tecnico_id = p_tecnico_id
    AND ut.incidente_id = p_incidente_id
    AND public.inc_puede_ver_ubicacion(p_tecnico_id);
$$;

REVOKE ALL ON FUNCTION public.inc_datos_ubicacion_visible(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_datos_ubicacion_visible(UUID, UUID) TO authenticated;

CREATE OR REPLACE VIEW public.inc_v_ubicaciones_tecnicos
WITH (security_invoker = true)
AS
SELECT
  d.tecnico_nombre,
  d.incidente_titulo,
  d.sucursal_nombre,
  ut.latitud,
  ut.longitud,
  ut.precision_m,
  ut.fecha_actualizacion
FROM public.inc_ubicaciones_tecnicos ut
CROSS JOIN LATERAL public.inc_datos_ubicacion_visible(ut.tecnico_id, ut.incidente_id) d
WHERE public.inc_puede_ver_ubicacion(ut.tecnico_id);

REVOKE ALL ON public.inc_v_ubicaciones_tecnicos FROM anon;
GRANT SELECT ON public.inc_v_ubicaciones_tecnicos TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_cambiar_prioridad(
  p_incidente_id UUID,
  p_prioridad TEXT,
  p_comentario TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usuario_id UUID := auth.uid();
  v_rol TEXT := public.inc_rol_actual();
  v_incidente public.inc_incidentes%ROWTYPE;
BEGIN
  IF v_usuario_id IS NULL OR NOT public.inc_usuario_activo()
     OR COALESCE(v_rol, '') NOT IN ('ADMIN_GLOBAL', 'ADMIN_EMPRESA') THEN
    RAISE EXCEPTION 'Solo un administrador activo puede cambiar la prioridad.';
  END IF;
  IF p_prioridad IS NULL OR p_prioridad NOT IN ('Alta', 'Media', 'Baja') THEN
    RAISE EXCEPTION 'La prioridad solicitada no es válida.';
  END IF;
  IF NULLIF(BTRIM(p_comentario), '') IS NULL THEN
    RAISE EXCEPTION 'El comentario del cambio de prioridad es obligatorio.';
  END IF;

  SELECT i.*
  INTO v_incidente
  FROM public.inc_incidentes i
  WHERE i.id = p_incidente_id
    AND (v_rol = 'ADMIN_GLOBAL' OR i.empresa_id = public.inc_empresa_actual())
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El incidente no existe en el ámbito autorizado.';
  END IF;
  IF NOT public.inc_puede_ver_incidente(p_incidente_id) THEN
    RAISE EXCEPTION 'No tiene permiso para cambiar este incidente.';
  END IF;
  IF v_rol = 'ADMIN_EMPRESA'
     AND NOT public.inc_es_admin_empresa(v_incidente.empresa_id, v_incidente.sucursal_id) THEN
    RAISE EXCEPTION 'No tiene permiso para cambiar incidentes de esta sucursal.';
  END IF;
  IF v_incidente.prioridad = p_prioridad THEN
    RAISE EXCEPTION 'El incidente ya tiene esa prioridad.';
  END IF;

  UPDATE public.inc_incidentes
  SET prioridad = p_prioridad,
      actualizado_en = NOW()
  WHERE id = p_incidente_id;

  INSERT INTO public.inc_historial_estados (
    empresa_id, incidente_id, estado_anterior, estado_nuevo, comentario, usuario_id
  )
  VALUES (
    v_incidente.empresa_id,
    v_incidente.id,
    v_incidente.estado,
    v_incidente.estado,
    'Prioridad: ' || v_incidente.prioridad || ' → ' || p_prioridad || '. ' || BTRIM(p_comentario),
    v_usuario_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inc_cambiar_prioridad(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_cambiar_prioridad(UUID, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_marcar_notificaciones_leidas()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actualizadas INTEGER;
BEGIN
  IF auth.uid() IS NULL OR NOT public.inc_usuario_activo() THEN
    RAISE EXCEPTION 'Debe iniciar sesión con un usuario activo de IncidentApp.';
  END IF;

  UPDATE public.inc_notificaciones
  SET leido = TRUE
  WHERE usuario_id = auth.uid()
    AND leido IS DISTINCT FROM TRUE;

  GET DIAGNOSTICS v_actualizadas = ROW_COUNT;
  RETURN v_actualizadas;
END;
$$;

REVOKE ALL ON FUNCTION public.inc_marcar_notificaciones_leidas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_marcar_notificaciones_leidas() TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication
    WHERE pubname = 'supabase_realtime'
  ) THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'inc_incidentes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.inc_incidentes;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'inc_notificaciones'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.inc_notificaciones;
  END IF;
END;
$$;

COMMIT;
