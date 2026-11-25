-- Fase 3: borradores de remuneraciones. No son planillas aprobadas ni pagos.
-- Aplicar después de las migraciones 19 y 20, en un entorno autorizado.
BEGIN;
CREATE TABLE public.planilla_periodos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mes date NOT NULL UNIQUE CHECK (extract(day FROM mes)=1),
  estado text NOT NULL DEFAULT 'BORRADOR' CHECK (estado='BORRADOR'),
  creado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.planilla_detalle (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  periodo_id uuid NOT NULL REFERENCES public.planilla_periodos(id) ON DELETE RESTRICT,
  contrato_id uuid NOT NULL REFERENCES public.planilla_contratos(id) ON DELETE RESTRICT,
  fuente jsonb NOT NULL CHECK (jsonb_typeof(fuente)='object'),
  ingreso_basico numeric(12,2) NOT NULL CHECK (ingreso_basico BETWEEN 0 AND 9999999999.99),
  ingreso_extra numeric(12,2) NOT NULL CHECK (ingreso_extra BETWEEN 0 AND 9999999999.99),
  bonificaciones numeric(12,2) NOT NULL CHECK (bonificaciones BETWEEN 0 AND 9999999999.99),
  descuento_asistencia numeric(12,2) NOT NULL CHECK (descuento_asistencia BETWEEN 0 AND 9999999999.99),
  subtotal_ingresos numeric(14,2) GENERATED ALWAYS AS (ingreso_basico+ingreso_extra+bonificaciones) STORED,
  subtotal_antes_descuentos_legales numeric(14,2) GENERATED ALWAYS AS (ingreso_basico+ingreso_extra+bonificaciones-descuento_asistencia) STORED,
  sustento text NOT NULL CHECK (length(btrim(sustento)) BETWEEN 1 AND 500),
  actualizado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (periodo_id,contrato_id),
  CHECK (descuento_asistencia <= ingreso_basico+ingreso_extra+bonificaciones)
);
ALTER TABLE public.planilla_periodos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planilla_detalle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planilla_periodos, public.planilla_detalle FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.planilla_periodos, public.planilla_detalle TO authenticated;
CREATE POLICY pol_planilla_periodos_select ON public.planilla_periodos FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE POLICY pol_planilla_detalle_select ON public.planilla_detalle FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));

