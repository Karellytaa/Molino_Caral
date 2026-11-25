-- Correcciones de riesgos críticos RF-06, RF-07, RF-30, RF-46 y RF-54.
-- Preparar y revisar antes de ejecutar en Supabase.

-- RF-07: los usuarios generales solo consultan su propia fila privada.
-- Los datos no sensibles se exponen mediante una vista separada.
DROP POLICY IF EXISTS pol_perfiles_select ON public.perfiles;
CREATE POLICY pol_perfiles_select_privacidad ON public.perfiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.tiene_rol('gerente_general'));

CREATE OR REPLACE VIEW public.perfiles_publicos AS
SELECT
  p.id,
  p.nombre_completo,
  p.cargo,
  p.activo,
  p.creado_en,
  p.actualizado_en
FROM public.perfiles p;

GRANT SELECT ON public.perfiles_publicos TO authenticated;

-- RF-06: administrar usuarios y roles con bloqueo de todos los gerentes activos.
CREATE OR REPLACE FUNCTION public.rpc_actualizar_usuario_y_roles(
  p_usuario_id UUID,
  p_nombre_completo TEXT,
  p_cargo TEXT,
  p_telefono TEXT,
  p_activo BOOLEAN,
  p_roles_codigos TEXT[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rol_codigo TEXT;
  v_rol_id UUID;
  v_objetivo_es_gerente BOOLEAN;
  v_gerentes_activos INTEGER;
BEGIN
  IF NOT public.tiene_rol('gerente_general') THEN
    RAISE EXCEPTION 'Acceso denegado: Solo el Gerente General puede administrar usuarios y roles.';
  END IF;

  IF array_length(p_roles_codigos, 1) IS NULL OR array_length(p_roles_codigos, 1) = 0 THEN
    RAISE EXCEPTION 'El usuario debe tener al menos un rol asignado.';
  END IF;

  -- Orden estable + FOR UPDATE serializa cambios concurrentes sobre este conjunto.
  PERFORM p.id
  FROM public.perfiles p
  JOIN public.usuario_roles ur ON ur.usuario_id = p.id
  JOIN public.roles r ON r.id = ur.rol_id
  WHERE p.activo = TRUE AND r.codigo = 'gerente_general'
  ORDER BY p.id
  FOR UPDATE;

  IF p_usuario_id = auth.uid()
     AND (NOT p_activo OR NOT ('gerente_general' = ANY(p_roles_codigos))) THEN
    RAISE EXCEPTION 'No puedes desactivarte ni retirar tu propio rol de Gerente General.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.usuario_roles ur
    JOIN public.roles r ON r.id = ur.rol_id
    WHERE ur.usuario_id = p_usuario_id
      AND r.codigo = 'gerente_general'
  ) INTO v_objetivo_es_gerente;

  SELECT COUNT(*)::INTEGER
  INTO v_gerentes_activos
  FROM public.perfiles p
  JOIN public.usuario_roles ur ON ur.usuario_id = p.id
  JOIN public.roles r ON r.id = ur.rol_id
  WHERE p.activo = TRUE
    AND r.codigo = 'gerente_general'
    AND p.id <> p_usuario_id;

  IF v_objetivo_es_gerente
     AND v_gerentes_activos = 0
     AND (NOT p_activo OR NOT ('gerente_general' = ANY(p_roles_codigos))) THEN
    RAISE EXCEPTION 'No se puede dejar el sistema sin un Gerente General activo.';
  END IF;

  UPDATE public.perfiles
  SET nombre_completo = TRIM(p_nombre_completo),
      cargo = TRIM(p_cargo),
      telefono = TRIM(p_telefono),
      activo = p_activo,
      actualizado_en = NOW()
  WHERE id = p_usuario_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe el colaborador indicado.';
  END IF;

  DELETE FROM public.usuario_roles WHERE usuario_id = p_usuario_id;

  FOREACH v_rol_codigo IN ARRAY p_roles_codigos LOOP
    SELECT id INTO v_rol_id FROM public.roles WHERE codigo = v_rol_codigo;
    IF v_rol_id IS NULL THEN
      RAISE EXCEPTION 'Código de rol inválido: %', v_rol_codigo;
    END IF;
    INSERT INTO public.usuario_roles (usuario_id, rol_id, asignado_por)
    VALUES (p_usuario_id, v_rol_id, auth.uid());
  END LOOP;
END;
$$;

-- RF-30: aprobar/rechazar y revertir consumo en una sola transacción.
CREATE OR REPLACE FUNCTION public.rpc_aprobar_lote_produccion(
  p_lote_id UUID,
  p_decision TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_estado_actual TEXT;
  v_consumo RECORD;
BEGIN
  IF NOT public.tiene_rol('gerente_operaciones') THEN
    RAISE EXCEPTION 'Acceso denegado: Solo el Gerente de Operaciones puede aprobar o rechazar lotes.';
  END IF;

  IF p_decision NOT IN ('APROBADO', 'RECHAZADO') THEN
    RAISE EXCEPTION 'Decisión inválida: use APROBADO o RECHAZADO.';
  END IF;

  SELECT estado INTO v_estado_actual
  FROM public.lotes_produccion
  WHERE id = p_lote_id
  FOR UPDATE;

  IF v_estado_actual IS NULL THEN
    RAISE EXCEPTION 'El lote de producción no existe.';
  END IF;
  IF v_estado_actual <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'Regla 3: Un registro ya % no se puede volver a editar.', v_estado_actual;
  END IF;

  IF p_decision = 'RECHAZADO' THEN
    -- El trigger de consumo ya descontó estos valores al crear el lote.
    -- FOR UPDATE evita interferencias con otros consumos del mismo lote de cáscara.
    FOR v_consumo IN
      SELECT cc.lote_cascara_id, SUM(cc.kg_consumidos) AS total_kg
      FROM public.consumos_cascara cc
      WHERE cc.lote_produccion_id = p_lote_id
      GROUP BY cc.lote_cascara_id
    LOOP
      PERFORM 1
      FROM public.lotes_cascara
      WHERE id = v_consumo.lote_cascara_id
      FOR UPDATE;

      UPDATE public.lotes_cascara
      SET kg_disponibles = kg_disponibles + v_consumo.total_kg
      WHERE id = v_consumo.lote_cascara_id;
    END LOOP;
  END IF;

  UPDATE public.lotes_produccion
  SET estado = p_decision,
      aprobado_por = auth.uid(),
      fecha_aprobacion = NOW()
  WHERE id = p_lote_id;

  UPDATE public.movimientos_inventario
  SET estado = p_decision,
      aprobado_por = auth.uid()
  WHERE lote_id = p_lote_id AND tipo = 'produccion';
END;
$$;

-- RF-46: validar pedido no anulado y saldo bajo el mismo bloqueo de cuota.
CREATE OR REPLACE FUNCTION public.rpc_registrar_cobro_cuota(
  p_cuota_id UUID,
  p_monto NUMERIC,
  p_recibo_numero TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cuota RECORD;
  v_cliente_id UUID;
  v_cobro_id UUID;
  v_tiene_vencidas BOOLEAN;
  v_recibo TEXT := TRIM(COALESCE(p_recibo_numero, ''));
BEGIN
  IF NOT public.tiene_rol('gerente_finanzas') THEN
    RAISE EXCEPTION 'Acceso denegado: Solo el Gerente de Finanzas puede registrar cobros.';
  END IF;

  SELECT cu.*, p.cliente_id, p.estado AS pedido_estado
  INTO v_cuota
  FROM public.cuotas cu
  JOIN public.pedidos p ON p.id = cu.pedido_id
  WHERE cu.id = p_cuota_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La cuota indicada no existe.';
  END IF;
  IF v_cuota.pedido_estado = 'ANULADO' THEN
    RAISE EXCEPTION 'No se puede cobrar una cuota de un pedido anulado.';
  END IF;
  IF v_cuota.pagada THEN
    RAISE EXCEPTION 'Esta cuota ya se encuentra completamente pagada.';
  END IF;
  IF v_recibo = '' THEN
    RAISE EXCEPTION 'El recibo interno es obligatorio.';
  END IF;
  IF p_monto <= 0 OR (v_cuota.monto_pagado + p_monto) > v_cuota.monto THEN
    RAISE EXCEPTION 'Monto inválido: excede el saldo pendiente de la cuota.';
  END IF;

  INSERT INTO public.cobros (cuota_id, monto, recibo_numero, cajero_id)
  VALUES (p_cuota_id, p_monto, v_recibo, auth.uid())
  RETURNING id INTO v_cobro_id;

  UPDATE public.cuotas
  SET monto_pagado = monto_pagado + p_monto,
      pagada = ((monto_pagado + p_monto) >= monto)
  WHERE id = p_cuota_id;

  IF (v_cuota.monto_pagado + p_monto) >= v_cuota.monto THEN
    UPDATE public.avisos
    SET leido = TRUE
    WHERE tipo = 'cuota_atrasada' AND referencia_id = p_cuota_id;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.cuotas cu2
    JOIN public.pedidos pe2 ON pe2.id = cu2.pedido_id
    WHERE pe2.cliente_id = v_cuota.cliente_id
      AND pe2.estado <> 'ANULADO'
      AND cu2.pagada = FALSE
      AND cu2.vencimiento < CURRENT_DATE
  ) INTO v_tiene_vencidas;

  UPDATE public.clientes
  SET estado_pago = CASE WHEN v_tiene_vencidas THEN 'EN_ATRASO' ELSE 'AL_DIA' END
  WHERE id = v_cuota.cliente_id;

  RETURN v_cobro_id;
END;
$$;

-- RF-54: validar una única salida, conservando pago y segregación de funciones.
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
BEGIN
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
    RAISE EXCEPTION 'Regla 13: El ticket de subproducto no puede salir sin pago registrado en caja.';
  END IF;
  IF v_ticket.cajero_id = auth.uid() THEN
    RAISE EXCEPTION 'Regla 14: Quien cobra en caja no puede validar la salida en garita.';
  END IF;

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
