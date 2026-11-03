-- ============================================================================
-- MIGRACIÓN 02: ACOPIO, COTIZACIONES, PRODUCCIÓN, INVENTARIO Y AÑEJAMIENTO
-- Sistema: ERP Ligero Molino Caral
-- ============================================================================

-- 11. Lotes de cáscara (Regla 5: 1 saco = 73 kg, 1 fanega = 2 sacos = 146 kg)
CREATE TABLE IF NOT EXISTS public.lotes_cascara (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_lote VARCHAR(30) NOT NULL UNIQUE,
  agricultor_id UUID NOT NULL REFERENCES public.agricultores(id) ON DELETE RESTRICT,
  variedad_id UUID NOT NULL REFERENCES public.variedades(id) ON DELETE RESTRICT,
  sacos INT NOT NULL CHECK (sacos > 0),
  kg NUMERIC(12, 2) NOT NULL CHECK (kg > 0),
  kg_disponibles NUMERIC(12, 2) NOT NULL CHECK (kg_disponibles >= 0 AND kg_disponibles <= kg),
  humedad NUMERIC(5, 2) NOT NULL CHECK (humedad >= 0 AND humedad <= 40),
  impurezas NUMERIC(5, 2) NOT NULL CHECK (impurezas >= 0 AND impurezas <= 40),
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  registrado_por UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lotes_cascara_variedad ON public.lotes_cascara(variedad_id);
CREATE INDEX IF NOT EXISTS idx_lotes_cascara_agricultor ON public.lotes_cascara(agricultor_id);
CREATE INDEX IF NOT EXISTS idx_lotes_cascara_fecha ON public.lotes_cascara(fecha);

-- 12. Cotizaciones de compra (Regla 5: Tabla aparte con RLS exclusiva para gerente_general)
-- Costo del lote = (kg / 146) * precio_fanega
CREATE TABLE IF NOT EXISTS public.cotizaciones_compra (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_cascara_id UUID NOT NULL UNIQUE REFERENCES public.lotes_cascara(id) ON DELETE CASCADE,
  precio_fanega NUMERIC(12, 2) NOT NULL CHECK (precio_fanega > 0),
  costo_total NUMERIC(14, 2) NOT NULL CHECK (costo_total >= 0),
  registrado_por UUID NOT NULL REFERENCES public.perfiles(id) ON DELETE RESTRICT,
  fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Trigger para calcular automáticamente el costo_total = (kg / 146.0) * precio_fanega
CREATE OR REPLACE FUNCTION public.fn_calcular_costo_cotizacion()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_kg NUMERIC(12, 2);
BEGIN
  SELECT kg INTO v_kg FROM public.lotes_cascara WHERE id = NEW.lote_cascara_id;
  IF v_kg IS NULL THEN
    RAISE EXCEPTION 'El lote de cáscara indicado no existe';
  END IF;
  NEW.costo_total := ROUND((v_kg / 146.0) * NEW.precio_fanega, 2);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_calcular_costo_cotizacion ON public.cotizaciones_compra;
CREATE TRIGGER trg_calcular_costo_cotizacion
BEFORE INSERT OR UPDATE ON public.cotizaciones_compra
FOR EACH ROW EXECUTE FUNCTION public.fn_calcular_costo_cotizacion();

-- 13. Lotes de producción (Regla 3 y Regla 6: Nace en PENDIENTE, consume 1 sola variedad)
CREATE TABLE IF NOT EXISTS public.lotes_produccion (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_lote VARCHAR(30) NOT NULL UNIQUE,
  variedad_id UUID NOT NULL REFERENCES public.variedades(id) ON DELETE RESTRICT,
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  turno TEXT NOT NULL CHECK (turno IN ('MANANA', 'TARDE', 'NOCHE')),
  horas_operacion NUMERIC(6, 2) NOT NULL DEFAULT 8 CHECK (horas_operacion > 0),
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'APROBADO', 'RECHAZADO')),
  merma_kg NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (merma_kg >= 0),
  motivo_ajuste_merma TEXT,
  operario_id UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  aprobado_por UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  fecha_aprobacion TIMESTAMPTZ,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lotes_produccion_estado ON public.lotes_produccion(estado);
CREATE INDEX IF NOT EXISTS idx_lotes_produccion_fecha ON public.lotes_produccion(fecha);

-- 14. Consumos de cáscara por lote de producción (Regla 6)
CREATE TABLE IF NOT EXISTS public.consumos_cascara (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_produccion_id UUID NOT NULL REFERENCES public.lotes_produccion(id) ON DELETE CASCADE,
  lote_cascara_id UUID NOT NULL REFERENCES public.lotes_cascara(id) ON DELETE RESTRICT,
  kg_consumidos NUMERIC(12, 2) NOT NULL CHECK (kg_consumidos > 0),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lote_produccion_id, lote_cascara_id)
);

