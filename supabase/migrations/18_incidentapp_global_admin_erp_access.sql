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
  v_cuenta public.inc_usuarios%ROWTYPE;
  v_actor public.inc_usuarios%ROWTYPE;
  v_email TEXT;
  v_rol_incidentapp TEXT;
  v_administradores_globales INTEGER;
BEGIN
  IF NOT p_gestionar_incidentapp THEN
    RAISE EXCEPTION 'La gestión de acceso móvil debe confirmarse para guardar sus permisos.';
  END IF;
  IF p_incidentapp_activo IS NULL THEN
    RAISE EXCEPTION 'Debes especificar el estado de la cuenta móvil.';
  END IF;
  IF NOT public.tiene_rol('gerente_general') THEN
    RAISE EXCEPTION 'Acceso denegado: Solo el Gerente General puede administrar usuarios y roles.';
  END IF;

  SELECT *
  INTO v_actor
  FROM public.inc_usuarios
  WHERE id = auth.uid()
  FOR UPDATE;

  SELECT *
  INTO v_cuenta
  FROM public.inc_usuarios
  WHERE id = p_usuario_id
  FOR UPDATE;
  v_tiene_cuenta := FOUND;

  IF v_tiene_cuenta AND v_cuenta.rol = 'ADMIN_GLOBAL' THEN
    v_rol_incidentapp := UPPER(BTRIM(COALESCE(p_rol_incidentapp, '')));
    IF v_rol_incidentapp <> 'ADMIN_GLOBAL'
       OR p_empresa_id IS NOT NULL
       OR p_sucursal_id IS NOT NULL THEN
      RAISE EXCEPTION 'La cuenta ADMIN_GLOBAL debe conservar su rol y no debe tener empresa ni sucursal asignadas.';
    END IF;

    IF v_actor.id IS NULL
       OR v_actor.rol <> 'ADMIN_GLOBAL'
       OR (NOT v_actor.activo AND v_actor.id <> p_usuario_id) THEN
      RAISE EXCEPTION 'Solo un administrador global de IncidentApp puede administrar una cuenta ADMIN_GLOBAL.';
    END IF;

    IF NOT p_incidentapp_activo AND v_cuenta.activo THEN
      PERFORM pg_advisory_xact_lock(hashtext('incidentapp-global-admin-status'));
      SELECT COUNT(*)::INTEGER
      INTO v_administradores_globales
      FROM public.inc_usuarios
      WHERE rol = 'ADMIN_GLOBAL' AND activo;
      IF v_administradores_globales <= 1 THEN
        RAISE EXCEPTION 'No se puede desactivar el último administrador global de IncidentApp.';
      END IF;
    END IF;

    SELECT email
    INTO v_email
    FROM public.perfiles
    WHERE id = p_usuario_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No existe el colaborador indicado.';
    END IF;

    UPDATE public.inc_usuarios
    SET activo = p_incidentapp_activo,
        nombre = BTRIM(p_nombre_completo),
        correo = LOWER(BTRIM(v_email)),
        puede_gestionar_incidentes = COALESCE(p_puede_gestionar_incidentes, FALSE),
        actualizado_en = NOW()
    WHERE id = p_usuario_id;

    PERFORM public.rpc_actualizar_usuario_y_roles(
      p_usuario_id,
      p_nombre_completo,
      p_cargo,
      p_telefono,
      p_activo,
      p_roles_codigos
    );
    RETURN;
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
