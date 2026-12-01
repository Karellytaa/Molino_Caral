BEGIN;

-- Operaciones consulta los despachos sin acceder al importe ni al recibo.
CREATE OR REPLACE VIEW public.tickets_subproductos_operacion
WITH (security_invoker = false)
AS
SELECT
  t.id,
  t.numero_ticket,
  t.producto_id,
  p.codigo AS producto_codigo,
  p.nombre AS producto_nombre,
  t.estiba_id,
  e.codigo AS estiba_codigo,
  t.comprador_nombre,
  t.kg,
  t.pagado,
  t.salida_validada,
  t.fecha_salida,
  t.operario_id,
  o.nombre_completo AS operario_nombre,
  t.creado_en
FROM public.tickets_subproducto t
JOIN public.productos p ON p.id = t.producto_id
JOIN public.estibas e ON e.id = t.estiba_id
LEFT JOIN public.perfiles o ON o.id = t.operario_id
WHERE public.tiene_rol('operario')
   OR public.tiene_rol('gerente_operaciones')
   OR public.tiene_rol('gerente_finanzas')
   OR public.tiene_rol('gerente_general');

CREATE OR REPLACE VIEW public.ticket_subproducto_lotes_operacion
WITH (security_invoker = false)
AS
SELECT tsl.ticket_id, tsl.lote_id, tsl.estiba_id, tsl.kg
FROM public.ticket_subproducto_lotes tsl
WHERE public.tiene_rol('operario')
   OR public.tiene_rol('gerente_operaciones')
   OR public.tiene_rol('gerente_finanzas')
   OR public.tiene_rol('gerente_general');

NOTIFY pgrst, 'reload schema';
COMMIT;
