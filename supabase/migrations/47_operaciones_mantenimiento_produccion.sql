-- Fase 12. Operaciones y capacidad (COBIT BAI04): mantenimiento preventivo de la maquinaria de planta,
-- repuestos críticos y plan mensual de producción frente a la capacidad.
-- Aplicar después de la migración 46.
BEGIN;

CREATE OR REPLACE FUNCTION public.fn_exigir_algun_rol(p_roles text[]) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM unnest(p_roles) r WHERE COALESCE(public.tiene_rol(r),false)) THEN
    RAISE EXCEPTION 'Tu rol no tiene permiso para esta acción' USING ERRCODE='42501';
  END IF;
END; $$;
REVOKE ALL ON FUNCTION public.fn_exigir_algun_rol(text[]) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.fn_tiene_algun_rol(p_roles text[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT EXISTS (SELECT 1 FROM unnest(p_roles) r WHERE COALESCE(public.tiene_rol(r),false));
$$;
GRANT EXECUTE ON FUNCTION public.fn_tiene_algun_rol(text[]) TO authenticated;

-- 1. Planes de mantenimiento preventivo por equipo de la línea.
CREATE TABLE public.mant_planes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipo_id uuid NOT NULL REFERENCES public.equipos(id) ON DELETE RESTRICT,
  tarea text NOT NULL CHECK (length(btrim(tarea)) BETWEEN 3 AND 200),
  frecuencia_dias integer NOT NULL CHECK (frecuencia_dias BETWEEN 1 AND 730),
  duracion_horas numeric(6,2) NOT NULL DEFAULT 1 CHECK (duracion_horas > 0 AND duracion_horas <= 240),
  responsable_id uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  proxima_fecha date NOT NULL,
  activo boolean NOT NULL DEFAULT true,
  creado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.mant_ejecuciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES public.mant_planes(id) ON DELETE RESTRICT,
  fecha_programada date NOT NULL,
  fecha_ejecucion date NOT NULL,
  horas numeric(6,2) NOT NULL CHECK (horas > 0 AND horas <= 240),
  observacion text,
  a_tiempo boolean GENERATED ALWAYS AS (fecha_ejecucion <= fecha_programada) STORED,
  ejecutado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);

-- 2. Repuestos críticos: insumos (categoría REPUESTO) vinculados a cada equipo.
CREATE TABLE public.repuestos_equipo (
  insumo_id uuid NOT NULL REFERENCES public.insumos_inventario(id) ON DELETE RESTRICT,
  equipo_id uuid NOT NULL REFERENCES public.equipos(id) ON DELETE RESTRICT,
  critico boolean NOT NULL DEFAULT true,
  PRIMARY KEY (insumo_id, equipo_id)
);
CREATE TABLE public.mant_repuestos_usados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ejecucion_id uuid NOT NULL REFERENCES public.mant_ejecuciones(id) ON DELETE RESTRICT,
  insumo_id uuid NOT NULL REFERENCES public.insumos_inventario(id) ON DELETE RESTRICT,
  cantidad numeric(12,2) NOT NULL CHECK (cantidad > 0)
);

