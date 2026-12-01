-- Fase 15. Gobierno de TI (COBIT 2019): cartera de inversiones (EDM02), respaldos y calidad de datos (APO14),
-- indicadores manuales, niveles de capacidad, actas de la reunión mensual y tablero de KPI/KGI
-- de BAI04, APO14, EDM02 y BAI02 con semáforo y regla de escalamiento.
-- Aplicar después de la migración 49.
BEGIN;

-- 1. Cartera de inversiones de TI (EDM02).
CREATE TABLE public.inversiones_ti (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 3 AND 150),
  proceso text NOT NULL CHECK (proceso IN ('EDM02','APO14','BAI04','BAI02','OTRO')),
  caso_negocio text,
  costo_estimado numeric(12,2) NOT NULL DEFAULT 0 CHECK (costo_estimado >= 0),
  beneficio_estimado numeric(12,2) NOT NULL DEFAULT 0 CHECK (beneficio_estimado >= 0),
  costo_real numeric(12,2) CHECK (costo_real >= 0),
  beneficio_real numeric(12,2) CHECK (beneficio_real >= 0),
  estado text NOT NULL DEFAULT 'PROPUESTA' CHECK (estado IN ('PROPUESTA','APROBADA','EN_EJECUCION','CERRADA','DESCARTADA')),
  responsable_id uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  caso_aprobado_en date,
  ejecucion_iniciada_en date,
  cerrada_en date,
  ultima_revision date,
  nota_revision text,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CHECK (estado IN ('PROPUESTA','DESCARTADA') OR COALESCE(length(btrim(caso_negocio)),0) >= 20)
);
COMMENT ON TABLE public.inversiones_ti IS 'Una inversión no pasa de PROPUESTA sin caso de negocio (mínimo 20 caracteres).';

-- 2. Actas de la reunión mensual de gobierno y sus acuerdos.
CREATE TABLE public.actas_reunion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha date NOT NULL,
  asistentes text NOT NULL CHECK (length(btrim(asistentes)) >= 3),
  temas text NOT NULL CHECK (length(btrim(temas)) >= 3),
  registrado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.acta_acuerdos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acta_id uuid NOT NULL REFERENCES public.actas_reunion(id) ON DELETE CASCADE,
  acuerdo text NOT NULL CHECK (length(btrim(acuerdo)) >= 3),
  responsable text NOT NULL CHECK (length(btrim(responsable)) >= 2),
  plazo date NOT NULL,
  kpi_codigo text,
  estado text NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','CUMPLIDO','VENCIDO_REPROGRAMADO')),
  cerrado_en date
);

-- 3. Respaldos y pruebas de restauración (APO14).
CREATE TABLE public.respaldos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha date NOT NULL DEFAULT CURRENT_DATE,
  tipo text NOT NULL CHECK (tipo IN ('EXPORTACION_SISTEMA','RESPALDO_SUPABASE','PRUEBA_RESTAURACION')),
  alcance text NOT NULL,
  exitoso boolean NOT NULL,
  restauracion_verificada boolean NOT NULL DEFAULT false,
  observacion text,
  registrado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);

-- 4. Inventario de datos críticos con responsable (APO14).
CREATE TABLE public.datos_criticos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dato text NOT NULL UNIQUE,
  area text NOT NULL,
  tabla_origen text,
  responsable text NOT NULL,
  clasificacion text NOT NULL DEFAULT 'INTERNO' CHECK (clasificacion IN ('PUBLICO','INTERNO','CONFIDENCIAL')),
  frecuencia_respaldo text NOT NULL DEFAULT 'DIARIA',
  activo boolean NOT NULL DEFAULT true
);
INSERT INTO public.datos_criticos(dato,area,tabla_origen,responsable,clasificacion) VALUES
 ('Clientes y condiciones de venta','Comercial','clientes','Gerente comercial','CONFIDENCIAL'),
 ('Agricultores y compras de cáscara','Acopio','agricultores, lotes_cascara','Gerente de acopio','CONFIDENCIAL'),
 ('Lotes de producción y calidad','Operaciones','lotes_produccion, analisis_calidad','Gerente de operaciones','INTERNO'),
 ('Pedidos, cuotas y cobros','Finanzas','pedidos, cuotas, cobros','Gerente de finanzas','CONFIDENCIAL'),
 ('Planillas y contratos','Recursos humanos','planilla_*','Gerente general','CONFIDENCIAL'),
 ('Inventario de insumos y repuestos','Operaciones','insumos_inventario, movimientos_insumo','Gerente de operaciones','INTERNO');

