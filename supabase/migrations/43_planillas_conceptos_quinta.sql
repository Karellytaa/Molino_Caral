-- Fase 8. Ingresos y descuentos del mes, préstamos, retención judicial, renta de quinta categoría
-- automática, RMV/UIT en los parámetros del mes y aportes del empleador (Vida Ley, SCTR).
-- Aplicar después de la migración 42.
BEGIN;

-- Un mes está abierto si no existe periodo o si el periodo está en BORRADOR.
CREATE FUNCTION public.fn_planilla_mes_abierto(p_mes date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.planilla_periodos WHERE mes=date_trunc('month',p_mes)::date AND estado<>'BORRADOR');
$$;
REVOKE ALL ON FUNCTION public.fn_planilla_mes_abierto(date) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.fn_planilla_exigir_finanzas() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE='42501';
  END IF;
END; $$;
REVOKE ALL ON FUNCTION public.fn_planilla_exigir_finanzas() FROM PUBLIC,anon,authenticated;

-- 1. RMV y UIT obligatorias en la configuración mensual.
CREATE OR REPLACE FUNCTION public.rpc_planilla_configurar_mes(p_mes date,p_parametros jsonb,p_fuente text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE k text; v numeric;
BEGIN
 IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN RAISE EXCEPTION 'Acceso no autorizado' USING ERRCODE='42501'; END IF;
 IF p_mes IS NULL OR extract(day FROM p_mes)<>1 OR p_mes>date_trunc('month',now() AT TIME ZONE 'America/Lima')::date OR coalesce(length(btrim(p_fuente)),0) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'Verifica periodo y fuente oficial'; END IF;
 FOREACH k IN ARRAY ARRAY['onp','afp','seguro','essalud','Habitat','Integra','Prima','Profuturo'] LOOP
  v:=public.fn_planilla_numero(p_parametros,k,100);
 END LOOP;
 -- RMV y UIT del mes (D.S. 015-2026-TR: RMV S/ 1,230 desde 01/10/2026; UIT 2026 S/ 5,500).
 FOREACH k IN ARRAY ARRAY['rmv','uit'] LOOP
  v:=public.fn_planilla_numero(p_parametros,k,10000000);
  IF v<=0 THEN RAISE EXCEPTION 'Indica la RMV y la UIT vigentes del mes'; END IF;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['tope_seguro','minimo_essalud','asignacion'] LOOP
  v:=public.fn_planilla_numero(p_parametros,k,10000000);
 END LOOP;
 IF (p_parametros->>'tope_seguro')::numeric<=0 OR (p_parametros->>'minimo_essalud')::numeric<=0 OR (p_parametros->>'onp')::numeric<=0 OR (p_parametros->>'afp')::numeric<=0 OR (p_parametros->>'essalud')::numeric<=0 OR (p_parametros->>'seguro')::numeric<=0 THEN RAISE EXCEPTION 'Verifica las tasas, tope y mínimo positivos'; END IF;
 INSERT INTO public.planilla_parametros_mes(mes,parametros,fuente,actualizado_por) VALUES(p_mes,p_parametros,btrim(p_fuente),auth.uid())
 ON CONFLICT(mes) DO UPDATE SET parametros=EXCLUDED.parametros,fuente=EXCLUDED.fuente,actualizado_por=auth.uid(),actualizado_en=clock_timestamp();
END; $$;

-- 2. Préstamos al trabajador (se descuentan en cuotas mensuales).
CREATE TABLE public.planilla_prestamos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.planilla_contratos(id) ON DELETE RESTRICT,
  fecha date NOT NULL,
  monto_total numeric(12,2) NOT NULL CHECK (monto_total > 0),
  cuotas integer NOT NULL CHECK (cuotas BETWEEN 1 AND 36),
  mes_inicio date NOT NULL CHECK (extract(day FROM mes_inicio)=1),
  motivo text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 1 AND 300),
  estado text NOT NULL DEFAULT 'ACTIVO' CHECK (estado IN ('ACTIVO','ANULADO')),
  creado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);

