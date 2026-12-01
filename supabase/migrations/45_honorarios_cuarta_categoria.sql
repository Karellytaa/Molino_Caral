-- Fase 10. Prestadores de servicios por recibo por honorarios (rentas de cuarta categoría).
-- Situación actual declarada en SUNAT: 0 trabajadores en planilla y 1-2 prestadores de servicios.
-- Retención: 8 % cuando el recibo supera S/ 1,500, salvo constancia de suspensión vigente (art. 74 LIR).
-- El prestador NO tiene vínculo laboral: no recibe CTS, gratificación, vacaciones ni EsSalud.
-- Aplicar después de la migración 44.
BEGIN;

ALTER TABLE public.empresa_configuracion
  ADD COLUMN tasa_retencion_4ta numeric(5,2) NOT NULL DEFAULT 8 CHECK (tasa_retencion_4ta BETWEEN 0 AND 30),
  ADD COLUMN monto_minimo_retencion_4ta numeric(12,2) NOT NULL DEFAULT 1500 CHECK (monto_minimo_retencion_4ta >= 0);

CREATE TABLE public.prestadores_servicio (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo_doc text NOT NULL CHECK (tipo_doc IN ('DNI','RUC')),
  numero_doc text NOT NULL UNIQUE,
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 150),
  servicio text NOT NULL CHECK (length(btrim(servicio)) BETWEEN 1 AND 200),
  area text,
  banco text,
  cuenta text CHECK (cuenta IS NULL OR cuenta ~ '^[0-9-]{6,30}$'),
  suspension_numero text,
  suspension_anio integer CHECK (suspension_anio IS NULL OR suspension_anio BETWEEN 2000 AND 2100),
  activo boolean NOT NULL DEFAULT true,
  colaborador_id uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CHECK ((tipo_doc='DNI' AND numero_doc ~ '^[0-9]{8}$') OR (tipo_doc='RUC' AND numero_doc ~ '^(10|15|17)[0-9]{9}$')),
  CHECK ((suspension_numero IS NULL) = (suspension_anio IS NULL))
);

CREATE TABLE public.recibos_honorarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prestador_id uuid NOT NULL REFERENCES public.prestadores_servicio(id) ON DELETE RESTRICT,
  serie text NOT NULL CHECK (serie ~ '^[A-Z0-9]{4}$'),
  numero text NOT NULL CHECK (numero ~ '^[0-9]{1,8}$'),
  fecha_emision date NOT NULL,
  concepto text NOT NULL CHECK (length(btrim(concepto)) BETWEEN 1 AND 300),
  monto numeric(12,2) NOT NULL CHECK (monto > 0),
  retencion numeric(12,2) NOT NULL CHECK (retencion >= 0),
  neto numeric(12,2) GENERATED ALWAYS AS (monto - retencion) STORED,
  archivo_path text UNIQUE,
  estado text NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','PAGADO','ANULADO')),
  fecha_pago date,
  medio_pago text,
  motivo_anulacion text,
  creado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (prestador_id, serie, numero),
  CHECK (retencion <= monto),
  CHECK (estado<>'PAGADO' OR fecha_pago IS NOT NULL),
  CHECK (estado<>'ANULADO' OR COALESCE(btrim(motivo_anulacion),'')<>'')
);
CREATE INDEX idx_recibos_honorarios_fecha ON public.recibos_honorarios(fecha_emision);

ALTER TABLE public.prestadores_servicio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recibos_honorarios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.prestadores_servicio, public.recibos_honorarios FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.prestadores_servicio, public.recibos_honorarios TO authenticated;
CREATE POLICY pol_prestadores_servicio ON public.prestadores_servicio FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE POLICY pol_recibos_honorarios ON public.recibos_honorarios FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));
CREATE TRIGGER trg_prestadores_audit AFTER INSERT OR UPDATE ON public.prestadores_servicio FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();
CREATE TRIGGER trg_recibos_honorarios_audit AFTER INSERT OR UPDATE ON public.recibos_honorarios FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();