-- 5. Indicadores que se registran a mano (líneas base, horas manuales, requisitos).
CREATE TABLE public.cobit_kpi_manual (
  mes date NOT NULL CHECK (extract(day FROM mes)=1),
  codigo text NOT NULL CHECK (codigo IN ('LB_HORAS_PARADA','HORAS_MANUALES','LB_HORAS_MANUALES','REQ_TOTAL','REQ_CUBIERTOS')),
  valor numeric(12,2) NOT NULL CHECK (valor >= 0),
  nota text,
  actualizado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (mes, codigo)
);

-- 6. Niveles de capacidad por proceso (0 a 5).
CREATE TABLE public.cobit_capacidad (
  proceso text PRIMARY KEY CHECK (proceso IN ('EDM02','APO14','BAI04','BAI02')),
  nivel_actual integer NOT NULL CHECK (nivel_actual BETWEEN 0 AND 5),
  nivel_meta integer NOT NULL CHECK (nivel_meta BETWEEN 0 AND 5),
  evaluador text,
  revisor text,
  evidencia text,
  evaluado_en date NOT NULL DEFAULT CURRENT_DATE
);
INSERT INTO public.cobit_capacidad(proceso,nivel_actual,nivel_meta,evidencia) VALUES
 ('EDM02',1,3,'Evaluación inicial'),('APO14',1,3,'Evaluación inicial'),('BAI04',1,3,'Evaluación inicial'),('BAI02',2,3,'Evaluación inicial');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['inversiones_ti','actas_reunion','acta_acuerdos','respaldos','datos_criticos','cobit_kpi_manual','cobit_capacidad'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.fn_tiene_algun_rol(ARRAY['gerente_general','gerente_operaciones','gerente_finanzas','gerente_comercial','gerente_acopio']))$p$, 'pol_sel_'||t, t);
  END LOOP;
END $$;
CREATE TRIGGER trg_audit_inversiones_ti AFTER INSERT OR UPDATE ON public.inversiones_ti FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();
CREATE TRIGGER trg_audit_respaldos AFTER INSERT OR UPDATE ON public.respaldos FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_asistencia();

