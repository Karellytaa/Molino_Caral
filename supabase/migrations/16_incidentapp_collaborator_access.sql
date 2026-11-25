CREATE OR REPLACE FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp(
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
  p_sucursal_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor public.inc_usuarios%ROWTYPE;
  v_cuenta public.inc_usuarios%ROWTYPE;
  v_tiene_cuenta BOOLEAN;
  v_email TEXT;
  v_administradores_globales INTEGER;
  v_rol_incidentapp TEXT;
BEGIN
  IF NOT public.tiene_rol('gerente_general') THEN
    RAISE EXCEPTION 'Acceso denegado: Solo el Gerente General puede administrar usuarios y roles.';
  END IF;

  IF p_gestionar_incidentapp THEN
    IF p_incidentapp_activo IS NULL THEN
      RAISE EXCEPTION 'Debes especificar el estado de la cuenta móvil.';
    END IF;

    v_rol_incidentapp := UPPER(BTRIM(COALESCE(p_rol_incidentapp, '')));

    SELECT *
    INTO v_actor
    FROM public.inc_usuarios
    WHERE id = auth.uid()
    FOR UPDATE;

    IF NOT FOUND OR NOT v_actor.activo
       OR v_actor.rol NOT IN ('ADMIN_GLOBAL', 'ADMIN_EMPRESA') THEN
      RAISE EXCEPTION 'También necesitas un rol administrador activo de IncidentApp para gestionar el acceso móvil.';
    END IF;

    SELECT email
    INTO v_email
    FROM public.perfiles
    WHERE id = p_usuario_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'No existe el colaborador indicado.';
    END IF;

    SELECT *
    INTO v_cuenta
    FROM public.inc_usuarios
    WHERE id = p_usuario_id
    FOR UPDATE;
    v_tiene_cuenta := FOUND;

    IF NOT p_incidentapp_activo THEN
      IF v_tiene_cuenta THEN
        IF v_rol_incidentapp NOT IN ('ADMIN_EMPRESA', 'EMPLEADO')
           OR p_empresa_id IS NULL
           OR p_sucursal_id IS NULL THEN
          RAISE EXCEPTION 'Selecciona un rol móvil, una empresa y una sucursal.';
        END IF;
        IF v_actor.rol = 'ADMIN_EMPRESA'
           AND (v_cuenta.rol <> 'EMPLEADO'
             OR v_cuenta.empresa_id <> v_actor.empresa_id
             OR v_cuenta.sucursal_id <> v_actor.sucursal_id) THEN
          RAISE EXCEPTION 'Un administrador de empresa solo puede desactivar empleados de su sucursal.';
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

        IF v_cuenta.rol = 'ADMIN_GLOBAL' AND v_cuenta.activo THEN
          PERFORM pg_advisory_xact_lock(hashtext('incidentapp-global-admin-status'));
          SELECT COUNT(*)::INTEGER
          INTO v_administradores_globales
          FROM public.inc_usuarios
          WHERE rol = 'ADMIN_GLOBAL' AND activo;

          IF v_administradores_globales <= 1 THEN
            RAISE EXCEPTION 'No se puede desactivar el último administrador global de IncidentApp.';
          END IF;
        END IF;

        UPDATE public.inc_usuarios
        SET activo = FALSE,
            rol = v_rol_incidentapp,
            empresa_id = p_empresa_id,
            sucursal_id = p_sucursal_id,
            nombre = BTRIM(p_nombre_completo),
            correo = LOWER(BTRIM(v_email)),
            actualizado_en = NOW()
        WHERE id = p_usuario_id;
      END IF;
    ELSE
      IF v_tiene_cuenta THEN
        IF v_cuenta.rol NOT IN ('ADMIN_EMPRESA', 'EMPLEADO') THEN
          RAISE EXCEPTION 'Esta cuenta móvil debe administrarse desde su módulo correspondiente.';
        END IF;
        IF v_rol_incidentapp NOT IN ('ADMIN_EMPRESA', 'EMPLEADO')
           OR p_empresa_id IS NULL
           OR p_sucursal_id IS NULL THEN
          RAISE EXCEPTION 'Selecciona un rol móvil, una empresa y una sucursal.';
        END IF;
        IF v_actor.rol = 'ADMIN_EMPRESA'
           AND (v_cuenta.rol <> 'EMPLEADO'
             OR v_cuenta.empresa_id <> v_actor.empresa_id
             OR v_cuenta.sucursal_id <> v_actor.sucursal_id) THEN
          RAISE EXCEPTION 'Un administrador de empresa solo puede activar empleados de su sucursal.';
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
          RAISE EXCEPTION 'La empresa o sucursal de la cuenta móvil no está activa.';
        END IF;

        UPDATE public.inc_usuarios
        SET activo = TRUE,
            rol = v_rol_incidentapp,
            empresa_id = p_empresa_id,
            sucursal_id = p_sucursal_id,
            nombre = BTRIM(p_nombre_completo),
            correo = LOWER(BTRIM(v_email)),
            actualizado_en = NOW()
        WHERE id = p_usuario_id;
      ELSE
        IF v_rol_incidentapp NOT IN ('ADMIN_EMPRESA', 'EMPLEADO')
           OR p_empresa_id IS NULL
           OR p_sucursal_id IS NULL THEN
          RAISE EXCEPTION 'Selecciona un rol móvil, una empresa y una sucursal.';
        END IF;
        IF v_actor.rol = 'ADMIN_EMPRESA'
           AND (v_rol_incidentapp <> 'EMPLEADO'
             OR p_empresa_id <> v_actor.empresa_id
             OR p_sucursal_id <> v_actor.sucursal_id) THEN
          RAISE EXCEPTION 'Un administrador de empresa solo puede activar empleados de su sucursal.';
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
        IF EXISTS (
          SELECT 1
          FROM public.inc_usuarios
          WHERE correo = LOWER(BTRIM(v_email))
            AND id <> p_usuario_id
        ) THEN
          RAISE EXCEPTION 'El correo ya está asociado a otra cuenta móvil.';
        END IF;

        INSERT INTO public.inc_usuarios (
          id, empresa_id, sucursal_id, nombre, correo, rol, activo
        )
        VALUES (
          p_usuario_id,
          p_empresa_id,
          p_sucursal_id,
          BTRIM(p_nombre_completo),
          LOWER(BTRIM(v_email)),
          v_rol_incidentapp,
          TRUE
        );
      END IF;
    END IF;
  END IF;

  PERFORM public.rpc_actualizar_usuario_y_roles(
    p_usuario_id,
    p_nombre_completo,
    p_cargo,
    p_telefono,
    p_activo,
    p_roles_codigos
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp(
  UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT[], BOOLEAN, BOOLEAN, TEXT, UUID, UUID
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp(
  UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT[], BOOLEAN, BOOLEAN, TEXT, UUID, UUID
) TO authenticated;
