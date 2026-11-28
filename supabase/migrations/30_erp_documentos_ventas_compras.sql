-- Documentos internos de venta y registro de comprobantes de proveedor.
-- Aplicar después de las migraciones 01 a 29. No integra con SUNAT ni OSE.

BEGIN;

CREATE TABLE IF NOT EXISTS public.configuracion_documentos_venta (
  tipo TEXT NOT NULL CHECK (tipo IN ('COMPROBANTE_INTERNO', 'NOTA_PEDIDO', 'ANULACION')),
  serie VARCHAR(10) NOT NULL CHECK (serie ~ '^[A-Z0-9-]{1,10}$'),
  proximo_correlativo INTEGER NOT NULL DEFAULT 1 CHECK (proximo_correlativo > 0),
  por_defecto BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (tipo, serie),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS configuracion_documentos_venta_serie_predeterminada
  ON public.configuracion_documentos_venta (tipo)
  WHERE por_defecto;

INSERT INTO public.configuracion_documentos_venta (tipo, serie, proximo_correlativo, por_defecto)
SELECT defaults.tipo, defaults.serie, 1, TRUE
FROM (VALUES
  ('COMPROBANTE_INTERNO', 'INT01'),
  ('NOTA_PEDIDO', 'NP01'),
  ('ANULACION', 'ANU01')
) AS defaults(tipo, serie)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.configuracion_documentos_venta configured
  WHERE configured.tipo = defaults.tipo
)
ON CONFLICT (tipo, serie) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.documentos_internos_venta (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_venta_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE RESTRICT,
  tipo TEXT NOT NULL CHECK (tipo IN ('COMPROBANTE_INTERNO', 'NOTA_PEDIDO', 'ANULACION')),
  serie VARCHAR(10) NOT NULL CHECK (serie ~ '^[A-Z0-9-]{1,10}$'),
  correlativo INTEGER NOT NULL CHECK (correlativo > 0),
  fecha_emision TIMESTAMP WITHOUT TIME ZONE NOT NULL,
  cliente_nombre TEXT NOT NULL,
  cliente_documento VARCHAR(20),
  moneda VARCHAR(3) NOT NULL DEFAULT 'PEN' CHECK (moneda ~ '^[A-Z]{3}$'),
  importe_total NUMERIC(12, 2) NOT NULL CHECK (importe_total > 0),
  observaciones TEXT,
  estado TEXT NOT NULL DEFAULT 'EMITIDO' CHECK (estado IN ('EMITIDO', 'ANULADO')),
  motivo_anulacion TEXT,
  documento_origen_id UUID REFERENCES public.documentos_internos_venta(id) ON DELETE RESTRICT,
  datos_snapshot JSONB NOT NULL CHECK (jsonb_typeof(datos_snapshot) = 'object'),
  creado_por UUID NOT NULL REFERENCES public.perfiles(id) ON DELETE RESTRICT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  anulado_por UUID REFERENCES public.perfiles(id) ON DELETE RESTRICT,
  anulado_en TIMESTAMPTZ,
  CONSTRAINT documentos_internos_venta_serie_correlativo_tipo_unico
    UNIQUE (serie, correlativo, tipo),
  CONSTRAINT documentos_internos_venta_anulacion_coherente CHECK (
    (
      estado = 'EMITIDO'
      AND anulado_por IS NULL
      AND anulado_en IS NULL
      AND (
        (tipo = 'ANULACION' AND NULLIF(BTRIM(motivo_anulacion), '') IS NOT NULL)
        OR (tipo <> 'ANULACION' AND motivo_anulacion IS NULL)
      )
    )
    OR (
      estado = 'ANULADO'
      AND tipo <> 'ANULACION'
      AND anulado_por IS NOT NULL
      AND anulado_en IS NOT NULL
      AND NULLIF(BTRIM(motivo_anulacion), '') IS NOT NULL
    )
  ),
  CONSTRAINT documentos_internos_venta_tipo_origen CHECK (
    (tipo = 'ANULACION' AND documento_origen_id IS NOT NULL)
    OR (tipo <> 'ANULACION' AND documento_origen_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS documentos_internos_venta_unico_emitido_por_pedido
  ON public.documentos_internos_venta (pedido_venta_id)
  WHERE tipo = 'COMPROBANTE_INTERNO' AND estado = 'EMITIDO';
CREATE INDEX IF NOT EXISTS documentos_internos_venta_pedido_fecha_idx
  ON public.documentos_internos_venta (pedido_venta_id, creado_en DESC);

CREATE TABLE IF NOT EXISTS public.comprobantes_proveedor (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_cascara_id UUID NOT NULL REFERENCES public.lotes_cascara(id) ON DELETE RESTRICT,
  agricultor_id UUID REFERENCES public.agricultores(id) ON DELETE RESTRICT,
  proveedor_nombre TEXT NOT NULL,
  proveedor_documento VARCHAR(20),
  tipo TEXT NOT NULL CHECK (
    tipo IN ('FACTURA', 'BOLETA', 'NOTA_CREDITO', 'NOTA_DEBITO', 'GUIA_REMISION', 'OTRO')
  ),
  serie VARCHAR(20) NOT NULL CHECK (serie ~ '^[A-Za-z0-9-]{1,20}$'),
  numero VARCHAR(30) NOT NULL CHECK (numero ~ '^[A-Za-z0-9-]{1,30}$'),
  fecha_emision DATE NOT NULL,
  moneda VARCHAR(3) NOT NULL DEFAULT 'PEN' CHECK (moneda ~ '^[A-Z]{3}$'),
  importe_total NUMERIC(12, 2) NOT NULL CHECK (importe_total > 0),
  observaciones TEXT,
  archivo_path TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'REGISTRADO' CHECK (estado IN ('REGISTRADO', 'ANULADO')),
  motivo_anulacion TEXT,
  documento_origen_id UUID REFERENCES public.comprobantes_proveedor(id) ON DELETE RESTRICT,
  creado_por UUID NOT NULL REFERENCES public.perfiles(id) ON DELETE RESTRICT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  anulado_por UUID REFERENCES public.perfiles(id) ON DELETE RESTRICT,
  anulado_en TIMESTAMPTZ,
  CONSTRAINT comprobantes_proveedor_anulacion_coherente CHECK (
    (estado = 'REGISTRADO' AND anulado_por IS NULL AND anulado_en IS NULL AND motivo_anulacion IS NULL)
    OR (estado = 'ANULADO' AND anulado_por IS NOT NULL AND anulado_en IS NOT NULL
        AND NULLIF(BTRIM(motivo_anulacion), '') IS NOT NULL)
  ),
  CONSTRAINT comprobantes_proveedor_documento_origen_tipo CHECK (
    documento_origen_id IS NULL OR tipo IN ('NOTA_CREDITO', 'NOTA_DEBITO')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS comprobantes_proveedor_documento_activo_unico
  ON public.comprobantes_proveedor (
    COALESCE(NULLIF(BTRIM(proveedor_documento), ''), LOWER(BTRIM(proveedor_nombre))),
    tipo,
    UPPER(serie),
    UPPER(numero)
  )
  WHERE estado = 'REGISTRADO';
CREATE INDEX IF NOT EXISTS comprobantes_proveedor_lote_fecha_idx
  ON public.comprobantes_proveedor (lote_cascara_id, fecha_emision DESC);
CREATE INDEX IF NOT EXISTS comprobantes_proveedor_fecha_idx
  ON public.comprobantes_proveedor (fecha_emision DESC);

ALTER TABLE public.configuracion_documentos_venta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documentos_internos_venta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comprobantes_proveedor ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS documentos_internos_venta_select ON public.documentos_internos_venta;
CREATE POLICY documentos_internos_venta_select
  ON public.documentos_internos_venta FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.pedidos p WHERE p.id = pedido_venta_id
  ));

DROP POLICY IF EXISTS comprobantes_proveedor_select ON public.comprobantes_proveedor;
CREATE POLICY comprobantes_proveedor_select
  ON public.comprobantes_proveedor FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.lotes_cascara l WHERE l.id = lote_cascara_id
  ));

GRANT SELECT ON public.documentos_internos_venta, public.comprobantes_proveedor TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.documentos_internos_venta, public.comprobantes_proveedor
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.configuracion_documentos_venta FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_emitir_documento_interno_venta(
  p_pedido_id UUID,
  p_tipo TEXT DEFAULT 'COMPROBANTE_INTERNO',
  p_observaciones TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usuario_id UUID := auth.uid();
  v_pedido public.pedidos%ROWTYPE;
  v_cliente public.clientes%ROWTYPE;
  v_serie VARCHAR(10);
  v_correlativo INTEGER;
  v_documento_id UUID;
  v_lineas JSONB;
  v_snapshot JSONB;
  v_observaciones TEXT := NULLIF(BTRIM(p_observaciones), '');
BEGIN
  IF v_usuario_id IS NULL
     OR NOT (public.tiene_rol('gerente_comercial') OR public.tiene_rol('gerente_general')) THEN
    RAISE EXCEPTION 'No tiene permiso para emitir documentos internos de venta.';
  END IF;
  IF p_tipo IS NULL OR p_tipo NOT IN ('COMPROBANTE_INTERNO', 'NOTA_PEDIDO') THEN
    RAISE EXCEPTION 'El tipo de documento de venta no es válido.';
  END IF;

  SELECT * INTO v_pedido
  FROM public.pedidos
  WHERE id = p_pedido_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El pedido indicado no existe.';
  END IF;
  IF v_pedido.estado = 'ANULADO' THEN
    RAISE EXCEPTION 'No se puede emitir un documento para un pedido anulado.';
  END IF;
  IF p_tipo = 'COMPROBANTE_INTERNO' AND EXISTS (
    SELECT 1
    FROM public.documentos_internos_venta d
    WHERE d.pedido_venta_id = p_pedido_id
      AND d.tipo = 'COMPROBANTE_INTERNO'
      AND d.estado = 'EMITIDO'
  ) THEN
    RAISE EXCEPTION 'El pedido ya tiene un comprobante interno emitido. Anule el anterior antes de reemitir.';
  END IF;

  SELECT * INTO v_cliente FROM public.clientes WHERE id = v_pedido.cliente_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El cliente del pedido no existe.';
  END IF;
  IF NULLIF(BTRIM(v_cliente.documento), '') IS NOT NULL
     AND BTRIM(v_cliente.documento) !~ '^([0-9]{8}|[0-9]{11})$' THEN
    RAISE EXCEPTION 'El documento del cliente debe ser un DNI de 8 dígitos o un RUC de 11 dígitos.';
  END IF;
  IF v_pedido.total_soles <= 0 THEN
    RAISE EXCEPTION 'El importe del pedido debe ser mayor que cero para emitir el documento.';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'producto', pr.nombre,
      'presentacion', ps.nombre,
      'calibracion', pi.calibracion,
      'sacos', pi.sacos,
      'kg', pi.kg,
      'precio_unitario', pi.precio_venta,
      'subtotal', pi.subtotal
    ) ORDER BY pi.id
  ), '[]'::JSONB)
  INTO v_lineas
  FROM public.pedido_items pi
  JOIN public.productos pr ON pr.id = pi.producto_id
  JOIN public.presentaciones ps ON ps.id = pi.presentacion_id
  WHERE pi.pedido_id = v_pedido.id;
  IF jsonb_array_length(v_lineas) = 0 THEN
    RAISE EXCEPTION 'El pedido no tiene líneas para incluir en el documento.';
  END IF;

  UPDATE public.configuracion_documentos_venta
  SET proximo_correlativo = proximo_correlativo + 1,
      actualizado_en = NOW()
  WHERE tipo = p_tipo AND por_defecto
  RETURNING serie, proximo_correlativo - 1
  INTO v_serie, v_correlativo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe una serie configurada para el tipo de documento solicitado.';
  END IF;

  v_snapshot := jsonb_build_object(
    'pedido_numero', v_pedido.numero_pedido,
    'pedido_fecha', v_pedido.fecha,
    'cliente', jsonb_build_object(
      'nombre', v_cliente.nombre,
      'documento', NULLIF(v_cliente.documento, ''),
      'destino', v_cliente.destino,
      'telefono', v_cliente.telefono
    ),
    'lineas', v_lineas,
    'observaciones_pedido', v_pedido.observaciones
  );

  INSERT INTO public.documentos_internos_venta (
    pedido_venta_id, tipo, serie, correlativo, fecha_emision,
    cliente_nombre, cliente_documento, moneda, importe_total, observaciones,
    datos_snapshot, creado_por
  )
  VALUES (
    v_pedido.id, p_tipo, v_serie, v_correlativo,
    NOW() AT TIME ZONE 'America/Lima',
    v_cliente.nombre, NULLIF(v_cliente.documento, ''), 'PEN',
    v_pedido.total_soles, COALESCE(v_observaciones, v_pedido.observaciones),
    v_snapshot, v_usuario_id
  )
  RETURNING id INTO v_documento_id;

  RETURN v_documento_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_anular_documento_interno_venta(
  p_documento_id UUID,
  p_motivo TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usuario_id UUID := auth.uid();
  v_documento public.documentos_internos_venta%ROWTYPE;
  v_serie VARCHAR(10);
  v_correlativo INTEGER;
  v_anulacion_id UUID;
BEGIN
  IF v_usuario_id IS NULL
     OR NOT (public.tiene_rol('gerente_comercial') OR public.tiene_rol('gerente_general')) THEN
    RAISE EXCEPTION 'No tiene permiso para anular documentos internos de venta.';
  END IF;
  IF NULLIF(BTRIM(p_motivo), '') IS NULL THEN
    RAISE EXCEPTION 'Indique el motivo de anulación.';
  END IF;

  SELECT * INTO v_documento
  FROM public.documentos_internos_venta
  WHERE id = p_documento_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El documento indicado no existe.';
  END IF;
  IF v_documento.estado <> 'EMITIDO' OR v_documento.tipo = 'ANULACION' THEN
    RAISE EXCEPTION 'Solo se pueden anular documentos de venta emitidos.';
  END IF;

  UPDATE public.configuracion_documentos_venta
  SET proximo_correlativo = proximo_correlativo + 1,
      actualizado_en = NOW()
  WHERE tipo = 'ANULACION' AND por_defecto
  RETURNING serie, proximo_correlativo - 1
  INTO v_serie, v_correlativo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe una serie configurada para anulaciones.';
  END IF;

  UPDATE public.documentos_internos_venta
  SET estado = 'ANULADO',
      motivo_anulacion = BTRIM(p_motivo),
      anulado_por = v_usuario_id,
      anulado_en = NOW()
  WHERE id = v_documento.id;

  INSERT INTO public.documentos_internos_venta (
    pedido_venta_id, tipo, serie, correlativo, fecha_emision,
    cliente_nombre, cliente_documento, moneda, importe_total, observaciones,
    estado, motivo_anulacion, documento_origen_id, datos_snapshot, creado_por
  )
  VALUES (
    v_documento.pedido_venta_id, 'ANULACION', v_serie, v_correlativo,
    NOW() AT TIME ZONE 'America/Lima',
    v_documento.cliente_nombre, v_documento.cliente_documento, v_documento.moneda,
    v_documento.importe_total, BTRIM(p_motivo), 'EMITIDO', BTRIM(p_motivo),
    v_documento.id,
    v_documento.datos_snapshot || jsonb_build_object(
      'documento_origen', jsonb_build_object(
        'tipo', v_documento.tipo,
        'serie', v_documento.serie,
        'correlativo', v_documento.correlativo
      ),
      'motivo_anulacion', BTRIM(p_motivo)
    ),
    v_usuario_id
  )
  RETURNING id INTO v_anulacion_id;

  RETURN v_anulacion_id;
END;
$$;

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
     OR NOT (public.tiene_rol('operario') OR public.tiene_rol('gerente_general')) THEN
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
     OR NOT (public.tiene_rol('operario') OR public.tiene_rol('gerente_general')) THEN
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

CREATE OR REPLACE FUNCTION public.rpc_configurar_serie_documento_venta(
  p_tipo TEXT,
  p_serie TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.tiene_rol('gerente_general') THEN
    RAISE EXCEPTION 'Solo el gerente general puede configurar las series de venta.';
  END IF;
  IF p_tipo IS NULL OR p_tipo NOT IN ('COMPROBANTE_INTERNO', 'NOTA_PEDIDO', 'ANULACION') THEN
    RAISE EXCEPTION 'El tipo de documento no es válido para configurar una serie.';
  END IF;
  IF p_serie IS NULL OR BTRIM(p_serie) !~ '^[A-Za-z0-9-]{1,10}$' THEN
    RAISE EXCEPTION 'La serie debe tener entre 1 y 10 letras, números o guiones.';
  END IF;

  UPDATE public.configuracion_documentos_venta
  SET por_defecto = FALSE,
      actualizado_en = NOW()
  WHERE tipo = p_tipo AND por_defecto;
  INSERT INTO public.configuracion_documentos_venta (
    tipo, serie, proximo_correlativo, por_defecto, actualizado_en
  )
  VALUES (p_tipo, UPPER(BTRIM(p_serie)), 1, TRUE, NOW())
  ON CONFLICT (tipo, serie) DO UPDATE
  SET por_defecto = TRUE,
      actualizado_en = NOW();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe la configuración del tipo de documento solicitado.';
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

REVOKE ALL ON FUNCTION public.rpc_emitir_documento_interno_venta(UUID, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_emitir_documento_interno_venta(UUID, TEXT, TEXT)
  TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_anular_documento_interno_venta(UUID, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_anular_documento_interno_venta(UUID, TEXT)
  TO authenticated;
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
REVOKE ALL ON FUNCTION public.rpc_configurar_serie_documento_venta(TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_configurar_serie_documento_venta(TEXT, TEXT)
  TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_listar_comprobantes_proveedor(DATE, DATE, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_listar_comprobantes_proveedor(DATE, DATE, TEXT, TEXT)
  TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'erp-comprobantes-proveedor',
  'erp-comprobantes-proveedor',
  FALSE,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
  public = FALSE,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png'];

DROP POLICY IF EXISTS erp_comprobantes_proveedor_select ON storage.objects;
CREATE POLICY erp_comprobantes_proveedor_select
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'erp-comprobantes-proveedor'
    AND EXISTS (
      SELECT 1 FROM public.comprobantes_proveedor c
      WHERE c.archivo_path = storage.objects.name
    )
  );

DROP POLICY IF EXISTS erp_comprobantes_proveedor_insert ON storage.objects;
CREATE POLICY erp_comprobantes_proveedor_insert
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'erp-comprobantes-proveedor'
    AND (public.tiene_rol('operario') OR public.tiene_rol('gerente_general'))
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
    AND (public.tiene_rol('operario') OR public.tiene_rol('gerente_general'))
    AND (storage.foldername(name))[2] = auth.uid()::TEXT
    AND NOT EXISTS (
      SELECT 1 FROM public.comprobantes_proveedor c
      WHERE c.archivo_path = storage.objects.name
    )
  );

-- Pruebas SQL manuales. Reemplaza los UUID e ids por datos reales.
-- Deben ejecutarse con un pedido, lote y usuario existentes. Cada prueba termina en rollback.
--
-- Emitir comprobante interno:
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_GERENTE_COMERCIAL>', TRUE);
-- SELECT public.rpc_emitir_documento_interno_venta('<UUID_PEDIDO>'::UUID);
-- ROLLBACK;
--
-- Doble emisión: la segunda llamada debe fallar con el mensaje de comprobante ya emitido.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_GERENTE_COMERCIAL>', TRUE);
-- SELECT public.rpc_emitir_documento_interno_venta('<UUID_PEDIDO>'::UUID);
-- SELECT public.rpc_emitir_documento_interno_venta('<UUID_PEDIDO>'::UUID);
-- ROLLBACK;
--
-- Anular; primero emite, captura el UUID devuelto y úsalo en la segunda llamada.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_GERENTE_GENERAL>', TRUE);
-- SELECT public.rpc_anular_documento_interno_venta('<UUID_DOCUMENTO>'::UUID, 'Prueba de anulación');
-- ROLLBACK;
--
-- Duplicado de proveedor: repite los mismos datos (incluido proveedor, tipo, serie y número);
-- la segunda llamada debe fallar con el mensaje de duplicado. Usa archivo_path ya subido.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_OPERARIO>', TRUE);
-- SELECT public.rpc_registrar_comprobante_proveedor(
--   '<UUID_LOTE>'::UUID, NULL, 'Proveedor QA', '12345678', 'BOLETA', 'B001', '100',
--   DATE '2026-11-28', 'PEN', 10.00, NULL,
--   '<UUID_LOTE>/<UUID_OPERARIO>/archivo.pdf', NULL
-- );
-- SELECT public.rpc_registrar_comprobante_proveedor(
--   '<UUID_LOTE>'::UUID, NULL, 'Proveedor QA', '12345678', 'BOLETA', 'B001', '100',
--   DATE '2026-11-28', 'PEN', 10.00, NULL,
--   '<UUID_LOTE>/<UUID_OPERARIO>/archivo.pdf', NULL
-- );
-- ROLLBACK;
--
-- Usuario sin permiso: debe fallar con "No tiene permiso para emitir documentos internos de venta."
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_OPERARIO>', TRUE);
-- SELECT public.rpc_emitir_documento_interno_venta('<UUID_PEDIDO>'::UUID);
-- ROLLBACK;

COMMIT;
