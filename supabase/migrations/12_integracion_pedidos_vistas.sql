-- Integración transaccional de pedidos y vistas operativas.
-- Preparar y revisar antes de ejecutar en Supabase.

CREATE OR REPLACE VIEW public.tickets_subproductos_operacion
WITH (security_invoker = false)
AS
SELECT
  t.id,
  t.numero_ticket,
  t.producto_id,
  p.codigo AS producto_codigo,
  p.nombre AS producto_nombre,
  t.estiba_id,
  e.codigo AS estiba_codigo,
  t.comprador_nombre,
  t.kg,
  t.pagado,
  t.salida_validada,
  t.fecha_salida,
  t.operario_id,
  o.nombre_completo AS operario_nombre,
  t.creado_en
FROM public.tickets_subproducto t
JOIN public.productos p ON p.id = t.producto_id
JOIN public.estibas e ON e.id = t.estiba_id
LEFT JOIN public.perfiles o ON o.id = t.operario_id
WHERE public.tiene_rol('operario')
   OR public.tiene_rol('gerente_finanzas')
   OR public.tiene_rol('gerente_general');

CREATE OR REPLACE VIEW public.ticket_subproducto_lotes_operacion
WITH (security_invoker = false)
AS
SELECT tsl.ticket_id, tsl.lote_id, tsl.estiba_id, tsl.kg
FROM public.ticket_subproducto_lotes tsl
WHERE public.tiene_rol('operario')
   OR public.tiene_rol('gerente_finanzas')
   OR public.tiene_rol('gerente_general');

GRANT SELECT ON public.tickets_subproductos_operacion TO authenticated;
GRANT SELECT ON public.ticket_subproducto_lotes_operacion TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_registrar_pedido(
  p_pedido JSONB,
  p_items JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pedido_id UUID;
  v_item RECORD;
  v_total NUMERIC := 0;
  v_subtotal NUMERIC;
BEGIN
  IF NOT (public.tiene_rol('gerente_comercial') OR public.tiene_rol('gerente_general')) THEN
    RAISE EXCEPTION 'Acceso denegado: solo Comercial o Gerencia General puede registrar pedidos.';
  END IF;
  IF NULLIF(TRIM(COALESCE(p_pedido->>'numero_pedido', '')), '') IS NULL
     OR NULLIF(TRIM(COALESCE(p_pedido->>'cliente_id', '')), '') IS NULL
     OR NULLIF(TRIM(COALESCE(p_pedido->>'vendedor_id', '')), '') IS NULL
     OR jsonb_array_length(COALESCE(p_items, '[]'::JSONB)) = 0 THEN
    RAISE EXCEPTION 'El pedido debe incluir número, cliente, vendedor y al menos un detalle.';
  END IF;

  INSERT INTO public.pedidos(
    numero_pedido, cliente_id, total_soles, estado, vendedor_id, observaciones
  )
  VALUES (
    UPPER(TRIM(p_pedido->>'numero_pedido')),
    (p_pedido->>'cliente_id')::UUID,
    0,
    'REGISTRADO',
    (p_pedido->>'vendedor_id')::UUID,
    NULLIF(TRIM(p_pedido->>'observaciones'), '')
  )
  RETURNING id INTO v_pedido_id;

  FOR v_item IN
    SELECT *
    FROM jsonb_to_recordset(p_items) AS x(
      producto_id UUID,
      presentacion_id UUID,
      lote_produccion_id UUID,
      estiba_id UUID,
      calibracion TEXT,
      sacos INTEGER,
      kg NUMERIC,
      precio_venta NUMERIC
    )
  LOOP
    IF v_item.producto_id IS NULL
       OR v_item.presentacion_id IS NULL
       OR v_item.kg IS NULL OR v_item.kg <= 0
       OR v_item.sacos IS NULL OR v_item.sacos <= 0
       OR v_item.precio_venta IS NULL OR v_item.precio_venta <= 0
       OR NULLIF(TRIM(COALESCE(v_item.calibracion, '')), '') IS NULL THEN
      RAISE EXCEPTION 'El detalle del pedido no es válido.';
    END IF;

    v_subtotal := ROUND(v_item.kg * v_item.precio_venta, 2);
    INSERT INTO public.pedido_items(
      pedido_id, producto_id, presentacion_id, lote_produccion_id, estiba_id,
      calibracion, sacos, kg, precio_venta, subtotal
    )
    VALUES (
      v_pedido_id, v_item.producto_id, v_item.presentacion_id,
      v_item.lote_produccion_id, v_item.estiba_id,
      TRIM(v_item.calibracion), v_item.sacos, v_item.kg,
      v_item.precio_venta, v_subtotal
    );
    v_total := v_total + v_subtotal;
  END LOOP;

  UPDATE public.pedidos
  SET total_soles = v_total
  WHERE id = v_pedido_id;
  RETURN v_pedido_id;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'El número de pedido ya fue utilizado.';
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_registrar_pedido(JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_pedido(JSONB, JSONB) TO authenticated;
ALTER FUNCTION public.rpc_registrar_pedido(JSONB, JSONB)
  SET search_path = pg_catalog, public;
