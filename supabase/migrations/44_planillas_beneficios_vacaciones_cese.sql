-- Fase 9. Pago de gratificaciones y depósito de CTS, control de vacaciones y liquidación por cese.
-- Reglas por régimen (TUO Ley MYPE D.S. 013-2013-PRODUCE; D.S. 003-97-TR art. 34 y 38; D.Leg. 713; D.S. 001-97-TR):
--   GENERAL:          indemnización 1.5 remuneraciones por año (fracciones por dozavos), tope 12 remuneraciones.
--   PEQUENA_EMPRESA:  indemnización 20 remuneraciones diarias por año, tope 120 remuneraciones diarias.
--   MICROEMPRESA:     indemnización 10 remuneraciones diarias por año, tope 90 remuneraciones diarias.
-- Aplicar después de la migración 43.
BEGIN;

-- 1. Estado de pago de los beneficios (la gratificación pagada aparece en la boleta del mes).
ALTER TABLE public.planilla_beneficios
  ADD COLUMN estado text NOT NULL DEFAULT 'ESTIMADO' CHECK (estado IN ('ESTIMADO','PAGADO')),
  ADD COLUMN fecha_pago date,
  ADD COLUMN banco text,
  ADD COLUMN constancia text,
  ADD COLUMN mes_boleta date;

CREATE FUNCTION public.fn_planilla_beneficio_pagado_inmutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF OLD.estado='PAGADO' AND (NEW.entradas IS DISTINCT FROM OLD.entradas OR NEW.resultado IS DISTINCT FROM OLD.resultado OR NEW.estado<>'PAGADO') THEN
    RAISE EXCEPTION 'El beneficio ya fue pagado o depositado; no se puede recalcular';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_planilla_beneficio_pagado BEFORE UPDATE ON public.planilla_beneficios
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_beneficio_pagado_inmutable();

