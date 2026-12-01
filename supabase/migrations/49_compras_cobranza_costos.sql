-- Fase 14. Sistema integrado comercial y financiero:
-- órdenes de compra de insumos y cuentas por pagar, antigüedad de la cartera de clientes
-- y costos y rentabilidad por lote de producción.
-- Aplicar después de la migración 48.
BEGIN;

-- 1. Órdenes de compra.
CREATE SEQUENCE public.seq_orden_compra;
CREATE TABLE public.ordenes_compra (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero text NOT NULL UNIQUE DEFAULT ('OC-' || lpad(nextval('public.seq_orden_compra')::text, 5, '0')),
  proveedor_id uuid NOT NULL REFERENCES public.proveedores(id) ON DELETE RESTRICT,
  fecha date NOT NULL DEFAULT CURRENT_DATE,
  condicion_pago_dias integer NOT NULL DEFAULT 0 CHECK (condicion_pago_dias BETWEEN 0 AND 180),
  estado text NOT NULL DEFAULT 'EMITIDA' CHECK (estado IN ('EMITIDA','RECIBIDA','ANULADA')),
  total numeric(12,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  observacion text,
  recibida_en date,
  vencimiento date,
  motivo_anulacion text,
  creado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CHECK (estado<>'RECIBIDA' OR (recibida_en IS NOT NULL AND vencimiento IS NOT NULL)),
  CHECK (estado<>'ANULADA' OR COALESCE(btrim(motivo_anulacion),'')<>'')
);
CREATE TABLE public.orden_compra_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  orden_id uuid NOT NULL REFERENCES public.ordenes_compra(id) ON DELETE CASCADE,
  insumo_id uuid REFERENCES public.insumos_inventario(id) ON DELETE RESTRICT,
  descripcion text NOT NULL CHECK (length(btrim(descripcion)) BETWEEN 1 AND 200),
  cantidad numeric(12,2) NOT NULL CHECK (cantidad > 0),
  precio_unitario numeric(12,4) NOT NULL CHECK (precio_unitario >= 0),
  subtotal numeric(12,2) GENERATED ALWAYS AS (round(cantidad * precio_unitario, 2)) STORED
);
CREATE TABLE public.pagos_proveedor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  orden_id uuid NOT NULL REFERENCES public.ordenes_compra(id) ON DELETE RESTRICT,
  fecha date NOT NULL,
  monto numeric(12,2) NOT NULL CHECK (monto > 0),
  medio text NOT NULL,
  referencia text,
  registrado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);

-- 2. Gastos operativos del mes (para el costo por lote).
CREATE TABLE public.gastos_operativos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mes date NOT NULL CHECK (extract(day FROM mes) = 1),
  categoria text NOT NULL CHECK (categoria IN ('MANTENIMIENTO','ENERGIA','COMBUSTIBLE','ENVASES','TRANSPORTE','ALQUILER','OTROS')),
  monto numeric(12,2) NOT NULL CHECK (monto > 0),
  descripcion text NOT NULL CHECK (length(btrim(descripcion)) BETWEEN 1 AND 200),
  anulado boolean NOT NULL DEFAULT false,
  registrado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ordenes_compra','orden_compra_items','pagos_proveedor','gastos_operativos'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.fn_tiene_algun_rol(ARRAY['gerente_operaciones','gerente_general','gerente_finanzas']))$p$, 'pol_sel_'||t, t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia()', 'trg_audit_'||t, t);
  END LOOP;
END $$;

CREATE FUNCTION public.rpc_oc_crear(p_proveedor uuid, p_fecha date, p_condicion integer, p_observacion text, p_items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid; num text; it jsonb; tot numeric;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general','gerente_finanzas']);
  IF NOT EXISTS (SELECT 1 FROM public.proveedores WHERE id=p_proveedor AND activo) THEN RAISE EXCEPTION 'Selecciona un proveedor activo'; END IF;
  IF jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)=0 THEN RAISE EXCEPTION 'Agrega al menos un ítem'; END IF;
  INSERT INTO public.ordenes_compra(proveedor_id,fecha,condicion_pago_dias,observacion,creado_por)
  VALUES (p_proveedor,COALESCE(p_fecha,CURRENT_DATE),COALESCE(p_condicion,0),NULLIF(btrim(p_observacion),''),auth.uid()) RETURNING id, numero INTO v, num;
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    INSERT INTO public.orden_compra_items(orden_id,insumo_id,descripcion,cantidad,precio_unitario)
    VALUES (v,NULLIF(it->>'insumo_id','')::uuid,btrim(it->>'descripcion'),(it->>'cantidad')::numeric,(it->>'precio_unitario')::numeric);
  END LOOP;
  SELECT sum(subtotal) INTO tot FROM public.orden_compra_items WHERE orden_id=v;
  UPDATE public.ordenes_compra SET total=tot WHERE id=v;
  RETURN jsonb_build_object('id',v,'numero',num,'total',tot);
