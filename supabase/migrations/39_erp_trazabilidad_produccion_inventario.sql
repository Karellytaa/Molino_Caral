BEGIN;

GRANT SELECT ON public.salidas_produccion TO authenticated;
CREATE POLICY pol_salidas_produccion_lectura_operativa ON public.salidas_produccion
  FOR SELECT TO authenticated
  USING (
    public.tiene_rol('operario')
    OR public.tiene_rol('gerente_operaciones')
    OR public.tiene_rol('gerente_general')
    OR (
      public.tiene_rol('gerente_finanzas')
      AND EXISTS (
        SELECT 1 FROM public.productos p
        WHERE p.id = salidas_produccion.producto_id AND p.categoria = 'SUBPRODUCTO'
      )
      AND EXISTS (
        SELECT 1 FROM public.lotes_produccion l
        WHERE l.id = salidas_produccion.lote_produccion_id AND l.estado = 'APROBADO'
      )
    )
  );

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
  v_kg_lote NUMERIC;
  v_kg_presentacion NUMERIC;
  v_sacos_presentacion NUMERIC;
  v_reservado NUMERIC;
BEGIN
  IF NOT (public.tiene_rol('gerente_operaciones') OR public.tiene_rol('gerente_general')) THEN
    RAISE EXCEPTION 'Solo Gerencia de Operaciones o Gerencia General puede ajustar inventario.';
  END IF;
  IF p_producto_id IS NULL OR p_lote_id IS NULL OR p_estiba_id IS NULL
     OR p_kg IS NULL OR p_kg = 0 OR abs(p_kg) >= 10000000000
     OR p_kg <> round(p_kg, 2) OR p_sacos IS NULL
     OR p_motivo IS NULL OR length(trim(p_motivo)) < 5 THEN
    RAISE EXCEPTION 'Indica producto, lote, estiba, sacos, kilogramos distintos de cero con hasta dos decimales y un motivo.';
  END IF;

  PERFORM public.fn_bloquear_stock(p_producto_id, p_lote_id, p_estiba_id);

  IF p_kg < 0 OR p_sacos < 0 THEN
    SELECT coalesce(sum(m.kg), 0),
      coalesce(sum(m.kg) FILTER (WHERE m.presentacion_id IS NOT DISTINCT FROM p_presentacion_id), 0),
      coalesce(sum(m.sacos) FILTER (WHERE m.presentacion_id IS NOT DISTINCT FROM p_presentacion_id), 0)
    INTO v_kg_lote, v_kg_presentacion, v_sacos_presentacion
    FROM public.movimientos_inventario m
    WHERE m.producto_id = p_producto_id AND m.lote_id = p_lote_id
      AND m.estiba_id = p_estiba_id AND m.estado = 'APROBADO';

    IF (p_kg < 0 AND v_kg_presentacion + p_kg < 0)
       OR (p_sacos < 0 AND v_sacos_presentacion + p_sacos < 0) THEN
      RAISE EXCEPTION 'La reducción supera el saldo aprobado de la presentación en ese lote y estiba.';
    END IF;

    IF p_kg < 0 THEN
      SELECT coalesce(sum(tsl.kg), 0) INTO v_reservado
      FROM public.ticket_subproducto_lotes tsl
      JOIN public.tickets_subproducto ts ON ts.id = tsl.ticket_id
      WHERE ts.producto_id = p_producto_id AND tsl.lote_id = p_lote_id
        AND tsl.estiba_id = p_estiba_id AND ts.salida_validada = FALSE;

      IF v_kg_lote + p_kg < v_reservado THEN
        RAISE EXCEPTION 'El ajuste dejaría sin stock una reserva existente.';
      END IF;
    END IF;
  END IF;

  INSERT INTO public.movimientos_inventario(
    tipo, producto_id, presentacion_id, lote_id, estiba_id, sacos, kg,
    estado, motivo, registrado_por, aprobado_por
  )
  VALUES (
    'ajuste', p_producto_id, p_presentacion_id, p_lote_id, p_estiba_id,
    p_sacos, p_kg, 'APROBADO', trim(p_motivo), auth.uid(), auth.uid()
  )
  RETURNING id INTO v_mov_id;

  RETURN v_mov_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_ajustar_inventario(UUID, UUID, UUID, UUID, INT, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ajustar_inventario(UUID, UUID, UUID, UUID, INT, NUMERIC, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
