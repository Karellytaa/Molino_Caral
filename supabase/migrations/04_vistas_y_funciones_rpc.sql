-- ============================================================================
-- MIGRACIÓN 04: VISTAS DE NEGOCIO Y FUNCIONES TRANSACCIONALES (RPC)
-- Sistema: ERP Ligero Molino Caral
-- ============================================================================

-- Función auxiliar: verifica si el usuario autenticado posee un rol determinado
CREATE OR REPLACE FUNCTION public.tiene_rol(p_rol_codigo TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.usuario_roles ur
    JOIN public.roles r ON r.id = ur.rol_id
    JOIN public.perfiles p ON p.id = ur.usuario_id
    WHERE ur.usuario_id = auth.uid()
      AND p.activo = TRUE
      AND r.codigo = p_rol_codigo
  );
$$;

-- ============================================================================
-- VISTAS OBLIGATORIAS DEL MODELO DE DATOS
-- ============================================================================

-- 1. Vista: stock_por_producto_lote_estiba (Regla 4: columnas pendiente y disponible)
CREATE OR REPLACE VIEW public.stock_por_producto_lote_estiba AS
SELECT
  m.producto_id,
  pr.codigo AS producto_codigo,
  pr.nombre AS producto_nombre,
  pr.categoria AS producto_categoria,
  m.presentacion_id,
  COALESCE(ps.nombre, 'Granel / Sin presentación') AS presentacion_nombre,
  m.lote_id,
  m.estiba_id,
  es.codigo AS estiba_codigo,
  es.ubicacion AS estiba_ubicacion,
  COALESCE(SUM(CASE WHEN m.estado = 'PENDIENTE' THEN m.sacos ELSE 0 END), 0) AS sacos_pendiente,
  COALESCE(SUM(CASE WHEN m.estado = 'PENDIENTE' THEN m.kg ELSE 0 END), 0) AS kg_pendiente,
  COALESCE(SUM(CASE WHEN m.estado = 'APROBADO' THEN m.sacos ELSE 0 END), 0) AS sacos_disponible,
  COALESCE(SUM(CASE WHEN m.estado = 'APROBADO' THEN m.kg ELSE 0 END), 0) AS kg_disponible
FROM public.movimientos_inventario m
JOIN public.productos pr ON pr.id = m.producto_id
LEFT JOIN public.presentaciones ps ON ps.id = m.presentacion_id
JOIN public.estibas es ON es.id = m.estiba_id
WHERE m.estado IN ('PENDIENTE', 'APROBADO')
GROUP BY
  m.producto_id, pr.codigo, pr.nombre, pr.categoria,
  m.presentacion_id, ps.nombre, m.lote_id,
  m.estiba_id, es.codigo, es.ubicacion;

-- 2. Vista: cartera_clientes (Regla 8: saldo y estado de pago AL_DIA | EN_ATRASO)
CREATE OR REPLACE VIEW public.cartera_clientes AS
SELECT
  c.id AS cliente_id,
  c.nombre AS cliente_nombre,
  c.documento,
  c.destino,
  c.limite_credito,
  c.plazo_max_cuotas,
  COALESCE(SUM(cu.monto - cu.monto_pagado) FILTER (WHERE cu.pagada = FALSE), 0) AS saldo_pendiente_soles,
  COUNT(cu.id) FILTER (WHERE cu.pagada = FALSE AND cu.vencimiento < CURRENT_DATE) AS cuotas_vencidas,
  CASE
    WHEN COUNT(cu.id) FILTER (WHERE cu.pagada = FALSE AND cu.vencimiento < CURRENT_DATE) > 0
      THEN 'EN_ATRASO'
    ELSE 'AL_DIA'
  END AS estado_pago_calculado
FROM public.clientes c
LEFT JOIN public.pedidos p ON p.cliente_id = c.id AND p.estado <> 'ANULADO'
LEFT JOIN public.cuotas cu ON cu.pedido_id = p.id
GROUP BY c.id, c.nombre, c.documento, c.destino, c.limite_credito, c.plazo_max_cuotas;

