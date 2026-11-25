-- Fase 2. Aplicar después de 19 en una base de desarrollo autorizada.
BEGIN;

CREATE TABLE public.planilla_asistencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.planilla_contratos(id) ON DELETE RESTRICT,
  fecha date NOT NULL,
  tipo_dia text NOT NULL CHECK (tipo_dia IN ('LABORABLE','DESCANSO','FERIADO')),
  estado text NOT NULL CHECK (estado IN ('PRESENTE','AUSENTE','NO_PROGRAMADO')),
  minutos_programados integer NOT NULL CHECK (minutos_programados BETWEEN 0 AND 1440),
  entrada time(0), salida time(0),
  salida_dia_siguiente boolean NOT NULL DEFAULT false,
  minutos_refrigerio integer NOT NULL DEFAULT 0 CHECK (minutos_refrigerio BETWEEN 0 AND 1440),
  minutos_tardanza integer NOT NULL DEFAULT 0 CHECK (minutos_tardanza BETWEEN 0 AND minutos_programados),
  minutos_trabajados integer GENERATED ALWAYS AS (
    CASE WHEN estado = 'PRESENTE' THEN
      (extract(epoch FROM (salida - entrada)) / 60)::integer
      + CASE WHEN salida_dia_siguiente THEN 1440 ELSE 0 END - minutos_refrigerio
    ELSE 0 END
  ) STORED,
  actualizado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contrato_id, fecha),
  CHECK ((tipo_dia = 'LABORABLE' AND minutos_programados > 0 AND estado <> 'NO_PROGRAMADO') OR
         (tipo_dia <> 'LABORABLE' AND minutos_programados = 0 AND estado <> 'AUSENTE')),
  CHECK ((estado = 'PRESENTE' AND entrada IS NOT NULL AND salida IS NOT NULL
    AND extract(second FROM entrada) = 0 AND extract(second FROM salida) = 0
    AND entrada < time '24:00' AND salida < time '24:00'
    AND minutos_trabajados > 0 AND minutos_trabajados + minutos_refrigerio <= 1440)
    OR (estado <> 'PRESENTE' AND entrada IS NULL AND salida IS NULL
      AND NOT salida_dia_siguiente AND minutos_refrigerio = 0 AND minutos_tardanza = 0))
);
CREATE INDEX idx_planilla_asistencias_fecha ON public.planilla_asistencias(fecha);

CREATE TABLE public.planilla_incidencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asistencia_id uuid NOT NULL REFERENCES public.planilla_asistencias(id) ON DELETE RESTRICT,
  tipo text NOT NULL CHECK (tipo IN ('HORAS_EXTRA','FALTA_INJUSTIFICADA','PERMISO_CON_GOCE','PERMISO_SIN_GOCE','DESCANSO_MEDICO','VACACIONES')),
  minutos integer NOT NULL CHECK (minutos BETWEEN 1 AND 1440),
  estado text NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','APROBADA','RECHAZADA')),
  registrado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  resuelto_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  resuelto_en timestamptz,
  CHECK ((estado = 'PENDIENTE' AND resuelto_en IS NULL) OR (estado <> 'PENDIENTE' AND resuelto_en IS NOT NULL))
);
-- Una incidencia activa por jornada. Rechazadas permanecen como historial.
CREATE UNIQUE INDEX idx_planilla_incidencia_activa ON public.planilla_incidencias(asistencia_id)
  WHERE estado IN ('PENDIENTE','APROBADA');
CREATE INDEX idx_planilla_incidencias_asistencia ON public.planilla_incidencias(asistencia_id);

ALTER TABLE public.planilla_asistencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planilla_incidencias ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planilla_asistencias, public.planilla_incidencias FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.planilla_asistencias, public.planilla_incidencias TO authenticated;
CREATE POLICY pol_planilla_asistencias_select ON public.planilla_asistencias FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE POLICY pol_planilla_incidencias_select ON public.planilla_incidencias FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));

