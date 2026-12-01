BEGIN;

CREATE TABLE public.inc_mantenimientos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL,
  sucursal_id uuid NOT NULL,
  activo_id uuid NOT NULL,
  tecnico_id uuid REFERENCES public.inc_usuarios(id),
  descripcion text NOT NULL DEFAULT '',
  estado text NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','PROGRAMADO','EN_CURSO','FINALIZADO','CANCELADO')),
  registrado_por uuid REFERENCES public.inc_usuarios(id) ON DELETE SET NULL,
  fecha_registro timestamptz NOT NULL DEFAULT now(),
  inicio_programado timestamptz,
  fin_programado timestamptz,
  sla_minutos integer CHECK (sla_minutos > 0),
  inicio_real timestamptz,
  fin_real timestamptz,
  detalle_cierre text,
  estado_previo text,
  FOREIGN KEY (empresa_id, sucursal_id, activo_id)
    REFERENCES public.inc_activos_ti(empresa_id, sucursal_id, id),
  CHECK (fin_programado > inicio_programado),
  CHECK (fin_real >= inicio_real),
  CHECK (estado IN ('PENDIENTE','CANCELADO') OR
    (tecnico_id IS NOT NULL AND inicio_programado IS NOT NULL AND fin_programado IS NOT NULL
      AND sla_minutos IS NOT NULL AND btrim(descripcion) <> '')),
  CHECK (estado <> 'FINALIZADO' OR (inicio_real IS NOT NULL AND fin_real IS NOT NULL))
);

CREATE UNIQUE INDEX inc_mant_pendiente_unico ON public.inc_mantenimientos(activo_id) WHERE estado = 'PENDIENTE';
CREATE UNIQUE INDEX inc_mant_activo_en_curso ON public.inc_mantenimientos(activo_id) WHERE estado = 'EN_CURSO';
CREATE UNIQUE INDEX inc_mant_tecnico_en_curso ON public.inc_mantenimientos(tecnico_id) WHERE estado = 'EN_CURSO';
CREATE INDEX inc_mant_agenda_tecnico ON public.inc_mantenimientos(tecnico_id, inicio_programado, fin_programado)
  WHERE estado IN ('PROGRAMADO','EN_CURSO');
CREATE INDEX inc_mant_activo_fecha ON public.inc_mantenimientos(activo_id, fecha_registro DESC);

ALTER TABLE public.inc_mantenimientos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inc_mantenimientos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.inc_mantenimientos TO authenticated;

CREATE POLICY inc_mantenimientos_lectura ON public.inc_mantenimientos FOR SELECT TO authenticated
USING (
  public.inc_puede_administrar_sucursal(empresa_id, sucursal_id)
  OR (tecnico_id = auth.uid() AND public.inc_rol_actual() = 'TECNICO'
      AND empresa_id = public.inc_empresa_actual() AND sucursal_id = public.inc_sucursal_actual())
);

