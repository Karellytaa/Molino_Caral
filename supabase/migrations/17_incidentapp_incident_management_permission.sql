ALTER TABLE public.inc_usuarios
  ADD COLUMN IF NOT EXISTS puede_gestionar_incidentes BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.inc_usuarios
SET puede_gestionar_incidentes = FALSE
WHERE puede_gestionar_incidentes IS NULL;

ALTER TABLE public.inc_usuarios
  ALTER COLUMN puede_gestionar_incidentes SET DEFAULT FALSE,
  ALTER COLUMN puede_gestionar_incidentes SET NOT NULL;

CREATE OR REPLACE FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp_con_permisos(
  p_usuario_id UUID,
  p_nombre_completo TEXT,
  p_cargo TEXT,
  p_telefono TEXT,
  p_activo BOOLEAN,
  p_roles_codigos TEXT[],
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
  v_tiene_cuenta BOOLEAN;
  v_actor public.inc_usuarios%ROWTYPE;
  v_email TEXT;
  v_rol_incidentapp TEXT;
BEGIN
  IF NOT p_gestionar_incidentapp THEN
    RAISE EXCEPTION 'La gestión de acceso móvil debe confirmarse para guardar sus permisos.';
  END IF;

  PERFORM public.rpc_actualizar_usuario_y_roles_incidentapp(
    p_usuario_id,
    p_nombre_completo,
    p_cargo,
    p_telefono,
    p_activo,
    p_roles_codigos,
    p_gestionar_incidentapp,
    p_incidentapp_activo,
    p_rol_incidentapp,
    p_empresa_id,
    p_sucursal_id
  );

  UPDATE public.inc_usuarios
  SET puede_gestionar_incidentes = COALESCE(p_puede_gestionar_incidentes, FALSE)
  WHERE id = p_usuario_id;
  v_tiene_cuenta := FOUND;

  IF NOT v_tiene_cuenta AND NOT p_incidentapp_activo THEN
    v_rol_incidentapp := UPPER(BTRIM(COALESCE(p_rol_incidentapp, '')));
    IF v_rol_incidentapp NOT IN ('ADMIN_EMPRESA', 'EMPLEADO')
       OR p_empresa_id IS NULL
       OR p_sucursal_id IS NULL THEN
      RAISE EXCEPTION 'Selecciona un rol móvil, una empresa y una sucursal.';
    END IF;

    SELECT *
    INTO v_actor
    FROM public.inc_usuarios
    WHERE id = auth.uid()
    FOR UPDATE;

    IF NOT FOUND OR NOT v_actor.activo
       OR v_actor.rol NOT IN ('ADMIN_GLOBAL', 'ADMIN_EMPRESA') THEN
      RAISE EXCEPTION 'También necesitas un rol administrador activo de IncidentApp para gestionar el acceso móvil.';
    END IF;
    IF v_actor.rol = 'ADMIN_EMPRESA'
       AND (v_rol_incidentapp <> 'EMPLEADO'
         OR p_empresa_id <> v_actor.empresa_id
         OR p_sucursal_id <> v_actor.sucursal_id) THEN
      RAISE EXCEPTION 'Un administrador de empresa solo puede asignar empleados de su sucursal.';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM public.inc_empresas
      WHERE id = p_empresa_id AND estado = 'Activa'
    ) OR NOT EXISTS (
      SELECT 1
      FROM public.inc_sucursales
      WHERE id = p_sucursal_id
        AND empresa_id = p_empresa_id
        AND activa
    ) THEN
      RAISE EXCEPTION 'La empresa o sucursal seleccionada no está activa.';
    END IF;

    SELECT email
    INTO v_email
    FROM public.perfiles
    WHERE id = p_usuario_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No existe el colaborador indicado.';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM public.inc_usuarios
      WHERE correo = LOWER(BTRIM(v_email))
        AND id <> p_usuario_id
    ) THEN
      RAISE EXCEPTION 'El correo ya está asociado a otra cuenta móvil.';
    END IF;

    INSERT INTO public.inc_usuarios (
      id, empresa_id, sucursal_id, nombre, correo, rol, activo,
      puede_gestionar_incidentes
    )
    VALUES (
      p_usuario_id,
      p_empresa_id,
      p_sucursal_id,
      BTRIM(p_nombre_completo),
      LOWER(BTRIM(v_email)),
      v_rol_incidentapp,
      FALSE,
      COALESCE(p_puede_gestionar_incidentes, FALSE)
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp_con_permisos(
  UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT[], BOOLEAN, BOOLEAN, TEXT, UUID, UUID, BOOLEAN
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp_con_permisos(
  UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT[], BOOLEAN, BOOLEAN, TEXT, UUID, UUID, BOOLEAN
) TO authenticated;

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
    'rol_movil', u.rol,
    'empresa_id', u.empresa_id,
    'sucursal_id', u.sucursal_id,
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
  WHERE u.id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.inc_perfil_usuario_actual() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_perfil_usuario_actual() TO authenticated;
