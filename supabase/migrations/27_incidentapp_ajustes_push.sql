-- Ajustes incrementales de estado, ubicaciones y disparo push.
-- Aplicar después de 26_incidentapp_ajustes.sql.

BEGIN;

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

  IF public.inc_es_admin_empresa(v_incidente.empresa_id, v_incidente.sucursal_id) THEN
    v_rol := 'ADMIN_EMPRESA';
  ELSIF public.inc_rol_actual() = 'TECNICO'
        AND v_incidente.tecnico_id = v_usuario_id THEN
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
    SET compartiendo = FALSE,
        fecha_actualizacion = NOW()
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

  IF v_rol = 'TECNICO' THEN
    INSERT INTO public.inc_notificaciones (
      empresa_id, incidente_id, usuario_id, tipo, titulo, mensaje
    )
    SELECT
      v_incidente.empresa_id, v_incidente.id, u.id, 'cambio_estado',
      'Actualización de incidente', p_estado_nuevo || ' — ' || BTRIM(p_comentario)
    FROM public.inc_usuarios u
    WHERE u.activo
      AND (
        (
          u.rol = 'ADMIN_EMPRESA'
          AND u.empresa_id = v_incidente.empresa_id
          AND u.sucursal_id = v_incidente.sucursal_id
        )
        OR EXISTS (
          SELECT 1
          FROM public.inc_admin_empresa_membresias m
          WHERE m.usuario_id = u.id
            AND m.empresa_id = v_incidente.empresa_id
            AND m.sucursal_id = v_incidente.sucursal_id
            AND m.activo
        )
      );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.inc_cambiar_estado(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_cambiar_estado(UUID, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_disparar_push_pendientes()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, vault, net
AS $$
DECLARE
  v_supabase_url TEXT;
  v_webhook_secret TEXT;
BEGIN
  SELECT s.decrypted_secret
  INTO v_supabase_url
  FROM vault.decrypted_secrets s
  WHERE s.name = 'incidentapp_supabase_url'
  LIMIT 1;

  SELECT s.decrypted_secret
  INTO v_webhook_secret
  FROM vault.decrypted_secrets s
  WHERE s.name = 'incidentapp_push_webhook_secret'
  LIMIT 1;

  IF NULLIF(BTRIM(v_supabase_url), '') IS NULL
     OR NULLIF(v_webhook_secret, '') IS NULL THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.inc_notificaciones n
    WHERE n.enviada_en IS NULL
      AND n.push_intentos < 5
  ) THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := RTRIM(v_supabase_url, '/') || '/functions/v1/enviar-push-incidentes',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-webhook-secret', v_webhook_secret
    ),
    body := '{}'::JSONB,
    timeout_milliseconds := 30000
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inc_disparar_push_pendientes()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inc_disparar_push_pendientes()
  TO service_role;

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
WHERE ut.compartiendo
  AND public.inc_puede_ver_ubicacion(ut.tecnico_id)
  AND ut.fecha_actualizacion > NOW() - INTERVAL '15 minutes';

REVOKE ALL ON public.inc_v_ubicaciones_tecnicos FROM anon;
GRANT SELECT ON public.inc_v_ubicaciones_tecnicos TO authenticated;

COMMIT;