-- Trigger Regla 6: Un lote de producción consume lotes de cáscara de UNA sola variedad
-- y no puede consumir más kg de los disponibles en el lote de cáscara.
CREATE OR REPLACE FUNCTION public.fn_validar_consumo_cascara()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_variedad_prod UUID;
  v_variedad_casc UUID;
  v_kg_disp NUMERIC(12, 2);
BEGIN
  SELECT variedad_id INTO v_variedad_prod
  FROM public.lotes_produccion WHERE id = NEW.lote_produccion_id;

  SELECT variedad_id, kg_disponibles INTO v_variedad_casc, v_kg_disp
  FROM public.lotes_cascara WHERE id = NEW.lote_cascara_id FOR UPDATE;

  IF v_variedad_prod <> v_variedad_casc THEN
    RAISE EXCEPTION 'Regla 6: El lote de producción solo puede consumir cáscara de la misma variedad.';
  END IF;

  IF NEW.kg_consumidos > v_kg_disp THEN
    RAISE EXCEPTION 'Regla 6: No se puede consumir (%) kg más de los disponibles (%) kg en el lote de cáscara.',
      NEW.kg_consumidos, v_kg_disp;
  END IF;

  UPDATE public.lotes_cascara
  SET kg_disponibles = kg_disponibles - NEW.kg_consumidos
  WHERE id = NEW.lote_cascara_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_consumo_cascara ON public.consumos_cascara;
CREATE TRIGGER trg_validar_consumo_cascara
BEFORE INSERT ON public.consumos_cascara
FOR EACH ROW EXECUTE FUNCTION public.fn_validar_consumo_cascara();

-- 15. Salidas de producción (Arroz pilado por presentación y subproductos)
CREATE TABLE IF NOT EXISTS public.salidas_produccion (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_produccion_id UUID NOT NULL REFERENCES public.lotes_produccion(id) ON DELETE CASCADE,
  producto_id UUID NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  presentacion_id UUID REFERENCES public.presentaciones(id) ON DELETE RESTRICT,
  sacos INT NOT NULL DEFAULT 0 CHECK (sacos >= 0),
  kg NUMERIC(12, 2) NOT NULL CHECK (kg > 0),
  estiba_id UUID NOT NULL REFERENCES public.estibas(id) ON DELETE RESTRICT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_salidas_prod_lote ON public.salidas_produccion(lote_produccion_id);

-- 16. Movimientos de inventario (Regla 4: Solo se insertan, nunca se borran)
-- El stock se calcula sumando movimientos en estado PENDIENTE y APROBADO.
CREATE TABLE IF NOT EXISTS public.movimientos_inventario (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo TEXT NOT NULL CHECK (tipo IN ('acopio', 'produccion', 'traslado', 'despacho', 'ajuste')),
  producto_id UUID NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  presentacion_id UUID REFERENCES public.presentaciones(id) ON DELETE RESTRICT,
  lote_id UUID,
  estiba_id UUID NOT NULL REFERENCES public.estibas(id) ON DELETE RESTRICT,
  sacos INT NOT NULL DEFAULT 0,
  kg NUMERIC(12, 2) NOT NULL CHECK (kg <> 0),
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'APROBADO', 'RECHAZADO')),
  motivo TEXT,
  referencia_id UUID,
  registrado_por UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  aprobado_por UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mov_inv_prod_estiba_estado
  ON public.movimientos_inventario(producto_id, estiba_id, estado);
CREATE INDEX IF NOT EXISTS idx_mov_inv_lote ON public.movimientos_inventario(lote_id);

-- 17. Añejamientos (Regla 7: Acelerado 24h o Natural 365 días; avisa sin bloquear ventas)
CREATE TABLE IF NOT EXISTS public.anejamientos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_produccion_id UUID NOT NULL REFERENCES public.lotes_produccion(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('ACELERADO', 'NATURAL')),
  fecha_inicio TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fecha_proyectada TIMESTAMPTZ NOT NULL,
  aviso_emitido BOOLEAN NOT NULL DEFAULT FALSE,
  registrado_por UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Paradas de máquina (Regla 3 y Regla 16: nacen en PENDIENTE, aprueba gerente_operaciones)
CREATE TABLE IF NOT EXISTS public.paradas_maquina (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  equipo_id UUID NOT NULL REFERENCES public.equipos(id) ON DELETE RESTRICT,
  inicio TIMESTAMPTZ NOT NULL,
  fin TIMESTAMPTZ,
  causa TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'APROBADO', 'RECHAZADO')),
  registrado_por UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  aprobado_por UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (fin IS NULL OR fin >= inicio)
);
