BEGIN;

GRANT SELECT, INSERT, UPDATE ON public.clientes, public.presentaciones, public.equipos, public.estibas TO authenticated;
GRANT SELECT, INSERT ON public.productos TO authenticated;
-- El código y la categoría clasifican salidas históricas en los reportes.
REVOKE UPDATE ON public.productos FROM authenticated;
GRANT UPDATE (nombre, activo) ON public.productos TO authenticated;

CREATE POLICY pol_clientes_erp_select ON public.clientes
  FOR SELECT TO authenticated
  USING (
    public.tiene_rol('gerente_general')
    OR public.tiene_rol('gerente_comercial')
    OR public.tiene_rol('gerente_finanzas')
    OR public.tiene_rol('gerente_operaciones')
  );

CREATE POLICY pol_clientes_erp_insert ON public.clientes
  FOR INSERT TO authenticated
  WITH CHECK (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_comercial'));

CREATE POLICY pol_clientes_erp_update ON public.clientes
  FOR UPDATE TO authenticated
  USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_comercial'))
  WITH CHECK (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_comercial'));

DO $$
DECLARE
  tabla text;
  permiso constant text := $rol$public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_operaciones')$rol$;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['productos', 'presentaciones', 'equipos', 'estibas']
  LOOP
    EXECUTE format(
      'CREATE POLICY pol_catalogo_erp_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)',
      tabla, permiso
    );
    EXECUTE format(
      'CREATE POLICY pol_catalogo_erp_update ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)',
      tabla, permiso, permiso
    );
  END LOOP;
END;
$$;

COMMIT;
