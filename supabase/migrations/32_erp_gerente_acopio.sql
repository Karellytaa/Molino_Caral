BEGIN;

ALTER TABLE public.roles
  DROP CONSTRAINT IF EXISTS roles_codigo_check;

ALTER TABLE public.roles
  ADD CONSTRAINT roles_codigo_check
  CHECK (codigo IN (
    'operario',
    'gerente_operaciones',
    'gerente_general',
    'gerente_comercial',
    'gerente_finanzas',
    'gerente_acopio'
  ));

INSERT INTO public.roles (codigo, nombre, descripcion)
VALUES (
  'gerente_acopio',
  'Gerente de Acopio',
  'Administra agricultores, recepciones de arroz cáscara y comprobantes de proveedor; no accede a las cotizaciones de compra.'
)
ON CONFLICT (codigo) DO UPDATE
SET nombre = EXCLUDED.nombre,
    descripcion = EXCLUDED.descripcion;

DROP POLICY IF EXISTS pol_agricultores_acopio_select ON public.agricultores;
CREATE POLICY pol_agricultores_acopio_select
  ON public.agricultores FOR SELECT TO authenticated
  USING (
    public.tiene_rol('gerente_acopio')
    OR public.tiene_rol('operario')
    OR public.tiene_rol('gerente_operaciones')
    OR public.tiene_rol('gerente_general')
  );

DROP POLICY IF EXISTS pol_agricultores_acopio_insert ON public.agricultores;
CREATE POLICY pol_agricultores_acopio_insert
  ON public.agricultores FOR INSERT TO authenticated
  WITH CHECK (
    public.tiene_rol('gerente_acopio')
    OR public.tiene_rol('operario')
    OR public.tiene_rol('gerente_operaciones')
    OR public.tiene_rol('gerente_general')
  );

DROP POLICY IF EXISTS pol_agricultores_acopio_update ON public.agricultores;
CREATE POLICY pol_agricultores_acopio_update
  ON public.agricultores FOR UPDATE TO authenticated
  USING (
    public.tiene_rol('gerente_acopio')
    OR public.tiene_rol('operario')
    OR public.tiene_rol('gerente_operaciones')
    OR public.tiene_rol('gerente_general')
  )
  WITH CHECK (
    public.tiene_rol('gerente_acopio')
    OR public.tiene_rol('operario')
    OR public.tiene_rol('gerente_operaciones')
    OR public.tiene_rol('gerente_general')
  );

DROP POLICY IF EXISTS pol_lotes_cascara_insert ON public.lotes_cascara;
CREATE POLICY pol_lotes_cascara_insert
  ON public.lotes_cascara FOR INSERT TO authenticated
  WITH CHECK (
    public.tiene_rol('operario')
    OR public.tiene_rol('gerente_acopio')
    OR public.tiene_rol('gerente_general')
  );