-- Una fila por contrato que intersecta el mes, incluso si no tiene asistencia.
-- No confunde días calendario con días remunerados. No deduce faltas no registradas.
CREATE FUNCTION public.rpc_planilla_previsualizar_mes(p_mes date)
RETURNS TABLE(contrato_id uuid,colaborador_id uuid,nombre text,fuente jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE='42501';
  END IF;
  IF p_mes IS NULL OR extract(day FROM p_mes)<>1 OR p_mes>date_trunc('month',now() AT TIME ZONE 'America/Lima')::date THEN
    RAISE EXCEPTION 'Selecciona el primer día de un mes actual o anterior';
  END IF;
  RETURN QUERY
  SELECT c.id,c.colaborador_id,p.nombre_completo,
    jsonb_build_object(
      'sueldo_basico',c.sueldo_basico,'regimen_laboral',c.regimen_laboral,
      'regimen_pensionario',c.regimen_pensionario,'afp',c.afp,'asignacion_familiar',c.asignacion_familiar,
      'inicio',greatest(c.fecha_inicio,p_mes),
      'fin',least(coalesce(c.fecha_fin,(p_mes+interval '1 month - 1 day')::date),(p_mes+interval '1 month - 1 day')::date),
      'dias_calendario',least(coalesce(c.fecha_fin,(p_mes+interval '1 month - 1 day')::date),(p_mes+interval '1 month - 1 day')::date)-greatest(c.fecha_inicio,p_mes)+1,
      'jornadas',a.jornadas,'presentes',a.presentes,'ausentes',a.ausentes,
      'minutos_trabajados',a.trabajados,'minutos_tardanza',a.tardanza,
      'minutos_extra_aprobados',a.extra,'minutos_ausencia_sin_goce',a.sin_goce,
      'pendientes',a.pendientes,'ausencias_sin_clasificar',a.sin_clasificar,
      'descansos_feriados_trabajados',a.especiales,'jornadas_extensas',a.extensas,
      'huella',md5(jsonb_build_array(to_jsonb(c),p.nombre_completo,a.huella)::text))
  FROM public.planilla_contratos c JOIN public.perfiles p ON p.id=c.colaborador_id
  CROSS JOIN LATERAL (
    SELECT count(*) AS jornadas,
      count(*) FILTER(WHERE j.estado='PRESENTE') AS presentes,
      count(*) FILTER(WHERE j.estado='AUSENTE') AS ausentes,
      coalesce(sum(j.minutos_trabajados),0) AS trabajados,
      coalesce(sum(j.minutos_tardanza),0) AS tardanza,
      coalesce(sum(i.extra),0) AS extra,coalesce(sum(i.sin_goce),0) AS sin_goce,
      coalesce(sum(i.pendientes),0) AS pendientes,
      count(*) FILTER(WHERE j.estado='AUSENTE' AND i.aprobadas=0) AS sin_clasificar,
      count(*) FILTER(WHERE j.tipo_dia<>'LABORABLE' AND j.estado='PRESENTE') AS especiales,
      count(*) FILTER(WHERE j.minutos_trabajados>720) AS extensas,
      coalesce(jsonb_agg(jsonb_build_array(to_jsonb(j),i.huella) ORDER BY j.id),'[]'::jsonb) AS huella
    FROM public.planilla_asistencias j
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(k.minutos) FILTER(WHERE k.estado='APROBADA' AND k.tipo='HORAS_EXTRA'),0) AS extra,
        coalesce(sum(k.minutos) FILTER(WHERE k.estado='APROBADA' AND k.tipo IN ('FALTA_INJUSTIFICADA','PERMISO_SIN_GOCE')),0) AS sin_goce,
        count(*) FILTER(WHERE k.estado='PENDIENTE') AS pendientes,
        count(*) FILTER(WHERE k.estado='APROBADA') AS aprobadas,
        coalesce(jsonb_agg(to_jsonb(k) ORDER BY k.id),'[]'::jsonb) AS huella
      FROM public.planilla_incidencias k WHERE k.asistencia_id=j.id
    ) i
    WHERE j.contrato_id=c.id AND j.fecha>=p_mes AND j.fecha<(p_mes+interval '1 month')::date
  ) a
  WHERE c.fecha_inicio<(p_mes+interval '1 month')::date AND (c.fecha_fin IS NULL OR c.fecha_fin>=p_mes)
  ORDER BY p.nombre_completo,c.fecha_inicio,c.id;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_previsualizar_mes(date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_previsualizar_mes(date) TO authenticated;

-- Guarda un borrador explícitamente revisado. La huella permite detectar fuentes desactualizadas.
CREATE FUNCTION public.rpc_planilla_guardar_borrador(p_mes date,p_contrato_id uuid,p_fuente jsonb,
  p_ingreso_basico numeric,p_ingreso_extra numeric,p_bonificaciones numeric,p_descuento_asistencia numeric,p_sustento text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_fuente jsonb; v_periodo uuid; v_id uuid;
BEGIN
  IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE='42501';
  END IF;
  SELECT r.fuente INTO v_fuente FROM public.rpc_planilla_previsualizar_mes(p_mes) r WHERE r.contrato_id=p_contrato_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contrato fuera del periodo'; END IF;
  IF v_fuente IS DISTINCT FROM p_fuente THEN RAISE EXCEPTION 'Los datos laborales cambiaron. Actualiza y revisa el borrador'; END IF;
  IF p_ingreso_basico IS NULL OR p_ingreso_extra IS NULL OR p_bonificaciones IS NULL OR p_descuento_asistencia IS NULL
    OR p_sustento IS NULL OR length(btrim(p_sustento)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Completa todos los importes y el sustento de revisión';
  END IF;
  IF (v_fuente->>'minutos_extra_aprobados')::bigint=0 AND p_ingreso_extra<>0 THEN
    RAISE EXCEPTION 'No existen horas extras aprobadas para este contrato y mes';
  END IF;
  INSERT INTO public.planilla_periodos(mes,creado_por) VALUES(p_mes,auth.uid()) ON CONFLICT (mes) DO NOTHING;
  SELECT id INTO v_periodo FROM public.planilla_periodos WHERE mes=p_mes FOR UPDATE;
  INSERT INTO public.planilla_detalle(periodo_id,contrato_id,fuente,ingreso_basico,ingreso_extra,bonificaciones,descuento_asistencia,sustento,actualizado_por)
  VALUES(v_periodo,p_contrato_id,v_fuente,p_ingreso_basico,p_ingreso_extra,p_bonificaciones,p_descuento_asistencia,btrim(p_sustento),auth.uid())
  ON CONFLICT(periodo_id,contrato_id) DO UPDATE SET fuente=EXCLUDED.fuente,ingreso_basico=EXCLUDED.ingreso_basico,
    ingreso_extra=EXCLUDED.ingreso_extra,bonificaciones=EXCLUDED.bonificaciones,descuento_asistencia=EXCLUDED.descuento_asistencia,
    sustento=EXCLUDED.sustento,actualizado_por=auth.uid(),actualizado_en=now()
  RETURNING id INTO v_id;
  RETURN v_id;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_guardar_borrador(date,uuid,jsonb,numeric,numeric,numeric,numeric,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_guardar_borrador(date,uuid,jsonb,numeric,numeric,numeric,numeric,text) TO authenticated;
CREATE TRIGGER trg_planilla_auditar_periodo AFTER INSERT OR UPDATE ON public.planilla_periodos
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();
CREATE TRIGGER trg_planilla_auditar_detalle AFTER INSERT OR UPDATE ON public.planilla_detalle
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();
COMMIT;