-- Conserva los estados almacenados para los clientes existentes de IncidentApp.
CREATE FUNCTION public.inc_sincronizar_mantenimiento_activo() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE trabajo uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.estado = OLD.estado THEN RETURN NEW; END IF;

  IF NEW.estado = 'En reparación' THEN
    SELECT m.id INTO trabajo FROM public.inc_mantenimientos m
      WHERE m.activo_id = NEW.id AND m.estado IN ('PENDIENTE','PROGRAMADO','EN_CURSO')
      ORDER BY CASE m.estado WHEN 'EN_CURSO' THEN 0 WHEN 'PENDIENTE' THEN 1 ELSE 2 END,
        m.inicio_programado, m.fecha_registro LIMIT 1;

    IF trabajo IS NULL THEN
      INSERT INTO public.inc_mantenimientos (empresa_id, sucursal_id, activo_id, registrado_por, estado_previo)
      VALUES (NEW.empresa_id, NEW.sucursal_id, NEW.id, auth.uid(), CASE WHEN TG_OP = 'UPDATE' THEN OLD.estado ELSE 'Activo' END)
      ON CONFLICT (activo_id) WHERE estado = 'PENDIENTE' DO NOTHING;
    ELSIF TG_OP = 'UPDATE' THEN
      UPDATE public.inc_mantenimientos SET estado_previo = coalesce(estado_previo, OLD.estado) WHERE id = trabajo;
    END IF;
  ELSIF TG_OP = 'UPDATE' AND OLD.estado = 'En reparación' AND EXISTS (
    SELECT 1 FROM public.inc_mantenimientos m
    WHERE m.activo_id = OLD.id
      AND (m.estado IN ('PENDIENTE','EN_CURSO') OR (m.estado = 'PROGRAMADO' AND m.estado_previo IS NOT NULL))
  ) THEN
    RAISE EXCEPTION 'El activo tiene un mantenimiento abierto. Finalízalo desde la app o cancela la programación.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER inc_activo_mantenimiento AFTER INSERT OR UPDATE OF estado ON public.inc_activos_ti
FOR EACH ROW EXECUTE FUNCTION public.inc_sincronizar_mantenimiento_activo();

INSERT INTO public.inc_mantenimientos(empresa_id, sucursal_id, activo_id, estado_previo)
SELECT empresa_id, sucursal_id, id, 'Activo' FROM public.inc_activos_ti WHERE estado = 'En reparación';