CREATE FUNCTION public.rpc_planilla_registrar_pago_beneficio(p_id uuid, p_fecha date, p_banco text, p_constancia text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE b public.planilla_beneficios%ROWTYPE;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  SELECT * INTO b FROM public.planilla_beneficios WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR b.estado='PAGADO' THEN RAISE EXCEPTION 'Beneficio no disponible o ya pagado'; END IF;
  IF p_fecha IS NULL OR p_fecha > CURRENT_DATE + 31 THEN RAISE EXCEPTION 'Indica la fecha de pago o depósito'; END IF;
  IF b.tipo='CTS' AND (COALESCE(btrim(p_banco),'')='' OR COALESCE(btrim(p_constancia),'')='') THEN
    RAISE EXCEPTION 'Para la CTS indica el banco depositario y el número de constancia';
  END IF;
  UPDATE public.planilla_beneficios SET estado='PAGADO', fecha_pago=p_fecha, banco=NULLIF(btrim(p_banco),''),
    constancia=NULLIF(btrim(p_constancia),''), mes_boleta=date_trunc('month',p_fecha)::date WHERE id=p_id;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_registrar_pago_beneficio(uuid,date,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_registrar_pago_beneficio(uuid,date,text,text) TO authenticated;

-- 2. Goce de vacaciones (días calendario).
CREATE TABLE public.planilla_vacaciones_goce (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.planilla_contratos(id) ON DELETE RESTRICT,
  desde date NOT NULL,
  hasta date NOT NULL,
  dias integer GENERATED ALWAYS AS (hasta - desde + 1) STORED,
  observacion text,
  anulado boolean NOT NULL DEFAULT false,
  creado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CHECK (hasta >= desde AND hasta - desde < 60)
);
ALTER TABLE public.planilla_vacaciones_goce ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planilla_vacaciones_goce FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.planilla_vacaciones_goce TO authenticated;
CREATE POLICY pol_planilla_vacaciones_goce ON public.planilla_vacaciones_goce FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE TRIGGER trg_planilla_vacaciones_goce_audit AFTER INSERT OR UPDATE ON public.planilla_vacaciones_goce
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();

CREATE FUNCTION public.rpc_planilla_registrar_vacaciones(p_contrato uuid, p_desde date, p_hasta date, p_observacion text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE c public.planilla_contratos%ROWTYPE; v uuid;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  SELECT * INTO c FROM public.planilla_contratos WHERE id=p_contrato;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contrato no encontrado'; END IF;
  IF p_desde IS NULL OR p_hasta IS NULL OR p_hasta<p_desde OR p_desde<c.fecha_inicio OR (c.fecha_fin IS NOT NULL AND p_hasta>c.fecha_fin) THEN
    RAISE EXCEPTION 'Fechas fuera del contrato';
  END IF;
  IF EXISTS (SELECT 1 FROM public.planilla_vacaciones_goce g WHERE g.contrato_id=p_contrato AND NOT g.anulado AND g.desde<=p_hasta AND g.hasta>=p_desde) THEN
    RAISE EXCEPTION 'Ya hay vacaciones registradas en esas fechas';
  END IF;
  INSERT INTO public.planilla_vacaciones_goce(contrato_id,desde,hasta,observacion,creado_por)
  VALUES (p_contrato,p_desde,p_hasta,NULLIF(btrim(p_observacion),''),auth.uid()) RETURNING id INTO v;
  RETURN v;
END; $$;

CREATE FUNCTION public.rpc_planilla_anular_vacaciones(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  UPDATE public.planilla_vacaciones_goce SET anulado=true WHERE id=p_id AND NOT anulado;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro no disponible'; END IF;
END; $$;

-- 3. Liquidación de beneficios sociales por cese.
CREATE TABLE public.planilla_ceses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL UNIQUE REFERENCES public.planilla_contratos(id) ON DELETE RESTRICT,
  fecha_cese date NOT NULL,
  motivo text NOT NULL CHECK (motivo IN ('RENUNCIA','DESPIDO_ARBITRARIO','TERMINO_CONTRATO','MUTUO_DISENSO','FALTA_GRAVE','OTRO')),
  entradas jsonb NOT NULL,
  resultado jsonb NOT NULL,
  actualizado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.planilla_ceses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planilla_ceses FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.planilla_ceses TO authenticated;
CREATE POLICY pol_planilla_ceses ON public.planilla_ceses FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE TRIGGER trg_planilla_ceses_audit AFTER INSERT OR UPDATE ON public.planilla_ceses
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();

CREATE FUNCTION public.rpc_planilla_liquidacion_cese(p_contrato uuid, p_fecha date, p_motivo text, p_entrada jsonb, p_guardar boolean DEFAULT false, p_huella text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE c public.planilla_contratos%ROWTYPE; base numeric; ug numeric; mc numeric; dc numeric; mg numeric; tasa numeric; vp numeric; mv numeric; dv numeric;
  anos numeric; meses numeric; oi numeric; od numeric; f_cts numeric; f_grati numeric; dias_vac numeric;
  cts numeric; grati numeric; bono numeric; vac_p numeric; vac_t numeric; indem numeric:=0; total numeric; h text; r jsonb; anterior timestamptz;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  SELECT * INTO c FROM public.planilla_contratos WHERE id=p_contrato;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contrato no encontrado'; END IF;
  IF c.regimen_laboral NOT IN ('GENERAL','PEQUENA_EMPRESA','MICROEMPRESA') THEN RAISE EXCEPTION 'Este régimen requiere cálculo especializado'; END IF;
  IF p_fecha IS NULL OR p_fecha<c.fecha_inicio OR (c.fecha_fin IS NOT NULL AND p_fecha>c.fecha_fin) THEN RAISE EXCEPTION 'La fecha de cese debe estar dentro del contrato'; END IF;
  IF p_motivo IS NULL OR p_motivo NOT IN ('RENUNCIA','DESPIDO_ARBITRARIO','TERMINO_CONTRATO','MUTUO_DISENSO','FALTA_GRAVE','OTRO') THEN RAISE EXCEPTION 'Motivo inválido'; END IF;
  IF p_entrada->'verificado' IS DISTINCT FROM 'true'::jsonb OR COALESCE(length(btrim(p_entrada->>'sustento')),0) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Confirma la revisión de los datos e indica el sustento';
  END IF;
  base:=public.fn_planilla_numero(p_entrada,'base',10000000);
  ug:=public.fn_planilla_numero(p_entrada,'ultima_grati',10000000);
  mc:=public.fn_planilla_numero(p_entrada,'meses_cts',6); dc:=public.fn_planilla_numero(p_entrada,'dias_cts',29);
  mg:=public.fn_planilla_numero(p_entrada,'meses_grati',6); tasa:=public.fn_planilla_numero(p_entrada,'tasa_bono',9);
  vp:=public.fn_planilla_numero(p_entrada,'dias_vac_pendientes',365);
  mv:=public.fn_planilla_numero(p_entrada,'meses_vac_truncos',11); dv:=public.fn_planilla_numero(p_entrada,'dias_vac_truncos',29);
  anos:=public.fn_planilla_numero(p_entrada,'anos_servicio',60); meses:=public.fn_planilla_numero(p_entrada,'meses_servicio',11);
  oi:=public.fn_planilla_numero(p_entrada,'otros_ingresos',10000000); od:=public.fn_planilla_numero(p_entrada,'otros_descuentos',10000000);
  IF tasa NOT IN (9,6.75) THEN RAISE EXCEPTION 'La bonificación extraordinaria es 9 %% (EsSalud) o 6.75 %% (EPS)'; END IF;
  f_cts:=CASE c.regimen_laboral WHEN 'PEQUENA_EMPRESA' THEN 0.5 WHEN 'MICROEMPRESA' THEN 0 ELSE 1 END;
  f_grati:=f_cts;
  dias_vac:=CASE WHEN c.regimen_laboral='GENERAL' THEN 30 ELSE 15 END;
  -- CTS trunca: (remuneración + 1/6 de la última gratificación) por meses y días computables.
  cts:=round((base+ug/6)*(mc/12+dc/360)*f_cts,2);
  -- Gratificación trunca por meses calendario completos del semestre, más bonificación extraordinaria.
  grati:=round(base*mg/6*f_grati,2); bono:=round(grati*tasa/100,2);
  -- Vacaciones: días ganados y no gozados, y vacaciones truncas (por dozavos y treintavos).
  vac_p:=round(base/30*vp,2);
  vac_t:=round(base*(dias_vac/30)*(mv/12+dv/360),2);
  IF p_motivo='DESPIDO_ARBITRARIO' THEN
    indem:=CASE c.regimen_laboral
      WHEN 'GENERAL' THEN least(round(base*1.5*(anos+meses/12),2), round(base*12,2))
      WHEN 'PEQUENA_EMPRESA' THEN least(round(base/30*20*(anos+meses/12),2), round(base/30*120,2))
      ELSE least(round(base/30*10*(anos+meses/12),2), round(base/30*90,2)) END;
  END IF;
  total:=cts+grati+bono+vac_p+vac_t+indem+oi-od;
  IF total<0 THEN RAISE EXCEPTION 'Los descuentos exceden el total de la liquidación'; END IF;
  SELECT actualizado_en INTO anterior FROM public.planilla_ceses WHERE contrato_id=c.id;
  h:=md5(jsonb_build_array(to_jsonb(c),p_fecha,p_motivo,p_entrada,anterior)::text);
  r:=jsonb_build_object('regimen',c.regimen_laboral,'cts',cts,'gratificacion',grati,'bonificacion',bono,'vacaciones_pendientes',vac_p,
    'vacaciones_truncas',vac_t,'indemnizacion',indem,'otros_ingresos',oi,'otros_descuentos',od,'total',round(total,2),'huella',h);
  IF p_guardar THEN
    IF p_huella IS DISTINCT FROM h THEN RAISE EXCEPTION 'Los datos cambiaron. Calcula nuevamente'; END IF;
    INSERT INTO public.planilla_ceses(contrato_id,fecha_cese,motivo,entradas,resultado,actualizado_por)
    VALUES (c.id,p_fecha,p_motivo,p_entrada,r,auth.uid())
    ON CONFLICT (contrato_id) DO UPDATE SET fecha_cese=EXCLUDED.fecha_cese,motivo=EXCLUDED.motivo,entradas=EXCLUDED.entradas,
      resultado=EXCLUDED.resultado,actualizado_por=auth.uid(),actualizado_en=clock_timestamp();
  END IF;
  RETURN r;
END; $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['rpc_planilla_registrar_vacaciones(uuid,date,date,text)','rpc_planilla_anular_vacaciones(uuid)',
    'rpc_planilla_liquidacion_cese(uuid,date,text,jsonb,boolean,text)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.'||f||' FROM PUBLIC,anon,authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.'||f||' TO authenticated';
  END LOOP;
END $$;

COMMIT;