-- Serializa con el registro/cierre de contratos de la fase 1.
CREATE FUNCTION public.rpc_planilla_guardar_asistencia(
  p_contrato_id uuid, p_fecha date, p_tipo_dia text, p_estado text,
  p_minutos_programados integer, p_entrada time, p_salida time,
  p_salida_dia_siguiente boolean, p_minutos_refrigerio integer, p_minutos_tardanza integer
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_colaborador uuid; v_id uuid;
BEGIN
  IF NOT (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas')) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE = '42501';
  END IF;
  IF p_fecha IS NULL OR p_fecha > (now() AT TIME ZONE 'America/Lima')::date THEN
    RAISE EXCEPTION 'La fecha de asistencia no puede ser futura';
  END IF;
  SELECT colaborador_id INTO v_colaborador FROM public.planilla_contratos WHERE id = p_contrato_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contrato inexistente'; END IF;
  PERFORM 1 FROM public.perfiles WHERE id = v_colaborador FOR UPDATE;
  PERFORM 1 FROM public.planilla_contratos WHERE id = p_contrato_id AND fecha_inicio <= p_fecha
    AND (fecha_fin IS NULL OR fecha_fin >= p_fecha) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El contrato no cubre la fecha seleccionada'; END IF;
  SELECT id INTO v_id FROM public.planilla_asistencias WHERE contrato_id = p_contrato_id AND fecha = p_fecha FOR UPDATE;
  IF v_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.planilla_incidencias WHERE asistencia_id = v_id AND estado <> 'RECHAZADA') THEN
    RAISE EXCEPTION 'La jornada tiene una incidencia pendiente o aprobada. No se puede modificar';
  END IF;
  INSERT INTO public.planilla_asistencias(contrato_id,fecha,tipo_dia,estado,minutos_programados,entrada,salida,salida_dia_siguiente,minutos_refrigerio,minutos_tardanza,actualizado_por)
  VALUES(p_contrato_id,p_fecha,p_tipo_dia,p_estado,p_minutos_programados,p_entrada,p_salida,p_salida_dia_siguiente,p_minutos_refrigerio,p_minutos_tardanza,auth.uid())
  ON CONFLICT (contrato_id,fecha) DO UPDATE SET tipo_dia=EXCLUDED.tipo_dia,estado=EXCLUDED.estado,
    minutos_programados=EXCLUDED.minutos_programados,entrada=EXCLUDED.entrada,salida=EXCLUDED.salida,
    salida_dia_siguiente=EXCLUDED.salida_dia_siguiente,minutos_refrigerio=EXCLUDED.minutos_refrigerio,
    minutos_tardanza=EXCLUDED.minutos_tardanza,actualizado_por=auth.uid(),actualizado_en=now()
  RETURNING id INTO v_id;
  RETURN v_id;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_guardar_asistencia(uuid,date,text,text,integer,time,time,boolean,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_guardar_asistencia(uuid,date,text,text,integer,time,time,boolean,integer,integer) TO authenticated;

CREATE FUNCTION public.rpc_planilla_registrar_incidencia(p_asistencia_id uuid,p_tipo text,p_minutos integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE a public.planilla_asistencias%ROWTYPE; v_id uuid;
BEGIN
  IF NOT (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas')) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM public.planilla_asistencias WHERE id = p_asistencia_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registra la asistencia antes de la incidencia'; END IF;
  IF p_minutos IS NULL OR p_minutos <= 0 THEN RAISE EXCEPTION 'Minutos no válidos'; END IF;
  IF p_tipo = 'HORAS_EXTRA' THEN
    IF a.estado <> 'PRESENTE' OR a.tipo_dia <> 'LABORABLE' OR p_minutos > greatest(0,a.minutos_trabajados-a.minutos_programados) THEN
      RAISE EXCEPTION 'El sobretiempo debe corresponder a minutos trabajados sobre la jornada programada en un día laborable';
    END IF;
  ELSE
    IF a.estado <> 'AUSENTE' OR p_minutos <> a.minutos_programados THEN
      RAISE EXCEPTION 'La incidencia de ausencia debe corresponder a toda la jornada programada';
    END IF;
  END IF;
  INSERT INTO public.planilla_incidencias(asistencia_id,tipo,minutos,registrado_por)
  VALUES(p_asistencia_id,p_tipo,p_minutos,auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_registrar_incidencia(uuid,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_registrar_incidencia(uuid,text,integer) TO authenticated;

CREATE FUNCTION public.rpc_planilla_resolver_incidencia(p_id uuid,p_estado text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT public.tiene_rol('gerente_general') THEN RAISE EXCEPTION 'Solo Gerencia General puede resolver incidencias' USING ERRCODE = '42501'; END IF;
  IF p_estado IS NULL OR p_estado NOT IN ('APROBADA','RECHAZADA') THEN RAISE EXCEPTION 'Estado no válido'; END IF;
  UPDATE public.planilla_incidencias SET estado=p_estado,resuelto_por=auth.uid(),resuelto_en=now()
  WHERE id=p_id AND estado='PENDIENTE';
  IF NOT FOUND THEN RAISE EXCEPTION 'Incidencia inexistente o ya resuelta'; END IF;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_resolver_incidencia(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_resolver_incidencia(uuid,text) TO authenticated;

-- Impide acortar contratos dejando asistencias fuera del periodo laboral.
CREATE FUNCTION public.fn_planilla_validar_fechas_asistencia() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.planilla_asistencias a WHERE a.contrato_id=OLD.id
    AND (a.fecha < NEW.fecha_inicio OR (NEW.fecha_fin IS NOT NULL AND a.fecha > NEW.fecha_fin))) THEN
    RAISE EXCEPTION 'No se puede dejar una asistencia fuera del periodo contractual';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.fn_planilla_validar_fechas_asistencia() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_planilla_validar_fechas_asistencia BEFORE UPDATE OF fecha_inicio,fecha_fin ON public.planilla_contratos
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_validar_fechas_asistencia();

-- Auditoría mínima, sin motivos médicos, horarios, salarios ni importes.
CREATE FUNCTION public.fn_planilla_auditar_asistencia() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.bitacora(usuario_id,usuario_nombre,accion,tabla,registro_id,valor_anterior,valor_nuevo)
  VALUES(auth.uid(),COALESCE((SELECT nombre_completo FROM public.perfiles WHERE id=auth.uid()),'Sistema / SQL'),
    TG_OP,TG_TABLE_NAME,NEW.id::text,NULL,NULL);
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.fn_planilla_auditar_asistencia() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_planilla_auditar_asistencia AFTER INSERT OR UPDATE ON public.planilla_asistencias
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();
CREATE TRIGGER trg_planilla_auditar_incidencia AFTER INSERT OR UPDATE ON public.planilla_incidencias
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();
COMMIT;
