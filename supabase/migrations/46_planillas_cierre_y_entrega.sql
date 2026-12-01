-- Fase 11. Cierre de la planilla mensual (BORRADOR -> CERRADO -> PAGADO), bloqueo de cambios en meses
-- cerrados y registro de entrega de boletas (D.S. 001-98-TR, art. 18 y 19).
-- Aplicar después de la migración 45.
BEGIN;

DO $$
DECLARE n text;
BEGIN
  FOR n IN SELECT conname FROM pg_constraint WHERE conrelid='public.planilla_periodos'::regclass AND contype='c'
      AND pg_get_constraintdef(oid) LIKE '%estado%' LOOP
    EXECUTE 'ALTER TABLE public.planilla_periodos DROP CONSTRAINT '||quote_ident(n);
  END LOOP;
END $$;
ALTER TABLE public.planilla_periodos
  ADD CONSTRAINT planilla_periodos_estado_check CHECK (estado IN ('BORRADOR','CERRADO','PAGADO')),
  ADD COLUMN cerrado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  ADD COLUMN cerrado_en timestamptz,
  ADD COLUMN pagado_en timestamptz,
  ADD COLUMN fecha_pago date;

-- Bloqueos: nada del mes cerrado puede modificarse.
CREATE FUNCTION public.fn_planilla_bloquear_mes_cerrado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m date; fila record;
BEGIN
  fila:=CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
  IF TG_TABLE_NAME='planilla_detalle' THEN
    SELECT mes INTO m FROM public.planilla_periodos WHERE id=fila.periodo_id;
  ELSIF TG_TABLE_NAME='planilla_liquidaciones' THEN
    SELECT p.mes INTO m FROM public.planilla_detalle d JOIN public.planilla_periodos p ON p.id=d.periodo_id WHERE d.id=fila.detalle_id;
  ELSIF TG_TABLE_NAME='planilla_asistencias' THEN
    m:=fila.fecha;
  ELSIF TG_TABLE_NAME='planilla_incidencias' THEN
    SELECT fecha INTO m FROM public.planilla_asistencias WHERE id=fila.asistencia_id;
  ELSIF TG_TABLE_NAME='planilla_conceptos' THEN
    m:=fila.mes;
  END IF;
  IF m IS NOT NULL AND NOT public.fn_planilla_mes_abierto(m) THEN
    RAISE EXCEPTION 'La planilla de % está cerrada. Solo Gerencia General puede reabrirla.', to_char(m,'MM/YYYY');
  END IF;
  RETURN fila;
END; $$;
REVOKE ALL ON FUNCTION public.fn_planilla_bloquear_mes_cerrado() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_bloqueo_cierre_detalle BEFORE INSERT OR UPDATE OR DELETE ON public.planilla_detalle FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_bloquear_mes_cerrado();
CREATE TRIGGER trg_bloqueo_cierre_liquidaciones BEFORE INSERT OR UPDATE OR DELETE ON public.planilla_liquidaciones FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_bloquear_mes_cerrado();
CREATE TRIGGER trg_bloqueo_cierre_asistencias BEFORE INSERT OR UPDATE OR DELETE ON public.planilla_asistencias FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_bloquear_mes_cerrado();
CREATE TRIGGER trg_bloqueo_cierre_incidencias BEFORE INSERT OR UPDATE OR DELETE ON public.planilla_incidencias FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_bloquear_mes_cerrado();
CREATE TRIGGER trg_bloqueo_cierre_conceptos BEFORE INSERT OR UPDATE OR DELETE ON public.planilla_conceptos FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_bloquear_mes_cerrado();