END; $$;

-- Recepción: ingresa al inventario los ítems vinculados a un insumo y genera la cuenta por pagar.
CREATE FUNCTION public.rpc_oc_recibir(p_id uuid, p_fecha date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE o public.ordenes_compra%ROWTYPE; it record;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general','gerente_finanzas']);
  SELECT * INTO o FROM public.ordenes_compra WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR o.estado<>'EMITIDA' THEN RAISE EXCEPTION 'Solo se reciben órdenes emitidas'; END IF;
  IF p_fecha IS NULL OR p_fecha<o.fecha OR p_fecha>CURRENT_DATE THEN RAISE EXCEPTION 'Fecha de recepción inválida'; END IF;
  FOR it IN SELECT * FROM public.orden_compra_items WHERE orden_id=p_id AND insumo_id IS NOT NULL LOOP
    INSERT INTO public.movimientos_insumo(insumo_id,cantidad,motivo,registrado_por) VALUES (it.insumo_id,it.cantidad,'Recepción '||o.numero,auth.uid());
  END LOOP;
  UPDATE public.ordenes_compra SET estado='RECIBIDA', recibida_en=p_fecha, vencimiento=p_fecha+o.condicion_pago_dias WHERE id=p_id;
END; $$;

CREATE FUNCTION public.rpc_oc_anular(p_id uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general','gerente_finanzas']);
  UPDATE public.ordenes_compra SET estado='ANULADA', motivo_anulacion=btrim(p_motivo) WHERE id=p_id AND estado='EMITIDA';
  IF NOT FOUND THEN RAISE EXCEPTION 'Solo se anulan órdenes emitidas (no recibidas)'; END IF;
END; $$;

CREATE FUNCTION public.rpc_oc_pagar(p_id uuid, p_fecha date, p_monto numeric, p_medio text, p_referencia text) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE o public.ordenes_compra%ROWTYPE; saldo numeric;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general','gerente_finanzas']);
  SELECT * INTO o FROM public.ordenes_compra WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR o.estado<>'RECIBIDA' THEN RAISE EXCEPTION 'Solo se pagan órdenes recibidas'; END IF;
  saldo:=o.total-COALESCE((SELECT sum(monto) FROM public.pagos_proveedor WHERE orden_id=p_id),0);
  IF p_monto IS NULL OR p_monto<=0 OR p_monto>saldo THEN RAISE EXCEPTION 'El pago debe ser mayor a cero y no superar el saldo (S/ %)', saldo; END IF;
  INSERT INTO public.pagos_proveedor(orden_id,fecha,monto,medio,referencia,registrado_por) VALUES (p_id,p_fecha,p_monto,btrim(p_medio),NULLIF(btrim(p_referencia),''),auth.uid());
  RETURN saldo-p_monto;
END; $$;

-- Cuentas por pagar: órdenes recibidas con saldo.
CREATE FUNCTION public.rpc_cuentas_por_pagar()
RETURNS TABLE(orden_id uuid, numero text, proveedor text, recibida_en date, vencimiento date, total numeric, pagado numeric, saldo numeric, dias_vencido integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general','gerente_finanzas']);
  RETURN QUERY SELECT o.id, o.numero, pr.nombre, o.recibida_en, o.vencimiento, o.total, COALESCE(p.pagado,0), o.total-COALESCE(p.pagado,0),
    greatest(CURRENT_DATE-o.vencimiento,0)
  FROM public.ordenes_compra o JOIN public.proveedores pr ON pr.id=o.proveedor_id
  LEFT JOIN LATERAL (SELECT sum(pp.monto) pagado FROM public.pagos_proveedor pp WHERE pp.orden_id=o.id) p ON true
  WHERE o.estado='RECIBIDA' AND o.total-COALESCE(p.pagado,0)>0 ORDER BY o.vencimiento;
END; $$;

-- 3. Antigüedad de la cartera de clientes (cuotas con saldo).
CREATE FUNCTION public.rpc_antiguedad_cartera()
RETURNS TABLE(cuota_id uuid, cliente_id uuid, cliente text, documento text, telefono text, pedido text, numero integer, vencimiento date, monto numeric, pagado numeric, saldo numeric, dias_vencido integer, tramo text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_comercial','gerente_general','gerente_finanzas']);
  RETURN QUERY SELECT q.id, c.id, c.nombre, c.documento::text, c.telefono::text, p.numero_pedido::text, q.numero, q.vencimiento, q.monto, q.monto_pagado,
    q.monto-q.monto_pagado, (CURRENT_DATE-q.vencimiento)::integer,
    CASE WHEN CURRENT_DATE<=q.vencimiento THEN 'POR_VENCER' WHEN CURRENT_DATE-q.vencimiento<=30 THEN '1_30' WHEN CURRENT_DATE-q.vencimiento<=60 THEN '31_60'
         WHEN CURRENT_DATE-q.vencimiento<=90 THEN '61_90' ELSE 'MAS_90' END
  FROM public.cuotas q JOIN public.pedidos p ON p.id=q.pedido_id JOIN public.clientes c ON c.id=p.cliente_id
  WHERE p.estado<>'ANULADO' AND q.monto-q.monto_pagado>0 ORDER BY q.vencimiento;
END; $$;

-- 4. Gastos operativos y costos por lote.
CREATE FUNCTION public.rpc_registrar_gasto(p_mes date, p_categoria text, p_monto numeric, p_descripcion text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general','gerente_finanzas']);
  INSERT INTO public.gastos_operativos(mes,categoria,monto,descripcion,registrado_por) VALUES (date_trunc('month',p_mes)::date,p_categoria,p_monto,btrim(p_descripcion),auth.uid()) RETURNING id INTO v;
  RETURN v;
END; $$;
CREATE FUNCTION public.rpc_anular_gasto(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general','gerente_finanzas']);
  UPDATE public.gastos_operativos SET anulado=true WHERE id=p_id AND NOT anulado;
  IF NOT FOUND THEN RAISE EXCEPTION 'Gasto no disponible'; END IF;
END; $$;

-- Costo por lote aprobado del mes: materia prima (cáscara consumida al costo de compra) + mano de obra
-- (costo de la planilla del mes) + gastos operativos, prorrateados según los kg de arroz pilado de cada lote.
CREATE FUNCTION public.rpc_costos_lotes(p_mes date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m date:=date_trunc('month',p_mes)::date; mo numeric; gastos numeric; repuestos numeric; total_kg numeric; filas jsonb;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general','gerente_finanzas']);
  SELECT COALESCE(sum((l.resultado->>'costo')::numeric),0) INTO mo FROM public.planilla_liquidaciones l
    JOIN public.planilla_detalle d ON d.id=l.detalle_id JOIN public.planilla_periodos p ON p.id=d.periodo_id WHERE p.mes=m;
  SELECT COALESCE(sum(monto),0) INTO gastos FROM public.gastos_operativos WHERE mes=m AND NOT anulado;
  SELECT COALESCE(sum(oi.subtotal/NULLIF(oi.cantidad,0)*ru.cantidad),0) INTO repuestos
    FROM public.mant_repuestos_usados ru JOIN public.mant_ejecuciones e ON e.id=ru.ejecucion_id
    LEFT JOIN LATERAL (SELECT subtotal, cantidad FROM public.orden_compra_items x JOIN public.ordenes_compra o ON o.id=x.orden_id
      WHERE x.insumo_id=ru.insumo_id AND o.estado='RECIBIDA' ORDER BY o.recibida_en DESC LIMIT 1) oi ON true
    WHERE e.fecha_ejecucion>=m AND e.fecha_ejecucion<(m+interval '1 month')::date;
  WITH lotes AS (
    SELECT l.id, l.codigo_lote, l.fecha,
      COALESCE((SELECT sum(s.kg) FROM public.salidas_produccion s JOIN public.productos pr ON pr.id=s.producto_id WHERE s.lote_produccion_id=l.id AND pr.categoria='ARROZ_PILADO'),0) kg_pilado,
      COALESCE((SELECT sum(cc.kg_consumidos * co.costo_total / NULLIF(lc.kg,0)) FROM public.consumos_cascara cc JOIN public.lotes_cascara lc ON lc.id=cc.lote_cascara_id
        LEFT JOIN public.cotizaciones_compra co ON co.lote_cascara_id=lc.id WHERE cc.lote_produccion_id=l.id),0) materia_prima,
      COALESCE((SELECT sum(cc.kg_consumidos) FROM public.consumos_cascara cc WHERE cc.lote_produccion_id=l.id),0) kg_cascara,
      COALESCE((SELECT sum(it.subtotal) FROM public.pedido_items it JOIN public.pedidos p ON p.id=it.pedido_id WHERE it.lote_produccion_id=l.id AND p.estado<>'ANULADO'),0) ventas,
      COALESCE((SELECT sum(it.kg) FROM public.pedido_items it JOIN public.pedidos p ON p.id=it.pedido_id WHERE it.lote_produccion_id=l.id AND p.estado<>'ANULADO'),0) kg_vendidos
    FROM public.lotes_produccion l WHERE l.estado='APROBADO' AND l.fecha>=m AND l.fecha<(m+interval '1 month')::date
  )
  SELECT sum(kg_pilado) INTO total_kg FROM lotes;
  WITH lotes AS (
    SELECT l.id, l.codigo_lote, l.fecha,
      COALESCE((SELECT sum(s.kg) FROM public.salidas_produccion s JOIN public.productos pr ON pr.id=s.producto_id WHERE s.lote_produccion_id=l.id AND pr.categoria='ARROZ_PILADO'),0) kg_pilado,
      COALESCE((SELECT sum(cc.kg_consumidos * co.costo_total / NULLIF(lc.kg,0)) FROM public.consumos_cascara cc JOIN public.lotes_cascara lc ON lc.id=cc.lote_cascara_id
        LEFT JOIN public.cotizaciones_compra co ON co.lote_cascara_id=lc.id WHERE cc.lote_produccion_id=l.id),0) materia_prima,
      COALESCE((SELECT sum(cc.kg_consumidos) FROM public.consumos_cascara cc WHERE cc.lote_produccion_id=l.id),0) kg_cascara,
      COALESCE((SELECT sum(it.subtotal) FROM public.pedido_items it JOIN public.pedidos p ON p.id=it.pedido_id WHERE it.lote_produccion_id=l.id AND p.estado<>'ANULADO'),0) ventas,
      COALESCE((SELECT sum(it.kg) FROM public.pedido_items it JOIN public.pedidos p ON p.id=it.pedido_id WHERE it.lote_produccion_id=l.id AND p.estado<>'ANULADO'),0) kg_vendidos
    FROM public.lotes_produccion l WHERE l.estado='APROBADO' AND l.fecha>=m AND l.fecha<(m+interval '1 month')::date
  ), calc AS (
    SELECT *, CASE WHEN COALESCE(total_kg,0)>0 THEN kg_pilado/total_kg ELSE 0 END prop FROM lotes
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('lote_id',id,'codigo',codigo_lote,'fecha',fecha,'kg_cascara',round(kg_cascara,2),'kg_pilado',round(kg_pilado,2),
      'rendimiento',CASE WHEN kg_cascara>0 THEN round(kg_pilado/kg_cascara*100,1) END,
      'materia_prima',round(materia_prima,2),'mano_obra',round(mo*prop,2),'gastos',round((gastos+repuestos)*prop,2),
      'costo_total',round(materia_prima+(mo+gastos+repuestos)*prop,2),
      'costo_kg',CASE WHEN kg_pilado>0 THEN round((materia_prima+(mo+gastos+repuestos)*prop)/kg_pilado,4) END,
      'ventas',round(ventas,2),'kg_vendidos',round(kg_vendidos,2),
      'precio_kg',CASE WHEN kg_vendidos>0 THEN round(ventas/kg_vendidos,4) END,
      'margen_kg',CASE WHEN kg_vendidos>0 AND kg_pilado>0 THEN round(ventas/kg_vendidos-(materia_prima+(mo+gastos+repuestos)*prop)/kg_pilado,4) END
    ) ORDER BY fecha),'[]') INTO filas FROM calc;
  RETURN jsonb_build_object('mes',m,'mano_obra',mo,'gastos',gastos,'repuestos',round(repuestos,2),'kg_pilado',COALESCE(total_kg,0),'lotes',filas);
END; $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['rpc_oc_crear(uuid,date,integer,text,jsonb)','rpc_oc_recibir(uuid,date)','rpc_oc_anular(uuid,text)','rpc_oc_pagar(uuid,date,numeric,text,text)',
    'rpc_cuentas_por_pagar()','rpc_antiguedad_cartera()','rpc_registrar_gasto(date,text,numeric,text)','rpc_anular_gasto(uuid)','rpc_costos_lotes(date)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.'||f||' FROM PUBLIC,anon,authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.'||f||' TO authenticated';
  END LOOP;
END $$;

COMMIT;