CREATE OR REPLACE FUNCTION public.rpc_registrar_comprobante_proveedor(
  p_lote_cascara_id UUID,
  p_agricultor_id UUID,
  p_proveedor_nombre TEXT,
  p_proveedor_documento TEXT,
  p_tipo TEXT,
  p_serie TEXT,
  p_numero TEXT,
  p_fecha_emision DATE,
  p_moneda TEXT,
  p_importe_total NUMERIC,
  p_observaciones TEXT,
  p_archivo_path TEXT,
  p_documento_origen_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usuario_id UUID := auth.uid();
  v_proveedor_nombre TEXT := NULLIF(BTRIM(p_proveedor_nombre), '');
  v_proveedor_documento TEXT := NULLIF(BTRIM(p_proveedor_documento), '');
  v_moneda TEXT := UPPER(BTRIM(COALESCE(p_moneda, 'PEN')));
  v_id UUID;
  v_agricultor public.agricultores%ROWTYPE;
  v_origen public.comprobantes_proveedor%ROWTYPE;
BEGIN
  IF v_usuario_id IS NULL
     OR NOT (
       public.tiene_rol('operario')
       OR public.tiene_rol('gerente_acopio')
       OR public.tiene_rol('gerente_general')
     ) THEN
    RAISE EXCEPTION 'No tiene permiso para registrar comprobantes de proveedor.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lotes_cascara WHERE id = p_lote_cascara_id) THEN
    RAISE EXCEPTION 'El lote de acopio indicado no existe.';
  END IF;
  IF p_agricultor_id IS NOT NULL THEN
    SELECT * INTO v_agricultor
    FROM public.agricultores
    WHERE id = p_agricultor_id AND activo;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El proveedor seleccionado no existe o está inactivo.';
    END IF;
    v_proveedor_nombre := v_agricultor.nombre;
    v_proveedor_documento := NULLIF(BTRIM(v_agricultor.documento), '');
  END IF;
  IF v_proveedor_nombre IS NULL THEN
    RAISE EXCEPTION 'El nombre del proveedor es obligatorio.';
  END IF;
  IF v_proveedor_documento IS NOT NULL AND
     v_proveedor_documento !~ '^[0-9]{8}$' AND v_proveedor_documento !~ '^[0-9]{11}$' THEN
    RAISE EXCEPTION 'El documento del proveedor debe ser un DNI de 8 dígitos o un RUC de 11 dígitos.';
  END IF;
  IF p_tipo IS NULL OR p_tipo NOT IN ('FACTURA', 'BOLETA', 'NOTA_CREDITO', 'NOTA_DEBITO', 'GUIA_REMISION', 'OTRO') THEN
    RAISE EXCEPTION 'El tipo de comprobante del proveedor no es válido.';
  END IF;
  IF p_serie IS NULL OR BTRIM(p_serie) !~ '^[A-Za-z0-9-]{1,20}$' THEN
    RAISE EXCEPTION 'La serie debe tener entre 1 y 20 letras, números o guiones.';
  END IF;
  IF p_numero IS NULL OR BTRIM(p_numero) !~ '^[A-Za-z0-9-]{1,30}$' THEN
    RAISE EXCEPTION 'El número debe tener entre 1 y 30 letras, números o guiones.';
  END IF;
  IF p_fecha_emision IS NULL OR p_importe_total IS NULL OR p_importe_total <= 0 THEN
    RAISE EXCEPTION 'La fecha del comprobante y un importe mayor que cero son obligatorios.';
  END IF;
  IF v_moneda !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'La moneda indicada no es válida.';
  END IF;
  IF p_archivo_path IS NULL
     OR p_archivo_path !~ ('^' || p_lote_cascara_id::TEXT || '/' || v_usuario_id::TEXT || '/[^/]+\.(pdf|jpg|jpeg|png)$') THEN
    RAISE EXCEPTION 'La ruta del archivo adjunto no corresponde al lote o usuario autenticado.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM storage.objects o
    WHERE o.bucket_id = 'erp-comprobantes-proveedor'
      AND o.name = p_archivo_path
      AND COALESCE((o.metadata->>'size')::BIGINT, 0) <= 10485760
  ) THEN
    RAISE EXCEPTION 'El archivo no existe en el almacenamiento o supera el límite de 10 MB.';
  END IF;

  IF p_documento_origen_id IS NOT NULL THEN
    IF p_tipo NOT IN ('NOTA_CREDITO', 'NOTA_DEBITO') THEN
      RAISE EXCEPTION 'Solo las notas de crédito o débito pueden referenciar un comprobante original.';
    END IF;
    SELECT * INTO v_origen
    FROM public.comprobantes_proveedor
    WHERE id = p_documento_origen_id
      AND estado = 'REGISTRADO'
      AND lote_cascara_id = p_lote_cascara_id
      AND LOWER(BTRIM(proveedor_nombre)) = LOWER(BTRIM(v_proveedor_nombre))
      AND COALESCE(proveedor_documento, '') = COALESCE(v_proveedor_documento, '');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El comprobante original no está activo o no corresponde al lote y proveedor.';
    END IF;
  END IF;

  INSERT INTO public.comprobantes_proveedor (
    lote_cascara_id, agricultor_id, proveedor_nombre, proveedor_documento,
    tipo, serie, numero, fecha_emision, moneda, importe_total, observaciones,
    archivo_path, documento_origen_id, creado_por
  )
  VALUES (
    p_lote_cascara_id, p_agricultor_id, v_proveedor_nombre, v_proveedor_documento,
    p_tipo, UPPER(BTRIM(p_serie)), UPPER(BTRIM(p_numero)), p_fecha_emision,
    v_moneda, p_importe_total, NULLIF(BTRIM(p_observaciones), ''),
    p_archivo_path, p_documento_origen_id, v_usuario_id
  )
  RETURNING id INTO v_id;

  RETURN v_id;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Ya existe un comprobante activo con ese proveedor, tipo, serie y número.';
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_anular_comprobante_proveedor(
  p_comprobante_id UUID,
  p_motivo TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usuario_id UUID := auth.uid();
BEGIN
  IF v_usuario_id IS NULL
     OR NOT (
       public.tiene_rol('operario')
       OR public.tiene_rol('gerente_acopio')
       OR public.tiene_rol('gerente_general')
     ) THEN
    RAISE EXCEPTION 'No tiene permiso para anular comprobantes de proveedor.';
  END IF;
  IF NULLIF(BTRIM(p_motivo), '') IS NULL THEN
    RAISE EXCEPTION 'Indique el motivo de anulación.';
  END IF;

  UPDATE public.comprobantes_proveedor
  SET estado = 'ANULADO',
      motivo_anulacion = BTRIM(p_motivo),
      anulado_por = v_usuario_id,
      anulado_en = NOW()
  WHERE id = p_comprobante_id
    AND estado = 'REGISTRADO';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El comprobante no existe o ya fue anulado.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_listar_comprobantes_proveedor(
  p_desde DATE,
  p_hasta DATE,
  p_proveedor TEXT DEFAULT NULL,
  p_tipo TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_resultado JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.tiene_rol('operario')
    OR public.tiene_rol('gerente_operaciones')
    OR public.tiene_rol('gerente_general')
    OR public.tiene_rol('gerente_acopio')
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar comprobantes de proveedor.';
  END IF;
  IF p_desde IS NULL OR p_hasta IS NULL OR p_hasta < p_desde THEN
    RAISE EXCEPTION 'El rango de fechas no es válido.';
  END IF;
  IF p_tipo IS NOT NULL AND p_tipo NOT IN (
    'FACTURA', 'BOLETA', 'NOTA_CREDITO', 'NOTA_DEBITO', 'GUIA_REMISION', 'OTRO'
  ) THEN
    RAISE EXCEPTION 'El tipo de comprobante del proveedor no es válido.';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'lote_cascara_id', c.lote_cascara_id,
    'codigo_lote', l.codigo_lote,
    'agricultor_id', c.agricultor_id,
    'proveedor_nombre', c.proveedor_nombre,
    'proveedor_documento', c.proveedor_documento,
    'tipo', c.tipo,
    'serie', c.serie,
    'numero', c.numero,
    'fecha_emision', c.fecha_emision,
    'moneda', c.moneda,
    'importe_total', c.importe_total,
    'observaciones', c.observaciones,
    'archivo_path', c.archivo_path,
    'estado', c.estado,
    'motivo_anulacion', c.motivo_anulacion,
    'documento_origen_id', c.documento_origen_id,
    'creado_en', c.creado_en,
    'creado_por', c.creado_por,
    'anulado_en', c.anulado_en,
    'anulado_por', c.anulado_por
  ) ORDER BY c.fecha_emision DESC, c.creado_en DESC), '[]'::JSONB)
  INTO v_resultado
  FROM public.comprobantes_proveedor c
  JOIN public.lotes_cascara l ON l.id = c.lote_cascara_id
  WHERE c.fecha_emision BETWEEN p_desde AND p_hasta
    AND (
      p_proveedor IS NULL
      OR LOWER(BTRIM(c.proveedor_nombre)) = LOWER(BTRIM(p_proveedor))
    )
    AND (p_tipo IS NULL OR c.tipo = p_tipo);

  RETURN v_resultado;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_registrar_comprobante_proveedor(
  UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, NUMERIC, TEXT, TEXT, UUID
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_comprobante_proveedor(
  UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, NUMERIC, TEXT, TEXT, UUID
) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_anular_comprobante_proveedor(UUID, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_anular_comprobante_proveedor(UUID, TEXT)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_listar_comprobantes_proveedor(DATE, DATE, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_listar_comprobantes_proveedor(DATE, DATE, TEXT, TEXT)
  TO authenticated;

DROP POLICY IF EXISTS erp_comprobantes_proveedor_insert ON storage.objects;
CREATE POLICY erp_comprobantes_proveedor_insert
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'erp-comprobantes-proveedor'
    AND (
      public.tiene_rol('operario')
      OR public.tiene_rol('gerente_acopio')
      OR public.tiene_rol('gerente_general')
    )
    AND (storage.foldername(name))[1] IN (
      SELECT l.id::TEXT FROM public.lotes_cascara l
    )
    AND (storage.foldername(name))[2] = auth.uid()::TEXT
    AND lower(storage.extension(name)) IN ('pdf', 'jpg', 'jpeg', 'png')
    AND COALESCE((metadata->>'size')::BIGINT, 0) <= 10485760
  );

DROP POLICY IF EXISTS erp_comprobantes_proveedor_delete_orphan ON storage.objects;
CREATE POLICY erp_comprobantes_proveedor_delete_orphan
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'erp-comprobantes-proveedor'
    AND (
      public.tiene_rol('operario')
      OR public.tiene_rol('gerente_acopio')
      OR public.tiene_rol('gerente_general')
    )
    AND (storage.foldername(name))[2] = auth.uid()::TEXT
    AND NOT EXISTS (
      SELECT 1 FROM public.comprobantes_proveedor c
      WHERE c.archivo_path = storage.objects.name
    )
  );

COMMIT;