CREATE FUNCTION public.rpc_guardar_prestador(p_id uuid, p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  IF p_id IS NULL THEN
    INSERT INTO public.prestadores_servicio(tipo_doc,numero_doc,nombre,servicio,area,banco,cuenta,suspension_numero,suspension_anio,creado_por)
    VALUES (p->>'tipo_doc',btrim(p->>'numero_doc'),btrim(p->>'nombre'),btrim(p->>'servicio'),NULLIF(btrim(p->>'area'),''),
      NULLIF(btrim(p->>'banco'),''),NULLIF(btrim(p->>'cuenta'),''),NULLIF(btrim(p->>'suspension_numero'),''),NULLIF(p->>'suspension_anio','')::integer,auth.uid())
    RETURNING id INTO v;
  ELSE
    UPDATE public.prestadores_servicio SET nombre=btrim(p->>'nombre'), servicio=btrim(p->>'servicio'), area=NULLIF(btrim(p->>'area'),''),
      banco=NULLIF(btrim(p->>'banco'),''), cuenta=NULLIF(btrim(p->>'cuenta'),''), suspension_numero=NULLIF(btrim(p->>'suspension_numero'),''),
      suspension_anio=NULLIF(p->>'suspension_anio','')::integer, activo=COALESCE((p->>'activo')::boolean,activo)
    WHERE id=p_id RETURNING id INTO v;
    IF v IS NULL THEN RAISE EXCEPTION 'Prestador no encontrado'; END IF;
  END IF;
  RETURN v;
END; $$;

-- La retención se calcula en el servidor; el cliente no envía el importe retenido.
CREATE FUNCTION public.rpc_registrar_recibo_honorarios(p_prestador uuid, p_serie text, p_numero text, p_fecha date, p_concepto text, p_monto numeric, p_archivo_path text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE pr public.prestadores_servicio%ROWTYPE; e public.empresa_configuracion%ROWTYPE; ret numeric:=0; v uuid; motivo text;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  SELECT * INTO pr FROM public.prestadores_servicio WHERE id=p_prestador;
  IF NOT FOUND OR NOT pr.activo THEN RAISE EXCEPTION 'Prestador no disponible'; END IF;
  IF p_fecha IS NULL OR p_fecha>CURRENT_DATE THEN RAISE EXCEPTION 'Fecha de emisión inválida'; END IF;
  IF p_monto IS NULL OR p_monto<=0 OR p_monto<>round(p_monto,2) THEN RAISE EXCEPTION 'Monto inválido'; END IF;
  SELECT * INTO e FROM public.empresa_configuracion WHERE id;
  IF p_monto > e.monto_minimo_retencion_4ta THEN
    IF pr.suspension_numero IS NOT NULL AND pr.suspension_anio=extract(year FROM p_fecha) THEN
      motivo:='Sin retención: constancia de suspensión '||pr.suspension_numero;
    ELSE
      ret:=round(p_monto*e.tasa_retencion_4ta/100,2);
      motivo:='Retención '||e.tasa_retencion_4ta||' % (recibo mayor a S/ '||e.monto_minimo_retencion_4ta||')';
    END IF;
  ELSE
    motivo:='Sin retención: recibo no mayor a S/ '||e.monto_minimo_retencion_4ta;
  END IF;
  INSERT INTO public.recibos_honorarios(prestador_id,serie,numero,fecha_emision,concepto,monto,retencion,archivo_path,creado_por)
  VALUES (p_prestador,upper(btrim(p_serie)),ltrim(btrim(p_numero),'0'),p_fecha,btrim(p_concepto),p_monto,ret,NULLIF(p_archivo_path,''),auth.uid())
  RETURNING id INTO v;
  RETURN jsonb_build_object('id',v,'retencion',ret,'neto',p_monto-ret,'motivo',motivo);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Ese recibo ya está registrado para el prestador';
END; $$;

CREATE FUNCTION public.rpc_pagar_recibo_honorarios(p_id uuid, p_fecha date, p_medio text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  IF p_fecha IS NULL THEN RAISE EXCEPTION 'Indica la fecha de pago'; END IF;
  UPDATE public.recibos_honorarios SET estado='PAGADO', fecha_pago=p_fecha, medio_pago=NULLIF(btrim(p_medio),'') WHERE id=p_id AND estado='PENDIENTE';
  IF NOT FOUND THEN RAISE EXCEPTION 'El recibo no está pendiente de pago'; END IF;
END; $$;

CREATE FUNCTION public.rpc_anular_recibo_honorarios(p_id uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  IF COALESCE(length(btrim(p_motivo)),0)=0 THEN RAISE EXCEPTION 'Indica el motivo'; END IF;
  UPDATE public.recibos_honorarios SET estado='ANULADO', motivo_anulacion=btrim(p_motivo) WHERE id=p_id AND estado='PENDIENTE';
  IF NOT FOUND THEN RAISE EXCEPTION 'Solo se anulan recibos pendientes de pago'; END IF;
END; $$;

-- Formalización: vincula al prestador con una cuenta de colaborador y crea su ficha de trabajador.
-- El contrato (pequeña empresa por defecto) se registra luego en Personal y contratos.
CREATE FUNCTION public.rpc_pasar_prestador_a_planilla(p_prestador uuid, p_colaborador uuid, p_fecha_ingreso date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE pr public.prestadores_servicio%ROWTYPE;
BEGIN
  PERFORM public.fn_planilla_exigir_finanzas();
  SELECT * INTO pr FROM public.prestadores_servicio WHERE id=p_prestador FOR UPDATE;
  IF NOT FOUND OR pr.colaborador_id IS NOT NULL THEN RAISE EXCEPTION 'Prestador no disponible o ya incorporado'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.perfiles WHERE id=p_colaborador AND activo) THEN
    RAISE EXCEPTION 'Selecciona una cuenta de colaborador activa (créala en Usuarios y roles)';
  END IF;
  IF p_fecha_ingreso IS NULL THEN RAISE EXCEPTION 'Indica la fecha de ingreso a planilla'; END IF;
  IF EXISTS (SELECT 1 FROM public.recibos_honorarios WHERE prestador_id=p_prestador AND estado='PENDIENTE') THEN
    RAISE EXCEPTION 'Paga o anula primero los recibos pendientes del prestador';
  END IF;
  UPDATE public.prestadores_servicio SET colaborador_id=p_colaborador, activo=false WHERE id=p_prestador;
  INSERT INTO public.planilla_fichas(colaborador_id,fecha_ingreso,area,banco_sueldo,cuenta_sueldo,actualizado_por)
  VALUES (p_colaborador,p_fecha_ingreso,pr.area,pr.banco,pr.cuenta,auth.uid())
  ON CONFLICT (colaborador_id) DO NOTHING;
END; $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['rpc_guardar_prestador(uuid,jsonb)','rpc_registrar_recibo_honorarios(uuid,text,text,date,text,numeric,text)',
    'rpc_pagar_recibo_honorarios(uuid,date,text)','rpc_anular_recibo_honorarios(uuid,text)','rpc_pasar_prestador_a_planilla(uuid,uuid,date)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.'||f||' FROM PUBLIC,anon,authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.'||f||' TO authenticated';
  END LOOP;
END $$;

-- Archivo del recibo por honorarios electrónico (PDF), en Storage privado.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('erp-recibos-honorarios','erp-recibos-honorarios',FALSE,10485760,ARRAY['application/pdf','image/jpeg','image/png'])
ON CONFLICT (id) DO UPDATE SET public=FALSE, file_size_limit=10485760, allowed_mime_types=ARRAY['application/pdf','image/jpeg','image/png'];

DROP POLICY IF EXISTS erp_recibos_honorarios_select ON storage.objects;
CREATE POLICY erp_recibos_honorarios_select ON storage.objects FOR SELECT TO authenticated
USING (bucket_id='erp-recibos-honorarios' AND (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'))
  AND EXISTS (SELECT 1 FROM public.recibos_honorarios r WHERE r.archivo_path=storage.objects.name));

DROP POLICY IF EXISTS erp_recibos_honorarios_insert ON storage.objects;
CREATE POLICY erp_recibos_honorarios_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id='erp-recibos-honorarios' AND (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'))
  AND (storage.foldername(name))[1] IN (SELECT p.id::text FROM public.prestadores_servicio p)
  AND (storage.foldername(name))[2] = auth.uid()::text
  AND lower(storage.extension(name)) IN ('pdf','jpg','jpeg','png'));

DROP POLICY IF EXISTS erp_recibos_honorarios_delete_orphan ON storage.objects;
CREATE POLICY erp_recibos_honorarios_delete_orphan ON storage.objects FOR DELETE TO authenticated
USING (bucket_id='erp-recibos-honorarios' AND (storage.foldername(name))[2] = auth.uid()::text
  AND NOT EXISTS (SELECT 1 FROM public.recibos_honorarios r WHERE r.archivo_path=storage.objects.name));

COMMIT;
