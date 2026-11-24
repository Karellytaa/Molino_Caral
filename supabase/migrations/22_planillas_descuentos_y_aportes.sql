-- Fase 4. Liquidaciones PROVISIONALES sobre borradores revisados.
-- No ejecuta pagos, cierres, ni declaraciones PLAME. Probar en desarrollo.
BEGIN;
-- No modifica los contratos históricos inválidos. Exige el catálogo en futuras escrituras.
-- El trigger evita bloquear el cierre de contratos antiguos por una AFP inválida.
CREATE FUNCTION public.fn_planilla_validar_afp() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.regimen_pensionario='AFP' AND COALESCE(NEW.afp,'') NOT IN ('Habitat','Integra','Prima','Profuturo') THEN
    IF TG_OP='UPDATE' THEN
      IF NEW.afp IS NOT DISTINCT FROM OLD.afp AND NEW.regimen_pensionario=OLD.regimen_pensionario THEN RETURN NEW; END IF;
    END IF;
    RAISE EXCEPTION 'Selecciona una AFP válida';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_planilla_validar_afp BEFORE INSERT OR UPDATE ON public.planilla_contratos
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_validar_afp();
CREATE FUNCTION public.rpc_planilla_corregir_afp(p_id uuid,p_afp text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN
    RAISE EXCEPTION 'Acceso no autorizado' USING ERRCODE='42501';
  END IF;
  IF p_afp IS NULL OR p_afp NOT IN ('Habitat','Integra','Prima','Profuturo') THEN RAISE EXCEPTION 'AFP inválida'; END IF;
  UPDATE public.planilla_contratos SET afp=p_afp WHERE id=p_id AND regimen_pensionario='AFP'
    AND COALESCE(afp,'') NOT IN ('Habitat','Integra','Prima','Profuturo');
  IF NOT FOUND THEN RAISE EXCEPTION 'Solo se pueden corregir AFP antiguas inválidas. Los cambios reales requieren historial contractual'; END IF;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_corregir_afp(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_corregir_afp(uuid,text) TO authenticated;

CREATE TABLE public.planilla_liquidaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  detalle_id uuid NOT NULL UNIQUE REFERENCES public.planilla_detalle(id) ON DELETE RESTRICT,
  huella_borrador text NOT NULL,
  borrador_actualizado_en timestamptz NOT NULL,
  parametros jsonb NOT NULL CHECK(jsonb_typeof(parametros)='object'),
  resultado jsonb NOT NULL CHECK(jsonb_typeof(resultado)='object'),
  actualizado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.planilla_liquidaciones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planilla_liquidaciones FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.planilla_liquidaciones TO authenticated;
CREATE POLICY pol_planilla_liquidaciones_select ON public.planilla_liquidaciones FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE TRIGGER trg_planilla_auditar_liquidacion AFTER INSERT OR UPDATE ON public.planilla_liquidaciones
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();

-- Valida números decimales explícitos y acotados; no admite NaN, negativos ni claves omitidas.
CREATE FUNCTION public.fn_planilla_numero(p jsonb,k text,maximo numeric) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $$
DECLARE v numeric;
BEGIN
  IF jsonb_typeof(p->k) IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Completa el valor de %',k; END IF;
  v:=(p->>k)::numeric;
  IF NOT (v BETWEEN 0 AND maximo) OR v<>round(v,4) THEN RAISE EXCEPTION 'Valor inválido: %',k; END IF;
  RETURN v;
END; $$;
REVOKE ALL ON FUNCTION public.fn_planilla_numero(jsonb,text,numeric) FROM PUBLIC,anon,authenticated;

-- Calcula y opcionalmente guarda. El cliente no puede enviar resultados monetarios calculados.
-- Bases, tasas y quinta categoría son entradas verificadas por Finanzas para el mes.
CREATE FUNCTION public.rpc_planilla_liquidar(p_detalle_id uuid,p_parametros jsonb,p_guardar boolean DEFAULT false,p_huella text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE d public.planilla_detalle%ROWTYPE; m date; f jsonb; h text; regimen text;
  base_p numeric; base_s numeric; base_e numeric; tasa_p numeric; tasa_s numeric; tasa_c numeric; tasa_e numeric;
  renta numeric; otros numeric; otros_aportes numeric; fondo numeric; seguro numeric; comision numeric;
  salud numeric; descuentos numeric; neto numeric; costo numeric; resultado jsonb; num_contratos bigint;
BEGIN
  IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE='42501';
  END IF;
  SELECT * INTO d FROM public.planilla_detalle WHERE id=p_detalle_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Guarda primero el borrador mensual'; END IF;
  SELECT mes INTO m FROM public.planilla_periodos WHERE id=d.periodo_id AND estado='BORRADOR';
  IF NOT FOUND THEN RAISE EXCEPTION 'Periodo no disponible para liquidación provisional'; END IF;
  SELECT r.fuente INTO f FROM public.rpc_planilla_previsualizar_mes(m) r WHERE r.contrato_id=d.contrato_id;
  IF NOT FOUND OR f IS DISTINCT FROM d.fuente THEN RAISE EXCEPTION 'Actualiza y guarda el borrador mensual: los datos laborales cambiaron'; END IF;
  IF (f->>'pendientes')::integer>0 OR (f->>'ausencias_sin_clasificar')::integer>0 OR (f->>'jornadas_extensas')::integer>0 THEN
    RAISE EXCEPTION 'Revisa primero incidencias pendientes, ausencias sin clasificar y jornadas mayores de 12 horas';
  END IF;
  SELECT count(*) INTO num_contratos FROM public.rpc_planilla_previsualizar_mes(m) r
  WHERE r.colaborador_id=(SELECT colaborador_id FROM public.planilla_contratos WHERE id=d.contrato_id);
  IF num_contratos<>1 THEN RAISE EXCEPTION 'Este cálculo provisional exige un solo contrato por colaborador en el mes; consolida bases y topes fuera de esta versión'; END IF;
  h:=md5(to_jsonb(d)::text);
  IF p_guardar IS TRUE AND p_huella IS DISTINCT FROM h THEN RAISE EXCEPTION 'El borrador cambió. Calcula de nuevo'; END IF;
  IF jsonb_typeof(p_parametros) IS DISTINCT FROM 'object' OR p_parametros->'verificado' IS DISTINCT FROM 'true'::jsonb
    OR COALESCE(length(btrim(p_parametros->>'sustento')),0) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Confirma la revisión de bases, tasas y sustento del periodo';
  END IF;
  regimen:=f->>'regimen_pensionario';
  IF regimen NOT IN ('ONP','AFP') THEN RAISE EXCEPTION 'Régimen pensionario no soportado en esta versión'; END IF;
  IF regimen='AFP' AND COALESCE(f->>'afp','') NOT IN ('Habitat','Integra','Prima','Profuturo') THEN RAISE EXCEPTION 'Corrige la AFP del contrato antes de liquidar'; END IF;
  base_p:=public.fn_planilla_numero(p_parametros,'base_pension',d.subtotal_antes_descuentos_legales);
  base_s:=public.fn_planilla_numero(p_parametros,'base_seguro',base_p);
  base_e:=public.fn_planilla_numero(p_parametros,'base_essalud',9999999999.99);
  tasa_p:=public.fn_planilla_numero(p_parametros,'tasa_pension',100);
  tasa_s:=public.fn_planilla_numero(p_parametros,'tasa_seguro',100);
  tasa_c:=public.fn_planilla_numero(p_parametros,'tasa_comision',100);
  tasa_e:=public.fn_planilla_numero(p_parametros,'tasa_essalud',100);
  renta:=round(public.fn_planilla_numero(p_parametros,'quinta_categoria',9999999999.99),2);
  otros:=round(public.fn_planilla_numero(p_parametros,'otros_descuentos',9999999999.99),2);
  otros_aportes:=round(public.fn_planilla_numero(p_parametros,'otros_aportes',9999999999.99),2);
  IF regimen='ONP' AND (base_s<>0 OR tasa_s<>0 OR tasa_c<>0) THEN RAISE EXCEPTION 'ONP no tiene prima ni comisión AFP'; END IF;
  IF regimen='AFP' AND COALESCE(p_parametros->>'modalidad','') NOT IN ('FLUJO','SALDO') THEN RAISE EXCEPTION 'Indica la modalidad de comisión AFP'; END IF;
  IF regimen='AFP' AND p_parametros->>'modalidad'='SALDO' AND tasa_c<>0 THEN RAISE EXCEPTION 'La comisión sobre saldo no se descuenta de la remuneración'; END IF;
  fondo:=round(base_p*tasa_p/100,2); seguro:=round(base_s*tasa_s/100,2); comision:=round(base_p*tasa_c/100,2);
  salud:=round(base_e*tasa_e/100,2);
  descuentos:=fondo+seguro+comision+renta+otros;
  neto:=d.subtotal_antes_descuentos_legales-descuentos;
  IF neto<0 THEN RAISE EXCEPTION 'Los descuentos exceden el subtotal disponible'; END IF;
  costo:=d.subtotal_antes_descuentos_legales+salud+otros_aportes;
  resultado:=jsonb_build_object('huella',h,'ingresos',d.subtotal_ingresos,'descuento_asistencia',d.descuento_asistencia,
    'subtotal',d.subtotal_antes_descuentos_legales,'pension',fondo,'seguro',seguro,'comision',comision,'quinta_categoria',renta,
    'otros_descuentos',otros,'descuentos_legales',descuentos,'neto',neto,'essalud',salud,'otros_aportes',otros_aportes,'costo',costo);
  IF p_guardar IS TRUE THEN
    INSERT INTO public.planilla_liquidaciones(detalle_id,huella_borrador,borrador_actualizado_en,parametros,resultado,actualizado_por)
    VALUES(d.id,h,d.actualizado_en,p_parametros,resultado,auth.uid())
    ON CONFLICT(detalle_id) DO UPDATE SET huella_borrador=EXCLUDED.huella_borrador,borrador_actualizado_en=EXCLUDED.borrador_actualizado_en,
      parametros=EXCLUDED.parametros,resultado=EXCLUDED.resultado,actualizado_por=auth.uid(),actualizado_en=now();
  END IF;
  RETURN resultado;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_liquidar(uuid,jsonb,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_liquidar(uuid,jsonb,boolean,text) TO authenticated;
-- Asistente de importes: no presume días pagados ni valor hora. El sobretiempo se separa por jornada.
CREATE FUNCTION public.rpc_planilla_sugerir_importes(p_mes date,p_contrato_id uuid,p_fuente jsonb,p_dias numeric,p_valor_dia numeric,p_valor_hora numeric,p_recargo1 numeric,p_recargo2 numeric)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE f jsonb; primeros bigint; posteriores bigint; basico numeric; extra numeric; descuento numeric;
BEGIN
  IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN
    RAISE EXCEPTION 'Acceso no autorizado' USING ERRCODE='42501'; END IF;
  SELECT r.fuente INTO f FROM public.rpc_planilla_previsualizar_mes(p_mes) r WHERE r.contrato_id=p_contrato_id;
  IF NOT FOUND OR f IS DISTINCT FROM p_fuente THEN RAISE EXCEPTION 'Actualiza los datos laborales'; END IF;
  IF (f->>'pendientes')::integer>0 OR (f->>'ausencias_sin_clasificar')::integer>0 OR (f->>'jornadas_extensas')::integer>0 OR (f->>'descansos_feriados_trabajados')::integer>0 THEN
    RAISE EXCEPTION 'Revisa jornadas extensas, feriados e incidencias antes de utilizar el asistente'; END IF;
  IF p_dias IS NULL OR p_valor_dia IS NULL OR p_valor_hora IS NULL OR p_recargo1 IS NULL OR p_recargo2 IS NULL
    OR NOT (p_dias BETWEEN 0 AND 31 AND p_valor_dia BETWEEN 0 AND 1000000 AND p_valor_hora BETWEEN 0.0001 AND 1000000 AND p_recargo1 BETWEEN 25 AND 1000 AND p_recargo2 BETWEEN 35 AND 1000 AND p_recargo2>=p_recargo1) THEN
    RAISE EXCEPTION 'Revisa días equivalentes, valores diarios y horarios, y recargos'; END IF;
  SELECT COALESCE(sum(least(k.minutos,120)),0),COALESCE(sum(greatest(k.minutos-120,0)),0) INTO primeros,posteriores
  FROM public.planilla_incidencias k JOIN public.planilla_asistencias a ON a.id=k.asistencia_id
  WHERE a.contrato_id=p_contrato_id AND a.fecha>=p_mes AND a.fecha<(p_mes+interval '1 month')::date
  AND a.tipo_dia='LABORABLE' AND k.tipo='HORAS_EXTRA' AND k.estado='APROBADA';
  basico:=round(p_dias*p_valor_dia,2);
  extra:=round(p_valor_hora*((primeros::numeric/60)*(1+p_recargo1/100)+(posteriores::numeric/60)*(1+p_recargo2/100)),2);
  descuento:=round(p_valor_hora*((f->>'minutos_tardanza')::numeric+(f->>'minutos_ausencia_sin_goce')::numeric)/60,2);
  RETURN jsonb_build_object('ingreso_basico',basico,'ingreso_extra',extra,'descuento_asistencia',descuento,'horas_primer_tramo',primeros::numeric/60,'horas_segundo_tramo',posteriores::numeric/60);
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_sugerir_importes(date,uuid,jsonb,numeric,numeric,numeric,numeric,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_sugerir_importes(date,uuid,jsonb,numeric,numeric,numeric,numeric,numeric) TO authenticated;
COMMIT;