-- 3. Conceptos del mes. INGRESO: se suma a las bonificaciones afectas. DESCUENTO: otros descuentos.
--    INFORMATIVO: subsidios de EsSalud (el empleador los adelanta y solicita el reembolso).
CREATE TABLE public.planilla_conceptos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.planilla_contratos(id) ON DELETE RESTRICT,
  mes date NOT NULL CHECK (extract(day FROM mes)=1),
  tipo text NOT NULL CHECK (tipo IN ('FERIADO_TRABAJADO','DESCANSO_TRABAJADO','NOCTURNO','SUBSIDIO_INCAPACIDAD','SUBSIDIO_MATERNIDAD','BONO_OTRO',
    'ADELANTO','PRESTAMO_CUOTA','DESCUENTO_OTRO')),
  naturaleza text GENERATED ALWAYS AS (CASE
    WHEN tipo IN ('FERIADO_TRABAJADO','DESCANSO_TRABAJADO','NOCTURNO','BONO_OTRO') THEN 'INGRESO'
    WHEN tipo IN ('SUBSIDIO_INCAPACIDAD','SUBSIDIO_MATERNIDAD') THEN 'INFORMATIVO'
    ELSE 'DESCUENTO' END) STORED,
  monto numeric(12,2) NOT NULL CHECK (monto > 0 AND monto <= 9999999999.99),
  detalle text NOT NULL CHECK (length(btrim(detalle)) BETWEEN 1 AND 300),
  prestamo_id uuid REFERENCES public.planilla_prestamos(id) ON DELETE RESTRICT,
  anulado boolean NOT NULL DEFAULT false,
  motivo_anulacion text,
  creado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CHECK ((tipo='PRESTAMO_CUOTA') = (prestamo_id IS NOT NULL)),
  CHECK (NOT anulado OR COALESCE(btrim(motivo_anulacion),'')<>'')
);
CREATE INDEX idx_planilla_conceptos_mes ON public.planilla_conceptos(mes, contrato_id);

-- 4. Retención judicial por alimentos.
CREATE TABLE public.planilla_retenciones_judiciales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.planilla_contratos(id) ON DELETE RESTRICT,
  beneficiario text NOT NULL CHECK (length(btrim(beneficiario)) BETWEEN 1 AND 150),
  expediente text NOT NULL CHECK (length(btrim(expediente)) BETWEEN 1 AND 80),
  tipo text NOT NULL CHECK (tipo IN ('PORCENTAJE','MONTO')),
  valor numeric(12,2) NOT NULL CHECK (valor > 0 AND (tipo<>'PORCENTAJE' OR valor <= 60)),
  desde date NOT NULL,
  hasta date,
  activo boolean NOT NULL DEFAULT true,
  creado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CHECK (hasta IS NULL OR hasta >= desde)
);

ALTER TABLE public.planilla_prestamos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planilla_conceptos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planilla_retenciones_judiciales ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planilla_prestamos, public.planilla_conceptos, public.planilla_retenciones_judiciales FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.planilla_prestamos, public.planilla_conceptos, public.planilla_retenciones_judiciales TO authenticated;
CREATE POLICY pol_planilla_prestamos ON public.planilla_prestamos FOR SELECT TO authenticated USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE POLICY pol_planilla_conceptos ON public.planilla_conceptos FOR SELECT TO authenticated USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE POLICY pol_planilla_retenciones ON public.planilla_retenciones_judiciales FOR SELECT TO authenticated USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE TRIGGER trg_planilla_prestamos_audit AFTER INSERT OR UPDATE ON public.planilla_prestamos FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();
CREATE TRIGGER trg_planilla_conceptos_audit AFTER INSERT OR UPDATE ON public.planilla_conceptos FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();
CREATE TRIGGER trg_planilla_retenciones_audit AFTER INSERT OR UPDATE ON public.planilla_retenciones_judiciales FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();

