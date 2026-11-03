-- ============================================================================
-- MIGRACIÓN 03: VENTAS, CUOTAS, COBROS, TICKETS DE SUBPRODUCTO, AVISOS Y BITÁCORA
-- Sistema: ERP Ligero Molino Caral
-- ============================================================================

-- 19. Pedidos de venta (Reglas 8, 10, 11: Todo en soles, pueden despacharse antes de cobrarse)
CREATE TABLE IF NOT EXISTS public.pedidos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_pedido VARCHAR(30) NOT NULL UNIQUE,
  cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
  fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  total_soles NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_soles >= 0),
  estado TEXT NOT NULL DEFAULT 'REGISTRADO' CHECK (
    estado IN ('REGISTRADO', 'ORDEN_DESPACHO', 'DESPACHADO', 'ANULADO')
  ),
  salida_validada_garita BOOLEAN NOT NULL DEFAULT FALSE,
  validado_garita_por UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  fecha_salida_garita TIMESTAMPTZ,
  vendedor_id UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  observaciones TEXT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pedidos_cliente ON public.pedidos(cliente_id);
CREATE INDEX IF NOT EXISTS idx_pedidos_estado ON public.pedidos(estado);

-- 20. Items del pedido (Regla 10: guarda calibración requerida y precio de venta en soles)
CREATE TABLE IF NOT EXISTS public.pedido_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  producto_id UUID NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  presentacion_id UUID NOT NULL REFERENCES public.presentaciones(id) ON DELETE RESTRICT,
  lote_produccion_id UUID REFERENCES public.lotes_produccion(id) ON DELETE RESTRICT,
  estiba_id UUID REFERENCES public.estibas(id) ON DELETE RESTRICT,
  calibracion TEXT NOT NULL,
  sacos INT NOT NULL CHECK (sacos > 0),
  kg NUMERIC(12, 2) NOT NULL CHECK (kg > 0),
  precio_venta NUMERIC(12, 2) NOT NULL CHECK (precio_venta > 0),
  subtotal NUMERIC(12, 2) NOT NULL CHECK (subtotal > 0)
);

-- 21. Cuotas de pago del pedido (Reglas 8 y 12)
CREATE TABLE IF NOT EXISTS public.cuotas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  numero INT NOT NULL CHECK (numero > 0),
  monto NUMERIC(12, 2) NOT NULL CHECK (monto > 0),
  monto_pagado NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (monto_pagado >= 0 AND monto_pagado <= monto),
  vencimiento DATE NOT NULL,
  pagada BOOLEAN NOT NULL DEFAULT FALSE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (pedido_id, numero)
);

CREATE INDEX IF NOT EXISTS idx_cuotas_vencimiento_pagada ON public.cuotas(vencimiento, pagada);

-- 22. Cobros en efectivo con recibo interno (Reglas 11 y 12)
CREATE TABLE IF NOT EXISTS public.cobros (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cuota_id UUID NOT NULL REFERENCES public.cuotas(id) ON DELETE RESTRICT,
  monto NUMERIC(12, 2) NOT NULL CHECK (monto > 0),
  recibo_numero VARCHAR(30) NOT NULL UNIQUE,
  cajero_id UUID NOT NULL REFERENCES public.perfiles(id) ON DELETE RESTRICT,
  fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. Tickets de subproducto al contado (Reglas 13 y 14: operario -> caja -> garita)
CREATE TABLE IF NOT EXISTS public.tickets_subproducto (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_ticket VARCHAR(30) NOT NULL UNIQUE,
  producto_id UUID NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  estiba_id UUID NOT NULL REFERENCES public.estibas(id) ON DELETE RESTRICT,
  comprador_nombre TEXT NOT NULL DEFAULT 'Venta Directa Planta',
  kg NUMERIC(12, 2) NOT NULL CHECK (kg > 0),
  importe NUMERIC(12, 2) NOT NULL CHECK (importe > 0),
  pagado BOOLEAN NOT NULL DEFAULT FALSE,
  recibo_numero VARCHAR(30) UNIQUE,
  cajero_id UUID REFERENCES public.perfiles(id) ON DELETE RESTRICT,
  fecha_cobro TIMESTAMPTZ,
  salida_validada BOOLEAN NOT NULL DEFAULT FALSE,
  validado_garita_por UUID REFERENCES public.perfiles(id) ON DELETE RESTRICT,
  fecha_salida TIMESTAMPTZ,
  operario_id UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_garita_solo_si_pagado CHECK (NOT salida_validada OR pagado = TRUE),
  CONSTRAINT chk_quien_cobra_no_despacha CHECK (
    validado_garita_por IS NULL OR cajero_id IS NULL OR validado_garita_por <> cajero_id
  )
);

-- 24. Avisos del sistema (Regla 9: venta_generada, cuota_atrasada, fecha_anejado)
CREATE TABLE IF NOT EXISTS public.avisos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo TEXT NOT NULL CHECK (tipo IN ('venta_generada', 'cuota_atrasada', 'fecha_anejado')),
  titulo TEXT NOT NULL,
  mensaje TEXT NOT NULL,
  destinatario_rol TEXT NOT NULL CHECK (
    destinatario_rol IN (
      'operario',
      'gerente_operaciones',
      'gerente_general',
      'gerente_comercial',
      'gerente_finanzas'
    )
  ),
  destinatario_usuario_id UUID REFERENCES public.perfiles(id) ON DELETE CASCADE,
  canal TEXT NOT NULL DEFAULT 'app' CHECK (canal IN ('app', 'whatsapp')),
  referencia_id UUID,
  leido BOOLEAN NOT NULL DEFAULT FALSE,
  fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_avisos_destinatario_leido ON public.avisos(destinatario_rol, leido);

-- 25. Bitácora de auditoría automática (Regla 15: inmutable, poblada por trigger)
CREATE TABLE IF NOT EXISTS public.bitacora (
  id BIGSERIAL PRIMARY KEY,
  usuario_id UUID,
  usuario_nombre TEXT NOT NULL DEFAULT 'Sistema / Trigger SQL',
  accion TEXT NOT NULL CHECK (accion IN ('INSERT', 'UPDATE', 'DELETE')),
  tabla TEXT NOT NULL,
  registro_id TEXT NOT NULL,
  fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  valor_anterior JSONB,
  valor_nuevo JSONB
);

CREATE INDEX IF NOT EXISTS idx_bitacora_fecha ON public.bitacora(fecha DESC);
CREATE INDEX IF NOT EXISTS idx_bitacora_tabla ON public.bitacora(tabla);
CREATE INDEX IF NOT EXISTS idx_bitacora_usuario ON public.bitacora(usuario_id);
