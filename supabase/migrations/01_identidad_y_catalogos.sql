-- ============================================================================
-- MIGRACIÓN 01: IDENTIDAD, ROLES, CLIENTES, AGRICULTORES Y CATÁLOGOS BASE
-- Sistema: ERP Ligero Molino Caral (Chongoyape, Lambayeque, Perú)
-- Zona horaria recomendada: America/Lima | Moneda: PEN (S/.)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Tabla de roles del sistema (Regla 1: 5 roles cuyos permisos se suman)
CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo TEXT NOT NULL UNIQUE CHECK (
    codigo IN (
      'operario',
      'gerente_operaciones',
      'gerente_general',
      'gerente_comercial',
      'gerente_finanzas'
    )
  ),
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Perfiles de usuarios (vinculado a auth.users de Supabase)
CREATE TABLE IF NOT EXISTS public.perfiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  nombre_completo TEXT NOT NULL,
  dni VARCHAR(15) NOT NULL UNIQUE,
  cargo TEXT NOT NULL DEFAULT 'Colaborador de Planta',
  telefono VARCHAR(20),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Relación N:M de usuarios y roles (Un usuario puede tener varios roles)
CREATE TABLE IF NOT EXISTS public.usuario_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID NOT NULL REFERENCES public.perfiles(id) ON DELETE CASCADE,
  rol_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  asignado_por UUID REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (usuario_id, rol_id)
);

CREATE INDEX IF NOT EXISTS idx_usuario_roles_usuario ON public.usuario_roles(usuario_id);
CREATE INDEX IF NOT EXISTS idx_usuario_roles_rol ON public.usuario_roles(rol_id);

-- 4. Clientes (Regla 8: estado_pago AL_DIA | EN_ATRASO, la mora nunca bloquea ventas)
CREATE TABLE IF NOT EXISTS public.clientes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre TEXT NOT NULL,
  documento VARCHAR(20) NOT NULL UNIQUE,
  destino TEXT NOT NULL,
  telefono VARCHAR(20),
  limite_credito NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (limite_credito >= 0),
  plazo_max_cuotas INT NOT NULL DEFAULT 1 CHECK (plazo_max_cuotas >= 1),
  estado_pago TEXT NOT NULL DEFAULT 'AL_DIA' CHECK (estado_pago IN ('AL_DIA', 'EN_ATRASO')),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clientes_estado_pago ON public.clientes(estado_pago);

-- 5. Agricultores proveedores de arroz cáscara
CREATE TABLE IF NOT EXISTS public.agricultores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre TEXT NOT NULL,
  documento VARCHAR(20) NOT NULL UNIQUE,
  zona TEXT NOT NULL DEFAULT 'Chongoyape',
  telefono VARCHAR(20),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Variedades de arroz (TINJONES, NIR, FERON, PUNTILLA, etc.)
CREATE TABLE IF NOT EXISTS public.variedades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo VARCHAR(20) NOT NULL UNIQUE,
  nombre TEXT NOT NULL UNIQUE,
  descripcion TEXT,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Productos (Arroz pilado, subproductos y cáscara)
-- Subproductos de Regla 6: descarte, polvillo, arrocillo, granza, pajilla molida
CREATE TABLE IF NOT EXISTS public.productos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo VARCHAR(30) NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  categoria TEXT NOT NULL CHECK (categoria IN ('ARROZ_PILADO', 'SUBPRODUCTO', 'CASCARA')),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Presentaciones en kg (Regla 6: 50, 49, 25, 10 y 5 kg configurables)
CREATE TABLE IF NOT EXISTS public.presentaciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo VARCHAR(20) NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  kg NUMERIC(6, 2) NOT NULL CHECK (kg > 0),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Equipos de planta (prelimpia, descascaradora, mesa paddy, pulidora, lustradora,
-- zaranda, selectora óptica, añejadora, molino de martillos)
CREATE TABLE IF NOT EXISTS public.equipos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo VARCHAR(30) NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  orden_linea INT NOT NULL DEFAULT 1,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Estibas de almacén
CREATE TABLE IF NOT EXISTS public.estibas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo VARCHAR(20) NOT NULL UNIQUE,
  ubicacion TEXT NOT NULL,
  capacidad_max_kg NUMERIC(12, 2) DEFAULT 50000,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
