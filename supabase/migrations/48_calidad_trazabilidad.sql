-- Fase 13. Control de calidad por lote (laboratorio) y trazabilidad completa:
-- agricultor -> lote de cáscara -> lote de producción -> análisis -> pedido -> cliente/despacho.
-- Un lote RECHAZADO no puede pasar a orden de despacho ni salir por garita.
-- Aplicar después de la migración 47.
BEGIN;

CREATE TABLE public.parametros_calidad (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  humedad_max numeric(5,2) NOT NULL DEFAULT 14 CHECK (humedad_max BETWEEN 5 AND 30),
  quebrado_max numeric(5,2) NOT NULL DEFAULT 15 CHECK (quebrado_max BETWEEN 0 AND 100),
  blancura_min numeric(5,2) NOT NULL DEFAULT 38 CHECK (blancura_min BETWEEN 0 AND 100),
  impurezas_max numeric(5,2) NOT NULL DEFAULT 1 CHECK (impurezas_max BETWEEN 0 AND 100),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.parametros_calidad DEFAULT VALUES;

CREATE TABLE public.analisis_calidad (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_produccion_id uuid NOT NULL REFERENCES public.lotes_produccion(id) ON DELETE RESTRICT,
  fecha timestamptz NOT NULL DEFAULT now(),
  humedad_pct numeric(5,2) NOT NULL CHECK (humedad_pct BETWEEN 0 AND 40),
  quebrado_pct numeric(5,2) NOT NULL CHECK (quebrado_pct BETWEEN 0 AND 100),
  blancura numeric(5,2) NOT NULL CHECK (blancura BETWEEN 0 AND 100),
  impurezas_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (impurezas_pct BETWEEN 0 AND 100),
  coccion text NOT NULL CHECK (coccion IN ('BUENA','REGULAR','DEFICIENTE')),
  calibracion_obtenida text,
  resultado text NOT NULL CHECK (resultado IN ('APROBADO','OBSERVADO','RECHAZADO')),
  motivo text,
  observacion text,
  analista_id uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_analisis_calidad_lote ON public.analisis_calidad(lote_produccion_id, fecha DESC);

ALTER TABLE public.parametros_calidad ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analisis_calidad ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parametros_calidad, public.analisis_calidad FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.parametros_calidad, public.analisis_calidad TO authenticated;
CREATE POLICY pol_sel_parametros_calidad ON public.parametros_calidad FOR SELECT TO authenticated USING (true);
CREATE POLICY pol_sel_analisis_calidad ON public.analisis_calidad FOR SELECT TO authenticated
USING (public.fn_tiene_algun_rol(ARRAY['operario','gerente_operaciones','gerente_general','gerente_comercial','gerente_finanzas']));
CREATE TRIGGER trg_analisis_calidad_audit AFTER INSERT ON public.analisis_calidad FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();

-- Último resultado de calidad del lote (SIN_ANALISIS si no tiene).
CREATE FUNCTION public.fn_calidad_lote(p_lote uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT COALESCE((SELECT resultado FROM public.analisis_calidad WHERE lote_produccion_id=p_lote ORDER BY fecha DESC, creado_en DESC LIMIT 1),'SIN_ANALISIS');
$$;
GRANT EXECUTE ON FUNCTION public.fn_calidad_lote(uuid) TO authenticated;

-- El resultado lo determina el servidor según los parámetros de calidad.
CREATE FUNCTION public.rpc_registrar_analisis_calidad(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE pc public.parametros_calidad%ROWTYPE; h numeric; q numeric; b numeric; i numeric; c text; res text:='APROBADO'; motivos text[]:='{}'; v uuid;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['operario','gerente_operaciones','gerente_general']);
  IF NOT EXISTS (SELECT 1 FROM public.lotes_produccion WHERE id=(p->>'lote_produccion_id')::uuid AND estado<>'RECHAZADO') THEN
    RAISE EXCEPTION 'Selecciona un lote de producción válido';
  END IF;
  SELECT * INTO pc FROM public.parametros_calidad WHERE id;
  h:=(p->>'humedad_pct')::numeric; q:=(p->>'quebrado_pct')::numeric; b:=(p->>'blancura')::numeric; i:=COALESCE(NULLIF(p->>'impurezas_pct','')::numeric,0); c:=p->>'coccion';
  IF h>pc.humedad_max THEN res:='RECHAZADO'; motivos:=motivos||format('Humedad %s %% (máx. %s %%)',h,pc.humedad_max); END IF;
  IF q>pc.quebrado_max THEN res:='RECHAZADO'; motivos:=motivos||format('Grano quebrado %s %% (máx. %s %%)',q,pc.quebrado_max); END IF;
  IF c='DEFICIENTE' THEN res:='RECHAZADO'; motivos:=motivos||'Cocción deficiente'::text; END IF;
  IF res<>'RECHAZADO' AND (b<pc.blancura_min OR i>pc.impurezas_max OR c='REGULAR') THEN
    res:='OBSERVADO';
    IF b<pc.blancura_min THEN motivos:=motivos||format('Blancura %s (mín. %s)',b,pc.blancura_min); END IF;
    IF i>pc.impurezas_max THEN motivos:=motivos||format('Impurezas %s %% (máx. %s %%)',i,pc.impurezas_max); END IF;
    IF c='REGULAR' THEN motivos:=motivos||'Cocción regular'::text; END IF;
  END IF;
  INSERT INTO public.analisis_calidad(lote_produccion_id,fecha,humedad_pct,quebrado_pct,blancura,impurezas_pct,coccion,calibracion_obtenida,resultado,motivo,observacion,analista_id)
  VALUES ((p->>'lote_produccion_id')::uuid,COALESCE(NULLIF(p->>'fecha','')::timestamptz,now()),h,q,b,i,c,NULLIF(btrim(p->>'calibracion_obtenida'),''),res,
    NULLIF(array_to_string(motivos,'; '),''),NULLIF(btrim(p->>'observacion'),''),auth.uid()) RETURNING id INTO v;
  RETURN jsonb_build_object('id',v,'resultado',res,'motivo',array_to_string(motivos,'; '));
END; $$;

CREATE FUNCTION public.rpc_guardar_parametros_calidad(p_humedad numeric, p_quebrado numeric, p_blancura numeric, p_impurezas numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general']);
  UPDATE public.parametros_calidad SET humedad_max=p_humedad, quebrado_max=p_quebrado, blancura_min=p_blancura, impurezas_max=p_impurezas, actualizado_en=now() WHERE id;
END; $$;

-- Bloqueo: un pedido con un lote rechazado no puede pasar a despacho ni salir por garita.
CREATE FUNCTION public.fn_bloquear_despacho_lote_rechazado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE lote text;
BEGIN
  IF (NEW.estado IN ('ORDEN_DESPACHO','DESPACHADO') AND OLD.estado IS DISTINCT FROM NEW.estado)
     OR (NEW.salida_validada_garita AND NOT OLD.salida_validada_garita) THEN
    SELECT l.codigo_lote INTO lote FROM public.pedido_items it JOIN public.lotes_produccion l ON l.id=it.lote_produccion_id
    WHERE it.pedido_id=NEW.id AND public.fn_calidad_lote(l.id)='RECHAZADO' LIMIT 1;
    IF lote IS NOT NULL THEN
      RAISE EXCEPTION 'El lote % fue rechazado en control de calidad: no se puede despachar', lote;
    END IF;
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_bloquear_despacho_lote_rechazado BEFORE UPDATE ON public.pedidos
FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_despacho_lote_rechazado();

-- Trazabilidad completa de un lote de producción.
CREATE FUNCTION public.rpc_trazabilidad_lote(p_lote uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE r jsonb;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['operario','gerente_operaciones','gerente_general','gerente_comercial','gerente_finanzas']);
  SELECT jsonb_build_object(
    'lote', (SELECT jsonb_build_object('id',l.id,'codigo',l.codigo_lote,'fecha',l.fecha,'turno',l.turno,'estado',l.estado,'merma_kg',l.merma_kg,
              'horas_operacion',l.horas_operacion,'variedad',v.nombre,'calidad',public.fn_calidad_lote(l.id))
            FROM public.lotes_produccion l JOIN public.variedades v ON v.id=l.variedad_id WHERE l.id=p_lote),
    'origen', COALESCE((SELECT jsonb_agg(jsonb_build_object('lote_cascara',lc.codigo_lote,'fecha',lc.fecha,'kg_consumidos',cc.kg_consumidos,
              'humedad',lc.humedad,'impurezas',lc.impurezas,'agricultor',a.nombre,'documento',a.documento,'zona',a.zona,
              'precio_fanega',co.precio_fanega) ORDER BY lc.fecha)
            FROM public.consumos_cascara cc JOIN public.lotes_cascara lc ON lc.id=cc.lote_cascara_id JOIN public.agricultores a ON a.id=lc.agricultor_id
            LEFT JOIN public.cotizaciones_compra co ON co.lote_cascara_id=lc.id WHERE cc.lote_produccion_id=p_lote),'[]'),
    'salidas', COALESCE((SELECT jsonb_agg(jsonb_build_object('producto',pr.nombre,'categoria',pr.categoria,'sacos',s.sacos,'kg',s.kg,'estiba',e.codigo))
            FROM public.salidas_produccion s JOIN public.productos pr ON pr.id=s.producto_id JOIN public.estibas e ON e.id=s.estiba_id WHERE s.lote_produccion_id=p_lote),'[]'),
    'calidad', COALESCE((SELECT jsonb_agg(to_jsonb(a) - 'analista_id' ORDER BY a.fecha DESC) FROM public.analisis_calidad a WHERE a.lote_produccion_id=p_lote),'[]'),
    'destinos', COALESCE((SELECT jsonb_agg(jsonb_build_object('pedido',p.numero_pedido,'fecha',p.fecha,'estado',p.estado,'cliente',c.nombre,'documento',c.documento,
              'destino',c.destino,'calibracion',it.calibracion,'sacos',it.sacos,'kg',it.kg,'salida_garita',p.fecha_salida_garita) ORDER BY p.fecha)
            FROM public.pedido_items it JOIN public.pedidos p ON p.id=it.pedido_id JOIN public.clientes c ON c.id=p.cliente_id
            WHERE it.lote_produccion_id=p_lote AND p.estado<>'ANULADO'),'[]')
  ) INTO r;
  IF r->'lote' IS NULL OR r->'lote'='null'::jsonb THEN RAISE EXCEPTION 'Lote no encontrado'; END IF;
  RETURN r;
END; $$;

-- Busca lotes por código de lote de producción, de cáscara, número de pedido o cliente.
CREATE FUNCTION public.rpc_buscar_trazabilidad(p_texto text)
RETURNS TABLE(lote_id uuid, codigo text, fecha date, estado text, calidad text, coincidencia text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE t text:='%'||lower(btrim(COALESCE(p_texto,'')))||'%';
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['operario','gerente_operaciones','gerente_general','gerente_comercial','gerente_finanzas']);
  RETURN QUERY SELECT DISTINCT ON (l.id) l.id, l.codigo_lote::text, l.fecha, l.estado, public.fn_calidad_lote(l.id),
    CASE WHEN lower(l.codigo_lote) LIKE t THEN 'Lote de producción' WHEN lower(lc.codigo_lote) LIKE t THEN 'Lote de cáscara '||lc.codigo_lote
         WHEN lower(p.numero_pedido) LIKE t THEN 'Pedido '||p.numero_pedido ELSE 'Cliente '||c.nombre END
  FROM public.lotes_produccion l
  LEFT JOIN public.consumos_cascara cc ON cc.lote_produccion_id=l.id LEFT JOIN public.lotes_cascara lc ON lc.id=cc.lote_cascara_id
  LEFT JOIN public.pedido_items it ON it.lote_produccion_id=l.id LEFT JOIN public.pedidos p ON p.id=it.pedido_id LEFT JOIN public.clientes c ON c.id=p.cliente_id
  WHERE btrim(COALESCE(p_texto,''))='' OR lower(l.codigo_lote) LIKE t OR lower(lc.codigo_lote) LIKE t OR lower(p.numero_pedido) LIKE t OR lower(c.nombre) LIKE t
  ORDER BY l.id, l.fecha DESC LIMIT 100;
END; $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['rpc_registrar_analisis_calidad(jsonb)','rpc_guardar_parametros_calidad(numeric,numeric,numeric,numeric)',
    'rpc_trazabilidad_lote(uuid)','rpc_buscar_trazabilidad(text)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.'||f||' FROM PUBLIC,anon,authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.'||f||' TO authenticated';
  END LOOP;
END $$;

COMMIT;