-- 3. Plan de producción mensual y capacidad instalada.
CREATE TABLE public.plan_produccion (
  mes date PRIMARY KEY CHECK (extract(day FROM mes) = 1),
  toneladas_programadas numeric(10,2) NOT NULL CHECK (toneladas_programadas > 0),
  capacidad_t numeric(10,2) NOT NULL CHECK (capacidad_t > 0),
  observacion text,
  actualizado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mant_planes','mant_ejecuciones','repuestos_equipo','mant_repuestos_usados','plan_produccion'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.fn_tiene_algun_rol(ARRAY['operario','gerente_operaciones','gerente_general','gerente_finanzas']))$p$, 'pol_sel_'||t, t);
  END LOOP;
END $$;
CREATE TRIGGER trg_mant_planes_audit AFTER INSERT OR UPDATE ON public.mant_planes FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();
CREATE TRIGGER trg_mant_ejecuciones_audit AFTER INSERT ON public.mant_ejecuciones FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();

CREATE FUNCTION public.rpc_mant_guardar_plan(p_id uuid, p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general']);
  IF NOT EXISTS (SELECT 1 FROM public.equipos WHERE id=(p->>'equipo_id')::uuid AND activo) THEN RAISE EXCEPTION 'Selecciona un equipo activo'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.mant_planes(equipo_id,tarea,frecuencia_dias,duracion_horas,responsable_id,proxima_fecha,creado_por)
    VALUES ((p->>'equipo_id')::uuid,btrim(p->>'tarea'),(p->>'frecuencia_dias')::integer,COALESCE(NULLIF(p->>'duracion_horas','')::numeric,1),
      NULLIF(p->>'responsable_id','')::uuid,(p->>'proxima_fecha')::date,auth.uid()) RETURNING id INTO v;
  ELSE
    UPDATE public.mant_planes SET equipo_id=(p->>'equipo_id')::uuid, tarea=btrim(p->>'tarea'), frecuencia_dias=(p->>'frecuencia_dias')::integer,
      duracion_horas=COALESCE(NULLIF(p->>'duracion_horas','')::numeric,1), responsable_id=NULLIF(p->>'responsable_id','')::uuid,
      proxima_fecha=(p->>'proxima_fecha')::date, activo=COALESCE((p->>'activo')::boolean,activo)
    WHERE id=p_id RETURNING id INTO v;
    IF v IS NULL THEN RAISE EXCEPTION 'Plan no encontrado'; END IF;
  END IF;
  RETURN v;
END; $$;

-- Registra la ejecución, descuenta los repuestos usados del inventario y reprograma la siguiente fecha.
CREATE FUNCTION public.rpc_mant_registrar_ejecucion(p_plan uuid, p_fecha date, p_horas numeric, p_observacion text, p_repuestos jsonb DEFAULT '[]') RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE pl public.mant_planes%ROWTYPE; v uuid; r jsonb; disponible numeric; cant numeric;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['operario','gerente_operaciones','gerente_general']);
  SELECT * INTO pl FROM public.mant_planes WHERE id=p_plan AND activo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Plan no disponible'; END IF;
  IF p_fecha IS NULL OR p_fecha > CURRENT_DATE THEN RAISE EXCEPTION 'La fecha de ejecución no puede ser futura'; END IF;
  INSERT INTO public.mant_ejecuciones(plan_id,fecha_programada,fecha_ejecucion,horas,observacion,ejecutado_por)
  VALUES (pl.id,pl.proxima_fecha,p_fecha,p_horas,NULLIF(btrim(p_observacion),''),auth.uid()) RETURNING id INTO v;
  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(p_repuestos,'[]'::jsonb)) LOOP
    cant:=(r->>'cantidad')::numeric;
    IF cant IS NULL OR cant<=0 THEN RAISE EXCEPTION 'Cantidad de repuesto inválida'; END IF;
    PERFORM 1 FROM public.insumos_inventario WHERE id=(r->>'insumo_id')::uuid AND activo FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Repuesto no disponible'; END IF;
    SELECT COALESCE(sum(cantidad),0) INTO disponible FROM public.movimientos_insumo WHERE insumo_id=(r->>'insumo_id')::uuid;
    IF disponible < cant THEN RAISE EXCEPTION 'Stock insuficiente de un repuesto (disponible %)', disponible; END IF;
    INSERT INTO public.movimientos_insumo(insumo_id,cantidad,motivo,registrado_por) VALUES ((r->>'insumo_id')::uuid,-cant,'Mantenimiento preventivo: '||pl.tarea,auth.uid());
    INSERT INTO public.mant_repuestos_usados(ejecucion_id,insumo_id,cantidad) VALUES (v,(r->>'insumo_id')::uuid,cant);
  END LOOP;
  UPDATE public.mant_planes SET proxima_fecha=p_fecha+pl.frecuencia_dias WHERE id=pl.id;
  RETURN v;
END; $$;

