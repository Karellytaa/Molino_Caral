-- Cierre de concurrencia para cobros, pedidos e inventario.
-- Preparar y revisar antes de ejecutar en Supabase.

CREATE OR REPLACE FUNCTION public.rpc_registrar_cobro_cuota(
    p_cuota_id UUID,
    p_monto NUMERIC,
    p_recibo_numero TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_pedido public.pedidos%ROWTYPE;
    v_cuota public.cuotas%ROWTYPE;
    v_cobro_id UUID;
    v_cliente_id UUID;
    v_pedido_id UUID;
    v_tiene_vencidas BOOLEAN;
    v_recibo TEXT := TRIM(COALESCE(p_recibo_numero, ''));
    v_monto_pagado NUMERIC;
BEGIN
    IF NOT public.tiene_rol('gerente_finanzas') THEN
        RAISE EXCEPTION 'Acceso denegado: solo Gerencia de Finanzas puede registrar cobros.';
    END IF;

    IF p_monto IS NULL OR p_monto <= 0 OR v_recibo = '' THEN
        RAISE EXCEPTION 'Monto y recibo son obligatorios y válidos.';
    END IF;

    -- Obtener el pedido relacionado, sin bloquear todavía la cuota.
    SELECT pedido_id
    INTO v_pedido_id
    FROM public.cuotas
    WHERE id = p_cuota_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'La cuota indicada no existe.';
    END IF;

    -- Orden de bloqueo: pedido y después cuota.
    SELECT *
    INTO v_pedido
    FROM public.pedidos
    WHERE id = v_pedido_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El pedido indicado no existe.';
    END IF;

    IF v_pedido.estado = 'ANULADO' THEN
        RAISE EXCEPTION 'No se puede cobrar una cuota de un pedido anulado.';
    END IF;

    SELECT *
    INTO v_cuota
    FROM public.cuotas
    WHERE id = p_cuota_id
    FOR UPDATE;

    IF NOT FOUND OR v_cuota.pedido_id IS DISTINCT FROM v_pedido_id THEN
        RAISE EXCEPTION 'La relación de la cuota con el pedido cambió. Intente nuevamente.';
    END IF;

    v_monto_pagado := COALESCE(v_cuota.monto_pagado, 0);

    IF COALESCE(v_cuota.pagada, FALSE)
       OR v_monto_pagado + p_monto > v_cuota.monto THEN
        RAISE EXCEPTION 'El monto excede el saldo pendiente de la cuota.';
    END IF;

    INSERT INTO public.cobros (
        cuota_id,
        monto,
        recibo_numero,
        cajero_id
    )
    VALUES (
        p_cuota_id,
        p_monto,
        v_recibo,
        auth.uid()
    )
    RETURNING id INTO v_cobro_id;

    UPDATE public.cuotas
    SET monto_pagado = v_monto_pagado + p_monto,
        pagada = (v_monto_pagado + p_monto >= v_cuota.monto)
    WHERE id = p_cuota_id;

    v_cliente_id := v_pedido.cliente_id;

    IF v_monto_pagado + p_monto >= v_cuota.monto THEN
        UPDATE public.avisos
        SET leido = TRUE
        WHERE tipo = 'cuota_atrasada'
          AND referencia_id = p_cuota_id;
    END IF;

    -- Serializar el recálculo del estado de pago del cliente.
    PERFORM 1
    FROM public.clientes
    WHERE id = v_cliente_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No se encontró el cliente del pedido.';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.cuotas cu
        JOIN public.pedidos pe ON pe.id = cu.pedido_id
        WHERE pe.cliente_id = v_cliente_id
          AND pe.estado <> 'ANULADO'
          AND cu.pagada = FALSE
          AND cu.vencimiento < CURRENT_DATE
    )
    INTO v_tiene_vencidas;

    UPDATE public.clientes
    SET estado_pago = CASE
        WHEN v_tiene_vencidas THEN 'EN_ATRASO'
        ELSE 'AL_DIA'
    END
    WHERE id = v_cliente_id;

    RETURN v_cobro_id;