-- 3. Vista: rendimiento_por_lote (Regla 6: rendimiento en porcentajes sobre kg de cáscara)
CREATE OR REPLACE VIEW public.rendimiento_por_lote AS
WITH entrada AS (
  SELECT
    lote_produccion_id,
    COALESCE(SUM(kg_consumidos), 0) AS kg_cascara
  FROM public.consumos_cascara
  GROUP BY lote_produccion_id
),
salidas AS (
  SELECT
    sp.lote_produccion_id,
    COALESCE(SUM(sp.kg) FILTER (WHERE pr.categoria = 'ARROZ_PILADO'), 0) AS kg_pilado,
    COALESCE(SUM(sp.kg) FILTER (WHERE pr.codigo = 'SUB-DESCARTE'), 0) AS kg_descarte,
    COALESCE(SUM(sp.kg) FILTER (WHERE pr.codigo = 'SUB-POLVILLO'), 0) AS kg_polvillo,
    COALESCE(SUM(sp.kg) FILTER (WHERE pr.codigo = 'SUB-ARROCILLO'), 0) AS kg_arrocillo,
    COALESCE(SUM(sp.kg) FILTER (WHERE pr.codigo = 'SUB-GRANZA'), 0) AS kg_granza,
    COALESCE(SUM(sp.kg) FILTER (WHERE pr.codigo = 'SUB-PAJILLA'), 0) AS kg_pajilla,
    COALESCE(SUM(sp.kg), 0) AS total_salidas_kg
  FROM public.salidas_produccion sp
  JOIN public.productos pr ON pr.id = sp.producto_id
  GROUP BY sp.lote_produccion_id
)
SELECT
  lp.id AS lote_produccion_id,
  lp.codigo_lote,
  lp.fecha,
  lp.turno,
  lp.estado,
  v.nombre AS variedad_nombre,
  COALESCE(e.kg_cascara, 0) AS kg_cascara_entrada,
  COALESCE(s.kg_pilado, 0) AS kg_arroz_pilado,
  CASE WHEN COALESCE(e.kg_cascara, 0) > 0
    THEN ROUND((COALESCE(s.kg_pilado, 0) / e.kg_cascara) * 100, 2) ELSE 0 END AS pct_arroz_pilado,
  COALESCE(s.kg_descarte, 0) AS kg_descarte,
  CASE WHEN COALESCE(e.kg_cascara, 0) > 0
    THEN ROUND((COALESCE(s.kg_descarte, 0) / e.kg_cascara) * 100, 2) ELSE 0 END AS pct_descarte,
  COALESCE(s.kg_polvillo, 0) AS kg_polvillo,
  CASE WHEN COALESCE(e.kg_cascara, 0) > 0
    THEN ROUND((COALESCE(s.kg_polvillo, 0) / e.kg_cascara) * 100, 2) ELSE 0 END AS pct_polvillo,
  COALESCE(s.kg_arrocillo, 0) AS kg_arrocillo,
  CASE WHEN COALESCE(e.kg_cascara, 0) > 0
    THEN ROUND((COALESCE(s.kg_arrocillo, 0) / e.kg_cascara) * 100, 2) ELSE 0 END AS pct_arrocillo,
  COALESCE(s.kg_granza, 0) AS kg_granza,
  CASE WHEN COALESCE(e.kg_cascara, 0) > 0
    THEN ROUND((COALESCE(s.kg_granza, 0) / e.kg_cascara) * 100, 2) ELSE 0 END AS pct_granza,
  COALESCE(s.kg_pajilla, 0) AS kg_pajilla,
  CASE WHEN COALESCE(e.kg_cascara, 0) > 0
    THEN ROUND((COALESCE(s.kg_pajilla, 0) / e.kg_cascara) * 100, 2) ELSE 0 END AS pct_pajilla,
  GREATEST(COALESCE(e.kg_cascara, 0) - COALESCE(s.total_salidas_kg, 0), lp.merma_kg) AS kg_merma,
  CASE WHEN COALESCE(e.kg_cascara, 0) > 0
    THEN ROUND((GREATEST(COALESCE(e.kg_cascara, 0) - COALESCE(s.total_salidas_kg, 0), lp.merma_kg) / e.kg_cascara) * 100, 2)
    ELSE 0 END AS pct_merma
FROM public.lotes_produccion lp
JOIN public.variedades v ON v.id = lp.variedad_id
LEFT JOIN entrada e ON e.lote_produccion_id = lp.id
LEFT JOIN salidas s ON s.lote_produccion_id = lp.id;

-- ============================================================================
-- FUNCIONES SQL TRANSACCIONALES (RPC) PARA ACCIONES CRÍTICAS
-- ============================================================================