CREATE FUNCTION public.rpc_repuesto_vincular(p_insumo uuid, p_equipo uuid, p_vincular boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general']);
  IF p_vincular THEN
    INSERT INTO public.repuestos_equipo(insumo_id,equipo_id) VALUES (p_insumo,p_equipo) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.repuestos_equipo WHERE insumo_id=p_insumo AND equipo_id=p_equipo;
  END IF;
END; $$;

-- Crea un repuesto (insumo categoría REPUESTO) con su stock mínimo y lo vincula al equipo.
CREATE FUNCTION public.rpc_repuesto_crear(p_codigo text, p_nombre text, p_unidad text, p_minimo numeric, p_equipo uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general']);
  INSERT INTO public.insumos_inventario(codigo,nombre,categoria,unidad) VALUES (upper(btrim(p_codigo)),btrim(p_nombre),'REPUESTO',btrim(p_unidad)) RETURNING id INTO v;
  IF COALESCE(p_minimo,0)>0 THEN INSERT INTO public.politicas_stock(insumo_id,minimo,medir_en_sacos) VALUES (v,p_minimo,false); END IF;
  IF p_equipo IS NOT NULL THEN INSERT INTO public.repuestos_equipo(insumo_id,equipo_id) VALUES (v,p_equipo); END IF;
  RETURN v;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Ya existe un insumo con ese código';
END; $$;

CREATE FUNCTION public.rpc_guardar_plan_produccion(p_mes date, p_toneladas numeric, p_capacidad numeric, p_observacion text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_operaciones','gerente_general']);
  INSERT INTO public.plan_produccion(mes,toneladas_programadas,capacidad_t,observacion,actualizado_por)
  VALUES (date_trunc('month',p_mes)::date,p_toneladas,p_capacidad,NULLIF(btrim(p_observacion),''),auth.uid())
  ON CONFLICT (mes) DO UPDATE SET toneladas_programadas=EXCLUDED.toneladas_programadas, capacidad_t=EXCLUDED.capacidad_t,
    observacion=EXCLUDED.observacion, actualizado_por=auth.uid(), actualizado_en=now();
END; $$;

-- Horas de parada de un equipo (o de todos) dentro de un rango, cortando las paradas que lo cruzan.
CREATE FUNCTION public.fn_horas_parada(p_desde timestamptz, p_hasta timestamptz, p_equipo uuid DEFAULT NULL) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT COALESCE(round(sum(extract(epoch FROM (least(COALESCE(fin,now()),p_hasta) - greatest(inicio,p_desde))))/3600.0,2),0)
  FROM public.paradas_maquina
  WHERE inicio < p_hasta AND COALESCE(fin,now()) > p_desde AND (p_equipo IS NULL OR equipo_id=p_equipo);
$$;

-- Resumen mensual: programado frente a producido (arroz pilado de lotes aprobados) y horas de parada.
CREATE FUNCTION public.rpc_resumen_produccion(p_desde date, p_hasta date)
RETURNS TABLE(mes date, programado_t numeric, producido_t numeric, capacidad_t numeric, cumplimiento numeric, horas_parada numeric, lotes integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['operario','gerente_operaciones','gerente_general','gerente_finanzas']);
  RETURN QUERY
  SELECT m::date,
    pp.toneladas_programadas,
    COALESCE(round(x.kg/1000.0,2),0),
    pp.capacidad_t,
    CASE WHEN pp.toneladas_programadas>0 THEN round(COALESCE(x.kg,0)/1000.0/pp.toneladas_programadas*100,1) END,
    public.fn_horas_parada(m, m + interval '1 month'),
    COALESCE(x.n,0)::integer
  FROM generate_series(date_trunc('month',p_desde), date_trunc('month',p_hasta), interval '1 month') m
  LEFT JOIN public.plan_produccion pp ON pp.mes=m::date
  LEFT JOIN LATERAL (
    SELECT sum(s.kg) kg, count(DISTINCT l.id) n FROM public.lotes_produccion l
    JOIN public.salidas_produccion s ON s.lote_produccion_id=l.id JOIN public.productos pr ON pr.id=s.producto_id
    WHERE l.estado='APROBADO' AND pr.categoria='ARROZ_PILADO' AND l.fecha>=m::date AND l.fecha<(m+interval '1 month')::date
  ) x ON true
  ORDER BY 1;
END; $$;

-- Cuellos de botella: horas y cantidad de paradas por equipo en un rango.
CREATE FUNCTION public.rpc_paradas_por_equipo(p_desde date, p_hasta date)
RETURNS TABLE(equipo_id uuid, equipo text, orden_linea integer, horas numeric, paradas integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['operario','gerente_operaciones','gerente_general','gerente_finanzas']);
  RETURN QUERY SELECT e.id, e.nombre, e.orden_linea, public.fn_horas_parada(p_desde, (p_hasta+1)::timestamptz, e.id),
    (SELECT count(*)::integer FROM public.paradas_maquina pm WHERE pm.equipo_id=e.id AND pm.inicio<(p_hasta+1) AND COALESCE(pm.fin,now())>p_desde)
  FROM public.equipos e WHERE e.activo ORDER BY 4 DESC, e.orden_linea;
END; $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['rpc_mant_guardar_plan(uuid,jsonb)','rpc_mant_registrar_ejecucion(uuid,date,numeric,text,jsonb)','rpc_repuesto_vincular(uuid,uuid,boolean)',
    'rpc_repuesto_crear(text,text,text,numeric,uuid)','rpc_guardar_plan_produccion(date,numeric,numeric,text)','rpc_resumen_produccion(date,date)','rpc_paradas_por_equipo(date,date)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.'||f||' FROM PUBLIC,anon,authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.'||f||' TO authenticated';
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.fn_horas_parada(timestamptz,timestamptz,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.fn_horas_parada(timestamptz,timestamptz,uuid) TO authenticated;

-- Personas que pueden ser responsables de un plan preventivo (operarios y gerencia de operaciones activos).
CREATE FUNCTION public.rpc_responsables_mantenimiento() RETURNS TABLE(id uuid, nombre text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['operario','gerente_operaciones','gerente_general','gerente_finanzas']);
  RETURN QUERY SELECT DISTINCT p.id, p.nombre_completo FROM public.perfiles p JOIN public.usuario_roles ur ON ur.usuario_id=p.id JOIN public.roles r ON r.id=ur.rol_id
  WHERE p.activo AND r.codigo IN ('operario','gerente_operaciones') ORDER BY 2;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_responsables_mantenimiento() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_responsables_mantenimiento() TO authenticated;

COMMIT;
