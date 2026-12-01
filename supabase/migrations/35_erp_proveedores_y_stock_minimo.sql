BEGIN;

CREATE TABLE public.proveedores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL CHECK (btrim(nombre) <> ''),
  documento varchar(11) NOT NULL UNIQUE CHECK (documento ~ '^([0-9]{8}|[0-9]{11})$'),
  rubro text NOT NULL CHECK (btrim(rubro) <> ''),
  contacto text,
  telefono varchar(20),
  correo text,
  activo boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.insumos_inventario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo varchar(30) NOT NULL UNIQUE CHECK (btrim(codigo) <> ''),
  nombre text NOT NULL CHECK (btrim(nombre) <> ''),
  categoria text NOT NULL CHECK (btrim(categoria) <> ''),
  unidad varchar(20) NOT NULL CHECK (btrim(unidad) <> ''),
  activo boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.movimientos_insumo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  insumo_id uuid NOT NULL REFERENCES public.insumos_inventario(id),
  cantidad numeric(14,2) NOT NULL CHECK (cantidad <> 0 AND cantidad <> 'NaN'::numeric),
  motivo text NOT NULL CHECK (length(btrim(motivo)) >= 5),
  registrado_por uuid NOT NULL REFERENCES public.perfiles(id),
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX movimientos_insumo_insumo_idx ON public.movimientos_insumo(insumo_id);

CREATE TABLE public.politicas_stock (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  producto_id uuid UNIQUE REFERENCES public.productos(id),
  variedad_id uuid UNIQUE REFERENCES public.variedades(id),
  insumo_id uuid UNIQUE REFERENCES public.insumos_inventario(id),
  proveedor_id uuid REFERENCES public.proveedores(id),
  minimo numeric(14,2) CHECK (minimo >= 0 AND minimo <> 'NaN'::numeric),
  medir_en_sacos boolean NOT NULL DEFAULT false,
  CHECK (num_nonnulls(producto_id, variedad_id, insumo_id) = 1),
  CHECK (NOT medir_en_sacos OR producto_id IS NOT NULL),
  CHECK (NOT medir_en_sacos OR minimo = trunc(minimo))
);

ALTER TABLE public.proveedores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.insumos_inventario ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos_insumo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.politicas_stock ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.proveedores, public.politicas_stock TO authenticated;
GRANT SELECT, INSERT ON public.insumos_inventario TO authenticated;
REVOKE UPDATE ON public.insumos_inventario FROM authenticated;
GRANT UPDATE (nombre, categoria, activo) ON public.insumos_inventario TO authenticated;

CREATE POLICY proveedores_lectura ON public.proveedores FOR SELECT TO authenticated
  USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_operaciones')
    OR public.tiene_rol('gerente_acopio') OR public.tiene_rol('gerente_finanzas') OR public.tiene_rol('gerente_comercial'));
