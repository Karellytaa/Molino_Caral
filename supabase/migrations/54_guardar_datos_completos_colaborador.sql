-- Guarda en una sola transacción los datos editables del colaborador y su acceso móvil.
BEGIN;

CREATE OR REPLACE FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp_con_areas_y_datos(
  p_usuario_id UUID,
  p_nombre_completo TEXT,
  p_dni TEXT,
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
  p_puede_gestionar_incidentes BOOLEAN,
  p_email TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_dni TEXT := BTRIM(COALESCE(p_dni, ''));
  v_email TEXT := LOWER(BTRIM(COALESCE(p_email, '')));
BEGIN
  IF v_dni !~ '^[0-9]{8}$' THEN
    RAISE EXCEPTION 'El DNI debe contener exactamente 8 dígitos.';
  END IF;
  IF v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     OR LENGTH(v_email) > 150 THEN
    RAISE EXCEPTION 'El correo institucional no es válido.';
  END IF;

  PERFORM public.rpc_actualizar_usuario_y_roles_incidentapp_con_areas(
    p_usuario_id,
    p_nombre_completo,
    p_cargo,
    p_telefono,
    p_activo,
    p_roles_codigos,
    p_tipo_colaborador,
    p_areas_codigos,
    p_gestionar_incidentapp,
    p_incidentapp_activo,
    p_rol_incidentapp,
    p_empresa_id,
    p_sucursal_id,
    p_puede_gestionar_incidentes
  );

  UPDATE public.perfiles
  SET dni = v_dni,
      email = v_email,
      actualizado_en = NOW()
  WHERE id = p_usuario_id;

  UPDATE public.inc_usuarios
  SET nombre = BTRIM(p_nombre_completo),
      correo = v_email,
      actualizado_en = NOW()
  WHERE id = p_usuario_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp_con_areas_y_datos(
  UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT[], TEXT, TEXT[], BOOLEAN, BOOLEAN, TEXT, UUID, UUID, BOOLEAN, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_actualizar_usuario_y_roles_incidentapp_con_areas_y_datos(
  UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT[], TEXT, TEXT[], BOOLEAN, BOOLEAN, TEXT, UUID, UUID, BOOLEAN, TEXT
) TO authenticated;

COMMIT;
