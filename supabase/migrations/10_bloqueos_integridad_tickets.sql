-- Cierre de concurrencia, privacidad y validaciones de tickets.
-- Preparar y revisar antes de ejecutar en Supabase.

CREATE OR REPLACE FUNCTION public.fn_bloquear_stock(
  p_producto_id UUID,
  p_lote_id UUID,
  p_estiba_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      format('%s:%s:%s', p_producto_id, p_lote_id, p_estiba_id),
      0
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_bloquear_stock(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_bloquear_stock(UUID, UUID, UUID) TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.tickets_subproducto'::regclass
      AND conname = 'uq_tickets_subproducto_recibo_numero'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.tickets_subproducto'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%(recibo_numero)%'
  ) THEN
    ALTER TABLE public.tickets_subproducto
      ADD CONSTRAINT uq_tickets_subproducto_recibo_numero UNIQUE (recibo_numero);
  END IF;
END;
$$;

DROP POLICY IF EXISTS pol_tickets_subproducto_select ON public.tickets_subproducto;
CREATE POLICY pol_tickets_subproducto_select
  ON public.tickets_subproducto FOR SELECT TO authenticated
  USING (
    public.tiene_rol('gerente_general')
    OR public.tiene_rol('gerente_finanzas')
  );

DROP POLICY IF EXISTS pol_ticket_subproducto_lotes_select ON public.ticket_subproducto_lotes;
CREATE POLICY pol_ticket_subproducto_lotes_select
  ON public.ticket_subproducto_lotes FOR SELECT TO authenticated
  USING (
    public.tiene_rol('operario')
    OR public.tiene_rol('gerente_finanzas')
    OR public.tiene_rol('gerente_general')
  );

CREATE OR REPLACE VIEW public.tickets_subproductos_operacion AS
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
LEFT JOIN public.perfiles o ON o.id = t.operario_id;

GRANT SELECT ON public.tickets_subproductos_operacion TO authenticated;

ALTER FUNCTION public.rpc_registrar_lote_produccion(JSONB, JSONB, JSONB)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_registrar_ticket_subproducto(JSONB, JSONB)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_registrar_cobro_ticket(UUID, TEXT)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_validar_salida_ticket(UUID)
  SET search_path = pg_catalog, public;

CREATE OR REPLACE FUNCTION public.rpc_registrar_ticket_subproducto(
  p_ticket JSONB,
  p_asignaciones JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_ticket_id UUID;
  v_producto_id UUID;
  v_estiba_ticket UUID;
  v_asignacion RECORD;
  v_stock NUMERIC;
  v_reservado NUMERIC;
  v_total NUMERIC := 0;
BEGIN
  IF NOT public.tiene_rol('operario') THEN
    RAISE EXCEPTION 'Acceso denegado: solo un Operario puede emitir tickets.';
  END IF;

  IF NULLIF(TRIM(COALESCE(p_ticket->>'numero_ticket', '')), '') IS NULL
     OR NULLIF(TRIM(COALESCE(p_ticket->>'comprador_nombre', '')), '') IS NULL
     OR NULLIF(TRIM(COALESCE(p_ticket->>'producto_id', '')), '') IS NULL
     OR NULLIF(TRIM(COALESCE(p_ticket->>'estiba_id', '')), '') IS NULL
     OR (p_ticket->>'kg') IS NULL
     OR (p_ticket->>'importe') IS NULL
     OR (p_ticket->>'kg')::NUMERIC <= 0
     OR (p_ticket->>'importe')::NUMERIC <= 0 THEN
    RAISE EXCEPTION 'Número, comprador, producto, estiba, kg e importe son obligatorios y válidos.';
  END IF;
  IF jsonb_array_length(COALESCE(p_asignaciones, '[]'::JSONB)) = 0 THEN
    RAISE EXCEPTION 'El ticket debe asignar al menos un lote de origen.';
  END IF;

  v_producto_id := (p_ticket->>'producto_id')::UUID;
  v_estiba_ticket := (p_ticket->>'estiba_id')::UUID;

  FOR v_asignacion IN
    SELECT x.*
    FROM jsonb_to_recordset(p_asignaciones) AS x(
      lote_id UUID, estiba_id UUID, kg NUMERIC
    )
    ORDER BY x.lote_id, x.estiba_id
  LOOP
    IF v_asignacion.lote_id IS NULL
       OR v_asignacion.estiba_id IS NULL
       OR v_asignacion.kg IS NULL
       OR v_asignacion.kg <= 0
       OR v_asignacion.estiba_id <> v_estiba_ticket THEN
      RAISE EXCEPTION 'La asignación de lote, estiba y kilogramos no es válida.';
    END IF;

    PERFORM public.fn_bloquear_stock(
      v_producto_id, v_asignacion.lote_id, v_asignacion.estiba_id
    );

    SELECT COALESCE(SUM(m.kg), 0)
    INTO v_stock
    FROM public.movimientos_inventario m
    WHERE m.producto_id = v_producto_id
      AND m.lote_id = v_asignacion.lote_id
      AND m.estiba_id = v_asignacion.estiba_id
      AND m.estado = 'APROBADO';

    SELECT COALESCE(SUM(tsl.kg), 0)
    INTO v_reservado
    FROM public.ticket_subproducto_lotes tsl
    JOIN public.tickets_subproducto ts ON ts.id = tsl.ticket_id
    WHERE ts.producto_id = v_producto_id
      AND tsl.lote_id = v_asignacion.lote_id
      AND tsl.estiba_id = v_asignacion.estiba_id
      AND ts.salida_validada = FALSE;

    IF v_asignacion.kg > v_stock - v_reservado THEN
      RAISE EXCEPTION 'La asignación supera el stock aprobado disponible del lote.';
    END IF;
    v_total := v_total + v_asignacion.kg;
  END LOOP;

  IF v_total <> (p_ticket->>'kg')::NUMERIC THEN
    RAISE EXCEPTION 'Las asignaciones deben coincidir exactamente con los kg del ticket.';
  END IF;

  INSERT INTO public.tickets_subproducto(
    numero_ticket, producto_id, estiba_id, comprador_nombre, kg, importe,
    operario_id, pagado, salida_validada
  )
  VALUES (
    UPPER(TRIM(p_ticket->>'numero_ticket')), v_producto_id, v_estiba_ticket,
    TRIM(p_ticket->>'comprador_nombre'), (p_ticket->>'kg')::NUMERIC,
    (p_ticket->>'importe')::NUMERIC, auth.uid(), FALSE, FALSE
  )
  RETURNING id INTO v_ticket_id;

  INSERT INTO public.ticket_subproducto_lotes(ticket_id, lote_id, estiba_id, kg)
  SELECT v_ticket_id, x.lote_id, x.estiba_id, x.kg
  FROM jsonb_to_recordset(p_asignaciones) AS x(lote_id UUID, estiba_id UUID, kg NUMERIC);

  RETURN v_ticket_id;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'El número de ticket o uno de sus datos únicos ya existe.';
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_registrar_cobro_ticket(
  p_ticket_id UUID,
  p_recibo_numero TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_ticket public.tickets_subproducto%ROWTYPE;
  v_recibo TEXT := TRIM(COALESCE(p_recibo_numero, ''));
BEGIN
  IF NOT public.tiene_rol('gerente_finanzas') THEN
    RAISE EXCEPTION 'Acceso denegado: solo Gerencia de Finanzas puede cobrar tickets.';
  END IF;
  IF v_recibo = '' THEN
    RAISE EXCEPTION 'El recibo es obligatorio.';
  END IF;

  SELECT * INTO v_ticket
  FROM public.tickets_subproducto
  WHERE id = p_ticket_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El ticket indicado no existe.'; END IF;
  IF v_ticket.salida_validada THEN
    RAISE EXCEPTION 'Un ticket validado no puede cobrarse nuevamente.';
  END IF;
  IF v_ticket.pagado THEN
    RAISE EXCEPTION 'El ticket ya está pagado.';
  END IF;

  UPDATE public.tickets_subproducto
  SET pagado = TRUE, recibo_numero = v_recibo,
      cajero_id = auth.uid(), fecha_cobro = NOW()
  WHERE id = p_ticket_id AND pagado = FALSE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El ticket ya fue cobrado.'; END IF;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'El número de recibo ya fue utilizado.';
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_validar_salida_ticket(p_ticket_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_ticket public.tickets_subproducto%ROWTYPE;
  v_asignacion RECORD;
  v_stock NUMERIC;
  v_reservado NUMERIC;
BEGIN
  IF NOT public.tiene_rol('operario') THEN
    RAISE EXCEPTION 'Acceso denegado: solo un Operario puede validar salidas.';
  END IF;

  SELECT * INTO v_ticket
  FROM public.tickets_subproducto
  WHERE id = p_ticket_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El ticket indicado no existe.'; END IF;
  IF v_ticket.salida_validada THEN RAISE EXCEPTION 'La salida ya fue validada.'; END IF;
  IF NOT v_ticket.pagado THEN RAISE EXCEPTION 'El ticket no puede salir sin pago.'; END IF;
  IF v_ticket.cajero_id = auth.uid() THEN
    RAISE EXCEPTION 'El cajero no puede validar su propio ticket.';
  END IF;

  FOR v_asignacion IN
    SELECT tsl.*
    FROM public.ticket_subproducto_lotes tsl
    WHERE tsl.ticket_id = p_ticket_id
    ORDER BY tsl.lote_id, tsl.estiba_id
    FOR UPDATE
  LOOP
    PERFORM public.fn_bloquear_stock(
      v_ticket.producto_id, v_asignacion.lote_id, v_asignacion.estiba_id
    );
    SELECT COALESCE(SUM(m.kg), 0)
    INTO v_stock
    FROM public.movimientos_inventario m
    WHERE m.producto_id = v_ticket.producto_id
      AND m.lote_id = v_asignacion.lote_id
      AND m.estiba_id = v_asignacion.estiba_id
      AND m.estado = 'APROBADO';
    SELECT COALESCE(SUM(tsl.kg), 0)
    INTO v_reservado
    FROM public.ticket_subproducto_lotes tsl
    JOIN public.tickets_subproducto ts ON ts.id = tsl.ticket_id
    WHERE ts.producto_id = v_ticket.producto_id
      AND tsl.lote_id = v_asignacion.lote_id
      AND tsl.estiba_id = v_asignacion.estiba_id
      AND ts.salida_validada = FALSE
      AND tsl.ticket_id <> p_ticket_id;
    IF v_stock - v_reservado < v_asignacion.kg THEN
      RAISE EXCEPTION 'El stock del lote asignado ya no es suficiente.';
    END IF;
    INSERT INTO public.movimientos_inventario(
      tipo, producto_id, lote_id, estiba_id, sacos, kg, estado,
      motivo, referencia_id, registrado_por, aprobado_por
    )
    VALUES (
      'despacho', v_ticket.producto_id, v_asignacion.lote_id,
      v_asignacion.estiba_id, 0, -v_asignacion.kg, 'APROBADO',
      'Salida validada de ticket de subproducto', p_ticket_id,
      auth.uid(), auth.uid()
    );
  END LOOP;

  UPDATE public.tickets_subproducto
  SET salida_validada = TRUE, validado_garita_por = auth.uid(), fecha_salida = NOW()
  WHERE id = p_ticket_id AND salida_validada = FALSE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La salida ya fue validada.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_registrar_lote_produccion(
  p_lote JSONB,
  p_consumos JSONB,
  p_salidas JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_lote_id UUID;
  v_salida_id UUID;
  v_consumo RECORD;
  v_salida RECORD;
BEGIN
  IF NOT (public.tiene_rol('operario') OR public.tiene_rol('gerente_operaciones')) THEN
    RAISE EXCEPTION 'Acceso denegado: solo un usuario de Producción puede registrar lotes.';
  END IF;
  IF jsonb_array_length(COALESCE(p_consumos, '[]'::JSONB)) = 0
     OR jsonb_array_length(COALESCE(p_salidas, '[]'::JSONB)) = 0 THEN
    RAISE EXCEPTION 'El lote debe incluir consumos y salidas.';
  END IF;
  IF NULLIF(TRIM(COALESCE(p_lote->>'codigo_lote', '')), '') IS NULL
     OR NULLIF(TRIM(COALESCE(p_lote->>'fecha', '')), '') IS NULL
     OR NULLIF(TRIM(COALESCE(p_lote->>'variedad_id', '')), '') IS NULL
     OR p_lote->>'turno' NOT IN ('MANANA', 'TARDE', 'NOCHE')
     OR (p_lote->>'horas_operacion')::NUMERIC <= 0
     OR (p_lote->>'merma_kg')::NUMERIC < 0 THEN
    RAISE EXCEPTION 'Los datos del lote de producción no son válidos.';
  END IF;

  INSERT INTO public.lotes_produccion(
    codigo_lote, variedad_id, fecha, turno, horas_operacion,
    merma_kg, motivo_ajuste_merma, estado, operario_id
  )
  VALUES (
    UPPER(TRIM(p_lote->>'codigo_lote')), (p_lote->>'variedad_id')::UUID,
    (p_lote->>'fecha')::DATE, p_lote->>'turno',
    (p_lote->>'horas_operacion')::NUMERIC, (p_lote->>'merma_kg')::NUMERIC,
    NULLIF(TRIM(p_lote->>'motivo_ajuste_merma'), ''), 'PENDIENTE', auth.uid()
  )
  RETURNING id INTO v_lote_id;

  FOR v_consumo IN
    SELECT * FROM jsonb_to_recordset(p_consumos) AS x(
      lote_cascara_id UUID, kg_consumidos NUMERIC
    )
  LOOP
    IF v_consumo.lote_cascara_id IS NULL
       OR v_consumo.kg_consumidos IS NULL
       OR v_consumo.kg_consumidos <= 0 THEN
      RAISE EXCEPTION 'Cada consumo debe tener lote y kilogramos positivos.';
    END IF;
    INSERT INTO public.consumos_cascara(lote_produccion_id, lote_cascara_id, kg_consumidos)
    VALUES (v_lote_id, v_consumo.lote_cascara_id, v_consumo.kg_consumidos);
  END LOOP;

  FOR v_salida IN
    SELECT * FROM jsonb_to_recordset(p_salidas) AS x(
      producto_id UUID, presentacion_id UUID, estiba_id UUID,
      sacos INTEGER, kg NUMERIC
    )
    ORDER BY x.producto_id, x.estiba_id
  LOOP
    IF v_salida.producto_id IS NULL OR v_salida.estiba_id IS NULL
       OR v_salida.kg IS NULL OR v_salida.kg <= 0
       OR v_salida.sacos IS NULL OR v_salida.sacos < 0 THEN
      RAISE EXCEPTION 'Cada salida debe tener producto, estiba, kg y sacos válidos.';
    END IF;
    INSERT INTO public.salidas_produccion(
      lote_produccion_id, producto_id, presentacion_id, sacos, kg, estiba_id
    )
    VALUES (
      v_lote_id, v_salida.producto_id, v_salida.presentacion_id,
      v_salida.sacos, v_salida.kg, v_salida.estiba_id
    )
    RETURNING id INTO v_salida_id;
    PERFORM public.fn_bloquear_stock(
      v_salida.producto_id, v_lote_id, v_salida.estiba_id
    );
    INSERT INTO public.movimientos_inventario(
      tipo, producto_id, presentacion_id, lote_id, estiba_id, sacos, kg,
      estado, referencia_id, registrado_por
    )
    VALUES (
      'produccion', v_salida.producto_id, v_salida.presentacion_id, v_lote_id,
      v_salida.estiba_id, v_salida.sacos, v_salida.kg, 'PENDIENTE',
      v_salida_id, auth.uid()
    );
  END LOOP;
  RETURN v_lote_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_aprobar_lote_produccion(
  p_lote_id UUID,
  p_decision TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_estado TEXT;
  v_movimiento RECORD;
BEGIN
  IF NOT public.tiene_rol('gerente_operaciones') THEN
    RAISE EXCEPTION 'Acceso denegado: solo Gerencia de Operaciones puede decidir lotes.';
  END IF;
  IF p_decision NOT IN ('APROBADO', 'RECHAZADO') THEN
    RAISE EXCEPTION 'Decisión inválida.';
  END IF;
  SELECT estado INTO v_estado
  FROM public.lotes_produccion
  WHERE id = p_lote_id
  FOR UPDATE;
  IF NOT FOUND OR v_estado <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'El lote no está pendiente o no existe.';
  END IF;

  FOR v_movimiento IN
    SELECT * FROM public.movimientos_inventario
    WHERE lote_id = p_lote_id AND tipo = 'produccion'
    ORDER BY producto_id, estiba_id
  LOOP
    PERFORM public.fn_bloquear_stock(
      v_movimiento.producto_id, v_movimiento.lote_id, v_movimiento.estiba_id
    );
  END LOOP;

  IF p_decision = 'RECHAZADO' THEN
    UPDATE public.lotes_cascara lc
    SET kg_disponibles = lc.kg_disponibles + consumos.total_kg
    FROM (
      SELECT lote_cascara_id, SUM(kg_consumidos) AS total_kg
      FROM public.consumos_cascara
      WHERE lote_produccion_id = p_lote_id
      GROUP BY lote_cascara_id
    ) consumos
    WHERE lc.id = consumos.lote_cascara_id;
  END IF;

  UPDATE public.lotes_produccion
  SET estado = p_decision, aprobado_por = auth.uid(), fecha_aprobacion = NOW()
  WHERE id = p_lote_id AND estado = 'PENDIENTE';
  IF NOT FOUND THEN RAISE EXCEPTION 'El lote ya fue decidido.'; END IF;
  UPDATE public.movimientos_inventario
  SET estado = p_decision, aprobado_por = auth.uid()
  WHERE lote_id = p_lote_id AND tipo = 'produccion';
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_ajustar_inventario(
  p_producto_id UUID,
  p_presentacion_id UUID,
  p_lote_id UUID,
  p_estiba_id UUID,
  p_sacos INT,
  p_kg NUMERIC,
  p_motivo TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_mov_id UUID;
  v_stock NUMERIC;
  v_reservado NUMERIC;
BEGIN
  IF NOT (public.tiene_rol('gerente_operaciones') OR public.tiene_rol('gerente_general')) THEN
    RAISE EXCEPTION 'Solo Gerencia de Operaciones o Gerencia General puede ajustar inventario.';
  END IF;
  IF p_lote_id IS NULL OR p_kg IS NULL OR p_kg = 0
     OR p_motivo IS NULL OR LENGTH(TRIM(p_motivo)) < 5 THEN
    RAISE EXCEPTION 'El lote, cantidad distinta de cero y motivo son obligatorios.';
  END IF;
  PERFORM public.fn_bloquear_stock(p_producto_id, p_lote_id, p_estiba_id);
  IF p_kg < 0 THEN
    SELECT COALESCE(SUM(m.kg), 0) INTO v_stock
    FROM public.movimientos_inventario m
    WHERE m.producto_id = p_producto_id AND m.lote_id = p_lote_id
      AND m.estiba_id = p_estiba_id AND m.estado = 'APROBADO';
    SELECT COALESCE(SUM(tsl.kg), 0) INTO v_reservado
    FROM public.ticket_subproducto_lotes tsl
    JOIN public.tickets_subproducto ts ON ts.id = tsl.ticket_id
    WHERE ts.producto_id = p_producto_id AND tsl.lote_id = p_lote_id
      AND tsl.estiba_id = p_estiba_id AND ts.salida_validada = FALSE;
    IF ABS(p_kg) > v_stock - v_reservado THEN
      RAISE EXCEPTION 'El ajuste dejaría sin stock una reserva existente.';
    END IF;
  END IF;
  INSERT INTO public.movimientos_inventario(
    tipo, producto_id, presentacion_id, lote_id, estiba_id, sacos, kg,
    estado, motivo, registrado_por, aprobado_por
  )
  VALUES (
    'ajuste', p_producto_id, p_presentacion_id, p_lote_id, p_estiba_id,
    p_sacos, p_kg, 'APROBADO', TRIM(p_motivo), auth.uid(), auth.uid()
  )
  RETURNING id INTO v_mov_id;
  RETURN v_mov_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_registrar_lote_produccion(JSONB, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_lote_produccion(JSONB, JSONB, JSONB) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_registrar_ticket_subproducto(JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_ticket_subproducto(JSONB, JSONB) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_registrar_cobro_ticket(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_cobro_ticket(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_validar_salida_ticket(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_validar_salida_ticket(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_aprobar_lote_produccion(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_aprobar_lote_produccion(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_ajustar_inventario(UUID, UUID, UUID, UUID, INT, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_ajustar_inventario(UUID, UUID, UUID, UUID, INT, NUMERIC, TEXT) TO authenticated;
