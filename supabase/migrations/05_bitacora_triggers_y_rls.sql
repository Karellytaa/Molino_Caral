-- ============================================================================
-- MIGRACIÓN 05: BITÁCORA AUTOMÁTICA (TRIGGERS) Y POLÍTICAS RLS POR ROL
-- Sistema: ERP Ligero Molino Caral
-- ============================================================================

-- 1. Trigger universal de Bitácora (Regla 15: usuario, acción, tabla, registro, fecha,
-- valor anterior y nuevo. Nadie la edita ni la borra).
CREATE OR REPLACE FUNCTION public.fn_registrar_bitacora()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_usuario_id UUID;
  v_usuario_nombre TEXT;
  v_registro_id TEXT;
BEGIN
  v_usuario_id := auth.uid();
  IF v_usuario_id IS NOT NULL THEN
    SELECT nombre_completo INTO v_usuario_nombre FROM public.perfiles WHERE id = v_usuario_id;
  END IF;
  v_usuario_nombre := COALESCE(v_usuario_nombre, 'Sistema / SQL');

  IF TG_OP = 'DELETE' THEN
    v_registro_id := COALESCE(OLD.id::TEXT, 'N/A');
    INSERT INTO public.bitacora (usuario_id, usuario_nombre, accion, tabla, registro_id, valor_anterior, valor_nuevo)
    VALUES (v_usuario_id, v_usuario_nombre, 'DELETE', TG_TABLE_NAME, v_registro_id, to_jsonb(OLD), NULL);
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    v_registro_id := COALESCE(NEW.id::TEXT, 'N/A');
    INSERT INTO public.bitacora (usuario_id, usuario_nombre, accion, tabla, registro_id, valor_anterior, valor_nuevo)
    VALUES (v_usuario_id, v_usuario_nombre, 'UPDATE', TG_TABLE_NAME, v_registro_id, to_jsonb(OLD), to_jsonb(NEW));
    RETURN NEW;
  ELSIF TG_OP = 'INSERT' THEN
    v_registro_id := COALESCE(NEW.id::TEXT, 'N/A');
    INSERT INTO public.bitacora (usuario_id, usuario_nombre, accion, tabla, registro_id, valor_anterior, valor_nuevo)
    VALUES (v_usuario_id, v_usuario_nombre, 'INSERT', TG_TABLE_NAME, v_registro_id, NULL, to_jsonb(NEW));
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

-- Protección absoluta de inmutabilidad en bitacora (Regla 15: Nadie la edita ni borra)
CREATE OR REPLACE FUNCTION public.fn_proteger_bitacora()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Regla 15: La bitácora de auditoría es inmutable; no permite edición ni eliminación.';
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_bitacora ON public.bitacora;
CREATE TRIGGER trg_proteger_bitacora
BEFORE UPDATE OR DELETE ON public.bitacora
FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_bitacora();

-- Protección de movimientos_inventario (Regla 4: nunca se borran, y si están aprobados no se editan)
CREATE OR REPLACE FUNCTION public.fn_proteger_movimientos_inventario()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Regla 4: Los movimientos de inventario nunca se borran.';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.estado <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'Regla 3 y 4: Un movimiento aprobado o rechazado no puede modificarse; registre un ajuste.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_movimientos_inventario ON public.movimientos_inventario;
CREATE TRIGGER trg_proteger_movimientos_inventario
BEFORE UPDATE OR DELETE ON public.movimientos_inventario
FOR EACH ROW EXECUTE FUNCTION public.fn_proteger_movimientos_inventario();

-- Asociar el trigger de bitácora a todas las tablas operativas y de seguridad
DO $$
DECLARE
  t TEXT;
  tablas TEXT[] := ARRAY[
    'perfiles', 'usuario_roles', 'clientes', 'agricultores', 'variedades',
    'productos', 'presentaciones', 'equipos', 'estibas', 'lotes_cascara',
    'cotizaciones_compra', 'lotes_produccion', 'consumos_cascara',
    'salidas_produccion', 'movimientos_inventario', 'anejamientos',
    'paradas_maquina', 'pedidos', 'pedido_items', 'cuotas', 'cobros',
    'tickets_subproducto'
  ];
BEGIN
  FOREACH t IN ARRAY tablas LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_bitacora_%I ON public.%I;', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_bitacora_%I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_registrar_bitacora();',
      t, t
    );
  END LOOP;
END;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POR ROL (Reglas 1, 2, 3, 5, 15)
-- ============================================================================

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usuario_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agricultores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.variedades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.presentaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.estibas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lotes_cascara ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cotizaciones_compra ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lotes_produccion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumos_cascara ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salidas_produccion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos_inventario ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anejamientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.paradas_maquina ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cuotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cobros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets_subproducto ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.avisos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bitacora ENABLE ROW LEVEL SECURITY;

