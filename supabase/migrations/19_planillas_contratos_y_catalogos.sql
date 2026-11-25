-- Fase 1: configuración laboral. Ejecutar primero en una base de desarrollo.
BEGIN;
CREATE TABLE public.planilla_contratos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  colaborador_id uuid NOT NULL REFERENCES public.perfiles(id) ON DELETE RESTRICT,
  fecha_inicio date NOT NULL,
  fecha_fin date,
  tipo_contrato text NOT NULL CHECK (tipo_contrato IN ('INDETERMINADO','PLAZO_FIJO','OTRO')),
  regimen_laboral text NOT NULL CHECK (regimen_laboral IN ('GENERAL','MICROEMPRESA','PEQUENA_EMPRESA','OTRO')),
  sueldo_basico numeric(12,2) NOT NULL CHECK (sueldo_basico > 0 AND sueldo_basico <> 'NaN'::numeric),
  horas_semanales numeric(5,2) NOT NULL CHECK (horas_semanales > 0 AND horas_semanales <= 48),
  regimen_pensionario text NOT NULL CHECK (regimen_pensionario IN ('ONP','AFP','OTRO')),
  afp text,
  asignacion_familiar boolean NOT NULL DEFAULT false,
  creado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CHECK (fecha_fin IS NULL OR fecha_fin >= fecha_inicio),
  CHECK (tipo_contrato <> 'PLAZO_FIJO' OR fecha_fin IS NOT NULL),
  CHECK ((regimen_pensionario = 'AFP' AND afp IS NOT NULL AND btrim(afp) <> '') OR (regimen_pensionario <> 'AFP' AND afp IS NULL))
);
CREATE INDEX idx_planilla_contratos_colaborador ON public.planilla_contratos(colaborador_id, fecha_inicio);
ALTER TABLE public.planilla_contratos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planilla_contratos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.planilla_contratos TO authenticated;
CREATE POLICY pol_planilla_contratos_select ON public.planilla_contratos FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));

-- Consulta mínima de perfiles, sin ampliar las políticas de la tabla original.
CREATE FUNCTION public.rpc_planilla_personal()
RETURNS TABLE(id uuid, nombre_completo text, cargo text, activo boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas')) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT p.id, p.nombre_completo, p.cargo, p.activo FROM public.perfiles p
  WHERE p.activo OR EXISTS (SELECT 1 FROM public.planilla_contratos c WHERE c.colaborador_id = p.id)
  ORDER BY p.nombre_completo;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_personal() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_personal() TO authenticated;

CREATE FUNCTION public.rpc_planilla_registrar_contrato(
  p_colaborador_id uuid, p_fecha_inicio date, p_fecha_fin date,
  p_tipo_contrato text, p_regimen_laboral text, p_sueldo_basico numeric,
  p_horas_semanales numeric, p_regimen_pensionario text, p_afp text,
  p_asignacion_familiar boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas')) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE = '42501';
  END IF;
  -- Serializa cambios laborales por colaborador.
  PERFORM 1 FROM public.perfiles WHERE id = p_colaborador_id AND activo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El colaborador no existe o su cuenta está inactiva'; END IF;
  IF p_fecha_inicio IS NULL OR (p_fecha_fin IS NOT NULL AND p_fecha_fin < p_fecha_inicio) THEN
    RAISE EXCEPTION 'Fechas de contrato no válidas';
  END IF;
  IF EXISTS (SELECT 1 FROM public.planilla_contratos c WHERE c.colaborador_id = p_colaborador_id
    AND daterange(c.fecha_inicio,c.fecha_fin,'[]') && daterange(p_fecha_inicio,p_fecha_fin,'[]')) THEN
    RAISE EXCEPTION 'El contrato coincide con otro periodo laboral registrado';
  END IF;
  INSERT INTO public.planilla_contratos(colaborador_id,fecha_inicio,fecha_fin,tipo_contrato,regimen_laboral,sueldo_basico,horas_semanales,regimen_pensionario,afp,asignacion_familiar,creado_por)
  VALUES(p_colaborador_id,p_fecha_inicio,p_fecha_fin,p_tipo_contrato,p_regimen_laboral,p_sueldo_basico,p_horas_semanales,p_regimen_pensionario,
    CASE WHEN p_regimen_pensionario = 'AFP' THEN NULLIF(btrim(p_afp),'') ELSE NULL END,p_asignacion_familiar,auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_registrar_contrato(uuid,date,date,text,text,numeric,numeric,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_registrar_contrato(uuid,date,date,text,text,numeric,numeric,text,text,boolean) TO authenticated;

CREATE FUNCTION public.rpc_planilla_cerrar_contrato(p_id uuid,p_fecha_fin date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_colaborador uuid;
BEGIN
  IF NOT (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas')) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE = '42501';
  END IF;
  SELECT colaborador_id INTO v_colaborador FROM public.planilla_contratos WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contrato inexistente'; END IF;
  PERFORM 1 FROM public.perfiles WHERE id = v_colaborador FOR UPDATE;
  UPDATE public.planilla_contratos SET fecha_fin = p_fecha_fin WHERE id = p_id
    AND p_fecha_fin >= fecha_inicio AND (fecha_fin IS NULL OR p_fecha_fin < fecha_fin);
  IF NOT FOUND THEN RAISE EXCEPTION 'La fecha de cierre debe ser válida y no puede ampliar el contrato'; END IF;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_cerrar_contrato(uuid,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_cerrar_contrato(uuid,date) TO authenticated;

-- Reutiliza la bitácora sin copiar montos salariales ni datos pensionarios.
CREATE FUNCTION public.fn_planilla_auditar_contrato() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.bitacora(usuario_id,usuario_nombre,accion,tabla,registro_id,valor_anterior,valor_nuevo)
  VALUES(auth.uid(),COALESCE((SELECT nombre_completo FROM public.perfiles WHERE id = auth.uid()),'Sistema / SQL'),TG_OP,TG_TABLE_NAME,NEW.id::text,
    CASE WHEN TG_OP = 'UPDATE' THEN jsonb_build_object('fecha_fin',OLD.fecha_fin) ELSE NULL END,
    jsonb_build_object('colaborador_id',NEW.colaborador_id,'fecha_inicio',NEW.fecha_inicio,'fecha_fin',NEW.fecha_fin));
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.fn_planilla_auditar_contrato() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_planilla_auditar_contrato AFTER INSERT OR UPDATE ON public.planilla_contratos
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_contrato();
COMMIT;
