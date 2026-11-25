-- Integración transaccional de producción y tickets de subproductos.
-- Preparar y revisar antes de ejecutar en Supabase.

CREATE TABLE IF NOT EXISTS public.ticket_subproducto_lotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.tickets_subproducto(id) ON DELETE CASCADE,
  lote_id UUID NOT NULL REFERENCES public.lotes_produccion(id) ON DELETE RESTRICT,
  estiba_id UUID NOT NULL REFERENCES public.estibas(id) ON DELETE RESTRICT,
  kg NUMERIC(12, 2) NOT NULL CHECK (kg > 0),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ticket_id, lote_id, estiba_id)
);

CREATE INDEX IF NOT EXISTS idx_ticket_subproducto_lotes_ticket
  ON public.ticket_subproducto_lotes(ticket_id);
CREATE INDEX IF NOT EXISTS idx_ticket_subproducto_lotes_stock
  ON public.ticket_subproducto_lotes(lote_id, estiba_id);

ALTER TABLE public.ticket_subproducto_lotes ENABLE ROW LEVEL SECURITY;
CREATE POLICY pol_ticket_subproducto_lotes_select
  ON public.ticket_subproducto_lotes FOR SELECT TO authenticated USING (TRUE);

CREATE OR REPLACE FUNCTION public.rpc_registrar_lote_produccion(
  p_lote JSONB,
  p_consumos JSONB,
  p_salidas JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

  INSERT INTO public.lotes_produccion (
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
    IF v_consumo.kg_consumidos IS NULL OR v_consumo.kg_consumidos <= 0 THEN
      RAISE EXCEPTION 'Cada consumo debe tener kilogramos positivos.';
    END IF;
    INSERT INTO public.consumos_cascara(lote_produccion_id, lote_cascara_id, kg_consumidos)
    VALUES (v_lote_id, v_consumo.lote_cascara_id, v_consumo.kg_consumidos);
  END LOOP;

  FOR v_salida IN
    SELECT * FROM jsonb_to_recordset(p_salidas) AS x(
      producto_id UUID, presentacion_id UUID, estiba_id UUID,
      sacos INTEGER, kg NUMERIC
    )
  LOOP
    IF v_salida.kg IS NULL OR v_salida.kg <= 0 OR v_salida.sacos IS NULL OR v_salida.sacos < 0 THEN
      RAISE EXCEPTION 'Cada salida debe tener kilogramos positivos y sacos no negativos.';
    END IF;
    INSERT INTO public.salidas_produccion(
      lote_produccion_id, producto_id, presentacion_id, sacos, kg, estiba_id
    )
    VALUES (
      v_lote_id, v_salida.producto_id, v_salida.presentacion_id,
      v_salida.sacos, v_salida.kg, v_salida.estiba_id
    )
    RETURNING id INTO v_salida_id;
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

CREATE OR REPLACE FUNCTION public.rpc_registrar_ticket_subproducto(
  p_ticket JSONB,
  p_asignaciones JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket_id UUID;
  v_asignacion RECORD;
  v_stock NUMERIC;
  v_total NUMERIC := 0;
BEGIN
  IF NOT public.tiene_rol('operario') THEN
    RAISE EXCEPTION 'Acceso denegado: solo un Operario puede emitir tickets.';
  END IF;
  IF jsonb_array_length(COALESCE(p_asignaciones, '[]'::JSONB)) = 0 THEN
    RAISE EXCEPTION 'El ticket debe asignar al menos un lote de origen.';
  END IF;

  FOR v_asignacion IN
    SELECT * FROM jsonb_to_recordset(p_asignaciones) AS x(
      lote_id UUID, estiba_id UUID, kg NUMERIC
    )
  LOOP
    IF v_asignacion.kg IS NULL OR v_asignacion.kg <= 0 THEN
      RAISE EXCEPTION 'Cada asignación debe tener kilogramos positivos.';
    END IF;
    IF v_asignacion.estiba_id <> (p_ticket->>'estiba_id')::UUID THEN
      RAISE EXCEPTION 'La estiba del ticket debe coincidir con sus asignaciones.';
    END IF;
    PERFORM 1
    FROM public.movimientos_inventario m
    WHERE m.producto_id = (p_ticket->>'producto_id')::UUID
      AND m.lote_id = v_asignacion.lote_id
      AND m.estiba_id = v_asignacion.estiba_id
      AND m.estado = 'APROBADO'
    FOR UPDATE;
    SELECT COALESCE(SUM(m.kg), 0) INTO v_stock
    FROM public.movimientos_inventario m
    WHERE m.producto_id = (p_ticket->>'producto_id')::UUID
      AND m.lote_id = v_asignacion.lote_id
      AND m.estiba_id = v_asignacion.estiba_id
      AND m.estado = 'APROBADO';
    v_stock := v_stock - COALESCE((
      SELECT SUM(tsl.kg)
      FROM public.ticket_subproducto_lotes tsl
      JOIN public.tickets_subproducto ts ON ts.id = tsl.ticket_id
      WHERE tsl.lote_id = v_asignacion.lote_id
        AND tsl.estiba_id = v_asignacion.estiba_id
        AND ts.producto_id = (p_ticket->>'producto_id')::UUID
        AND ts.salida_validada = FALSE
    ), 0);
    IF v_asignacion.kg > v_stock THEN
      RAISE EXCEPTION 'La asignación supera el stock disponible del lote.';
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
    UPPER(TRIM(p_ticket->>'numero_ticket')), (p_ticket->>'producto_id')::UUID,
    (p_ticket->>'estiba_id')::UUID, TRIM(p_ticket->>'comprador_nombre'),
    (p_ticket->>'kg')::NUMERIC, (p_ticket->>'importe')::NUMERIC,
    auth.uid(), FALSE, FALSE
  )
  RETURNING id INTO v_ticket_id;

  INSERT INTO public.ticket_subproducto_lotes(ticket_id, lote_id, estiba_id, kg)
  SELECT v_ticket_id, x.lote_id, x.estiba_id, x.kg
  FROM jsonb_to_recordset(p_asignaciones) AS x(lote_id UUID, estiba_id UUID, kg NUMERIC);
  RETURN v_ticket_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_registrar_cobro_ticket(
  p_ticket_id UUID,
  p_recibo_numero TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket public.tickets_subproducto%ROWTYPE;
  v_recibo TEXT := TRIM(COALESCE(p_recibo_numero, ''));
BEGIN
  IF NOT public.tiene_rol('gerente_finanzas') THEN
    RAISE EXCEPTION 'Acceso denegado: solo Gerencia de Finanzas puede cobrar tickets.';
  END IF;
  SELECT * INTO v_ticket FROM public.tickets_subproducto WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El ticket indicado no existe.'; END IF;
  IF v_ticket.salida_validada THEN RAISE EXCEPTION 'Un ticket validado no puede cobrarse nuevamente.'; END IF;
  IF v_ticket.pagado THEN RAISE EXCEPTION 'El ticket ya está pagado.'; END IF;
  IF v_recibo = '' THEN RAISE EXCEPTION 'El recibo es obligatorio.'; END IF;
  UPDATE public.tickets_subproducto
  SET pagado = TRUE, recibo_numero = v_recibo, cajero_id = auth.uid(), fecha_cobro = NOW()
  WHERE id = p_ticket_id AND pagado = FALSE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El ticket ya fue cobrado.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_validar_salida_ticket(p_ticket_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket public.tickets_subproducto%ROWTYPE;
  v_asignacion RECORD;
  v_stock NUMERIC;
BEGIN
  IF NOT public.tiene_rol('operario') THEN
    RAISE EXCEPTION 'Acceso denegado: solo un Operario puede validar salidas.';
  END IF;
  SELECT * INTO v_ticket FROM public.tickets_subproducto WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El ticket indicado no existe.'; END IF;
  IF v_ticket.salida_validada THEN RAISE EXCEPTION 'La salida ya fue validada.'; END IF;
  IF NOT v_ticket.pagado THEN RAISE EXCEPTION 'El ticket no puede salir sin pago.'; END IF;
  IF v_ticket.cajero_id = auth.uid() THEN RAISE EXCEPTION 'El cajero no puede validar su ticket.'; END IF;

  FOR v_asignacion IN
    SELECT * FROM public.ticket_subproducto_lotes WHERE ticket_id = p_ticket_id ORDER BY id FOR UPDATE
  LOOP
    PERFORM 1 FROM public.movimientos_inventario m
    WHERE m.producto_id = v_ticket.producto_id
      AND m.lote_id = v_asignacion.lote_id
      AND m.estiba_id = v_asignacion.estiba_id
      AND m.estado = 'APROBADO'
    FOR UPDATE;
    SELECT COALESCE(SUM(m.kg), 0) INTO v_stock
    FROM public.movimientos_inventario m
    WHERE m.producto_id = v_ticket.producto_id
      AND m.lote_id = v_asignacion.lote_id
      AND m.estiba_id = v_asignacion.estiba_id
      AND m.estado = 'APROBADO';
    v_stock := v_stock - COALESCE((
      SELECT SUM(tsl.kg)
      FROM public.ticket_subproducto_lotes tsl
      JOIN public.tickets_subproducto ts ON ts.id = tsl.ticket_id
      WHERE tsl.lote_id = v_asignacion.lote_id
        AND tsl.estiba_id = v_asignacion.estiba_id
        AND ts.producto_id = v_ticket.producto_id
        AND ts.salida_validada = FALSE
        AND tsl.ticket_id <> p_ticket_id
    ), 0);
    IF v_stock < v_asignacion.kg THEN
      RAISE EXCEPTION 'El stock del lote asignado ya no es suficiente.';
    END IF;
    INSERT INTO public.movimientos_inventario(
      tipo, producto_id, lote_id, estiba_id, sacos, kg, estado,
      motivo, referencia_id, registrado_por, aprobado_por
    )
    VALUES (
      'despacho', v_ticket.producto_id, v_asignacion.lote_id, v_asignacion.estiba_id,
      0, -v_asignacion.kg, 'APROBADO', 'Salida validada de ticket de subproducto',
      p_ticket_id, auth.uid(), auth.uid()
    );
  END LOOP;

  UPDATE public.tickets_subproducto
  SET salida_validada = TRUE, validado_garita_por = auth.uid(), fecha_salida = NOW()
  WHERE id = p_ticket_id AND salida_validada = FALSE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La salida ya fue validada.'; END IF;
END;
$$;

DROP POLICY IF EXISTS pol_tickets_subproducto_select ON public.tickets_subproducto;
CREATE POLICY pol_tickets_subproducto_select
  ON public.tickets_subproducto FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS pol_tickets_subproducto_insert ON public.tickets_subproducto;
DROP POLICY IF EXISTS pol_tickets_subproducto_update ON public.tickets_subproducto;
DROP POLICY IF EXISTS pol_tickets_subproducto_delete ON public.tickets_subproducto;

REVOKE INSERT, UPDATE, DELETE ON public.consumos_cascara FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.tickets_subproducto FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.ticket_subproducto_lotes FROM authenticated;

REVOKE ALL ON FUNCTION public.rpc_registrar_lote_produccion(JSONB, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_lote_produccion(JSONB, JSONB, JSONB) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_registrar_ticket_subproducto(JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_ticket_subproducto(JSONB, JSONB) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_registrar_cobro_ticket(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_cobro_ticket(UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_validar_salida_ticket(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_validar_salida_ticket(UUID) TO authenticated;

DROP TRIGGER IF EXISTS trg_bitacora_ticket_subproducto_lotes ON public.ticket_subproducto_lotes;
CREATE TRIGGER trg_bitacora_ticket_subproducto_lotes
AFTER INSERT OR UPDATE OR DELETE ON public.ticket_subproducto_lotes
FOR EACH ROW EXECUTE FUNCTION public.fn_registrar_bitacora();