CREATE FUNCTION public.inc_tecnicos_mantenimiento(
  p_activo_id uuid, p_inicio timestamptz, p_fin timestamptz, p_mantenimiento_id uuid DEFAULT NULL
) RETURNS TABLE(id uuid, nombre text, incidentes bigint, mantenimientos bigint, disponible boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE activo public.inc_activos_ti%ROWTYPE;
BEGIN
  SELECT * INTO activo FROM public.inc_activos_ti a WHERE a.id = p_activo_id;
  IF NOT FOUND OR NOT public.inc_puede_administrar_sucursal(activo.empresa_id, activo.sucursal_id) THEN
    RAISE EXCEPTION 'No tienes permiso para administrar el activo.';
  END IF;
  IF p_inicio IS NULL OR p_fin IS NULL OR p_fin <= p_inicio THEN
    RAISE EXCEPTION 'El fin programado debe ser posterior al inicio.';
  END IF;

  RETURN QUERY
  SELECT u.id, u.nombre::text,
    (SELECT count(*) FROM public.inc_incidentes i WHERE i.tecnico_id = u.id AND i.estado IN ('Abierto','En proceso')),
    (SELECT count(*) FROM public.inc_mantenimientos m WHERE m.tecnico_id = u.id
       AND m.estado IN ('PROGRAMADO','EN_CURSO') AND m.id IS DISTINCT FROM p_mantenimiento_id),
    NOT EXISTS (
      SELECT 1 FROM public.inc_mantenimientos m WHERE m.tecnico_id = u.id
        AND m.estado IN ('PROGRAMADO','EN_CURSO') AND m.id IS DISTINCT FROM p_mantenimiento_id
        AND (m.inicio_programado < p_fin AND m.fin_programado > p_inicio
          OR m.estado = 'EN_CURSO' AND p_inicio <= now())
    )
  FROM public.inc_usuarios u
  WHERE u.empresa_id = activo.empresa_id AND u.sucursal_id = activo.sucursal_id
    AND u.activo AND u.rol = 'TECNICO'
  ORDER BY 5 DESC, 3, 4, 2, 1;
END;
$$;

CREATE FUNCTION public.inc_programar_mantenimiento(
  p_activo_id uuid, p_descripcion text, p_inicio timestamptz, p_fin timestamptz,
  p_sla_minutos integer, p_tecnico_id uuid, p_mantenimiento_id uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE activo public.inc_activos_ti%ROWTYPE; trabajo uuid := p_mantenimiento_id;
BEGIN
  SELECT * INTO activo FROM public.inc_activos_ti WHERE id = p_activo_id FOR UPDATE;
  IF NOT FOUND OR NOT public.inc_puede_administrar_sucursal(activo.empresa_id, activo.sucursal_id) THEN
    RAISE EXCEPTION 'No tienes permiso para administrar el activo.';
  END IF;
  IF activo.estado = 'Retirado' THEN RAISE EXCEPTION 'El activo está dado de baja.'; END IF;
  IF p_inicio IS NULL OR p_fin IS NULL OR NOT isfinite(p_inicio) OR NOT isfinite(p_fin)
    OR p_fin <= p_inicio OR p_sla_minutos IS NULL OR p_sla_minutos <= 0
    OR btrim(coalesce(p_descripcion,'')) = '' THEN
    RAISE EXCEPTION 'Completa la descripción, el horario y el SLA en minutos.';
  END IF;

  PERFORM 1 FROM public.inc_usuarios u WHERE u.id = p_tecnico_id AND u.activo AND u.rol = 'TECNICO'
    AND u.empresa_id = activo.empresa_id AND u.sucursal_id = activo.sucursal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Selecciona un técnico activo de la misma sucursal.'; END IF;

  IF trabajo IS NULL THEN
    SELECT m.id INTO trabajo FROM public.inc_mantenimientos m WHERE m.activo_id = p_activo_id AND m.estado = 'PENDIENTE';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.inc_tecnicos_mantenimiento(p_activo_id,p_inicio,p_fin,trabajo) t
                 WHERE t.id = p_tecnico_id AND t.disponible) THEN
    RAISE EXCEPTION 'El técnico ya tiene un mantenimiento que cruza ese horario.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.inc_mantenimientos m WHERE m.activo_id = p_activo_id
    AND m.estado IN ('PROGRAMADO','EN_CURSO') AND m.id IS DISTINCT FROM trabajo
    AND m.inicio_programado < p_fin AND m.fin_programado > p_inicio) THEN
    RAISE EXCEPTION 'El activo ya tiene un mantenimiento programado en ese horario.';
  END IF;

  IF trabajo IS NULL THEN
    INSERT INTO public.inc_mantenimientos(empresa_id,sucursal_id,activo_id,tecnico_id,descripcion,estado,registrado_por,
      inicio_programado,fin_programado,sla_minutos)
    VALUES(activo.empresa_id,activo.sucursal_id,activo.id,p_tecnico_id,btrim(p_descripcion),'PROGRAMADO',auth.uid(),
      p_inicio,p_fin,p_sla_minutos) RETURNING id INTO trabajo;
  ELSE
    UPDATE public.inc_mantenimientos SET tecnico_id = p_tecnico_id, descripcion = btrim(p_descripcion),
      estado = 'PROGRAMADO', inicio_programado = p_inicio, fin_programado = p_fin, sla_minutos = p_sla_minutos
    WHERE id = trabajo AND activo_id = p_activo_id AND estado IN ('PENDIENTE','PROGRAMADO');
    IF NOT FOUND THEN RAISE EXCEPTION 'El mantenimiento ya no se puede programar.'; END IF;
  END IF;
  RETURN trabajo;
END;
$$;

