-- Fase 7. Ficha del trabajador: datos que exige la boleta de pago (D.S. 001-98-TR) y la planilla
-- electrónica (T-Registro): DNI, CUSPP, fecha de ingreso, cuentas, salud, Vida Ley y SCTR.
-- Aplicar después de la migración 41.
BEGIN;

CREATE TABLE public.planilla_fichas (
  colaborador_id uuid PRIMARY KEY REFERENCES public.perfiles(id) ON DELETE RESTRICT,
  fecha_ingreso date NOT NULL,
  area text CHECK (area IS NULL OR length(btrim(area)) <= 100),
  fecha_nacimiento date CHECK (fecha_nacimiento IS NULL OR fecha_nacimiento < CURRENT_DATE),
  direccion text CHECK (direccion IS NULL OR length(btrim(direccion)) <= 200),
  cuspp text CHECK (cuspp IS NULL OR cuspp ~ '^[A-Z0-9]{12}$'),
  fecha_afiliacion_afp date,
  condicion_pension text NOT NULL DEFAULT 'APORTANTE' CHECK (condicion_pension IN ('APORTANTE','PENSIONISTA','EXONERADO')),
  seguro_salud text NOT NULL DEFAULT 'ESSALUD' CHECK (seguro_salud IN ('ESSALUD','EPS','SIS')),
  eps_entidad text,
  banco_sueldo text,
  cuenta_sueldo text CHECK (cuenta_sueldo IS NULL OR cuenta_sueldo ~ '^[0-9-]{6,30}$'),
  banco_cts text,
  cuenta_cts text CHECK (cuenta_cts IS NULL OR cuenta_cts ~ '^[0-9-]{6,30}$'),
  vida_ley boolean NOT NULL DEFAULT true,
  vida_ley_aseguradora text,
  vida_ley_poliza text,
  sctr boolean NOT NULL DEFAULT false,
  sctr_aseguradora text,
  sctr_poliza text,
  actualizado_por uuid REFERENCES public.perfiles(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CHECK (seguro_salud <> 'EPS' OR COALESCE(btrim(eps_entidad),'') <> ''),
  CHECK (NOT sctr OR COALESCE(btrim(sctr_poliza),'') <> '')
);
ALTER TABLE public.planilla_fichas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.planilla_fichas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.planilla_fichas TO authenticated;
CREATE POLICY pol_planilla_fichas_select ON public.planilla_fichas FOR SELECT TO authenticated
USING (public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'));

CREATE FUNCTION public.fn_planilla_auditar_ficha() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.bitacora(usuario_id,usuario_nombre,accion,tabla,registro_id,valor_anterior,valor_nuevo)
  VALUES(auth.uid(),COALESCE((SELECT nombre_completo FROM public.perfiles WHERE id=auth.uid()),'Sistema / SQL'),
    TG_OP,TG_TABLE_NAME,NEW.colaborador_id::text,NULL,NULL);
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.fn_planilla_auditar_ficha() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_planilla_fichas_audit AFTER INSERT OR UPDATE ON public.planilla_fichas
FOR EACH ROW EXECUTE FUNCTION public.fn_planilla_auditar_ficha();

-- Tasas de seguros del empleador (se registran según la póliza contratada).
ALTER TABLE public.empresa_configuracion
  ADD COLUMN tasa_vida_ley numeric(6,4) NOT NULL DEFAULT 0 CHECK (tasa_vida_ley BETWEEN 0 AND 10),
  ADD COLUMN tasa_sctr_salud numeric(6,4) NOT NULL DEFAULT 0 CHECK (tasa_sctr_salud BETWEEN 0 AND 10),
  ADD COLUMN tasa_sctr_pension numeric(6,4) NOT NULL DEFAULT 0 CHECK (tasa_sctr_pension BETWEEN 0 AND 10);

CREATE FUNCTION public.rpc_actualizar_tasas_seguros(p_vida_ley numeric,p_sctr_salud numeric,p_sctr_pension numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN
    RAISE EXCEPTION 'Acceso no autorizado' USING ERRCODE='42501';
  END IF;
  UPDATE public.empresa_configuracion SET tasa_vida_ley=COALESCE(p_vida_ley,0), tasa_sctr_salud=COALESCE(p_sctr_salud,0),
    tasa_sctr_pension=COALESCE(p_sctr_pension,0), actualizado_por=auth.uid(), actualizado_en=now() WHERE id;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_actualizar_tasas_seguros(numeric,numeric,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_actualizar_tasas_seguros(numeric,numeric,numeric) TO authenticated;

-- Lista de fichas con DNI y cargo del perfil (sin ampliar el acceso a la tabla perfiles).
CREATE FUNCTION public.rpc_planilla_fichas()
RETURNS TABLE(colaborador_id uuid, nombre_completo text, dni text, cargo text, email text, activo boolean, ficha jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT p.id, p.nombre_completo, p.dni::text, p.cargo, p.email, p.activo,
    CASE WHEN f.colaborador_id IS NULL THEN NULL ELSE to_jsonb(f) - 'actualizado_por' END
  FROM public.perfiles p LEFT JOIN public.planilla_fichas f ON f.colaborador_id=p.id
  WHERE p.activo OR f.colaborador_id IS NOT NULL OR EXISTS (SELECT 1 FROM public.planilla_contratos c WHERE c.colaborador_id=p.id)
  ORDER BY p.nombre_completo;
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_fichas() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_fichas() TO authenticated;

CREATE FUNCTION public.rpc_planilla_guardar_ficha(p_colaborador_id uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE t text;
BEGIN
  IF NOT COALESCE(public.tiene_rol('gerente_general') OR public.tiene_rol('gerente_finanzas'),false) THEN
    RAISE EXCEPTION 'Acceso no autorizado a planillas' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.perfiles WHERE id=p_colaborador_id) THEN RAISE EXCEPTION 'Colaborador no encontrado'; END IF;
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR COALESCE(p->>'fecha_ingreso','')='' THEN RAISE EXCEPTION 'Indica la fecha de ingreso'; END IF;
  -- Si el contrato es AFP, el CUSPP es obligatorio.
  IF EXISTS (SELECT 1 FROM public.planilla_contratos c WHERE c.colaborador_id=p_colaborador_id AND c.regimen_pensionario='AFP'
      AND (c.fecha_fin IS NULL OR c.fecha_fin>=CURRENT_DATE)) AND COALESCE(btrim(p->>'cuspp'),'')='' THEN
    RAISE EXCEPTION 'El colaborador está afiliado a una AFP: registra su CUSPP (12 caracteres)';
  END IF;
  INSERT INTO public.planilla_fichas AS f(colaborador_id,fecha_ingreso,area,fecha_nacimiento,direccion,cuspp,fecha_afiliacion_afp,condicion_pension,
    seguro_salud,eps_entidad,banco_sueldo,cuenta_sueldo,banco_cts,cuenta_cts,vida_ley,vida_ley_aseguradora,vida_ley_poliza,sctr,sctr_aseguradora,sctr_poliza,actualizado_por)
  VALUES (p_colaborador_id,(p->>'fecha_ingreso')::date,NULLIF(btrim(p->>'area'),''),NULLIF(p->>'fecha_nacimiento','')::date,NULLIF(btrim(p->>'direccion'),''),
    NULLIF(upper(btrim(p->>'cuspp')),''),NULLIF(p->>'fecha_afiliacion_afp','')::date,COALESCE(NULLIF(p->>'condicion_pension',''),'APORTANTE'),
    COALESCE(NULLIF(p->>'seguro_salud',''),'ESSALUD'),NULLIF(btrim(p->>'eps_entidad'),''),NULLIF(btrim(p->>'banco_sueldo'),''),NULLIF(btrim(p->>'cuenta_sueldo'),''),
    NULLIF(btrim(p->>'banco_cts'),''),NULLIF(btrim(p->>'cuenta_cts'),''),COALESCE((p->>'vida_ley')::boolean,true),NULLIF(btrim(p->>'vida_ley_aseguradora'),''),
    NULLIF(btrim(p->>'vida_ley_poliza'),''),COALESCE((p->>'sctr')::boolean,false),NULLIF(btrim(p->>'sctr_aseguradora'),''),NULLIF(btrim(p->>'sctr_poliza'),''),auth.uid())
  ON CONFLICT (colaborador_id) DO UPDATE SET fecha_ingreso=EXCLUDED.fecha_ingreso,area=EXCLUDED.area,fecha_nacimiento=EXCLUDED.fecha_nacimiento,
    direccion=EXCLUDED.direccion,cuspp=EXCLUDED.cuspp,fecha_afiliacion_afp=EXCLUDED.fecha_afiliacion_afp,condicion_pension=EXCLUDED.condicion_pension,
    seguro_salud=EXCLUDED.seguro_salud,eps_entidad=EXCLUDED.eps_entidad,banco_sueldo=EXCLUDED.banco_sueldo,cuenta_sueldo=EXCLUDED.cuenta_sueldo,
    banco_cts=EXCLUDED.banco_cts,cuenta_cts=EXCLUDED.cuenta_cts,vida_ley=EXCLUDED.vida_ley,vida_ley_aseguradora=EXCLUDED.vida_ley_aseguradora,
    vida_ley_poliza=EXCLUDED.vida_ley_poliza,sctr=EXCLUDED.sctr,sctr_aseguradora=EXCLUDED.sctr_aseguradora,sctr_poliza=EXCLUDED.sctr_poliza,
    actualizado_por=auth.uid(),actualizado_en=now();
END; $$;
REVOKE ALL ON FUNCTION public.rpc_planilla_guardar_ficha(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_planilla_guardar_ficha(uuid,jsonb) TO authenticated;

COMMIT;
