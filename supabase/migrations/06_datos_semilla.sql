-- ============================================================================
-- MIGRACIÓN 06: DATOS SEMILLA (ROLES, EQUIPOS, PRESENTACIONES, VARIEDADES Y PRODUCTOS)
-- Sistema: ERP Ligero Molino Caral — Chongoyape, Lambayeque
-- ============================================================================

-- 1. Roles obligatorios (Regla 1)
INSERT INTO public.roles (codigo, nombre, descripcion) VALUES
  ('operario', 'Operario de Planta / Garita', 'Registra recepción de cáscara, lotes de producción, salidas, tickets de subproducto, paradas y valida salidas en garita.'),
  ('gerente_operaciones', 'Gerente de Operaciones', 'Aprueba o rechaza lotes de producción y paradas de máquina, ajusta merma e inventario con motivo.'),
  ('gerente_general', 'Gerente General', 'Administra usuarios y roles, consulta bitácora, registra y visualiza cotizaciones de compra por fanega (RLS exclusiva) y programa añejamiento.'),
  ('gerente_comercial', 'Gerente Comercial', 'Gestiona pedidos de venta con calibración, órdenes de despacho y seguimiento de cartera.'),
  ('gerente_finanzas', 'Gerente de Finanzas', 'Administra clientes, planes de cuotas, cobros en efectivo con recibo interno y cobro de tickets de subproducto en caja.')
ON CONFLICT (codigo) DO NOTHING;

-- 2. Variedades de arroz de Lambayeque / Chongoyape
INSERT INTO public.variedades (codigo, nombre, descripcion) VALUES
  ('VAR-TINJONES', 'Tinjones', 'Variedad de alto rendimiento en valle Chancay-Lambayeque, grano largo.'),
  ('VAR-NIR', 'NIR (INIA 515)', 'Grano extra largo de excelente calidad culinaria y baja tiza.'),
  ('VAR-FERON', 'Ferón (INIA 508)', 'Variedad tradicional de Chongoyape con alta estabilidad de pilado.'),
  ('VAR-PUNTILLA', 'Puntilla', 'Arroz de grano selecto para línea extra y añejado reposado.')
ON CONFLICT (codigo) DO NOTHING;

-- 3. Presentaciones configurables (Regla 6: 50, 49, 25, 10 y 5 kg)
INSERT INTO public.presentaciones (codigo, nombre, kg) VALUES
  ('SAC-50', 'Saco de 50 kg', 50.00),
  ('SAC-49', 'Saco Comercial de 49 kg', 49.00),
  ('SAC-25', 'Saco Mediano de 25 kg', 25.00),
  ('BOL-10', 'Bolsa / Saco de 10 kg', 10.00),
  ('BOL-05', 'Bolsa Familiar de 5 kg', 5.00)
ON CONFLICT (codigo) DO NOTHING;

-- 4. Productos y Subproductos (Regla 6: arroz pilado + descarte, polvillo, arrocillo, granza, pajilla molida)
INSERT INTO public.productos (codigo, nombre, categoria) VALUES
  ('ARR-EXTRA', 'Arroz Pilado Extra Caral', 'ARROZ_PILADO'),
  ('ARR-SUPERIOR', 'Arroz Pilado Superior Chongoyape', 'ARROZ_PILADO'),
  ('ARR-ANEJADO', 'Arroz Pilado Añejado Selecto', 'ARROZ_PILADO'),
  ('SUB-DESCARTE', 'Descarte de Selectora Óptica', 'SUBPRODUCTO'),
  ('SUB-POLVILLO', 'Polvillo de Arroz', 'SUBPRODUCTO'),
  ('SUB-ARROCILLO', 'Arrocillo (1/2 y 3/4 grano)', 'SUBPRODUCTO'),
  ('SUB-GRANZA', 'Granza Clasificada', 'SUBPRODUCTO'),
  ('SUB-PAJILLA', 'Pajilla Molida', 'SUBPRODUCTO'),
  ('CAS-HUMEDA', 'Arroz en Cáscara Recepcionado', 'CASCARA')
ON CONFLICT (codigo) DO NOTHING;

-- 5. Equipos de línea de molinería (Modelo de datos)
INSERT INTO public.equipos (codigo, nombre, orden_linea) VALUES
  ('EQ-01-PRELIMPIA', 'Prelimpia de Grano', 1),
  ('EQ-02-DESCASCARADORA', 'Descascaradora de Rodillos', 2),
  ('EQ-03-MESA-PADDY', 'Mesa Separadora Paddy', 3),
  ('EQ-04-PULIDORA', 'Pulidora / Blanqueadora abrasiva', 4),
  ('EQ-05-LUSTRADORA', 'Lustradora al Agua', 5),
  ('EQ-06-ZARANDA', 'Zaranda Clasificadora Rotativa', 6),
  ('EQ-07-SELECTORA', 'Selectora Óptica Bichromática', 7),
  ('EQ-08-ANEJADORA', 'Añejadora Térmica Acelerada (24h)', 8),
  ('EQ-09-MOLINO-MARTILLOS', 'Molino de Martillos (Pajilla)', 9)
ON CONFLICT (codigo) DO NOTHING;

-- 6. Estibas iniciales de planta
INSERT INTO public.estibas (codigo, ubicacion, capacidad_max_kg) VALUES
  ('EST-A1', 'Nave Principal - Zona Cáscara Norte', 80000),
  ('EST-A2', 'Nave Principal - Zona Cáscara Sur', 80000),
  ('EST-B1', 'Almacén Producto Terminado - Pilado Extra', 60000),
  ('EST-B2', 'Almacén Producto Terminado - Añejado', 60000),
  ('EST-C1', 'Zona Subproductos y Despacho Rápido', 40000)
ON CONFLICT (codigo) DO NOTHING;