-- RPC 1: Administrar usuario y sus roles sumados (IF-02 - Exclusivo gerente_general)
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
BEGIN
  IF NOT public.tiene_rol('gerente_general') THEN
    RAISE EXCEPTION 'Acceso denegado: Solo el Gerente General puede administrar usuarios y roles.';
  END IF;

  IF array_length(p_roles_codigos, 1) IS NULL OR array_length(p_roles_codigos, 1) = 0 THEN
    RAISE EXCEPTION 'El usuario debe tener al menos un rol asignado.';
  END IF;

  UPDATE public.perfiles
  SET nombre_completo = TRIM(p_nombre_completo),
      cargo = TRIM(p_cargo),
      telefono = TRIM(p_telefono),
      activo = p_activo,
      actualizado_en = NOW()
  WHERE id = p_usuario_id;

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

-- RPC 2: Aprobar o rechazar lote de producción (Regla 3 - Exclusivo gerente_operaciones)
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
BEGIN
  IF NOT public.tiene_rol('gerente_operaciones') THEN
    RAISE EXCEPTION 'Acceso denegado: Solo el Gerente de Operaciones puede aprobar o rechazar lotes.';
  END IF;

  IF p_decision NOT IN ('APROBADO', 'RECHAZADO') THEN
    RAISE EXCEPTION 'Decisión inválida: use APROBADO o RECHAZADO.';
  END IF;

  SELECT estado INTO v_estado_actual
  FROM public.lotes_produccion WHERE id = p_lote_id FOR UPDATE;

  IF v_estado_actual <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'Regla 3: Un registro ya % no se puede volver a editar.', v_estado_actual;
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

-- RPC 3: Registrar cobro de cuota en efectivo con recibo interno (Reglas 8 y 12)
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
BEGIN
  IF NOT public.tiene_rol('gerente_finanzas') THEN
    RAISE EXCEPTION 'Acceso denegado: Solo el Gerente de Finanzas puede registrar cobros.';
  END IF;

  SELECT cu.*, p.cliente_id INTO v_cuota
  FROM public.cuotas cu
  JOIN public.pedidos p ON p.id = cu.pedido_id
  WHERE cu.id = p_cuota_id FOR UPDATE;

  IF v_cuota.pagada THEN
    RAISE EXCEPTION 'Esta cuota ya se encuentra completamente pagada.';
  END IF;

  IF p_monto <= 0 OR (v_cuota.monto_pagado + p_monto) > v_cuota.monto THEN
    RAISE EXCEPTION 'Monto inválido: excede el saldo pendiente de la cuota.';
  END IF;

  INSERT INTO public.cobros (cuota_id, monto, recibo_numero, cajero_id)
  VALUES (p_cuota_id, p_monto, TRIM(p_recibo_numero), auth.uid())
  RETURNING id INTO v_cobro_id;

  UPDATE public.cuotas
  SET monto_pagado = monto_pagado + p_monto,
      pagada = ((monto_pagado + p_monto) >= monto)
  WHERE id = p_cuota_id;

  -- Apagar aviso de cuota_atrasada si la cuota quedó pagada (Regla 8)
  IF (v_cuota.monto_pagado + p_monto) >= v_cuota.monto THEN
    UPDATE public.avisos
    SET leido = TRUE
    WHERE tipo = 'cuota_atrasada' AND referencia_id = p_cuota_id;
  END IF;

  -- Actualizar estado_pago del cliente en la misma transacción (Regla 12)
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

-- RPC 4: Ajuste de inventario con motivo obligatorio (Regla 3 y Regla 4)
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
SET search_path = public
AS $$
DECLARE
  v_mov_id UUID;
BEGIN
  IF NOT (public.tiene_rol('gerente_operaciones') OR public.tiene_rol('gerente_general')) THEN
    RAISE EXCEPTION 'Solo Gerencia de Operaciones o Gerencia General pueden registrar ajustes.';
  END IF;

  IF p_motivo IS NULL OR LENGTH(TRIM(p_motivo)) < 5 THEN
    RAISE EXCEPTION 'Regla 3: Todo movimiento de ajuste exige un motivo detallado.';
  END IF;

  INSERT INTO public.movimientos_inventario (
    tipo, producto_id, presentacion_id, lote_id, estiba_id,
    sacos, kg, estado, motivo, registrado_por, aprobado_por
  ) VALUES (
    'ajuste', p_producto_id, p_presentacion_id, p_lote_id, p_estiba_id,
    p_sacos, p_kg, 'APROBADO', TRIM(p_motivo), auth.uid(), auth.uid()
  ) RETURNING id INTO v_mov_id;

  RETURN v_mov_id;
END;
$$;

-- RPC 5: Validación de salida en garita (Reglas 13 y 14: quien cobra no despacha)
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
  SELECT * INTO v_ticket FROM public.tickets_subproducto WHERE id = p_ticket_id FOR UPDATE;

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
  WHERE id = p_ticket_id;
END;
$$;
