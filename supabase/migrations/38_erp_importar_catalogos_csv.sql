BEGIN;

CREATE FUNCTION public.rpc_importar_catalogo_erp(p_catalogo text, p_filas jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  total integer;
  insertados integer;
BEGIN
  IF NOT (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas')) THEN
    RAISE EXCEPTION 'Tu rol no puede importar catálogos.';
  END IF;
  IF p_catalogo IS NULL OR p_catalogo NOT IN ('clientes','agricultores') THEN
    RAISE EXCEPTION 'Catálogo de destino inválido.';
  END IF;
  IF jsonb_typeof(p_filas) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Se esperaba una lista de registros.';
  END IF;
  total := jsonb_array_length(p_filas);
  IF total NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Envía entre 1 y 1000 registros.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_filas) AS fila(item)
    WHERE jsonb_typeof(item) <> 'object'
      OR btrim(coalesce(item->>'documento','')) !~ '^([0-9]{8}|[0-9]{11})$'
      OR btrim(coalesce(item->>'nombre','')) = ''
      OR length(btrim(coalesce(item->>'telefono',''))) > 20
      OR (p_catalogo = 'clientes' AND (
        btrim(coalesce(item->>'destino','')) = ''
        OR NOT (coalesce(item->>'limite_credito','0') ~ '^[0-9]{1,10}(\.[0-9]{1,2})?$')
        OR NOT (coalesce(item->>'plazo_max_cuotas','1') ~ '^[0-9]{1,10}$')
      ))
      OR (p_catalogo = 'agricultores' AND btrim(coalesce(item->>'zona','')) = '')
  ) THEN RAISE EXCEPTION 'El archivo contiene campos inválidos.'; END IF;

  IF (SELECT count(DISTINCT btrim(item->>'documento')) FROM jsonb_array_elements(p_filas) AS fila(item)) <> total THEN
    RAISE EXCEPTION 'El archivo contiene documentos duplicados.';
  END IF;

  IF p_catalogo = 'clientes' THEN
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_filas) AS fila(item)
      WHERE coalesce(item->>'plazo_max_cuotas','1')::bigint NOT BETWEEN 1 AND 2147483647
    ) THEN RAISE EXCEPTION 'El plazo máximo de cuotas no es válido.'; END IF;

    INSERT INTO public.clientes (documento, nombre, destino, telefono, limite_credito, plazo_max_cuotas)
    SELECT btrim(x.documento), btrim(x.nombre), btrim(x.destino), nullif(btrim(x.telefono),''),
      coalesce(x.limite_credito,0), coalesce(x.plazo_max_cuotas,1)
    FROM jsonb_to_recordset(p_filas) AS x(documento text,nombre text,destino text,telefono text,limite_credito numeric,plazo_max_cuotas integer)
    ORDER BY btrim(x.documento)
    ON CONFLICT (documento) DO NOTHING;
  ELSE
    INSERT INTO public.agricultores (documento, nombre, zona, telefono)
    SELECT btrim(x.documento), btrim(x.nombre), btrim(x.zona), nullif(btrim(x.telefono),'')
    FROM jsonb_to_recordset(p_filas) AS x(documento text,nombre text,zona text,telefono text)
    ORDER BY btrim(x.documento)
    ON CONFLICT (documento) DO NOTHING;
  END IF;
  GET DIAGNOSTICS insertados = ROW_COUNT;
  RETURN jsonb_build_object('insertados',insertados,'omitidos',total-insertados);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_importar_catalogo_erp(text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_importar_catalogo_erp(text,jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