-- Valida que el contrato esté vigente en el mes y que el mes no esté cerrado.
CREATE FUNCTION public.fn_planilla_validar_contrato_mes(p_contrato uuid, p_mes date) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF p_mes IS NULL OR extract(day FROM p_mes)<>1 THEN RAISE EXCEPTION 'Periodo inválido'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.planilla_contratos c WHERE c.id=p_contrato AND c.fecha_inicio < (p_mes + interval '1 month')::date
      AND (c.fecha_fin IS NULL OR c.fecha_fin >= p_mes)) THEN
    RAISE EXCEPTION 'El contrato no está vigente en el periodo';
  END IF;
  IF NOT public.fn_planilla_mes_abierto(p_mes) THEN RAISE EXCEPTION 'La planilla de ese mes está cerrada'; END IF;
END; $$;
REVOKE ALL ON FUNCTION public.fn_planilla_validar_contrato_mes(uuid,date) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.rpc_planilla_registrar_concepto(p_contrato uuid, p_mes date, p_tipo text, p_monto numeric, p_detalle text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  PERFORM public.fn_planilla_validar_contrato_mes(p_contrato, p_mes);
  IF p_tipo IS NULL OR p_tipo='PRESTAMO_CUOTA' THEN RAISE EXCEPTION 'Las cuotas de préstamo se generan al registrar el préstamo'; END IF;
  IF p_monto IS NULL OR p_monto<=0 OR p_monto<>round(p_monto,2) THEN RAISE EXCEPTION 'Monto inválido'; END IF;
  INSERT INTO public.planilla_conceptos(contrato_id,mes,tipo,monto,detalle,creado_por)
  VALUES (p_contrato,p_mes,p_tipo,p_monto,btrim(p_detalle),auth.uid()) RETURNING id INTO v;
  RETURN v;
END; $$;

CREATE FUNCTION public.rpc_planilla_anular_concepto(p_id uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE c public.planilla_conceptos%ROWTYPE;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  SELECT * INTO c FROM public.planilla_conceptos WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR c.anulado THEN RAISE EXCEPTION 'Concepto no disponible'; END IF;
  IF c.prestamo_id IS NOT NULL THEN RAISE EXCEPTION 'Anula el préstamo completo para quitar sus cuotas pendientes'; END IF;
  IF NOT public.fn_planilla_mes_abierto(c.mes) THEN RAISE EXCEPTION 'La planilla de ese mes está cerrada'; END IF;
  IF COALESCE(length(btrim(p_motivo)),0)=0 THEN RAISE EXCEPTION 'Indica el motivo'; END IF;
  UPDATE public.planilla_conceptos SET anulado=true, motivo_anulacion=btrim(p_motivo) WHERE id=p_id;
END; $$;

CREATE FUNCTION public.rpc_planilla_registrar_prestamo(p_contrato uuid, p_fecha date, p_monto numeric, p_cuotas integer, p_mes_inicio date, p_motivo text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid; cuota numeric; i integer; acumulado numeric:=0; m date;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  PERFORM public.fn_planilla_validar_contrato_mes(p_contrato, p_mes_inicio);
  IF p_monto IS NULL OR p_monto<=0 OR p_monto<>round(p_monto,2) OR p_cuotas IS NULL OR p_cuotas NOT BETWEEN 1 AND 36 THEN
    RAISE EXCEPTION 'Revisa el monto y el número de cuotas (1 a 36)';
  END IF;
  INSERT INTO public.planilla_prestamos(contrato_id,fecha,monto_total,cuotas,mes_inicio,motivo,creado_por)
  VALUES (p_contrato,COALESCE(p_fecha,CURRENT_DATE),p_monto,p_cuotas,p_mes_inicio,btrim(p_motivo),auth.uid()) RETURNING id INTO v;
  cuota:=trunc(p_monto/p_cuotas,2);
  FOR i IN 1..p_cuotas LOOP
    m:=(p_mes_inicio + make_interval(months=>i-1))::date;
    INSERT INTO public.planilla_conceptos(contrato_id,mes,tipo,monto,detalle,prestamo_id,creado_por)
    VALUES (p_contrato,m,'PRESTAMO_CUOTA',CASE WHEN i=p_cuotas THEN p_monto-acumulado ELSE cuota END,
      'Cuota '||i||' de '||p_cuotas||' - '||btrim(p_motivo),v,auth.uid());
    acumulado:=acumulado+cuota;
  END LOOP;
  RETURN v;
END; $$;

CREATE FUNCTION public.rpc_planilla_anular_prestamo(p_id uuid, p_motivo text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE n integer;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  IF COALESCE(length(btrim(p_motivo)),0)=0 THEN RAISE EXCEPTION 'Indica el motivo'; END IF;
  UPDATE public.planilla_prestamos SET estado='ANULADO' WHERE id=p_id AND estado='ACTIVO';
  IF NOT FOUND THEN RAISE EXCEPTION 'Préstamo no disponible'; END IF;
  -- Solo se anulan las cuotas de meses abiertos; las ya cerradas quedan como pagadas.
  UPDATE public.planilla_conceptos SET anulado=true, motivo_anulacion='Préstamo anulado: '||btrim(p_motivo)
  WHERE prestamo_id=p_id AND NOT anulado AND public.fn_planilla_mes_abierto(mes);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END; $$;

CREATE FUNCTION public.rpc_planilla_registrar_retencion(p_contrato uuid, p_beneficiario text, p_expediente text, p_tipo text, p_valor numeric, p_desde date) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  IF NOT EXISTS (SELECT 1 FROM public.planilla_contratos WHERE id=p_contrato) THEN RAISE EXCEPTION 'Contrato no encontrado'; END IF;
  INSERT INTO public.planilla_retenciones_judiciales(contrato_id,beneficiario,expediente,tipo,valor,desde,creado_por)
  VALUES (p_contrato,btrim(p_beneficiario),btrim(p_expediente),p_tipo,p_valor,p_desde,auth.uid()) RETURNING id INTO v;
  RETURN v;
END; $$;

CREATE FUNCTION public.rpc_planilla_finalizar_retencion(p_id uuid, p_hasta date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  UPDATE public.planilla_retenciones_judiciales SET activo=false, hasta=COALESCE(p_hasta,CURRENT_DATE) WHERE id=p_id AND activo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Retención no disponible'; END IF;
END; $$;

-- 5. Renta de quinta categoría (TUO Ley del Impuesto a la Renta, art. 53 y Reglamento art. 40).
--    Proyección anual - 7 UIT; escala 8 %, 14 %, 17 %, 20 % y 30 %; retención según el mes.
CREATE FUNCTION public.fn_planilla_impuesto_anual(p_renta_neta numeric, p_uit numeric) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT round(
      least(greatest(p_renta_neta,0), 5*p_uit)*0.08
    + least(greatest(p_renta_neta-5*p_uit,0), 15*p_uit)*0.14
    + least(greatest(p_renta_neta-20*p_uit,0), 15*p_uit)*0.17
    + least(greatest(p_renta_neta-35*p_uit,0), 10*p_uit)*0.20
    + greatest(p_renta_neta-45*p_uit,0)*0.30, 2);
$$;

CREATE FUNCTION public.rpc_planilla_quinta(p_mes date, p_contrato uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE c public.planilla_contratos%ROWTYPE; cfg jsonb; uit numeric; familiar numeric; fija numeric; extras numeric;
  previo numeric; retenido numeric; mes_n integer; proyectado numeric; factor numeric; bono numeric; gratis numeric;
  bruta numeric; neta numeric; anual numeric; retencion numeric; salud text;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  SELECT * INTO c FROM public.planilla_contratos WHERE id=p_contrato;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contrato no encontrado'; END IF;
  SELECT parametros INTO cfg FROM public.planilla_parametros_mes WHERE mes=p_mes;
  uit:=NULLIF(cfg->>'uit','')::numeric;
  IF uit IS NULL OR uit<=0 THEN RAISE EXCEPTION 'Configura la UIT en los parámetros del mes (Generar planilla)'; END IF;
  mes_n:=extract(month FROM p_mes)::integer;
  familiar:=CASE WHEN c.asignacion_familiar THEN COALESCE(NULLIF(cfg->>'asignacion','')::numeric,0) ELSE 0 END;
  fija:=c.sueldo_basico+familiar;
  SELECT COALESCE(sum(monto),0) INTO extras FROM public.planilla_conceptos WHERE contrato_id=c.id AND mes=p_mes AND NOT anulado AND naturaleza='INGRESO';
  -- Remuneraciones y retenciones de meses anteriores del mismo año (liquidaciones registradas).
  SELECT COALESCE(sum((l.resultado->>'subtotal')::numeric),0), COALESCE(sum((l.resultado->>'quinta_categoria')::numeric),0)
  INTO previo, retenido
  FROM public.planilla_liquidaciones l JOIN public.planilla_detalle d ON d.id=l.detalle_id
  JOIN public.planilla_periodos p ON p.id=d.periodo_id JOIN public.planilla_contratos k ON k.id=d.contrato_id
  WHERE k.colaborador_id=c.colaborador_id AND p.mes>=date_trunc('year',p_mes)::date AND p.mes<p_mes;
  proyectado:=fija*(12-mes_n)+fija+extras;
  factor:=CASE c.regimen_laboral WHEN 'PEQUENA_EMPRESA' THEN 0.5 WHEN 'MICROEMPRESA' THEN 0 ELSE 1 END;
  SELECT seguro_salud INTO salud FROM public.planilla_fichas WHERE colaborador_id=c.colaborador_id;
  bono:=CASE WHEN salud='EPS' THEN 0.0675 ELSE 0.09 END;
  -- Gratificaciones de julio y diciembre con su bonificación extraordinaria (afectas a quinta).
  gratis:=round(2*c.sueldo_basico*factor*(1+bono),2);
  bruta:=previo+proyectado+gratis;
  neta:=greatest(bruta-7*uit,0);
  anual:=public.fn_planilla_impuesto_anual(neta,uit);
  retencion:=CASE
    WHEN mes_n<=3 THEN anual/12
    WHEN mes_n=4 THEN (anual-retenido)/9
    WHEN mes_n<=7 THEN (anual-retenido)/8
    WHEN mes_n=8 THEN (anual-retenido)/5
    WHEN mes_n<=11 THEN (anual-retenido)/4
    ELSE anual-retenido END;
  retencion:=greatest(round(retencion,2),0);
  RETURN jsonb_build_object('uit',uit,'remuneraciones_previas',previo,'proyeccion_restante',proyectado,'gratificaciones',gratis,
    'renta_bruta_anual',round(bruta,2),'deduccion_7_uit',7*uit,'renta_neta',round(neta,2),'impuesto_anual',anual,
    'retenido_previo',retenido,'retencion_mes',retencion);
END; $$;

-- 6. Resumen de conceptos para la planilla del mes.
CREATE FUNCTION public.rpc_planilla_conceptos_mes(p_mes date, p_contrato uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE c public.planilla_contratos%ROWTYPE; cfg jsonb; e public.empresa_configuracion%ROWTYPE; f public.planilla_fichas%ROWTYPE;
  ingresos numeric; adelantos numeric; prestamos numeric; otros numeric; subsidios numeric; familiar numeric; base numeric;
  tasa_pension numeric; quinta jsonb; q numeric:=0; judicial numeric:=0; r record; base_neta numeric; vida numeric:=0; sctr numeric:=0;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  SELECT * INTO c FROM public.planilla_contratos WHERE id=p_contrato;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contrato no encontrado'; END IF;
  SELECT parametros INTO cfg FROM public.planilla_parametros_mes WHERE mes=p_mes;
  SELECT * INTO e FROM public.empresa_configuracion WHERE id;
  SELECT * INTO f FROM public.planilla_fichas WHERE colaborador_id=c.colaborador_id;
  SELECT COALESCE(sum(monto) FILTER (WHERE naturaleza='INGRESO'),0),
         COALESCE(sum(monto) FILTER (WHERE tipo='ADELANTO'),0),
         COALESCE(sum(monto) FILTER (WHERE tipo='PRESTAMO_CUOTA'),0),
         COALESCE(sum(monto) FILTER (WHERE tipo='DESCUENTO_OTRO'),0),
         COALESCE(sum(monto) FILTER (WHERE naturaleza='INFORMATIVO'),0)
  INTO ingresos, adelantos, prestamos, otros, subsidios
  FROM public.planilla_conceptos WHERE contrato_id=c.id AND mes=p_mes AND NOT anulado;
  familiar:=CASE WHEN c.asignacion_familiar THEN COALESCE(NULLIF(cfg->>'asignacion','')::numeric,0) ELSE 0 END;
  base:=c.sueldo_basico+familiar+ingresos;
  BEGIN
    quinta:=public.rpc_planilla_quinta(p_mes,p_contrato);
    q:=(quinta->>'retencion_mes')::numeric;
  EXCEPTION WHEN others THEN quinta:=jsonb_build_object('aviso',SQLERRM); q:=0;
  END;
  -- Base neta aproximada para la retención judicial: remuneración menos aportes de ley y quinta.
  tasa_pension:=CASE WHEN c.regimen_pensionario='ONP' THEN COALESCE(NULLIF(cfg->>'onp','')::numeric,13)
    ELSE COALESCE(NULLIF(cfg->>'afp','')::numeric,10)+COALESCE(NULLIF(cfg->>'seguro','')::numeric,0)+COALESCE(NULLIF(cfg->>c.afp,'')::numeric,0) END;
  base_neta:=greatest(base-round(base*tasa_pension/100,2)-q,0);
  FOR r IN SELECT * FROM public.planilla_retenciones_judiciales
    WHERE contrato_id=c.id AND desde<(p_mes+interval '1 month')::date AND (hasta IS NULL OR hasta>=p_mes) LOOP
    judicial:=judicial+CASE WHEN r.tipo='PORCENTAJE' THEN round(base_neta*r.valor/100,2) ELSE r.valor END;
  END LOOP;
  IF COALESCE(f.vida_ley,true) THEN vida:=round(base*COALESCE(e.tasa_vida_ley,0)/100,2); END IF;
  IF COALESCE(f.sctr,false) THEN sctr:=round(base*(COALESCE(e.tasa_sctr_salud,0)+COALESCE(e.tasa_sctr_pension,0))/100,2); END IF;
  RETURN jsonb_build_object('ingresos',ingresos,'subsidios',subsidios,'adelantos',adelantos,'prestamos',prestamos,
    'retencion_judicial',judicial,'otros_descuentos',otros,'descuentos',adelantos+prestamos+judicial+otros,
    'quinta',q,'quinta_detalle',quinta,'aportes_empleador',vida+sctr,
    'aportes_detalle',jsonb_build_object('vida_ley',vida,'sctr',sctr),
    'sustento',left('Conceptos del mes: ingresos '||ingresos||'; adelantos '||adelantos||'; préstamos '||prestamos||'; retención judicial '||judicial
      ||'; otros '||otros||'; quinta '||q||'; Vida Ley '||vida||'; SCTR '||sctr,500));
END; $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['rpc_planilla_registrar_concepto(uuid,date,text,numeric,text)','rpc_planilla_anular_concepto(uuid,text)',
    'rpc_planilla_registrar_prestamo(uuid,date,numeric,integer,date,text)','rpc_planilla_anular_prestamo(uuid,text)',
    'rpc_planilla_registrar_retencion(uuid,text,text,text,numeric,date)','rpc_planilla_finalizar_retencion(uuid,date)',
    'rpc_planilla_quinta(date,uuid)','rpc_planilla_conceptos_mes(date,uuid)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.'||f||' FROM PUBLIC,anon,authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.'||f||' TO authenticated';
  END LOOP;
END $$;

COMMIT;
