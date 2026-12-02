-- Incorpora el rol Gerente de TI en el ERP y en las operaciones de Gobierno de TI.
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
    'gerente_acopio',
    'gerente_ti'
  ));

INSERT INTO public.roles (codigo, nombre, descripcion)
VALUES (
  'gerente_ti',
  'Gerente de TI',
  'Administra los activos tecnológicos, los mantenimientos y el gobierno de TI (COBIT).'
)
ON CONFLICT (codigo) DO UPDATE
SET nombre = EXCLUDED.nombre,
    descripcion = EXCLUDED.descripcion;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'inversiones_ti',
    'actas_reunion',
    'acta_acuerdos',
    'respaldos',
    'datos_criticos',
    'cobit_kpi_manual',
    'cobit_capacidad'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'pol_sel_' || t, t);
    EXECUTE format(
      $policy$CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
        USING (public.fn_tiene_algun_rol(ARRAY['gerente_general','gerente_operaciones','gerente_finanzas','gerente_comercial','gerente_acopio','gerente_ti']))$policy$,
      'pol_sel_' || t,
      t
    );
  END LOOP;
END;
$$;

DO $$
DECLARE
  v_function regprocedure;
  v_old_roles text;
  v_new_roles text;
  v_definition text;
BEGIN
  FOR v_function, v_old_roles, v_new_roles IN
    SELECT signature::regprocedure, old_roles, new_roles
    FROM (VALUES
      ('public.rpc_inversion_guardar(uuid,jsonb)', 'ARRAY[''gerente_general'']', 'ARRAY[''gerente_general'',''gerente_ti'']'),
      ('public.rpc_acta_crear(date,text,text,jsonb)', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'']', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'',''gerente_ti'']'),
      ('public.rpc_acuerdo_estado(uuid,text,date)', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'']', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'',''gerente_ti'']'),
      ('public.rpc_respaldo_registrar(date,text,text,boolean,boolean,text)', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'']', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'',''gerente_ti'']'),
      ('public.rpc_dato_critico_guardar(uuid,jsonb)', 'ARRAY[''gerente_general'']', 'ARRAY[''gerente_general'',''gerente_ti'']'),
      ('public.rpc_kpi_manual_guardar(date,text,numeric,text)', 'ARRAY[''gerente_general'',''gerente_operaciones'']', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_ti'']'),
      ('public.rpc_capacidad_guardar(text,integer,integer,text,text,text)', 'ARRAY[''gerente_general'']', 'ARRAY[''gerente_general'',''gerente_ti'']'),
      ('public.rpc_duplicados()', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'',''gerente_comercial'',''gerente_acopio'']', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'',''gerente_comercial'',''gerente_acopio'',''gerente_ti'']'),
      ('public.rpc_incompletos()', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'',''gerente_comercial'',''gerente_acopio'']', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'',''gerente_comercial'',''gerente_acopio'',''gerente_ti'']'),
      ('public.rpc_tablero_cobit(date)', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'',''gerente_comercial'',''gerente_acopio'']', 'ARRAY[''gerente_general'',''gerente_operaciones'',''gerente_finanzas'',''gerente_comercial'',''gerente_acopio'',''gerente_ti'']')
    ) AS changes(signature, old_roles, new_roles)
  LOOP
    SELECT pg_get_functiondef(v_function) INTO v_definition;
    IF position(v_old_roles IN v_definition) = 0 THEN
      RAISE EXCEPTION 'No se encontró la lista de roles esperada en %', v_function;
    END IF;
    EXECUTE replace(v_definition, v_old_roles, v_new_roles);
  END LOOP;
END;
$$;

COMMIT;
