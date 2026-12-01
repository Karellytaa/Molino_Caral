BEGIN;

DO $$
DECLARE restriccion text;
BEGIN
  SELECT conname INTO restriccion
  FROM pg_constraint
  WHERE conrelid = 'public.inc_mantenimientos'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%sla_minutos IS NOT NULL%'
  LIMIT 1;

  IF restriccion IS NULL THEN
    RAISE EXCEPTION 'No se encontró la restricción de programación de inc_mantenimientos.';
  END IF;

  EXECUTE format('ALTER TABLE public.inc_mantenimientos DROP CONSTRAINT %I', restriccion);
END;
$$;

ALTER TABLE public.inc_mantenimientos
  ADD CONSTRAINT inc_mantenimientos_programacion_o_cierre_check CHECK (
    estado IN ('PENDIENTE','CANCELADO')
    OR (
      tecnico_id IS NOT NULL
      AND btrim(descripcion) <> ''
      AND (
        (inicio_programado IS NOT NULL AND fin_programado IS NOT NULL AND sla_minutos IS NOT NULL)
        OR (
          estado IN ('EN_CURSO','FINALIZADO')
          AND inicio_programado IS NULL
          AND fin_programado IS NULL
          AND sla_minutos IS NULL
        )
      )
      AND (estado <> 'EN_CURSO' OR inicio_real IS NOT NULL)
    )
  );

CREATE FUNCTION public.inc_iniciar_mantenimiento_movil(
  p_codigo_qr text,
  p_descripcion text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_activo public.inc_activos_ti%ROWTYPE;
  v_tecnico public.inc_usuarios%ROWTYPE;
  v_pendiente public.inc_mantenimientos%ROWTYPE;
  v_trabajo uuid;
  v_inicio_real timestamptz;
BEGIN
  IF auth.uid() IS NULL OR public.inc_rol_actual() IS DISTINCT FROM 'TECNICO' THEN
    RAISE EXCEPTION 'Solo un técnico autenticado puede iniciar un mantenimiento móvil.';
  END IF;
  IF btrim(coalesce(p_codigo_qr, '')) = '' OR btrim(coalesce(p_descripcion, '')) = '' THEN
    RAISE EXCEPTION 'Escanea el código QR e indica la descripción del mantenimiento.';
  END IF;

  SELECT * INTO v_activo
  FROM public.inc_activos_ti
  WHERE codigo_qr = btrim(p_codigo_qr)
    AND empresa_id = public.inc_empresa_actual()
    AND sucursal_id = public.inc_sucursal_actual()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El código QR no corresponde a un activo de tu sucursal.';
  END IF;
  IF v_activo.estado = 'Retirado' THEN
    RAISE EXCEPTION 'No se puede iniciar mantenimiento para un activo retirado.';
  END IF;

  SELECT * INTO v_tecnico
  FROM public.inc_usuarios
  WHERE id = auth.uid()
    AND activo
    AND rol = 'TECNICO'
    AND empresa_id = v_activo.empresa_id
    AND sucursal_id = v_activo.sucursal_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El perfil técnico no está activo en la sucursal del activo.';
  END IF;

  v_inicio_real := clock_timestamp();

  IF EXISTS (
    SELECT 1 FROM public.inc_mantenimientos m
    WHERE m.activo_id = v_activo.id
      AND m.estado IN ('PROGRAMADO','EN_CURSO')
  ) THEN
    RAISE EXCEPTION 'El activo ya tiene un mantenimiento programado o en curso.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.inc_mantenimientos m
    WHERE m.tecnico_id = auth.uid()
      AND (
        m.estado = 'EN_CURSO'
        OR (m.estado = 'PROGRAMADO'
          AND m.inicio_programado <= v_inicio_real
          AND m.fin_programado > v_inicio_real)
      )
  ) THEN
    RAISE EXCEPTION 'Tienes otro mantenimiento en curso o programado para este horario.';
  END IF;

  SELECT * INTO v_pendiente
  FROM public.inc_mantenimientos
  WHERE activo_id = v_activo.id AND estado = 'PENDIENTE'
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.inc_mantenimientos
    SET tecnico_id = auth.uid(),
        descripcion = btrim(p_descripcion),
        estado = 'EN_CURSO',
        inicio_programado = NULL,
        fin_programado = NULL,
        sla_minutos = NULL,
        inicio_real = v_inicio_real,
        fin_real = NULL,
        detalle_cierre = NULL
    WHERE id = v_pendiente.id
    RETURNING id INTO v_trabajo;
  ELSE
    INSERT INTO public.inc_mantenimientos(
      empresa_id, sucursal_id, activo_id, tecnico_id, descripcion, estado, registrado_por,
      inicio_real, estado_previo
    )
    VALUES (
      v_activo.empresa_id, v_activo.sucursal_id, v_activo.id, auth.uid(), btrim(p_descripcion), 'EN_CURSO',
      auth.uid(), v_inicio_real, CASE WHEN v_activo.estado = 'En reparación' THEN 'Activo' ELSE v_activo.estado END
    )
    RETURNING id INTO v_trabajo;
  END IF;

  IF v_activo.estado <> 'En reparación' THEN
    UPDATE public.inc_activos_ti
    SET estado = 'En reparación', actualizado_en = now()
    WHERE id = v_activo.id;
  END IF;

  RETURN v_trabajo;
END;
$$;

REVOKE ALL ON FUNCTION public.inc_iniciar_mantenimiento_movil(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inc_iniciar_mantenimiento_movil(text,text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