-- RPC de escritura. El gobierno de TI lo dirige la gerencia general; los demás gerentes registran lo suyo.
CREATE FUNCTION public.rpc_inversion_guardar(p_id uuid, p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid; anterior text; nuevo text:=COALESCE(p->>'estado','PROPUESTA');
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general']);
  IF p_id IS NULL THEN
    INSERT INTO public.inversiones_ti(nombre,proceso,caso_negocio,costo_estimado,beneficio_estimado,responsable_id)
    VALUES (btrim(p->>'nombre'),p->>'proceso',NULLIF(btrim(p->>'caso_negocio'),''),COALESCE((p->>'costo_estimado')::numeric,0),
            COALESCE((p->>'beneficio_estimado')::numeric,0),NULLIF(p->>'responsable_id','')::uuid) RETURNING id INTO v;
    RETURN v;
  END IF;
  SELECT estado INTO anterior FROM public.inversiones_ti WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inversión no encontrada'; END IF;
  IF anterior IN ('CERRADA','DESCARTADA') THEN RAISE EXCEPTION 'La inversión ya está cerrada'; END IF;
  IF nuevo='CERRADA' AND (p->>'beneficio_real') IS NULL THEN RAISE EXCEPTION 'Para cerrar registra el beneficio real obtenido'; END IF;
  UPDATE public.inversiones_ti SET nombre=btrim(p->>'nombre'), proceso=p->>'proceso', caso_negocio=NULLIF(btrim(p->>'caso_negocio'),''),
    costo_estimado=COALESCE((p->>'costo_estimado')::numeric,0), beneficio_estimado=COALESCE((p->>'beneficio_estimado')::numeric,0),
    costo_real=NULLIF(p->>'costo_real','')::numeric, beneficio_real=NULLIF(p->>'beneficio_real','')::numeric,
    responsable_id=NULLIF(p->>'responsable_id','')::uuid, estado=nuevo,
    caso_aprobado_en=CASE WHEN nuevo IN ('APROBADA','EN_EJECUCION','CERRADA') THEN COALESCE(caso_aprobado_en,CURRENT_DATE) END,
    ejecucion_iniciada_en=CASE WHEN nuevo IN ('EN_EJECUCION','CERRADA') THEN COALESCE(ejecucion_iniciada_en,CURRENT_DATE) END,
    cerrada_en=CASE WHEN nuevo IN ('CERRADA','DESCARTADA') THEN CURRENT_DATE END
  WHERE id=p_id;
  RETURN p_id;
END; $$;

CREATE FUNCTION public.rpc_inversion_revisar(p_id uuid, p_nota text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general']);
  IF length(btrim(COALESCE(p_nota,'')))<5 THEN RAISE EXCEPTION 'Escribe la conclusión de la revisión'; END IF;
  UPDATE public.inversiones_ti SET ultima_revision=CURRENT_DATE, nota_revision=btrim(p_nota) WHERE id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inversión no encontrada'; END IF;
END; $$;

CREATE FUNCTION public.rpc_acta_crear(p_fecha date, p_asistentes text, p_temas text, p_acuerdos jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid; a jsonb;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general','gerente_operaciones','gerente_finanzas']);
  INSERT INTO public.actas_reunion(fecha,asistentes,temas,registrado_por) VALUES (p_fecha,btrim(p_asistentes),btrim(p_temas),auth.uid()) RETURNING id INTO v;
  FOR a IN SELECT * FROM jsonb_array_elements(COALESCE(p_acuerdos,'[]')) LOOP
    INSERT INTO public.acta_acuerdos(acta_id,acuerdo,responsable,plazo,kpi_codigo)
    VALUES (v,btrim(a->>'acuerdo'),btrim(a->>'responsable'),(a->>'plazo')::date,NULLIF(a->>'kpi_codigo',''));
  END LOOP;
  RETURN v;
END; $$;

CREATE FUNCTION public.rpc_acuerdo_estado(p_id uuid, p_estado text, p_plazo date DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general','gerente_operaciones','gerente_finanzas']);
  UPDATE public.acta_acuerdos SET estado=p_estado, plazo=COALESCE(p_plazo,plazo), cerrado_en=CASE WHEN p_estado='CUMPLIDO' THEN CURRENT_DATE END WHERE id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Acuerdo no encontrado'; END IF;
END; $$;

CREATE FUNCTION public.rpc_respaldo_registrar(p_fecha date, p_tipo text, p_alcance text, p_exitoso boolean, p_verificada boolean, p_observacion text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general','gerente_operaciones','gerente_finanzas']);
  IF p_tipo='PRUEBA_RESTAURACION' AND p_exitoso AND NOT COALESCE(p_verificada,false) THEN
    RAISE EXCEPTION 'Una prueba de restauración exitosa debe indicar que los datos se verificaron';
  END IF;
  INSERT INTO public.respaldos(fecha,tipo,alcance,exitoso,restauracion_verificada,observacion,registrado_por)
  VALUES (p_fecha,p_tipo,btrim(p_alcance),p_exitoso,COALESCE(p_verificada,false),NULLIF(btrim(p_observacion),''),auth.uid()) RETURNING id INTO v;
  RETURN v;
END; $$;

CREATE FUNCTION public.rpc_dato_critico_guardar(p_id uuid, p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v uuid;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general']);
  IF p_id IS NULL THEN
    INSERT INTO public.datos_criticos(dato,area,tabla_origen,responsable,clasificacion,frecuencia_respaldo)
    VALUES (btrim(p->>'dato'),btrim(p->>'area'),NULLIF(btrim(p->>'tabla_origen'),''),btrim(p->>'responsable'),COALESCE(p->>'clasificacion','INTERNO'),COALESCE(p->>'frecuencia_respaldo','DIARIA')) RETURNING id INTO v;
  ELSE
    UPDATE public.datos_criticos SET dato=btrim(p->>'dato'), area=btrim(p->>'area'), tabla_origen=NULLIF(btrim(p->>'tabla_origen'),''),
      responsable=btrim(p->>'responsable'), clasificacion=COALESCE(p->>'clasificacion','INTERNO'), frecuencia_respaldo=COALESCE(p->>'frecuencia_respaldo','DIARIA'),
      activo=COALESCE((p->>'activo')::boolean,true) WHERE id=p_id RETURNING id INTO v;
  END IF;
  RETURN v;
END; $$;

CREATE FUNCTION public.rpc_kpi_manual_guardar(p_mes date, p_codigo text, p_valor numeric, p_nota text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general','gerente_operaciones']);
  INSERT INTO public.cobit_kpi_manual(mes,codigo,valor,nota,actualizado_por) VALUES (date_trunc('month',p_mes)::date,p_codigo,p_valor,NULLIF(btrim(p_nota),''),auth.uid())
  ON CONFLICT (mes,codigo) DO UPDATE SET valor=EXCLUDED.valor, nota=EXCLUDED.nota, actualizado_por=EXCLUDED.actualizado_por, actualizado_en=now();
END; $$;

CREATE FUNCTION public.rpc_capacidad_guardar(p_proceso text, p_actual integer, p_meta integer, p_evaluador text, p_revisor text, p_evidencia text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general']);
  IF length(btrim(COALESCE(p_evidencia,'')))<5 THEN RAISE EXCEPTION 'Describe la evidencia de la evaluación'; END IF;
  UPDATE public.cobit_capacidad SET nivel_actual=p_actual, nivel_meta=p_meta, evaluador=NULLIF(btrim(p_evaluador),''), revisor=NULLIF(btrim(p_revisor),''),
    evidencia=btrim(p_evidencia), evaluado_en=CURRENT_DATE WHERE proceso=p_proceso;
END; $$;

-- 7. Calidad de datos: posibles duplicados e incompletos en los maestros.
CREATE FUNCTION public.fn_normalizar(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(lower(translate(COALESCE(t,''),'ÁÉÍÓÚáéíóúÑñ','AEIOUaeiouNn')),'[^a-z0-9]','','g');
$$;

CREATE FUNCTION public.rpc_duplicados() RETURNS TABLE(maestro text, criterio text, valor text, cantidad integer, nombres text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general','gerente_operaciones','gerente_finanzas','gerente_comercial','gerente_acopio']);
  RETURN QUERY
  SELECT 'Clientes', 'Nombre parecido', public.fn_normalizar(nombre), count(*)::integer, string_agg(nombre||' ('||documento||')',' · ') FROM public.clientes GROUP BY 3 HAVING count(*)>1
  UNION ALL SELECT 'Agricultores', 'Nombre parecido', public.fn_normalizar(nombre), count(*)::integer, string_agg(nombre||' ('||documento||')',' · ') FROM public.agricultores GROUP BY 3 HAVING count(*)>1
  UNION ALL SELECT 'Proveedores', 'Nombre parecido', public.fn_normalizar(nombre), count(*)::integer, string_agg(nombre,' · ') FROM public.proveedores GROUP BY 3 HAVING count(*)>1
  UNION ALL SELECT 'Proveedores', 'Mismo documento', documento, count(*)::integer, string_agg(nombre,' · ') FROM public.proveedores WHERE COALESCE(btrim(documento),'')<>'' GROUP BY 3 HAVING count(*)>1;
END; $$;

CREATE FUNCTION public.rpc_incompletos() RETURNS TABLE(maestro text, id uuid, nombre text, faltantes text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general','gerente_operaciones','gerente_finanzas','gerente_comercial','gerente_acopio']);
  RETURN QUERY
  SELECT 'Clientes', c.id, c.nombre, concat_ws(', ', CASE WHEN COALESCE(btrim(c.telefono),'')='' THEN 'teléfono' END, CASE WHEN COALESCE(btrim(c.documento),'')='' THEN 'documento' END)
    FROM public.clientes c WHERE COALESCE(btrim(c.telefono),'')='' OR COALESCE(btrim(c.documento),'')=''
  UNION ALL
  SELECT 'Agricultores', a.id, a.nombre, concat_ws(', ', CASE WHEN COALESCE(btrim(a.telefono),'')='' THEN 'teléfono' END, CASE WHEN COALESCE(btrim(a.documento),'')='' THEN 'documento' END)
    FROM public.agricultores a WHERE COALESCE(btrim(a.telefono),'')='' OR COALESCE(btrim(a.documento),'')=''
  UNION ALL
  SELECT 'Proveedores', p.id, p.nombre, concat_ws(', ', CASE WHEN COALESCE(btrim(p.documento),'')='' THEN 'documento' END, CASE WHEN COALESCE(btrim(p.telefono),'')='' AND COALESCE(btrim(p.correo),'')='' THEN 'contacto' END)
    FROM public.proveedores p WHERE p.activo AND (COALESCE(btrim(p.documento),'')='' OR (COALESCE(btrim(p.telefono),'')='' AND COALESCE(btrim(p.correo),'')=''));
END; $$;

-- 8. Tablero COBIT: cálculo de KPI por mes.
CREATE FUNCTION public.fn_cobit_kpis(p_mes date)
RETURNS TABLE(proceso text, codigo text, nombre text, valor numeric, meta numeric, sentido text, unidad text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m date:=date_trunc('month',p_mes)::date; f date:=(date_trunc('month',p_mes)+interval '1 month')::date;
  lb numeric; hm numeric; lbm numeric; rt numeric; rc numeric; prog numeric; prod numeric; tot numeric; ok numeric; trim_ini date:=date_trunc('quarter',p_mes)::date;
BEGIN
  SELECT k.valor INTO lb FROM public.cobit_kpi_manual k WHERE k.codigo='LB_HORAS_PARADA' AND k.mes<=m ORDER BY k.mes DESC LIMIT 1;
  SELECT k.valor INTO hm FROM public.cobit_kpi_manual k WHERE k.codigo='HORAS_MANUALES' AND k.mes=m;
  SELECT k.valor INTO lbm FROM public.cobit_kpi_manual k WHERE k.codigo='LB_HORAS_MANUALES' AND k.mes<=m ORDER BY k.mes DESC LIMIT 1;
  SELECT k.valor INTO rt FROM public.cobit_kpi_manual k WHERE k.codigo='REQ_TOTAL' AND k.mes<=m ORDER BY k.mes DESC LIMIT 1;
  SELECT k.valor INTO rc FROM public.cobit_kpi_manual k WHERE k.codigo='REQ_CUBIERTOS' AND k.mes<=m ORDER BY k.mes DESC LIMIT 1;

  -- BAI04 Disponibilidad y capacidad
  RETURN QUERY SELECT 'BAI04'::text,'HORAS_PARADA'::text,'Horas de parada de máquinas'::text, public.fn_horas_parada(m,f), CASE WHEN lb IS NOT NULL THEN round(lb*0.7,1) END,'MENOR'::text,'h'::text;
  SELECT count(*), count(*) FILTER (WHERE e.a_tiempo) INTO tot, ok FROM public.mant_ejecuciones e WHERE e.fecha_programada>=m AND e.fecha_programada<f;
  -- Los preventivos vencidos que aún no se ejecutan también cuentan como no cumplidos.
  tot:=tot+(SELECT count(*) FROM public.mant_planes pl WHERE pl.activo AND pl.proxima_fecha>=m AND pl.proxima_fecha<least(f,CURRENT_DATE));
  RETURN QUERY SELECT 'BAI04'::text,'PREVENTIVO_A_TIEMPO'::text,'Mantenimientos preventivos a tiempo'::text, CASE WHEN tot>0 THEN round(ok/tot*100,1) END, 90::numeric,'MAYOR'::text,'%'::text;
  SELECT pp.toneladas_programadas INTO prog FROM public.plan_produccion pp WHERE pp.mes=m;
  SELECT COALESCE(sum(s.kg),0)/1000.0 INTO prod FROM public.lotes_produccion l JOIN public.salidas_produccion s ON s.lote_produccion_id=l.id
    JOIN public.productos pr ON pr.id=s.producto_id WHERE l.estado='APROBADO' AND pr.categoria='ARROZ_PILADO' AND l.fecha>=m AND l.fecha<f;
  RETURN QUERY SELECT 'BAI04'::text,'CUMPLIMIENTO_PLAN'::text,'Cumplimiento del plan de producción'::text, CASE WHEN prog>0 THEN round(prod/prog*100,1) END, 95::numeric,'MAYOR'::text,'%'::text;

  -- APO14 Gestión de datos
  SELECT count(*), count(*) FILTER (WHERE completo) INTO tot, ok FROM (
    SELECT COALESCE(btrim(telefono),'')<>'' AND COALESCE(btrim(documento),'')<>'' completo FROM public.clientes
    UNION ALL SELECT COALESCE(btrim(telefono),'')<>'' AND COALESCE(btrim(documento),'')<>'' FROM public.agricultores
    UNION ALL SELECT COALESCE(btrim(documento),'')<>'' AND (COALESCE(btrim(telefono),'')<>'' OR COALESCE(btrim(correo),'')<>'') FROM public.proveedores WHERE activo) x;
  RETURN QUERY SELECT 'APO14'::text,'DATOS_COMPLETOS'::text,'Registros maestros completos'::text, CASE WHEN tot>0 THEN round(ok/tot*100,1) END, 95::numeric,'MAYOR'::text,'%'::text;
  SELECT count(*) INTO tot FROM (
    SELECT 1 FROM public.clientes x GROUP BY public.fn_normalizar(x.nombre) HAVING count(*)>1
    UNION ALL SELECT 1 FROM public.agricultores x GROUP BY public.fn_normalizar(x.nombre) HAVING count(*)>1
    UNION ALL SELECT 1 FROM public.proveedores x GROUP BY public.fn_normalizar(x.nombre) HAVING count(*)>1) d;
  RETURN QUERY SELECT 'APO14'::text,'DUPLICADOS'::text,'Grupos de posibles duplicados'::text, tot, 0::numeric,'MENOR'::text,'n.º'::text;
  SELECT count(*), count(*) FILTER (WHERE exitoso AND restauracion_verificada) INTO tot, ok FROM public.respaldos r
    WHERE r.tipo='PRUEBA_RESTAURACION' AND r.fecha>=trim_ini AND r.fecha<f;
  RETURN QUERY SELECT 'APO14'::text,'RESTAURACION_VERIFICADA'::text,'Prueba de restauración del trimestre'::text, CASE WHEN ok>0 THEN 100::numeric ELSE 0::numeric END, 100::numeric,'MAYOR'::text,'%'::text;

  -- EDM02 Entrega de beneficios
  SELECT count(*), count(*) FILTER (WHERE COALESCE(length(btrim(caso_negocio)),0)>=20) INTO tot, ok FROM public.inversiones_ti i WHERE i.estado<>'DESCARTADA';
  RETURN QUERY SELECT 'EDM02'::text,'INVERSIONES_CON_CASO'::text,'Inversiones con caso de negocio'::text, CASE WHEN tot>0 THEN round(ok/tot*100,1) END, 100::numeric,'MAYOR'::text,'%'::text;
  RETURN QUERY SELECT 'EDM02'::text,'REDUCCION_HORAS_MANUALES'::text,'Reducción de horas de trabajo manual'::text,
    CASE WHEN lbm>0 AND hm IS NOT NULL THEN round((lbm-hm)/lbm*100,1) END, 30::numeric,'MAYOR'::text,'%'::text;

  -- BAI02 Requisitos
  RETURN QUERY SELECT 'BAI02'::text,'REQUISITOS_CUBIERTOS'::text,'Requisitos del negocio cubiertos'::text, CASE WHEN rt>0 THEN round(rc/rt*100,1) END, 90::numeric,'MAYOR'::text,'%'::text;
END; $$;
REVOKE ALL ON FUNCTION public.fn_cobit_kpis(date) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.fn_cobit_desviacion(v numeric, meta numeric, sentido text) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN v IS NULL OR meta IS NULL THEN NULL
    WHEN sentido='MAYOR' THEN CASE WHEN meta=0 THEN 0 ELSE greatest((meta-v)/meta*100,0) END
    ELSE CASE WHEN meta=0 THEN CASE WHEN v>0 THEN 100 ELSE 0 END ELSE greatest((v-meta)/meta*100,0) END END;
$$;

-- Semáforo: VERDE si cumple la meta, AMARILLO si la desviación es de hasta 10 %, ROJO si es mayor.
-- Escalar: desviación mayor a 10 % en el mes consultado y en el anterior.
CREATE FUNCTION public.rpc_tablero_cobit(p_mes date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m date:=date_trunc('month',p_mes)::date; kpis jsonb; caps jsonb; acuerdos jsonb;
BEGIN
  PERFORM public.fn_exigir_algun_rol(ARRAY['gerente_general','gerente_operaciones','gerente_finanzas','gerente_comercial','gerente_acopio']);
  WITH a AS (SELECT * FROM public.fn_cobit_kpis(m)), b AS (SELECT * FROM public.fn_cobit_kpis((m - interval '1 month')::date)),
  j AS (
    SELECT a.*, b.valor valor_anterior, public.fn_cobit_desviacion(a.valor,a.meta,a.sentido) desv, public.fn_cobit_desviacion(b.valor,b.meta,b.sentido) desv_ant
    FROM a LEFT JOIN b USING (codigo)
  )
  SELECT jsonb_agg(jsonb_build_object('proceso',proceso,'codigo',codigo,'nombre',nombre,'valor',valor,'valor_anterior',valor_anterior,'meta',meta,'sentido',sentido,'unidad',unidad,
    'desviacion',round(desv,1),
    'semaforo',CASE WHEN valor IS NULL OR meta IS NULL THEN 'SIN_DATO' WHEN desv=0 THEN 'VERDE' WHEN desv<=10 THEN 'AMARILLO' ELSE 'ROJO' END,
    'escalar',COALESCE(desv>10 AND desv_ant>10,false)) ORDER BY proceso, codigo) INTO kpis FROM j;
  SELECT jsonb_agg(to_jsonb(c) ORDER BY proceso) INTO caps FROM public.cobit_capacidad c;
  SELECT jsonb_build_object('pendientes',count(*) FILTER (WHERE estado='PENDIENTE'),'vencidos',count(*) FILTER (WHERE estado='PENDIENTE' AND plazo<CURRENT_DATE))
    INTO acuerdos FROM public.acta_acuerdos;
  RETURN jsonb_build_object('mes',m,'kpis',COALESCE(kpis,'[]'),'capacidad',COALESCE(caps,'[]'),'acuerdos',acuerdos);
END; $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['rpc_inversion_guardar(uuid,jsonb)','rpc_inversion_revisar(uuid,text)','rpc_acta_crear(date,text,text,jsonb)','rpc_acuerdo_estado(uuid,text,date)',
    'rpc_respaldo_registrar(date,text,text,boolean,boolean,text)','rpc_dato_critico_guardar(uuid,jsonb)','rpc_kpi_manual_guardar(date,text,numeric,text)',
    'rpc_capacidad_guardar(text,integer,integer,text,text,text)','rpc_duplicados()','rpc_incompletos()','rpc_tablero_cobit(date)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.'||f||' FROM PUBLIC,anon,authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.'||f||' TO authenticated';
  END LOOP;
END $$;

COMMIT;
