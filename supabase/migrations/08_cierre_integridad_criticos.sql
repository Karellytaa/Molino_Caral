-- Correcciones posteriores a 07 para RF-06, RF-30, RF-46 y RF-54.
-- Preparar y revisar antes de ejecutar en Supabase.

-- RF-06: no existen escrituras directas; la administración pasa por la RPC.
DROP POLICY IF EXISTS pol_perfiles_write_gg ON public.perfiles;
DROP POLICY IF EXISTS pol_usuario_roles_write_gg ON public.usuario_roles;

REVOKE ALL ON FUNCTION public.rpc_actualizar_usuario_y_roles(
  UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT[]
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_actualizar_usuario_y_roles(
  UUID, TEXT, TEXT, TEXT, BOOLEAN, TEXT[]
) TO authenticated;

-- RF-30: un consumo solo puede nacer mientras el lote está PENDIENTE.
CREATE OR REPLACE FUNCTION public.fn_validar_consumo_cascara()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_estado TEXT;
  v_variedad_prod UUID;
  v_variedad_casc UUID;
  v_kg_disp NUMERIC(12, 2);
BEGIN
  SELECT estado, variedad_id
  INTO v_estado, v_variedad_prod
  FROM public.lotes_produccion
  WHERE id = NEW.lote_produccion_id
  FOR UPDATE;

  IF v_estado IS NULL THEN
    RAISE EXCEPTION 'El lote de producción no existe.';
  END IF;
  IF v_estado <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'No se puede consumir cáscara en un lote ya %. ', v_estado;
  END IF;

  SELECT variedad_id, kg_disponibles
  INTO v_variedad_casc, v_kg_disp
  FROM public.lotes_cascara
  WHERE id = NEW.lote_cascara_id
  FOR UPDATE;

  IF v_variedad_casc IS NULL THEN
    RAISE EXCEPTION 'El lote de cáscara no existe.';
  END IF;
  IF v_variedad_prod <> v_variedad_casc THEN
    RAISE EXCEPTION 'El lote de producción solo puede consumir cáscara de la misma variedad.';
  END IF;
  IF NEW.kg_consumidos > v_kg_disp THEN
    RAISE EXCEPTION 'No se puede consumir más kg de los disponibles.';
  END IF;

  UPDATE public.lotes_cascara
  SET kg_disponibles = kg_disponibles - NEW.kg_consumidos
  WHERE id = NEW.lote_cascara_id;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_proteger_consumos_cascara()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Los consumos de cáscara son inmutables; registre una corrección autorizada.';
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_consumos_cascara ON public.consumos_cascara;
CREATE TRIGGER trg_proteger_consumos_cascara
BEFORE UPDATE OR DELETE ON public.consumos_cascara
FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_consumos_cascara();

-- RF-46: solo la RPC puede insertar o modificar cobros.
DROP POLICY IF EXISTS pol_cobros_insert ON public.cobros;
DROP POLICY IF EXISTS pol_cobros_update ON public.cobros;
DROP POLICY IF EXISTS pol_cobros_delete ON public.cobros;

REVOKE ALL ON FUNCTION public.rpc_registrar_cobro_cuota(UUID, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_cobro_cuota(UUID, NUMERIC, TEXT) TO authenticated;

-- RF-54: impedir reabrir o alterar un ticket ya validado.
CREATE OR REPLACE FUNCTION public.fn_proteger_ticket_validado()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.salida_validada AND (
    NEW.salida_validada IS DISTINCT FROM OLD.salida_validada
    OR NEW.validado_garita_por IS DISTINCT FROM OLD.validado_garita_por
    OR NEW.fecha_salida IS DISTINCT FROM OLD.fecha_salida
    OR NEW.pagado IS DISTINCT FROM OLD.pagado
    OR NEW.kg IS DISTINCT FROM OLD.kg
    OR NEW.producto_id IS DISTINCT FROM OLD.producto_id
    OR NEW.estiba_id IS DISTINCT FROM OLD.estiba_id
  ) THEN
    RAISE EXCEPTION 'Un ticket con salida validada no puede reabrirse ni modificarse.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_ticket_validado ON public.tickets_subproducto;
CREATE TRIGGER trg_proteger_ticket_validado
BEFORE UPDATE ON public.tickets_subproducto
FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_ticket_validado();

REVOKE ALL ON FUNCTION public.rpc_validar_salida_ticket(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_validar_salida_ticket(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_validar_salida_ticket(
  p_ticket_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket RECORD;
  v_stock NUMERIC;
BEGIN
  IF NOT public.tiene_rol('operario') THEN
    RAISE EXCEPTION 'Acceso denegado: solo un Operario puede validar salidas en garita.';
  END IF;

  SELECT *
  INTO v_ticket
  FROM public.tickets_subproducto
  WHERE id = p_ticket_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El ticket indicado no existe.';
  END IF;
  IF v_ticket.salida_validada THEN
    RAISE EXCEPTION 'La salida de este ticket ya fue validada.';
  END IF;
  IF NOT v_ticket.pagado THEN
    RAISE EXCEPTION 'El ticket no puede salir sin pago registrado en caja.';
  END IF;
  IF v_ticket.cajero_id = auth.uid() THEN
    RAISE EXCEPTION 'Quien cobra en caja no puede validar la salida en garita.';
  END IF;

  PERFORM 1
  FROM public.movimientos_inventario m
  WHERE m.producto_id = v_ticket.producto_id
    AND m.estiba_id = v_ticket.estiba_id
    AND m.estado = 'APROBADO'
  FOR UPDATE;

  SELECT COALESCE(SUM(m.kg), 0)
  INTO v_stock
  FROM public.movimientos_inventario m
  WHERE m.producto_id = v_ticket.producto_id
    AND m.estiba_id = v_ticket.estiba_id
    AND m.estado = 'APROBADO';

  IF v_stock < v_ticket.kg THEN
    RAISE EXCEPTION 'No existe stock aprobado suficiente para este ticket.';
  END IF;

  INSERT INTO public.movimientos_inventario (
    tipo, producto_id, presentacion_id, lote_id, estiba_id,
    sacos, kg, estado, motivo, referencia_id, registrado_por, aprobado_por
  ) VALUES (
    'despacho', v_ticket.producto_id, NULL, NULL, v_ticket.estiba_id,
    0, -v_ticket.kg, 'APROBADO',
    'Salida validada de ticket de subproducto',
    v_ticket.id, auth.uid(), auth.uid()
  );

  UPDATE public.tickets_subproducto
  SET salida_validada = TRUE,
      validado_garita_por = auth.uid(),
      fecha_salida = NOW()
  WHERE id = p_ticket_id AND salida_validada = FALSE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La salida de este ticket ya fue validada.';
  END IF;
END;
$$;