-- Lectura de roles y perfiles para usuarios autenticados; escritura solo gerente_general
CREATE POLICY pol_roles_select ON public.roles FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY pol_perfiles_select ON public.perfiles FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_perfiles_write_gg ON public.perfiles FOR ALL TO authenticated
  USING (public.tiene_rol('gerente_general'))
  WITH CHECK (public.tiene_rol('gerente_general'));

CREATE POLICY pol_usuario_roles_select ON public.usuario_roles FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_usuario_roles_write_gg ON public.usuario_roles FOR ALL TO authenticated
  USING (public.tiene_rol('gerente_general'))
  WITH CHECK (public.tiene_rol('gerente_general'));

-- REGLA 5 CRÍTICA: cotizaciones_compra SOLO visible y editable por gerente_general
CREATE POLICY pol_cotizaciones_exclusiva_gg ON public.cotizaciones_compra
  FOR ALL TO authenticated
  USING (public.tiene_rol('gerente_general'))
  WITH CHECK (public.tiene_rol('gerente_general'));

-- REGLA 15 CRÍTICA: bitacora SOLO visible por gerente_general y nadie puede hacer UPDATE/DELETE
CREATE POLICY pol_bitacora_select_gg ON public.bitacora
  FOR SELECT TO authenticated
  USING (public.tiene_rol('gerente_general'));

-- Catálogos: lectura todos los autenticados; escritura gerente_general o gerente_operaciones
CREATE POLICY pol_variedades_select ON public.variedades FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_variedades_write ON public.variedades FOR ALL TO authenticated
  USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_operaciones'))
  WITH CHECK (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_operaciones'));

CREATE POLICY pol_productos_select ON public.productos FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_presentaciones_select ON public.presentaciones FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_equipos_select ON public.equipos FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_estibas_select ON public.estibas FOR SELECT TO authenticated USING (TRUE);

-- Lotes de cáscara: inserta operario o gerente_general; lectura autenticados (sin precio)
CREATE POLICY pol_lotes_cascara_select ON public.lotes_cascara FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_lotes_cascara_insert ON public.lotes_cascara FOR INSERT TO authenticated
  WITH CHECK (public.tiene_rol('operario') OR public.tiene_rol('gerente_general'));

-- Producción y paradas: inserta operario; aprueba gerente_operaciones
CREATE POLICY pol_lotes_prod_select ON public.lotes_produccion FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_lotes_prod_insert ON public.lotes_produccion FOR INSERT TO authenticated
  WITH CHECK (public.tiene_rol('operario') OR public.tiene_rol('gerente_operaciones'));
CREATE POLICY pol_lotes_prod_update ON public.lotes_produccion FOR UPDATE TO authenticated
  USING (public.tiene_rol('gerente_operaciones') AND estado = 'PENDIENTE');

-- Movimientos de inventario: solo lectura e inserción (nunca delete)
CREATE POLICY pol_mov_inv_select ON public.movimientos_inventario FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_mov_inv_insert ON public.movimientos_inventario FOR INSERT TO authenticated
  WITH CHECK (
    public.tiene_rol('operario')
    OR public.tiene_rol('gerente_operaciones')
    OR public.tiene_rol('gerente_comercial')
    OR public.tiene_rol('gerente_general')
  );

-- Pedidos y comercial: lectura general, inserción gerente_comercial
CREATE POLICY pol_pedidos_select ON public.pedidos FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_pedidos_insert ON public.pedidos FOR INSERT TO authenticated
  WITH CHECK (public.tiene_rol('gerente_comercial') OR public.tiene_rol('gerente_general'));

-- Cuotas y cobros: lectura comercial/finanzas/general; inserción cobros solo gerente_finanzas
CREATE POLICY pol_cuotas_select ON public.cuotas FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY pol_cobros_select ON public.cobros FOR SELECT TO authenticated
  USING (public.tiene_rol('gerente_finanzas') OR public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_comercial'));
CREATE POLICY pol_cobros_insert ON public.cobros FOR INSERT TO authenticated
  WITH CHECK (public.tiene_rol('gerente_finanzas'));

-- Avisos: cada usuario ve los avisos dirigidos a cualquiera de sus roles activos
CREATE POLICY pol_avisos_select ON public.avisos FOR SELECT TO authenticated
  USING (
    public.tiene_rol(destinatario_rol)
    OR destinatario_usuario_id = auth.uid()
    OR public.tiene_rol('gerente_general')
  );
CREATE POLICY pol_avisos_update ON public.avisos FOR UPDATE TO authenticated
  USING (
    public.tiene_rol(destinatario_rol)
    OR destinatario_usuario_id = auth.uid()
    OR public.tiene_rol('gerente_general')
  );
