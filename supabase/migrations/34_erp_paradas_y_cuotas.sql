BEGIN;

GRANT SELECT, INSERT ON public.paradas_maquina TO authenticated;

CREATE POLICY pol_paradas_erp_select ON public.paradas_maquina
  FOR SELECT TO authenticated
  USING (public.tiene_rol('operario') OR public.tiene_rol('gerente_operaciones')
    OR public.tiene_rol('gerente_general'));

CREATE POLICY pol_paradas_erp_insert ON public.paradas_maquina
  FOR INSERT TO authenticated
  WITH CHECK (
    (public.tiene_rol('operario') OR public.tiene_rol('gerente_operaciones'))
    AND registrado_por = auth.uid() AND aprobado_por IS NULL AND estado = 'PENDIENTE'
    AND btrim(causa) <> ''
    AND EXISTS (SELECT 1 FROM public.equipos WHERE id = equipo_id AND activo)
  );

REVOKE UPDATE ON public.paradas_maquina FROM authenticated;
GRANT UPDATE (estado, aprobado_por) ON public.paradas_maquina TO authenticated;

CREATE POLICY pol_paradas_erp_update ON public.paradas_maquina
  FOR UPDATE TO authenticated
  USING (public.tiene_rol('gerente_operaciones') AND estado = 'PENDIENTE')
  WITH CHECK (public.tiene_rol('gerente_operaciones') AND estado IN ('APROBADO', 'RECHAZADO')
    AND aprobado_por = auth.uid());

CREATE FUNCTION public.rpc_programar_cuotas_pedido(p_pedido_id uuid, p_cantidad integer, p_primer_vencimiento date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  pedido public.pedidos%ROWTYPE;
  max_cuotas integer;
  total_centavos bigint;
BEGIN
  IF NOT (public.tiene_rol('gerente_comercial') OR public.tiene_rol('gerente_general')) THEN
    RAISE EXCEPTION 'Tu rol no tiene permiso para programar cuotas.';
  END IF;

  SELECT * INTO pedido FROM public.pedidos WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND OR pedido.estado = 'ANULADO' THEN
    RAISE EXCEPTION 'El pedido no está disponible para programar cuotas.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cuotas WHERE pedido_id = p_pedido_id) THEN
    RAISE EXCEPTION 'El pedido ya tiene cuotas registradas.';
  END IF;

  SELECT plazo_max_cuotas INTO max_cuotas FROM public.clientes WHERE id = pedido.cliente_id;
  total_centavos := pedido.total_soles * 100;
  IF p_cantidad IS NULL OR p_cantidad < 1 OR p_cantidad > max_cuotas OR p_cantidad > total_centavos THEN
    RAISE EXCEPTION 'La cantidad de cuotas debe ser positiva, respetar el máximo del cliente (%) y permitir importes mayores a cero.', max_cuotas;
  END IF;
  IF p_primer_vencimiento IS NULL OR NOT isfinite(p_primer_vencimiento) THEN
    RAISE EXCEPTION 'Indica la fecha del primer vencimiento.';
  END IF;

  INSERT INTO public.cuotas (pedido_id, numero, monto, vencimiento)
  SELECT p_pedido_id, numero,
    (total_centavos / p_cantidad + CASE WHEN numero <= total_centavos % p_cantidad THEN 1 ELSE 0 END) / 100.0,
    (p_primer_vencimiento + make_interval(months => numero - 1))::date
  FROM generate_series(1, p_cantidad) AS serie(numero);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_programar_cuotas_pedido(uuid, integer, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_programar_cuotas_pedido(uuid, integer, date) TO authenticated;

COMMIT;