CREATE POLICY proveedores_alta ON public.proveedores FOR INSERT TO authenticated
  WITH CHECK (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_operaciones') OR public.tiene_rol('gerente_acopio'));
CREATE POLICY proveedores_edicion ON public.proveedores FOR UPDATE TO authenticated
  USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_operaciones') OR public.tiene_rol('gerente_acopio'))
  WITH CHECK (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_operaciones') OR public.tiene_rol('gerente_acopio'));

DO $$
DECLARE
  tabla text;
  permiso constant text := $rol$public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_operaciones')$rol$;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['insumos_inventario', 'politicas_stock']
  LOOP
    EXECUTE format('CREATE POLICY stock_lectura ON public.%I FOR SELECT TO authenticated USING (%s)', tabla, permiso);
    EXECUTE format('CREATE POLICY stock_alta ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)', tabla, permiso);
    EXECUTE format('CREATE POLICY stock_edicion ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', tabla, permiso, permiso);
  END LOOP;
END;
$$;

CREATE TRIGGER trg_bitacora_proveedores AFTER INSERT OR UPDATE ON public.proveedores
  FOR EACH ROW EXECUTE FUNCTION public.fn_registrar_bitacora();
CREATE TRIGGER trg_bitacora_insumos AFTER INSERT OR UPDATE ON public.insumos_inventario
  FOR EACH ROW EXECUTE FUNCTION public.fn_registrar_bitacora();
CREATE TRIGGER trg_bitacora_movimientos_insumo AFTER INSERT ON public.movimientos_insumo
  FOR EACH ROW EXECUTE FUNCTION public.fn_registrar_bitacora();
CREATE TRIGGER trg_bitacora_politicas_stock AFTER INSERT OR UPDATE ON public.politicas_stock
  FOR EACH ROW EXECUTE FUNCTION public.fn_registrar_bitacora();

CREATE FUNCTION public.rpc_registrar_movimiento_insumo(p_insumo_id uuid, p_cantidad numeric, p_motivo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE disponible numeric;
BEGIN
  IF NOT (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_operaciones')) THEN
    RAISE EXCEPTION 'Tu rol no puede registrar movimientos de insumos.';
  END IF;
  IF p_cantidad IS NULL OR p_cantidad = 0 OR abs(p_cantidad) >= 1000000000000
    OR p_cantidad <> round(p_cantidad, 2) OR length(btrim(coalesce(p_motivo, ''))) < 5 THEN
    RAISE EXCEPTION 'Ingresa una cantidad distinta de cero y un motivo de al menos 5 caracteres.';
  END IF;

  PERFORM 1 FROM public.insumos_inventario WHERE id = p_insumo_id AND activo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Selecciona un insumo activo.'; END IF;

  SELECT coalesce(sum(cantidad), 0) INTO disponible FROM public.movimientos_insumo WHERE insumo_id = p_insumo_id;
  IF disponible + p_cantidad < 0 THEN RAISE EXCEPTION 'La salida supera el saldo disponible.'; END IF;

  INSERT INTO public.movimientos_insumo(insumo_id, cantidad, motivo, registrado_por)
  VALUES (p_insumo_id, p_cantidad, btrim(p_motivo), auth.uid());
END;
$$;

CREATE FUNCTION public.rpc_control_stock()
RETURNS TABLE (
  origen text, id uuid, codigo text, nombre text, categoria text, unidad text,
  disponible numeric, minimo numeric, proveedor_id uuid, proveedor text, bajo_minimo boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  WITH stock_productos AS (
    SELECT producto_id, sum(kg_disponible) kg, sum(sacos_disponible) sacos
    FROM public.stock_por_producto_lote_estiba GROUP BY producto_id
  ), stock_cascara AS (
    SELECT variedad_id, sum(kg_disponibles) kg FROM public.lotes_cascara GROUP BY variedad_id
  ), stock_insumos AS (
    SELECT insumo_id, sum(cantidad) cantidad FROM public.movimientos_insumo GROUP BY insumo_id
  ), existencias AS (
    SELECT 'producto'::text origen, p.id, p.codigo::text codigo, p.nombre, p.categoria,
      CASE WHEN ps.medir_en_sacos THEN 'sacos' ELSE 'kg' END unidad,
      CASE WHEN ps.medir_en_sacos THEN coalesce(s.sacos, 0) ELSE coalesce(s.kg, 0) END disponible,
      ps.minimo, ps.proveedor_id
    FROM public.productos p
    LEFT JOIN stock_productos s ON s.producto_id = p.id
    LEFT JOIN public.politicas_stock ps ON ps.producto_id = p.id
    WHERE p.activo
    UNION ALL
    SELECT 'variedad', v.id, v.codigo, v.nombre, 'Arroz cáscara por variedad', 'kg',
      coalesce(s.kg, 0), ps.minimo, ps.proveedor_id
    FROM public.variedades v
    LEFT JOIN stock_cascara s ON s.variedad_id = v.id
    LEFT JOIN public.politicas_stock ps ON ps.variedad_id = v.id
    WHERE v.activo
    UNION ALL
    SELECT 'insumo', i.id, i.codigo, i.nombre, i.categoria, i.unidad,
      coalesce(s.cantidad, 0), ps.minimo, ps.proveedor_id
    FROM public.insumos_inventario i
    LEFT JOIN stock_insumos s ON s.insumo_id = i.id
    LEFT JOIN public.politicas_stock ps ON ps.insumo_id = i.id
    WHERE i.activo
  )
  SELECT e.*, p.nombre,
    e.minimo IS NOT NULL AND e.disponible <= e.minimo
  FROM existencias e LEFT JOIN public.proveedores p ON p.id = e.proveedor_id AND p.activo
  WHERE public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_operaciones')
    OR public.tiene_rol('operario') OR public.tiene_rol('gerente_comercial');
$$;

REVOKE ALL ON FUNCTION public.rpc_control_stock(), public.rpc_registrar_movimiento_insumo(uuid,numeric,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_control_stock(), public.rpc_registrar_movimiento_insumo(uuid,numeric,text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