CREATE FUNCTION public.inc_avanzar_mantenimiento(p_mantenimiento_id uuid, p_accion text, p_detalle text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE trabajo public.inc_mantenimientos%ROWTYPE; activo public.inc_activos_ti%ROWTYPE;
BEGIN
  SELECT a.* INTO activo FROM public.inc_activos_ti a JOIN public.inc_mantenimientos m ON m.activo_id = a.id
    WHERE m.id = p_mantenimiento_id FOR UPDATE OF a;
  IF NOT FOUND THEN RAISE EXCEPTION 'Mantenimiento no disponible.'; END IF;
  SELECT * INTO trabajo FROM public.inc_mantenimientos WHERE id = p_mantenimiento_id FOR UPDATE;

  IF p_accion = 'CANCELAR' THEN
    IF NOT public.inc_puede_administrar_sucursal(trabajo.empresa_id,trabajo.sucursal_id)
      OR trabajo.estado NOT IN ('PENDIENTE','PROGRAMADO') THEN
      RAISE EXCEPTION 'No se puede cancelar este mantenimiento.';
    END IF;
    UPDATE public.inc_mantenimientos SET estado = 'CANCELADO', detalle_cierre = nullif(btrim(p_detalle),'') WHERE id = trabajo.id;
    IF trabajo.estado_previo IS NOT NULL AND activo.estado = 'En reparación' THEN
      UPDATE public.inc_activos_ti SET estado = trabajo.estado_previo, actualizado_en = now() WHERE id = activo.id;
    END IF;
    RETURN;
  END IF;

  IF public.inc_rol_actual() IS DISTINCT FROM 'TECNICO' OR trabajo.tecnico_id IS DISTINCT FROM auth.uid()
    OR trabajo.empresa_id IS DISTINCT FROM public.inc_empresa_actual()
    OR trabajo.sucursal_id IS DISTINCT FROM public.inc_sucursal_actual() THEN
    RAISE EXCEPTION 'Solo el técnico activo asignado puede atender este mantenimiento.';
  END IF;

  IF p_accion = 'INICIAR' AND trabajo.estado = 'PROGRAMADO' THEN
    IF activo.estado = 'Retirado' THEN RAISE EXCEPTION 'El activo está dado de baja.'; END IF;
    IF EXISTS (SELECT 1 FROM public.inc_mantenimientos m WHERE m.id <> trabajo.id AND m.estado = 'EN_CURSO'
               AND (m.activo_id = activo.id OR m.tecnico_id = auth.uid())) THEN
      RAISE EXCEPTION 'Ya existe un mantenimiento en curso para el activo o el técnico.';
    END IF;
    IF activo.estado = 'En reparación' AND EXISTS (
      SELECT 1 FROM public.inc_mantenimientos m WHERE m.activo_id = activo.id AND m.id <> trabajo.id
        AND (m.estado = 'PENDIENTE' OR (m.estado = 'PROGRAMADO' AND m.estado_previo IS NOT NULL))
    ) THEN RAISE EXCEPTION 'El activo tiene otro mantenimiento abierto.'; END IF;
    UPDATE public.inc_mantenimientos SET estado = 'EN_CURSO', inicio_real = now(),
      estado_previo = coalesce(estado_previo, activo.estado) WHERE id = trabajo.id;
    UPDATE public.inc_activos_ti SET estado = 'En reparación', actualizado_en = now() WHERE id = activo.id;
  ELSIF p_accion = 'FINALIZAR' AND trabajo.estado = 'EN_CURSO' THEN
    IF btrim(coalesce(p_detalle,'')) = '' THEN RAISE EXCEPTION 'Describe el trabajo realizado.'; END IF;
    UPDATE public.inc_mantenimientos SET estado = 'FINALIZADO', fin_real = now(),
      detalle_cierre = btrim(p_detalle) WHERE id = trabajo.id;
    UPDATE public.inc_activos_ti SET estado = 'Activo', actualizado_en = now() WHERE id = activo.id;
  ELSE
    RAISE EXCEPTION 'La acción no corresponde al estado actual del mantenimiento.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.inc_sincronizar_mantenimiento_activo() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inc_tecnicos_mantenimiento(uuid,timestamptz,timestamptz,uuid),
 public.inc_programar_mantenimiento(uuid,text,timestamptz,timestamptz,integer,uuid,uuid),
 public.inc_avanzar_mantenimiento(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_tecnicos_mantenimiento(uuid,timestamptz,timestamptz,uuid),
 public.inc_programar_mantenimiento(uuid,text,timestamptz,timestamptz,integer,uuid,uuid),
 public.inc_avanzar_mantenimiento(uuid,text,text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
