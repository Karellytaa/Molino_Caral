-- Fase 5. Aplicar luego de 19-22, primero en desarrollo. No modifica registros históricos.
BEGIN;
CREATE TABLE public.planilla_parametros_mes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), mes date UNIQUE NOT NULL CHECK(extract(day FROM mes)=1),
 parametros jsonb NOT NULL, fuente text NOT NULL CHECK(length(btrim(fuente)) BETWEEN 1 AND 300),
 actualizado_en timestamptz NOT NULL DEFAULT now(), actualizado_por uuid REFERENCES public.perfiles(id)
);
CREATE TABLE public.planilla_beneficios (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contrato_id uuid NOT NULL REFERENCES public.planilla_contratos(id) ON DELETE RESTRICT,
 tipo text NOT NULL CHECK(tipo IN ('CTS','GRATIFICACION','VACACIONES')), corte date NOT NULL,
 entradas jsonb NOT NULL, resultado jsonb NOT NULL, actualizado_en timestamptz NOT NULL DEFAULT now(),
 actualizado_por uuid REFERENCES public.perfiles(id), UNIQUE(contrato_id,tipo,corte)
);
ALTER TABLE public.planilla_parametros_mes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planilla_beneficios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planilla_parametros_mes,public.planilla_beneficios FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.planilla_parametros_mes,public.planilla_beneficios TO authenticated;
CREATE POLICY pol_planilla_parametros_mes ON public.planilla_parametros_mes FOR SELECT TO authenticated USING(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE POLICY pol_planilla_beneficios ON public.planilla_beneficios FOR SELECT TO authenticated USING(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE TRIGGER trg_planilla_parametros_audit AFTER INSERT OR UPDATE ON public.planilla_parametros_mes FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();
CREATE TRIGGER trg_planilla_beneficios_audit AFTER INSERT OR UPDATE ON public.planilla_beneficios FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();

CREATE FUNCTION public.rpc_planilla_configurar_mes(p_mes date,p_parametros jsonb,p_fuente text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE k text; v numeric;
BEGIN
 IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN RAISE EXCEPTION 'Acceso no autorizado' USING ERRCODE='42501'; END IF;
 IF p_mes IS NULL OR extract(day FROM p_mes)<>1 OR p_mes>date_trunc('month',now() AT TIME ZONE 'America/Lima')::date OR coalesce(length(btrim(p_fuente)),0) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Verifica periodo y fuente oficial'; END IF;
 FOREACH k IN ARRAY ARRAY['onp','afp','seguro','essalud','Habitat','Integra','Prima','Profuturo'] LOOP
  v:=public.fn_planilla_numero(p_parametros,k,100);
 END LOOP;
 FOREACH k IN ARRAY ARRAY['tope_seguro','minimo_essalud','asignacion'] LOOP
  v:=public.fn_planilla_numero(p_parametros,k,10000000);
 END LOOP;
 IF (p_parametros->>'tope_seguro')::numeric<=0 OR (p_parametros->>'minimo_essalud')::numeric<=0 OR (p_parametros->>'onp')::numeric<=0 OR (p_parametros->>'afp')::numeric<=0 OR (p_parametros->>'essalud')::numeric<=0 OR (p_parametros->>'seguro')::numeric<=0 THEN RAISE EXCEPTION 'Verifica las tasas, tope y mínimo positivos'; END IF;
 INSERT INTO public.planilla_parametros_mes(mes,parametros,fuente,actualizado_por) VALUES(p_mes,p_parametros,btrim(p_fuente),auth.uid())
 ON CONFLICT(mes) DO UPDATE SET parametros=EXCLUDED.parametros,fuente=EXCLUDED.fuente,actualizado_por=auth.uid(),actualizado_en=clock_timestamp();
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_configurar_mes(date,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_configurar_mes(date,jsonb,text) TO authenticated;

-- Flujo común: régimen general, un contrato por mes, bases afectas comunes y jornada uniforme.
-- Los días equivalentes y las excepciones se confirman; no se infieren faltas de días sin registro.
CREATE FUNCTION public.rpc_planilla_proceso_auto(p_mes date,p_contrato uuid,p_entrada jsonb,p_guardar boolean DEFAULT false,p_huella text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE f jsonb; c public.planilla_contratos%ROWTYPE; cfg public.planilla_parametros_mes%ROWTYPE; imp jsonb; par jsonb; r jsonb; prev jsonb;
 dias numeric; horas numeric; valor_dia numeric; valor_hora numeric; bonos numeric; familiar numeric; renta numeric; otros numeric; aportes numeric; base numeric; be numeric; bp numeric; bs numeric; tp numeric; ts numeric; tc numeric; te numeric; modalidad text; h text; id_det uuid; resultado jsonb; sustento text;
BEGIN
 IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN RAISE EXCEPTION 'Acceso no autorizado' USING ERRCODE='42501'; END IF;
 SELECT * INTO cfg FROM public.planilla_parametros_mes WHERE mes=p_mes FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Configura los parámetros legales del mes primero'; END IF;
 SELECT * INTO c FROM public.planilla_contratos WHERE id=p_contrato;
 SELECT x.fuente INTO f FROM public.rpc_planilla_previsualizar_mes(p_mes) x WHERE x.contrato_id=p_contrato;
 IF NOT FOUND OR c.regimen_laboral<>'GENERAL' OR c.regimen_pensionario NOT IN ('AFP','ONP') THEN RAISE EXCEPTION 'Utiliza la revisión manual: contrato o régimen no soportado'; END IF;
 IF (SELECT count(*) FROM public.rpc_planilla_previsualizar_mes(p_mes) x WHERE x.colaborador_id=c.colaborador_id)<>1 THEN RAISE EXCEPTION 'Varios contratos en el mes: requiere revisión manual'; END IF;
 IF p_entrada->'verificado' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Confirma asistencia completa, días, bases afectas y excepciones'; END IF;
 IF c.regimen_pensionario='AFP' AND coalesce(c.afp,'') NOT IN ('Habitat','Integra','Prima','Profuturo') THEN RAISE EXCEPTION 'Corrige la AFP en el contrato'; END IF;
 dias:=public.fn_planilla_numero(p_entrada,'dias',30); horas:=public.fn_planilla_numero(p_entrada,'horas',24);
 IF dias>least(30,(f->>'dias_calendario')::numeric) AND NOT ((f->>'inicio')::date=p_mes AND (f->>'fin')::date=(p_mes+interval '1 month - 1 day')::date) THEN RAISE EXCEPTION 'Días equivalentes exceden el periodo del contrato'; END IF;
 IF horas<=0 THEN RAISE EXCEPTION 'Jornada ordinaria debe ser positiva'; END IF;
 IF EXISTS(SELECT 1 FROM public.planilla_asistencias a WHERE a.contrato_id=c.id AND a.fecha>=p_mes AND a.fecha<(p_mes+interval '1 month')::date AND a.tipo_dia='LABORABLE' AND a.minutos_programados>0 AND a.minutos_programados<>round(horas*60)) THEN RAISE EXCEPTION 'Hay jornadas programadas distintas: usa revisión manual'; END IF;
 IF EXISTS(SELECT 1 FROM public.planilla_asistencias a WHERE a.contrato_id=c.id AND a.fecha>=p_mes AND a.fecha<(p_mes+interval '1 month')::date AND a.tipo_dia='LABORABLE' AND a.estado='PRESENTE' AND greatest(0,a.minutos_trabajados-a.minutos_programados)>coalesce((SELECT sum(i.minutos) FROM public.planilla_incidencias i WHERE i.asistencia_id=a.id AND i.tipo='HORAS_EXTRA' AND i.estado='APROBADA'),0)) THEN RAISE EXCEPTION 'Hay sobretiempo sin resolver. Revisa las incidencias o usa la revisión manual justificada'; END IF;
 bonos:=public.fn_planilla_numero(p_entrada,'bonos',10000000); familiar:=public.fn_planilla_numero(p_entrada,'familiar',10000000);
 IF NOT c.asignacion_familiar AND familiar<>0 THEN RAISE EXCEPTION 'Verifica la asignación familiar en el contrato'; END IF;
 renta:=public.fn_planilla_numero(p_entrada,'renta',10000000); otros:=public.fn_planilla_numero(p_entrada,'otros',10000000); aportes:=public.fn_planilla_numero(p_entrada,'aportes',10000000);
 IF bonos<>round(bonos,2) OR familiar<>round(familiar,2) OR renta<>round(renta,2) OR otros<>round(otros,2) OR aportes<>round(aportes,2) THEN RAISE EXCEPTION 'Importes monetarios: máximo dos decimales'; END IF;
 modalidad:=CASE WHEN c.regimen_pensionario='ONP' THEN 'NO_APLICA' ELSE p_entrada->>'modalidad' END;
 IF modalidad IS NULL OR modalidad NOT IN ('FLUJO','SALDO','NO_APLICA') OR (c.regimen_pensionario='AFP' AND modalidad='NO_APLICA') THEN RAISE EXCEPTION 'Selecciona la modalidad AFP real'; END IF;
 -- Se considera la asignación mensual y otros conceptos ordinarios afectos en la base horaria revisada.
 valor_dia:=c.sueldo_basico/30; valor_hora:=(c.sueldo_basico+public.fn_planilla_numero(p_entrada,'adicional_ordinario',10000000))/30/horas;
 imp:=public.rpc_planilla_sugerir_importes(p_mes,c.id,f,dias,valor_dia,valor_hora,25,35);
 base:=round((imp->>'ingreso_basico')::numeric+(imp->>'ingreso_extra')::numeric+bonos+familiar-(imp->>'descuento_asistencia')::numeric,2);
 IF base<0 THEN RAISE EXCEPTION 'Descuentos de asistencia exceden ingresos'; END IF;
 bp:=base; bs:=0; ts:=0; tc:=0;
 tp:=(cfg.parametros->>(CASE WHEN c.regimen_pensionario='ONP' THEN 'onp' ELSE 'afp' END))::numeric;
 IF c.regimen_pensionario='AFP' THEN bs:=least(bp,(cfg.parametros->>'tope_seguro')::numeric); ts:=(cfg.parametros->>'seguro')::numeric; IF modalidad='FLUJO' THEN tc:=(cfg.parametros->>c.afp)::numeric; END IF; END IF;
 be:=greatest(base,(cfg.parametros->>'minimo_essalud')::numeric); te:=(cfg.parametros->>'essalud')::numeric;
 sustento:=left('Proceso automático revisado. Fuente del mes: '||cfg.fuente,500);
 par:=jsonb_build_object('base_pension',bp,'base_seguro',bs,'base_essalud',be,'tasa_pension',tp,'tasa_seguro',ts,'tasa_comision',tc,'tasa_essalud',te,'quinta_categoria',renta,'otros_descuentos',otros,'otros_aportes',aportes,'modalidad',modalidad,'verificado',true,'sustento',sustento,'parametros_mes_id',cfg.id,'parametros_mes_actualizado_en',cfg.actualizado_en,'entrada_auto',p_entrada);
 r:=jsonb_build_object('basico',(imp->>'ingreso_basico')::numeric,'extra',(imp->>'ingreso_extra')::numeric,'bonificaciones',bonos+familiar,'descuento_asistencia',(imp->>'descuento_asistencia')::numeric,'subtotal',base,'pension',round(bp*tp/100,2),'seguro',round(bs*ts/100,2),'comision',round(bp*tc/100,2),'quinta',renta,'otros',otros,'essalud',round(be*te/100,2),'otros_aportes',aportes,'neto',base-round(bp*tp/100,2)-round(bs*ts/100,2)-round(bp*tc/100,2)-renta-otros,'costo',base+round(be*te/100,2)+aportes,'base_pension',bp,'base_essalud',be);
 IF (r->>'neto')::numeric<0 THEN RAISE EXCEPTION 'Descuentos exceden subtotal'; END IF;
 SELECT jsonb_build_array(d.actualizado_en,l.actualizado_en) INTO prev FROM public.planilla_detalle d JOIN public.planilla_periodos p ON p.id=d.periodo_id LEFT JOIN public.planilla_liquidaciones l ON l.detalle_id=d.id WHERE p.mes=p_mes AND d.contrato_id=c.id;
 h:=md5(jsonb_build_array(f,cfg.actualizado_en,p_entrada,prev)::text);
 IF p_guardar THEN
  IF p_huella IS DISTINCT FROM h THEN RAISE EXCEPTION 'Cambió el periodo, contrato o cálculo previo. Vuelve a previsualizar'; END IF;
  id_det:=public.rpc_planilla_guardar_borrador(p_mes,c.id,f,(r->>'basico')::numeric,(r->>'extra')::numeric,bonos+familiar,(r->>'descuento_asistencia')::numeric,sustento);
  resultado:=public.rpc_planilla_liquidar(id_det,par,false,NULL);
  PERFORM public.rpc_planilla_liquidar(id_det,par,true,resultado->>'huella');
 END IF;
 RETURN r||jsonb_build_object('huella',h,'existente',prev IS NOT NULL);
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_proceso_auto(date,uuid,jsonb,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_proceso_auto(date,uuid,jsonb,boolean,text) TO authenticated;

-- Estimaciones independientes; nunca se incorporan automáticamente a una remuneración ni se declaran pagadas.
CREATE FUNCTION public.rpc_planilla_beneficio(p_contrato uuid,p_tipo text,p_corte date,p_entrada jsonb,p_guardar boolean DEFAULT false,p_huella text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE c public.planilla_contratos%ROWTYPE; base numeric; meses numeric; dias numeric; grati numeric; tasa numeric; tomado numeric; derecho numeric; monto numeric; bono numeric:=0; saldo numeric:=0; r jsonb; h text; fuente text; anterior timestamptz;
BEGIN
 IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN RAISE EXCEPTION 'Acceso no autorizado' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.planilla_contratos WHERE id=p_contrato;
 IF NOT FOUND OR c.regimen_laboral<>'GENERAL' THEN RAISE EXCEPTION 'Estimaciones disponibles solo para régimen general'; END IF;
 IF p_corte IS NULL OR p_corte>(now() AT TIME ZONE 'America/Lima')::date OR p_corte<c.fecha_inicio OR (c.fecha_fin IS NOT NULL AND p_corte>c.fecha_fin) OR p_tipo IS NULL OR p_tipo NOT IN ('CTS','GRATIFICACION','VACACIONES') THEN RAISE EXCEPTION 'Revisa el corte y tipo de beneficio'; END IF;
 IF p_entrada->'verificado' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Confirma elegibilidad y datos computables'; END IF;
 fuente:=btrim(p_entrada->>'sustento'); IF coalesce(length(fuente),0) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Indica sustento'; END IF;
 base:=public.fn_planilla_numero(p_entrada,'base',10000000);
 IF p_tipo='CTS' THEN
  meses:=public.fn_planilla_numero(p_entrada,'meses',6); dias:=public.fn_planilla_numero(p_entrada,'dias',29); grati:=public.fn_planilla_numero(p_entrada,'grati',10000000);
  IF meses<>trunc(meses) OR dias<>trunc(dias) OR meses*30+dias>180 THEN RAISE EXCEPTION 'Máximo seis meses computables'; END IF;
  monto:=round((base+grati/6)*(meses/12+dias/360),2);
 ELSIF p_tipo='GRATIFICACION' THEN
  meses:=public.fn_planilla_numero(p_entrada,'meses',6); tasa:=public.fn_planilla_numero(p_entrada,'tasa',9);
  IF meses<>trunc(meses) OR tasa NOT IN (9,6.75) THEN RAISE EXCEPTION 'Revisa meses completos y cobertura de salud'; END IF;
  monto:=round(base*meses/6,2); bono:=round(monto*tasa/100,2);
 ELSE
  derecho:=public.fn_planilla_numero(p_entrada,'derecho',365); tomado:=public.fn_planilla_numero(p_entrada,'tomado',365);
  IF tomado>derecho THEN RAISE EXCEPTION 'Días gozados exceden el derecho confirmado'; END IF;
  saldo:=derecho-tomado; monto:=round(base*saldo/30,2);
 END IF;
 SELECT actualizado_en INTO anterior FROM public.planilla_beneficios WHERE contrato_id=c.id AND tipo=p_tipo AND corte=p_corte;
 h:=md5(jsonb_build_array(to_jsonb(c),p_tipo,p_corte,p_entrada,anterior)::text);
 r:=jsonb_build_object('monto',monto,'bonificacion',bono,'total',monto+bono,'saldo_dias',saldo,'huella',h);
 IF p_guardar THEN
  IF p_huella IS DISTINCT FROM h THEN RAISE EXCEPTION 'Los datos cambiaron. Calcula nuevamente'; END IF;
  INSERT INTO public.planilla_beneficios(contrato_id,tipo,corte,entradas,resultado,actualizado_por) VALUES(c.id,p_tipo,p_corte,p_entrada,r,auth.uid())
  ON CONFLICT(contrato_id,tipo,corte) DO UPDATE SET entradas=EXCLUDED.entradas,resultado=EXCLUDED.resultado,actualizado_por=auth.uid(),actualizado_en=clock_timestamp();
 END IF;
 RETURN r;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_beneficio(uuid,text,date,jsonb,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_beneficio(uuid,text,date,jsonb,boolean,text) TO authenticated;
COMMIT;
