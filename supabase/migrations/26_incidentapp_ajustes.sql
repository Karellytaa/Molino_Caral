-- Ajustes de zona horaria, ubicaciones compartidas y entrega push de IncidentApp.
-- Aplicar después de las migraciones 13 a 25.

BEGIN;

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
      AND i.fecha_registro >= (p_fecha_inicio::TIMESTAMP AT TIME ZONE 'America/Lima')
      AND i.fecha_registro < ((p_fecha_fin + 1)::TIMESTAMP AT TIME ZONE 'America/Lima')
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
    SELECT (i.fecha_resolucion AT TIME ZONE 'America/Lima')::DATE AS fecha, COUNT(*) AS total
    FROM public.inc_incidentes i
    WHERE (v_rol = 'ADMIN_GLOBAL' OR i.empresa_id = v_empresa_id)
      AND (v_sucursal_id IS NULL OR i.sucursal_id = v_sucursal_id)
      AND public.inc_puede_ver_incidente(i.id)
      AND i.fecha_resolucion >= (p_fecha_inicio::TIMESTAMP AT TIME ZONE 'America/Lima')
      AND i.fecha_resolucion < ((p_fecha_fin + 1)::TIMESTAMP AT TIME ZONE 'America/Lima')
      AND i.estado IN ('Resuelto', 'Cerrado')
    GROUP BY (i.fecha_resolucion AT TIME ZONE 'America/Lima')::DATE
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
         AND i.fecha_resolucion >= (p_fecha_inicio::TIMESTAMP AT TIME ZONE 'America/Lima')
         AND i.fecha_resolucion < ((p_fecha_fin + 1)::TIMESTAMP AT TIME ZONE 'America/Lima')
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
         AND i.fecha_resolucion >= (p_fecha_inicio::TIMESTAMP AT TIME ZONE 'America/Lima')
         AND i.fecha_resolucion < ((p_fecha_fin + 1)::TIMESTAMP AT TIME ZONE 'America/Lima')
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

  IF p_estado_nuevo IN ('Resuelto', 'Cerrado') AND v_incidente.tecnico_id IS NOT NULL THEN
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
  AND public.inc_puede_ver_ubicacion(ut.tecnico_id);

REVOKE ALL ON public.inc_v_ubicaciones_tecnicos FROM anon;
GRANT SELECT ON public.inc_v_ubicaciones_tecnicos TO authenticated;

ALTER TABLE public.inc_notificaciones
  ADD COLUMN IF NOT EXISTS push_intentos INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS push_reclamada_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS push_reclamo_id UUID;

CREATE INDEX IF NOT EXISTS inc_notificaciones_push_pendientes_idx
  ON public.inc_notificaciones (creada_en, push_reclamada_en)
  WHERE enviada_en IS NULL AND push_intentos < 5;

CREATE OR REPLACE FUNCTION public.inc_reclamar_notificaciones_push(
  p_limite INTEGER DEFAULT 50
)
RETURNS TABLE (
  id UUID,
  incidente_id UUID,
  usuario_id UUID,
  tipo TEXT,
  titulo VARCHAR(150),
  mensaje TEXT,
  push_intentos INTEGER,
  push_reclamo_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RETURN QUERY
  WITH candidatas AS (
    SELECT n.id
    FROM public.inc_notificaciones n
    WHERE n.enviada_en IS NULL
      AND n.push_intentos < 5
      AND (
        n.push_reclamo_id IS NULL
        OR n.push_reclamada_en IS NULL
        OR n.push_reclamada_en < NOW() - INTERVAL '15 minutes'
      )
    ORDER BY n.creada_en, n.id
    FOR UPDATE SKIP LOCKED
    LIMIT LEAST(GREATEST(COALESCE(p_limite, 50), 1), 50)
  )
  UPDATE public.inc_notificaciones n
  SET push_intentos = n.push_intentos + 1,
      push_reclamada_en = NOW(),
      push_reclamo_id = gen_random_uuid()
  FROM candidatas c
  WHERE n.id = c.id
  RETURNING n.id, n.incidente_id, n.usuario_id, n.tipo, n.titulo, n.mensaje,
            n.push_intentos, n.push_reclamo_id;
END;
$$;

REVOKE ALL ON FUNCTION public.inc_reclamar_notificaciones_push(INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inc_reclamar_notificaciones_push(INTEGER)
  TO service_role;

CREATE OR REPLACE FUNCTION public.inc_finalizar_notificacion_push(
  p_notificacion_id UUID,
  p_reclamo_id UUID,
  p_enviada BOOLEAN,
  p_error TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actualizadas INTEGER;
BEGIN
  UPDATE public.inc_notificaciones
  SET enviada_en = CASE WHEN p_enviada THEN NOW() ELSE NULL END,
      error_envio = NULLIF(LEFT(BTRIM(p_error), 1000), ''),
      push_reclamada_en = NULL,
      push_reclamo_id = NULL
  WHERE id = p_notificacion_id
    AND push_reclamo_id = p_reclamo_id
    AND enviada_en IS NULL;

  GET DIAGNOSTICS v_actualizadas = ROW_COUNT;
  RETURN v_actualizadas = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.inc_finalizar_notificacion_push(UUID, UUID, BOOLEAN, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inc_finalizar_notificacion_push(UUID, UUID, BOOLEAN, TEXT)
  TO service_role;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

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

  PERFORM net.http_post(
    url := RTRIM(v_supabase_url, '/') || '/functions/v1/enviar-push-incidentes',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-webhook-secret', v_webhook_secret
    ),
    body := '{}'::JSONB
  );
END;
$$;

REVOKE ALL ON FUNCTION public.inc_disparar_push_pendientes()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inc_disparar_push_pendientes()
  TO service_role;

DO $$
DECLARE
  v_job_id BIGINT;
BEGIN
  SELECT j.jobid
  INTO v_job_id
  FROM cron.job j
  WHERE j.jobname = 'incidentapp-enviar-push-cada-minuto';

  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;

  PERFORM cron.schedule(
    'incidentapp-enviar-push-cada-minuto',
    '* * * * *',
    'SELECT public.inc_disparar_push_pendientes();'
  );
END;
$$;

COMMIT;