EXCEPTION
    WHEN unique_violation THEN
        RAISE EXCEPTION 'El recibo ya fue utilizado.';
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_actualizar_estado_pedido(
    p_pedido_id UUID,
    p_estado TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_actual TEXT;
BEGIN
    IF NOT (
        public.tiene_rol('gerente_comercial')
        OR public.tiene_rol('gerente_general')
    ) THEN
        RAISE EXCEPTION 'Acceso denegado: solo Comercial o Gerencia General puede actualizar pedidos.';
    END IF;

    IF p_estado IS NULL
       OR p_estado NOT IN (
           'REGISTRADO',
           'ORDEN_DESPACHO',
           'DESPACHADO',
           'ANULADO'
       ) THEN
        RAISE EXCEPTION 'Estado de pedido inválido.';
    END IF;

    SELECT estado
    INTO v_actual
    FROM public.pedidos
    WHERE id = p_pedido_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El pedido no existe.';
    END IF;

    -- Evitar saltos de estado y modificaciones de pedidos cerrados.
    IF v_actual = 'REGISTRADO' THEN
        IF p_estado NOT IN ('ORDEN_DESPACHO', 'ANULADO') THEN
            RAISE EXCEPTION 'Desde REGISTRADO solo se permite generar orden de despacho o anular.';
        END IF;

    ELSIF v_actual = 'ORDEN_DESPACHO' THEN
        IF p_estado NOT IN ('DESPACHADO', 'ANULADO') THEN
            RAISE EXCEPTION 'Desde ORDEN_DESPACHO solo se permite despachar o anular.';
        END IF;

    ELSE
        RAISE EXCEPTION 'El pedido ya se encuentra cerrado o no admite esta transición.';
    END IF;

    UPDATE public.pedidos
    SET estado = p_estado
    WHERE id = p_pedido_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_registrar_cobro_cuota(UUID, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_cobro_cuota(UUID, NUMERIC, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_actualizar_estado_pedido(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_actualizar_estado_pedido(UUID, TEXT) TO authenticated;

DROP POLICY IF EXISTS pol_mov_inv_insert ON public.movimientos_inventario;
REVOKE INSERT, UPDATE, DELETE ON public.movimientos_inventario FROM authenticated;

DROP POLICY IF EXISTS pol_tickets_subproducto_select ON public.tickets_subproducto;
CREATE POLICY pol_tickets_subproducto_select
  ON public.tickets_subproducto FOR SELECT TO authenticated
  USING (public.tiene_rol('gerente_finanzas') OR public.tiene_rol('gerente_general'));

DROP POLICY IF EXISTS pol_ticket_subproducto_lotes_select ON public.ticket_subproducto_lotes;
REVOKE SELECT ON public.ticket_subproducto_lotes FROM authenticated;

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
WHERE
    public.tiene_rol('operario')
    OR public.tiene_rol('gerente_finanzas')
    OR public.tiene_rol('gerente_general');

CREATE OR REPLACE VIEW public.ticket_subproducto_lotes_operacion
WITH (security_invoker = false)
AS
SELECT
    a.ticket_id,
    a.lote_id,
    a.estiba_id,
    a.kg
FROM public.ticket_subproducto_lotes a
JOIN public.tickets_subproducto t ON t.id = a.ticket_id
WHERE
    public.tiene_rol('operario')
    OR public.tiene_rol('gerente_finanzas')
    OR public.tiene_rol('gerente_general');

GRANT SELECT ON public.tickets_subproductos_operacion TO authenticated;
GRANT SELECT ON public.ticket_subproducto_lotes_operacion TO authenticated;

ALTER FUNCTION public.fn_bloquear_stock(UUID, UUID, UUID)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_actualizar_usuario_y_roles(UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT[])
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_registrar_cobro_ticket(UUID, TEXT)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_validar_salida_ticket(UUID)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_registrar_ticket_subproducto(JSONB, JSONB)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_registrar_lote_produccion(JSONB, JSONB, JSONB)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_aprobar_lote_produccion(UUID, TEXT)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_ajustar_inventario(UUID, UUID, UUID, UUID, INT, NUMERIC, TEXT)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.fn_validar_consumo_cascara()
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.fn_proteger_consumos_cascara()
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.fn_proteger_ticket_validado()
  SET search_path = pg_catalog, public;

REVOKE ALL ON FUNCTION public.fn_bloquear_stock(UUID, UUID, UUID) FROM PUBLIC, authenticated;
REVOKE ALL ON FUNCTION public.rpc_actualizar_usuario_y_roles(UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_registrar_cobro_ticket(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_validar_salida_ticket(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_registrar_ticket_subproducto(JSONB, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_registrar_lote_produccion(JSONB, JSONB, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_aprobar_lote_produccion(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_ajustar_inventario(UUID, UUID, UUID, UUID, INT, NUMERIC, TEXT) FROM PUBLIC;
