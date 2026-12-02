-- Permite que los empleados tengan un área asignada sin roles ERP.
CREATE OR REPLACE FUNCTION public.rpc_actualizar_usuario_y_roles(
  p_usuario_id UUID,
  p_nombre_completo TEXT,
  p_cargo TEXT,
  p_telefono TEXT,
  p_activo BOOLEAN,
  p_roles_codigos TEXT[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rol_codigo TEXT;
  v_rol_id UUID;
  v_objetivo_es_gerente BOOLEAN;
  v_gerentes_activos INTEGER;
  v_roles_codigos TEXT[] := COALESCE(p_roles_codigos, ARRAY[]::TEXT[]);
BEGIN
  IF NOT public.tiene_rol('gerente_general') THEN
    RAISE EXCEPTION 'Acceso denegado: Solo el Gerente General puede administrar usuarios y roles.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.perfiles
    WHERE id = p_usuario_id
      AND tipo_colaborador = 'GERENTE'
  ) AND cardinality(v_roles_codigos) = 0 THEN
    RAISE EXCEPTION 'Un gerente debe tener al menos un rol ERP.';
  END IF;

  PERFORM p.id
  FROM public.perfiles p
  JOIN public.usuario_roles ur ON ur.usuario_id = p.id
  JOIN public.roles r ON r.id = ur.rol_id
  WHERE p.activo = TRUE AND r.codigo = 'gerente_general'
  ORDER BY p.id
  FOR UPDATE;

  IF p_usuario_id = auth.uid()
     AND (NOT p_activo OR NOT ('gerente_general' = ANY(v_roles_codigos))) THEN
    RAISE EXCEPTION 'No puedes desactivarte ni retirar tu propio rol de Gerente General.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.usuario_roles ur
    JOIN public.roles r ON r.id = ur.rol_id
    WHERE ur.usuario_id = p_usuario_id
      AND r.codigo = 'gerente_general'
  ) INTO v_objetivo_es_gerente;

  SELECT COUNT(*)::INTEGER
  INTO v_gerentes_activos
  FROM public.perfiles p
  JOIN public.usuario_roles ur ON ur.usuario_id = p.id
  JOIN public.roles r ON r.id = ur.rol_id
  WHERE p.activo = TRUE
    AND r.codigo = 'gerente_general'
    AND p.id <> p_usuario_id;

  IF v_objetivo_es_gerente
     AND v_gerentes_activos = 0
     AND (NOT p_activo OR NOT ('gerente_general' = ANY(v_roles_codigos))) THEN
    RAISE EXCEPTION 'No se puede dejar el sistema sin un Gerente General activo.';
  END IF;

  UPDATE public.perfiles
  SET nombre_completo = TRIM(p_nombre_completo),
      cargo = TRIM(p_cargo),
      telefono = TRIM(p_telefono),
      activo = p_activo,
      actualizado_en = NOW()
  WHERE id = p_usuario_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe el colaborador indicado.';
  END IF;

  DELETE FROM public.usuario_roles WHERE usuario_id = p_usuario_id;

  FOREACH v_rol_codigo IN ARRAY v_roles_codigos LOOP
    SELECT id INTO v_rol_id FROM public.roles WHERE codigo = v_rol_codigo;
    IF v_rol_id IS NULL THEN
      RAISE EXCEPTION 'Código de rol inválido: %', v_rol_codigo;
    END IF;
    INSERT INTO public.usuario_roles (usuario_id, rol_id, asignado_por)
    VALUES (p_usuario_id, v_rol_id, auth.uid());
  END LOOP;
END;
$$;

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

  IF p_tipo_colaborador = 'GERENTE'
     AND COALESCE(cardinality(p_roles_codigos), 0) = 0 THEN
    RAISE EXCEPTION 'Asigna al gerente al menos un rol ERP.';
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

  UPDATE public.perfiles
  SET tipo_colaborador = p_tipo_colaborador
  WHERE id = p_usuario_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe el colaborador indicado.';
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