CREATE FUNCTION public.rpc_planilla_cerrar_periodo(p_mes date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE per public.planilla_periodos%ROWTYPE; faltan integer; sin_liq integer; desact integer; total integer;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  SELECT * INTO per FROM public.planilla_periodos WHERE mes=p_mes FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No hay planilla generada para ese mes'; END IF;
  IF per.estado<>'BORRADOR' THEN RAISE EXCEPTION 'El periodo ya está %', lower(per.estado); END IF;
  SELECT count(*) INTO faltan FROM public.rpc_planilla_previsualizar_mes(p_mes) x
  WHERE NOT EXISTS (SELECT 1 FROM public.planilla_detalle d WHERE d.periodo_id=per.id AND d.contrato_id=x.contrato_id);
  IF faltan>0 THEN RAISE EXCEPTION 'Faltan % trabajador(es) sin planilla generada en el mes', faltan; END IF;
  SELECT count(*), count(*) FILTER (WHERE l.id IS NULL),
         count(*) FILTER (WHERE l.id IS NOT NULL AND l.huella_borrador<>md5(to_jsonb(d)::text))
  INTO total, sin_liq, desact
  FROM public.planilla_detalle d LEFT JOIN public.planilla_liquidaciones l ON l.detalle_id=d.id WHERE d.periodo_id=per.id;
  IF total=0 THEN RAISE EXCEPTION 'No hay trabajadores en la planilla del mes'; END IF;
  IF sin_liq>0 THEN RAISE EXCEPTION '% trabajador(es) sin descuentos y aportes calculados', sin_liq; END IF;
  IF desact>0 THEN RAISE EXCEPTION '% liquidación(es) desactualizadas: vuelve a calcularlas', desact; END IF;
  UPDATE public.planilla_periodos SET estado='CERRADO', cerrado_por=auth.uid(), cerrado_en=now() WHERE id=per.id;
  RETURN jsonb_build_object('trabajadores',total);
END; $$;

CREATE FUNCTION public.rpc_planilla_reabrir_periodo(p_mes date, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NOT COALESCE(public.tiene_rol('gerente_general'),false) THEN RAISE EXCEPTION 'Solo Gerencia General puede reabrir una planilla' USING ERRCODE='42501'; END IF;
  IF COALESCE(length(btrim(p_motivo)),0)=0 THEN RAISE EXCEPTION 'Indica el motivo de la reapertura'; END IF;
  UPDATE public.planilla_periodos SET estado='BORRADOR', cerrado_por=NULL, cerrado_en=NULL WHERE mes=p_mes AND estado='CERRADO';
  IF NOT FOUND THEN RAISE EXCEPTION 'Solo se reabren planillas cerradas y aún no pagadas'; END IF;
  INSERT INTO public.bitacora(usuario_id,usuario_nombre,accion,tabla,registro_id,valor_anterior,valor_nuevo)
  VALUES (auth.uid(),COALESCE((SELECT nombre_completo FROM public.perfiles WHERE id=auth.uid()),'Sistema'),'UPDATE','planilla_periodos',
    to_char(p_mes,'YYYY-MM'),NULL,jsonb_build_object('reapertura',btrim(p_motivo)));
END; $$;

CREATE FUNCTION public.rpc_planilla_marcar_pagado(p_mes date, p_fecha date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  IF p_fecha IS NULL THEN RAISE EXCEPTION 'Indica la fecha de pago'; END IF;
  UPDATE public.planilla_periodos SET estado='PAGADO', pagado_en=now(), fecha_pago=p_fecha WHERE mes=p_mes AND estado='CERRADO';
  IF NOT FOUND THEN RAISE EXCEPTION 'Cierra la planilla antes de registrar el pago'; END IF;
END; $$;

-- Constancia de entrega de la boleta de pago.
CREATE TABLE public.planilla_boletas_entrega (
  detalle_id uuid PRIMARY KEY REFERENCES public.planilla_detalle(id) ON DELETE RESTRICT,
  entregado_en date NOT NULL,
  medio text NOT NULL CHECK (medio IN ('FISICA_FIRMADA','CORREO','OTRO')),
  observacion text,
  registrado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  registrado_en timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.planilla_boletas_entrega ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planilla_boletas_entrega FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.planilla_boletas_entrega TO authenticated;
CREATE POLICY pol_planilla_boletas_entrega ON public.planilla_boletas_entrega FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));

CREATE FUNCTION public.rpc_planilla_registrar_entrega(p_detalle uuid, p_fecha date, p_medio text, p_observacion text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  IF NOT EXISTS (SELECT 1 FROM public.planilla_liquidaciones WHERE detalle_id=p_detalle) THEN RAISE EXCEPTION 'La boleta aún no tiene liquidación'; END IF;
  INSERT INTO public.planilla_boletas_entrega(detalle_id,entregado_en,medio,observacion,registrado_por)
  VALUES (p_detalle,COALESCE(p_fecha,CURRENT_DATE),p_medio,NULLIF(btrim(p_observacion),''),auth.uid())
  ON CONFLICT (detalle_id) DO UPDATE SET entregado_en=EXCLUDED.entregado_en, medio=EXCLUDED.medio, observacion=EXCLUDED.observacion,
    registrado_por=auth.uid(), registrado_en=now();
END; $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['rpc_planilla_cerrar_periodo(date)','rpc_planilla_reabrir_periodo(date,text)','rpc_planilla_marcar_pagado(date,date)',
    'rpc_planilla_registrar_entrega(uuid,date,text,text)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.'||f||' FROM PUBLIC,anon,authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.'||f||' TO authenticated';
  END LOOP;
END $$;

COMMIT;
