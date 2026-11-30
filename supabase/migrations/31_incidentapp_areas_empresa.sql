BEGIN;

CREATE TABLE public.areas_empresa (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  area_padre_id UUID REFERENCES public.areas_empresa(id) ON DELETE RESTRICT,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  orden INTEGER NOT NULL DEFAULT 0,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.areas_empresa (codigo, nombre, orden)
VALUES
  ('TI', 'TI', 10),
  ('COMERCIAL', 'Comercial', 20),
  ('ACOPIO', 'Acopio', 30),
  ('FINANZAS', 'Finanzas', 40),
  ('OPERACIONES', 'Operaciones', 50)
ON CONFLICT (codigo) DO UPDATE
SET nombre = EXCLUDED.nombre, activa = TRUE, orden = EXCLUDED.orden;

INSERT INTO public.areas_empresa (codigo, nombre, area_padre_id, orden)
SELECT 'PRODUCCION_CALIDAD', 'Producción y Calidad', id, 60
FROM public.areas_empresa
WHERE codigo = 'OPERACIONES'
ON CONFLICT (codigo) DO UPDATE
SET nombre = EXCLUDED.nombre, area_padre_id = EXCLUDED.area_padre_id,
    activa = TRUE, orden = EXCLUDED.orden;

INSERT INTO public.areas_empresa (codigo, nombre, area_padre_id, orden)
SELECT area.codigo, area.nombre, padre.id, area.orden
FROM (
  VALUES
    ('LINEA_MOLIENDA_PAJILLA', 'Línea de molienda de pajilla', 70),
    ('LINEA_PILADO', 'Línea de pilado', 80),
    ('LINEA_ANEJADO', 'Línea de añejado', 90)
) AS area(codigo, nombre, orden)
CROSS JOIN public.areas_empresa padre
WHERE padre.codigo = 'PRODUCCION_CALIDAD'
ON CONFLICT (codigo) DO UPDATE
SET nombre = EXCLUDED.nombre, area_padre_id = EXCLUDED.area_padre_id,
    activa = TRUE, orden = EXCLUDED.orden;

ALTER TABLE public.perfiles
  ADD COLUMN tipo_colaborador TEXT NOT NULL DEFAULT 'EMPLEADO';

ALTER TABLE public.perfiles
  ADD CONSTRAINT perfiles_tipo_colaborador_check
  CHECK (tipo_colaborador IN ('GERENTE', 'EMPLEADO'));

UPDATE public.perfiles p
SET tipo_colaborador = CASE
  WHEN u.puede_gestionar_incidentes THEN 'GERENTE'
  ELSE 'EMPLEADO'
END
FROM public.inc_usuarios u
WHERE u.id = p.id;

CREATE TABLE public.perfil_areas (
  usuario_id UUID NOT NULL REFERENCES public.perfiles(id) ON DELETE CASCADE,
  area_id UUID NOT NULL,
  asignado_por UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT perfil_areas_pk PRIMARY KEY (usuario_id, area_id),
  CONSTRAINT perfil_areas_area_id_fkey FOREIGN KEY (area_id)
    REFERENCES public.areas_empresa(id) ON DELETE RESTRICT
);

CREATE INDEX perfil_areas_area_usuario_idx
  ON public.perfil_areas (area_id, usuario_id);

INSERT INTO public.perfil_areas (usuario_id, area_id)
SELECT p.id, a.id
FROM public.perfiles p
CROSS JOIN public.areas_empresa a
WHERE a.codigo = 'TI'
ON CONFLICT (usuario_id, area_id) DO NOTHING;

CREATE TABLE public.inc_categorias (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  area_id UUID NOT NULL REFERENCES public.areas_empresa(id) ON DELETE RESTRICT,
  codigo TEXT NOT NULL,
  nombre TEXT NOT NULL,
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  orden INTEGER NOT NULL DEFAULT 0,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inc_categorias_area_codigo_unico UNIQUE (area_id, codigo),
  CONSTRAINT inc_categorias_area_nombre_unico UNIQUE (area_id, nombre)
);

INSERT INTO public.inc_categorias (area_id, codigo, nombre, orden)
SELECT area.id, categoria.codigo, categoria.nombre, categoria.orden
FROM public.areas_empresa area
CROSS JOIN (
  VALUES
    ('RED', 'Red', 10),
    ('HARDWARE', 'Hardware', 20),
    ('SOFTWARE', 'Software', 30),
    ('ACCESO', 'Acceso', 40),
    ('IMPRESORA', 'Impresora', 50),
    ('OTRO', 'Otro', 60)
) AS categoria(codigo, nombre, orden)
WHERE area.codigo = 'TI'
ON CONFLICT (area_id, codigo) DO UPDATE
SET nombre = EXCLUDED.nombre, activa = TRUE, orden = EXCLUDED.orden;

INSERT INTO public.inc_categorias (area_id, codigo, nombre, orden)
SELECT id, 'OTRO', 'Otro', 10
FROM public.areas_empresa
WHERE codigo <> 'TI'
ON CONFLICT (area_id, codigo) DO UPDATE
SET nombre = EXCLUDED.nombre, activa = TRUE, orden = EXCLUDED.orden;

ALTER TABLE public.inc_incidentes
  DROP CONSTRAINT IF EXISTS inc_incidentes_categoria_check,
  ADD COLUMN area_id UUID,
  ADD COLUMN categoria_detalle TEXT;

UPDATE public.inc_incidentes
SET area_id = (SELECT id FROM public.areas_empresa WHERE codigo = 'TI')
WHERE area_id IS NULL;

ALTER TABLE public.inc_incidentes
  ALTER COLUMN area_id SET NOT NULL,
  ADD CONSTRAINT inc_incidentes_area_categoria_fkey
    FOREIGN KEY (area_id, categoria)
    REFERENCES public.inc_categorias(area_id, nombre)
    ON DELETE RESTRICT,
  ADD CONSTRAINT inc_incidentes_area_fkey
    FOREIGN KEY (area_id) REFERENCES public.areas_empresa(id)
    ON DELETE RESTRICT;

CREATE INDEX inc_incidentes_area_sucursal_fecha_idx
  ON public.inc_incidentes (area_id, empresa_id, sucursal_id, fecha_registro DESC);

ALTER TABLE public.areas_empresa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfil_areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inc_categorias ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.areas_empresa, public.perfil_areas, public.inc_categorias TO authenticated;

CREATE POLICY areas_empresa_select_activa
  ON public.areas_empresa FOR SELECT TO authenticated
  USING (activa);

CREATE POLICY perfil_areas_select_autorizada
  ON public.perfil_areas FOR SELECT TO authenticated
  USING (
    usuario_id = auth.uid()
    OR public.tiene_rol('gerente_general')
  );

CREATE POLICY inc_categorias_select_activas
  ON public.inc_categorias FOR SELECT TO authenticated
  USING (activa);

CREATE OR REPLACE FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp_con_areas(
  p_usuario_id UUID,
  p_nombre_completo TEXT,
  p_cargo TEXT,
  p_telefono TEXT,
  p_activo BOOLEAN,
  p_roles_codigos TEXT[],
  p_tipo_colaborador TEXT,
  p_areas_codigos TEXT[],
  p_gestionar_incidentapp BOOLEAN,
  p_incidentapp_activo BOOLEAN,
  p_rol_incidentapp TEXT,
  p_empresa_id UUID,
  p_sucursal_id UUID,
  p_puede_gestionar_incidentes BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_codigos TEXT[];
  v_total_areas INTEGER;
  v_areas_anteriores JSONB;
  v_areas_nuevas JSONB;
  v_nombre_actor TEXT;
BEGIN
  IF NOT public.tiene_rol('gerente_general') THEN
    RAISE EXCEPTION 'Solo Gerencia General puede administrar colaboradores y áreas.';
  END IF;

  IF COALESCE(p_tipo_colaborador, '') NOT IN ('GERENTE', 'EMPLEADO') THEN
    RAISE EXCEPTION 'El tipo de colaborador no es válido.';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT BTRIM(codigo) ORDER BY BTRIM(codigo)), ARRAY[]::TEXT[])
  INTO v_codigos
  FROM unnest(COALESCE(p_areas_codigos, ARRAY[]::TEXT[])) AS entrada(codigo)
  WHERE NULLIF(BTRIM(codigo), '') IS NOT NULL;

  IF p_tipo_colaborador = 'GERENTE' AND NOT COALESCE(p_puede_gestionar_incidentes, FALSE) THEN
    RAISE EXCEPTION 'Un gerente de área debe tener habilitada la gestión de incidentes.';
  END IF;
  IF p_tipo_colaborador = 'EMPLEADO' AND COALESCE(p_puede_gestionar_incidentes, FALSE) THEN
    RAISE EXCEPTION 'Un empleado normal no puede gestionar incidentes.';
  END IF;
  IF p_tipo_colaborador = 'GERENTE' AND cardinality(v_codigos) < 1 THEN
    RAISE EXCEPTION 'Asigna al gerente al menos un área.';
  END IF;
  IF p_tipo_colaborador = 'EMPLEADO' AND cardinality(v_codigos) <> 1 THEN
    RAISE EXCEPTION 'Un empleado normal debe tener exactamente un área asignada.';
  END IF;

  SELECT COUNT(*) INTO v_total_areas
  FROM public.areas_empresa
  WHERE activa AND codigo = ANY(v_codigos);
  IF v_total_areas <> cardinality(v_codigos) THEN
    RAISE EXCEPTION 'Una o más áreas seleccionadas no existen o están inactivas.';
  END IF;

  IF NOT p_gestionar_incidentapp AND EXISTS (
    SELECT 1
    FROM public.inc_usuarios u
    WHERE u.id = p_usuario_id
      AND u.puede_gestionar_incidentes IS DISTINCT FROM p_puede_gestionar_incidentes
  ) THEN
    RAISE EXCEPTION 'Confirma el cambio de permisos móviles antes de guardar la jefatura.';
  END IF;

  IF p_gestionar_incidentapp THEN
    PERFORM public.rpc_actualizar_usuario_y_roles_incidentapp_con_permisos(
      p_usuario_id,
      p_nombre_completo,
      p_cargo,
      p_telefono,
      p_activo,
      p_roles_codigos,
      TRUE,
      p_incidentapp_activo,
      p_rol_incidentapp,
      p_empresa_id,
      p_sucursal_id,
      p_puede_gestionar_incidentes
    );
  ELSE
    PERFORM public.rpc_actualizar_usuario_y_roles(
      p_usuario_id,
      p_nombre_completo,
      p_cargo,
      p_telefono,
      p_activo,
      p_roles_codigos
    );
  END IF;

  SELECT COALESCE(jsonb_agg(a.codigo ORDER BY a.orden, a.codigo), '[]'::JSONB)
  INTO v_areas_anteriores
  FROM public.perfil_areas pa
  JOIN public.areas_empresa a ON a.id = pa.area_id
  WHERE pa.usuario_id = p_usuario_id;

  UPDATE public.perfiles
  SET tipo_colaborador = p_tipo_colaborador
  WHERE id = p_usuario_id;

  DELETE FROM public.perfil_areas WHERE usuario_id = p_usuario_id;
  INSERT INTO public.perfil_areas (usuario_id, area_id, asignado_por)
  SELECT p_usuario_id, area.id, auth.uid()
  FROM public.areas_empresa area
  WHERE area.codigo = ANY(v_codigos);

  SELECT COALESCE(jsonb_agg(a.codigo ORDER BY a.orden, a.codigo), '[]'::JSONB)
  INTO v_areas_nuevas
  FROM public.perfil_areas pa
  JOIN public.areas_empresa a ON a.id = pa.area_id
  WHERE pa.usuario_id = p_usuario_id;

  SELECT nombre_completo INTO v_nombre_actor
  FROM public.perfiles WHERE id = auth.uid();
  INSERT INTO public.bitacora (
    usuario_id, usuario_nombre, accion, tabla, registro_id, valor_anterior, valor_nuevo
  )
  VALUES (
    auth.uid(),
    COALESCE(v_nombre_actor, 'Sistema / SQL'),
    'UPDATE',
    'perfil_areas',
    p_usuario_id::TEXT,
    v_areas_anteriores,
    v_areas_nuevas
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp_con_areas(
  UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT[], TEXT, TEXT[], BOOLEAN, BOOLEAN, TEXT, UUID, UUID, BOOLEAN
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp_con_areas(
  UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT[], TEXT, TEXT[], BOOLEAN, BOOLEAN, TEXT, UUID, UUID, BOOLEAN
) TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_usuario_tiene_area(p_area_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  WITH RECURSIVE areas_alcance(id) AS (
    SELECT pa.area_id
    FROM public.perfil_areas pa
    WHERE pa.usuario_id = auth.uid()
    UNION
    SELECT hija.id
    FROM public.areas_empresa hija
    JOIN areas_alcance padre ON hija.area_padre_id = padre.id
    WHERE hija.activa
  )
  SELECT EXISTS (
    SELECT 1 FROM areas_alcance WHERE id = p_area_id
  );
$$;

CREATE OR REPLACE FUNCTION public.inc_puede_gestionar_area(
  p_area_id UUID,
  p_empresa_id UUID,
  p_sucursal_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.inc_usuarios u
    JOIN public.perfiles p ON p.id = u.id AND p.tipo_colaborador = 'GERENTE'
    WHERE u.id = auth.uid()
      AND u.activo
      AND u.puede_gestionar_incidentes
      AND u.empresa_id = p_empresa_id
      AND u.sucursal_id = p_sucursal_id
      AND public.inc_usuario_tiene_area(p_area_id)
  );
$$;

CREATE OR REPLACE FUNCTION public.inc_puede_reportar_area(
  p_empresa_id UUID,
  p_sucursal_id UUID,
  p_area_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.inc_puede_reportar(p_empresa_id, p_sucursal_id)
    AND public.inc_usuario_tiene_area(p_area_id)
    AND EXISTS (
      SELECT 1
      FROM public.areas_empresa a
      WHERE a.id = p_area_id AND a.activa
    );
$$;

CREATE OR REPLACE FUNCTION public.inc_puede_ver_incidente(p_incidente_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.inc_incidentes i
    JOIN public.inc_usuarios u ON u.id = auth.uid() AND u.activo
    WHERE i.id = p_incidente_id
      AND (
        i.solicitante_id = u.id
        OR i.tecnico_id = u.id
        OR public.inc_es_admin_empresa(i.empresa_id, i.sucursal_id)
        OR public.inc_puede_gestionar_area(i.area_id, i.empresa_id, i.sucursal_id)
      )
  );
$$;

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
    'tipo_colaborador', p.tipo_colaborador,
    'puede_gestionar_incidentes', u.puede_gestionar_incidentes,
    'areas_asignadas', COALESCE((
      SELECT jsonb_agg(a.codigo ORDER BY a.orden, a.codigo)
      FROM public.perfil_areas pa
      JOIN public.areas_empresa a ON a.id = pa.area_id AND a.activa
      WHERE pa.usuario_id = u.id
    ), '[]'::JSONB),
    'areas_autorizadas', COALESCE((
      WITH RECURSIVE areas_alcance(id, codigo, area_padre_id, orden) AS (
        SELECT a.id, a.codigo, a.area_padre_id, a.orden
        FROM public.perfil_areas pa
        JOIN public.areas_empresa a ON a.id = pa.area_id AND a.activa
        WHERE pa.usuario_id = u.id
        UNION
        SELECT hija.id, hija.codigo, hija.area_padre_id, hija.orden
        FROM public.areas_empresa hija
        JOIN areas_alcance padre ON hija.area_padre_id = padre.id
        WHERE hija.activa
      )
      SELECT jsonb_agg(area.codigo ORDER BY area.orden, area.codigo)
      FROM areas_alcance area
    ), '[]'::JSONB)
  )
  FROM public.inc_usuarios u
  JOIN public.perfiles p ON p.id = u.id
  LEFT JOIN public.inc_empresas e ON e.id = u.empresa_id
  LEFT JOIN public.inc_sucursales s
    ON s.id = u.sucursal_id AND s.empresa_id = u.empresa_id
  WHERE u.id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.inc_usuario_tiene_area(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_puede_gestionar_area(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_puede_reportar_area(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_usuario_tiene_area(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_puede_gestionar_area(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_puede_reportar_area(UUID, UUID, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.inc_perfil_usuario_actual() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_perfil_usuario_actual() TO authenticated;
REVOKE ALL ON FUNCTION public.inc_puede_ver_incidente(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_puede_ver_incidente(UUID) TO authenticated;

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
  i.fecha_resolucion,
  i.area_id,
  area.codigo AS area_codigo,
  area.nombre AS area_nombre,
  i.categoria_detalle
FROM public.inc_incidentes i
LEFT JOIN public.inc_sucursales s
  ON s.empresa_id = i.empresa_id
 AND s.id = i.sucursal_id
LEFT JOIN public.inc_activos_ti a
  ON a.empresa_id = i.empresa_id
 AND a.sucursal_id = i.sucursal_id
 AND a.id = i.activo_id
JOIN public.areas_empresa area ON area.id = i.area_id;

REVOKE ALL ON public.inc_v_incidentes FROM anon;
GRANT SELECT ON public.inc_v_incidentes TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_crear_incidente(
  p_empresa_id UUID,
  p_sucursal_id UUID,
  p_area_id UUID,
  p_titulo TEXT,
  p_descripcion TEXT,
  p_categoria TEXT,
  p_categoria_detalle TEXT,
  p_prioridad TEXT,
  p_activo_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usuario_id UUID := auth.uid();
  v_incidente_id UUID;
  v_area_codigo TEXT;
  v_detalle TEXT := NULLIF(BTRIM(p_categoria_detalle), '');
BEGIN
  IF v_usuario_id IS NULL
     OR NOT public.inc_puede_reportar_area(p_empresa_id, p_sucursal_id, p_area_id) THEN
    RAISE EXCEPTION 'No tiene permiso para reportar en esta área, empresa o sucursal.';
  END IF;

  IF NULLIF(BTRIM(p_titulo), '') IS NULL OR LENGTH(BTRIM(p_titulo)) > 200
     OR NULLIF(BTRIM(p_descripcion), '') IS NULL THEN
    RAISE EXCEPTION 'El título y la descripción son obligatorios.';
  END IF;

  SELECT codigo INTO v_area_codigo
  FROM public.areas_empresa
  WHERE id = p_area_id AND activa;

  IF NOT EXISTS (
    SELECT 1
    FROM public.inc_categorias c
    WHERE c.area_id = p_area_id
      AND c.nombre = p_categoria
      AND c.activa
  ) THEN
    RAISE EXCEPTION 'La categoría no está habilitada para el área seleccionada.';
  END IF;
  IF p_categoria = 'Otro' AND (v_detalle IS NULL OR LENGTH(v_detalle) > 200) THEN
    RAISE EXCEPTION 'Describe el tipo de incidente cuando eliges la categoría Otro (máximo 200 caracteres).';
  END IF;
  IF p_categoria <> 'Otro' AND v_detalle IS NOT NULL THEN
    RAISE EXCEPTION 'El detalle adicional solo se usa con la categoría Otro.';
  END IF;

  IF p_prioridad IS NULL OR p_prioridad NOT IN ('Alta', 'Media', 'Baja') THEN
    RAISE EXCEPTION 'La prioridad no es válida.';
  END IF;

  IF p_activo_id IS NOT NULL AND v_area_codigo <> 'TI' THEN
    RAISE EXCEPTION 'Solo los incidentes del área TI pueden asociarse a un activo TI.';
  END IF;
  IF p_activo_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.inc_activos_ti a
    WHERE a.id = p_activo_id
      AND a.empresa_id = p_empresa_id
      AND a.sucursal_id = p_sucursal_id
      AND a.estado <> 'Retirado'
  ) THEN
    RAISE EXCEPTION 'El activo no existe o no pertenece a esta empresa y sucursal.';
  END IF;

  INSERT INTO public.inc_incidentes (
    empresa_id, sucursal_id, area_id, activo_id, solicitante_id,
    titulo, descripcion, categoria, categoria_detalle, prioridad, estado
  )
  VALUES (
    p_empresa_id, p_sucursal_id, p_area_id, p_activo_id, v_usuario_id,
    BTRIM(p_titulo), BTRIM(p_descripcion), p_categoria, v_detalle, p_prioridad, 'Abierto'
  )
  RETURNING id INTO v_incidente_id;

  RETURN v_incidente_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.inc_crear_incidente(
  p_empresa_id UUID,
  p_sucursal_id UUID,
  p_titulo TEXT,
  p_descripcion TEXT,
  p_categoria TEXT,
  p_prioridad TEXT,
  p_activo_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_area_id UUID;
BEGIN
  SELECT area_id INTO v_area_id
  FROM public.perfil_areas
  WHERE usuario_id = auth.uid()
  ORDER BY creado_en, area_id
  LIMIT 1;

  IF v_area_id IS NULL OR (
    SELECT COUNT(*) FROM public.perfil_areas WHERE usuario_id = auth.uid()
  ) <> 1 THEN
    RAISE EXCEPTION 'Actualiza IncidentApp para seleccionar un área al reportar incidentes.';
  END IF;

  RETURN public.inc_crear_incidente(
    p_empresa_id, p_sucursal_id, v_area_id, p_titulo, p_descripcion,
    p_categoria, NULL, p_prioridad, p_activo_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inc_crear_incidente(
  UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_crear_incidente(
  UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID
) TO authenticated;
REVOKE ALL ON FUNCTION public.inc_crear_incidente(
  UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_crear_incidente(
  UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID
) TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_registrar_historial_inicial()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO public.inc_historial_estados (
    empresa_id, incidente_id, estado_anterior, estado_nuevo, comentario, usuario_id
  )
  VALUES (
    NEW.empresa_id, NEW.id, NULL, NEW.estado, 'Incidente registrado', NEW.solicitante_id
  );

  WITH RECURSIVE areas_ancestros(id, area_padre_id) AS (
    SELECT a.id, a.area_padre_id
    FROM public.areas_empresa a
    WHERE a.id = NEW.area_id
    UNION ALL
    SELECT padre.id, padre.area_padre_id
    FROM public.areas_empresa padre
    JOIN areas_ancestros hija ON hija.area_padre_id = padre.id
  )
  INSERT INTO public.inc_notificaciones (
    empresa_id, incidente_id, usuario_id, tipo, titulo, mensaje
  )
  SELECT
    NEW.empresa_id, NEW.id, u.id, 'nuevo_incidente', 'Nuevo incidente', NEW.titulo
  FROM public.inc_usuarios u
  WHERE u.activo
    AND (
      (
        (u.rol = 'ADMIN_EMPRESA' AND u.empresa_id = NEW.empresa_id AND u.sucursal_id = NEW.sucursal_id)
        OR EXISTS (
          SELECT 1
          FROM public.inc_admin_empresa_membresias m
          WHERE m.usuario_id = u.id
            AND m.empresa_id = NEW.empresa_id
            AND m.sucursal_id = NEW.sucursal_id
            AND m.activo
        )
      )
      OR (
        u.puede_gestionar_incidentes
        AND u.empresa_id = NEW.empresa_id
        AND u.sucursal_id = NEW.sucursal_id
        AND EXISTS (
          SELECT 1
          FROM public.perfiles p
          JOIN public.perfil_areas pa ON pa.usuario_id = p.id
          JOIN areas_ancestros aa ON aa.id = pa.area_id
          WHERE p.id = u.id
            AND p.tipo_colaborador = 'GERENTE'
        )
      )
    );

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.inc_asignar_tecnico(
  p_incidente_id UUID,
  p_tecnico_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_incidente public.inc_incidentes%ROWTYPE;
BEGIN
  IF NOT public.inc_usuario_activo() THEN
    RAISE EXCEPTION 'Debe iniciar sesión con un usuario activo de IncidentApp.';
  END IF;

  SELECT * INTO v_incidente
  FROM public.inc_incidentes i
  WHERE i.id = p_incidente_id
  FOR UPDATE;

  IF NOT FOUND OR NOT (
    public.inc_es_admin_empresa(v_incidente.empresa_id, v_incidente.sucursal_id)
    OR public.inc_puede_gestionar_area(
      v_incidente.area_id, v_incidente.empresa_id, v_incidente.sucursal_id
    )
  ) THEN
    RAISE EXCEPTION 'El incidente no existe o no pertenece a un área que puede gestionar.';
  END IF;
  IF v_incidente.estado IN ('Resuelto', 'Cerrado') THEN
    RAISE EXCEPTION 'No se puede asignar un incidente finalizado.';
  END IF;
  IF v_incidente.tecnico_id = p_tecnico_id THEN
    RAISE EXCEPTION 'El incidente ya está asignado a este técnico.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.inc_usuarios u
    WHERE u.id = p_tecnico_id
      AND u.empresa_id = v_incidente.empresa_id
      AND u.sucursal_id = v_incidente.sucursal_id
      AND u.rol = 'TECNICO'
      AND u.activo
  ) THEN
    RAISE EXCEPTION 'El técnico debe estar activo y pertenecer a la misma sucursal.';
  END IF;

  UPDATE public.inc_incidentes
  SET tecnico_id = p_tecnico_id, actualizado_en = NOW()
  WHERE id = p_incidente_id;

  IF v_incidente.tecnico_id IS NOT NULL THEN
    UPDATE public.inc_ubicaciones_tecnicos
    SET compartiendo = FALSE, fecha_actualizacion = NOW()
    WHERE tecnico_id = v_incidente.tecnico_id
      AND incidente_id = v_incidente.id;
  END IF;

  INSERT INTO public.inc_notificaciones (
    empresa_id, incidente_id, usuario_id, tipo, titulo, mensaje
  )
  VALUES
    (v_incidente.empresa_id, v_incidente.id, p_tecnico_id, 'asignacion',
     'Incidente asignado', v_incidente.titulo),
    (v_incidente.empresa_id, v_incidente.id, v_incidente.solicitante_id, 'asignacion',
     'Técnico asignado', v_incidente.titulo);
END;
$$;

CREATE OR REPLACE FUNCTION public.inc_cambiar_estado(
  p_incidente_id UUID,
  p_estado_nuevo TEXT,
  p_comentario TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usuario_id UUID := auth.uid();
  v_rol TEXT;
  v_incidente public.inc_incidentes%ROWTYPE;
BEGIN
  IF v_usuario_id IS NULL OR NOT public.inc_usuario_activo() THEN
    RAISE EXCEPTION 'Debe iniciar sesión con un usuario activo de IncidentApp.';
  END IF;
  IF NULLIF(BTRIM(p_comentario), '') IS NULL THEN
    RAISE EXCEPTION 'El comentario es obligatorio.';
  END IF;
  IF p_estado_nuevo IS NULL OR p_estado_nuevo NOT IN ('Abierto', 'En proceso', 'Resuelto', 'Cerrado') THEN
    RAISE EXCEPTION 'El estado solicitado no es válido.';
  END IF;

  SELECT * INTO v_incidente
  FROM public.inc_incidentes i
  WHERE i.id = p_incidente_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No tiene permiso para cambiar este incidente.';
  END IF;

  IF public.inc_es_admin_empresa(v_incidente.empresa_id, v_incidente.sucursal_id)
     OR public.inc_puede_gestionar_area(
       v_incidente.area_id, v_incidente.empresa_id, v_incidente.sucursal_id
     ) THEN
    v_rol := 'ADMIN_EMPRESA';
  ELSIF public.inc_rol_actual() = 'TECNICO' AND v_incidente.tecnico_id = v_usuario_id THEN
    v_rol := 'TECNICO';
  ELSE
    RAISE EXCEPTION 'No tiene permiso para cambiar este incidente.';
  END IF;

  IF v_rol = 'TECNICO' AND p_estado_nuevo NOT IN ('En proceso', 'Resuelto') THEN
    RAISE EXCEPTION 'El técnico solo puede cambiar el incidente a En proceso o Resuelto.';
  END IF;
  IF v_incidente.estado = p_estado_nuevo THEN
    RAISE EXCEPTION 'El incidente ya tiene ese estado.';
  END IF;
  IF v_rol = 'TECNICO' AND v_incidente.estado IN ('Resuelto', 'Cerrado') THEN
    RAISE EXCEPTION 'El incidente ya fue finalizado.';
  END IF;
  IF v_rol = 'ADMIN_EMPRESA' AND v_incidente.estado = 'Cerrado'
     AND p_estado_nuevo <> 'Abierto' THEN
    RAISE EXCEPTION 'Para modificar un incidente cerrado debe reabrirlo.';
  END IF;
  IF v_rol = 'ADMIN_EMPRESA' AND v_incidente.estado = 'Resuelto'
     AND p_estado_nuevo NOT IN ('Cerrado', 'Abierto') THEN
    RAISE EXCEPTION 'El incidente está resuelto. Puede cerrarlo o reabrirlo.';
  END IF;

  UPDATE public.inc_incidentes
  SET estado = p_estado_nuevo,
      fecha_resolucion = CASE
        WHEN p_estado_nuevo = 'Resuelto' THEN NOW()
        WHEN p_estado_nuevo = 'Abierto' THEN NULL
        ELSE fecha_resolucion
      END,
      actualizado_en = NOW()
  WHERE id = p_incidente_id;

  INSERT INTO public.inc_historial_estados (
    empresa_id, incidente_id, estado_anterior, estado_nuevo, comentario, usuario_id
  )
  VALUES (
    v_incidente.empresa_id, v_incidente.id, v_incidente.estado,
    p_estado_nuevo, BTRIM(p_comentario), v_usuario_id
  );

  IF p_estado_nuevo <> 'En proceso' AND v_incidente.tecnico_id IS NOT NULL THEN
    UPDATE public.inc_ubicaciones_tecnicos
    SET compartiendo = FALSE, fecha_actualizacion = NOW()
    WHERE tecnico_id = v_incidente.tecnico_id
      AND incidente_id = v_incidente.id;
  END IF;

  INSERT INTO public.inc_notificaciones (
    empresa_id, incidente_id, usuario_id, tipo, titulo, mensaje
  )
  VALUES (
    v_incidente.empresa_id, v_incidente.id, v_incidente.solicitante_id,
    'cambio_estado', 'Estado actualizado', p_estado_nuevo || ' — ' || BTRIM(p_comentario)
  );
END;
$$;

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
  IF v_usuario_id IS NULL OR NOT public.inc_usuario_activo() THEN
    RAISE EXCEPTION 'Debe iniciar sesión con un usuario activo de IncidentApp.';
  END IF;
  IF p_prioridad IS NULL OR p_prioridad NOT IN ('Alta', 'Media', 'Baja') THEN
    RAISE EXCEPTION 'La prioridad solicitada no es válida.';
  END IF;
  IF NULLIF(BTRIM(p_comentario), '') IS NULL THEN
    RAISE EXCEPTION 'El comentario del cambio de prioridad es obligatorio.';
  END IF;

  SELECT i.* INTO v_incidente
  FROM public.inc_incidentes i
  WHERE i.id = p_incidente_id
  FOR UPDATE;
  IF NOT FOUND OR NOT (
    public.inc_es_admin_empresa(v_incidente.empresa_id, v_incidente.sucursal_id)
    OR public.inc_puede_gestionar_area(
      v_incidente.area_id, v_incidente.empresa_id, v_incidente.sucursal_id
    )
  ) THEN
    RAISE EXCEPTION 'El incidente no existe o no pertenece a un área que puede gestionar.';
  END IF;
  IF v_incidente.prioridad = p_prioridad THEN
    RAISE EXCEPTION 'El incidente ya tiene esa prioridad.';
  END IF;

  UPDATE public.inc_incidentes
  SET prioridad = p_prioridad, actualizado_en = NOW()
  WHERE id = p_incidente_id;

  INSERT INTO public.inc_historial_estados (
    empresa_id, incidente_id, estado_anterior, estado_nuevo, comentario, usuario_id
  )
  VALUES (
    v_incidente.empresa_id, v_incidente.id, v_incidente.estado,
    v_incidente.estado,
    'Prioridad: ' || v_incidente.prioridad || ' → ' || p_prioridad || '. ' || BTRIM(p_comentario),
    v_usuario_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inc_asignar_tecnico(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_asignar_tecnico(UUID, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.inc_cambiar_estado(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_cambiar_estado(UUID, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.inc_cambiar_prioridad(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_cambiar_prioridad(UUID, TEXT, TEXT) TO authenticated;

COMMIT;
