ALTER TABLE public.inc_usuarios
  DROP CONSTRAINT IF EXISTS inc_usuarios_rol_ambito;

UPDATE public.inc_usuarios u
SET sucursal_id = (
  SELECT s.id
  FROM public.inc_sucursales s
  WHERE s.empresa_id = u.empresa_id
    AND s.activa
  LIMIT 1
),
actualizado_en = NOW()
WHERE u.rol = 'ADMIN_EMPRESA'
  AND u.sucursal_id IS NULL
  AND (
    SELECT COUNT(*)
    FROM public.inc_sucursales s
    WHERE s.empresa_id = u.empresa_id
      AND s.activa
  ) = 1;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.inc_usuarios u
    WHERE u.rol = 'ADMIN_EMPRESA'
      AND NOT EXISTS (
        SELECT 1
        FROM public.inc_sucursales s
        WHERE s.id = u.sucursal_id
          AND s.empresa_id = u.empresa_id
          AND s.activa
      )
  ) THEN
    RAISE EXCEPTION
      'Assign each existing ADMIN_EMPRESA to exactly one active branch before applying this migration.';
  END IF;
END;
$$;

ALTER TABLE public.inc_usuarios
  ADD CONSTRAINT inc_usuarios_rol_ambito CHECK (
    (rol = 'ADMIN_GLOBAL' AND empresa_id IS NULL AND sucursal_id IS NULL)
    OR (rol = 'ADMIN_EMPRESA' AND empresa_id IS NOT NULL AND sucursal_id IS NOT NULL)
    OR (rol IN ('TECNICO', 'EMPLEADO') AND empresa_id IS NOT NULL AND sucursal_id IS NOT NULL)
  );

CREATE TABLE IF NOT EXISTS public.inc_admin_empresa_membresias (
  usuario_id UUID NOT NULL REFERENCES public.inc_usuarios(id) ON DELETE CASCADE,
  empresa_id UUID NOT NULL,
  sucursal_id UUID NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_por UUID REFERENCES public.inc_usuarios(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (usuario_id, empresa_id, sucursal_id),
  CONSTRAINT inc_admin_empresa_membresias_sucursal_fk
    FOREIGN KEY (empresa_id, sucursal_id)
    REFERENCES public.inc_sucursales(empresa_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS inc_admin_empresa_membresias_sucursal_idx
  ON public.inc_admin_empresa_membresias (empresa_id, sucursal_id, activo);

ALTER TABLE public.inc_admin_empresa_membresias ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.inc_admin_empresa_membresias TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.inc_admin_empresa_membresias TO service_role;

DROP POLICY IF EXISTS inc_admin_empresa_membresias_select
  ON public.inc_admin_empresa_membresias;
CREATE POLICY inc_admin_empresa_membresias_select
  ON public.inc_admin_empresa_membresias FOR SELECT TO authenticated
  USING (
    public.inc_usuario_activo()
    AND (
      usuario_id = auth.uid()
      OR public.inc_rol_actual() = 'ADMIN_GLOBAL'
    )
  );

CREATE OR REPLACE FUNCTION public.inc_es_admin_empresa(
  p_empresa_id UUID,
  p_sucursal_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.inc_usuarios u
    JOIN public.inc_sucursales s
      ON s.empresa_id = p_empresa_id
     AND s.id = p_sucursal_id
     AND s.activa
    WHERE u.id = auth.uid()
      AND u.activo
      AND (
        (
          u.rol = 'ADMIN_EMPRESA'
          AND u.empresa_id = p_empresa_id
          AND u.sucursal_id = p_sucursal_id
        )
        OR EXISTS (
          SELECT 1
          FROM public.inc_admin_empresa_membresias m
          WHERE m.usuario_id = u.id
            AND m.empresa_id = p_empresa_id
            AND m.sucursal_id = p_sucursal_id
            AND m.activo
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.inc_es_admin_empresa(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_es_admin_empresa(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_puede_administrar_sucursal(
  p_empresa_id UUID,
  p_sucursal_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.inc_rol_actual() = 'ADMIN_GLOBAL'
      OR public.inc_es_admin_empresa(p_empresa_id, p_sucursal_id);
$$;

REVOKE ALL ON FUNCTION public.inc_puede_administrar_sucursal(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inc_puede_administrar_sucursal(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.inc_puede_administrar_empresa(p_empresa_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.inc_rol_actual() = 'ADMIN_GLOBAL';
$$;

CREATE OR REPLACE FUNCTION public.inc_puede_reportar(p_empresa_id UUID, p_sucursal_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.inc_usuarios u
    JOIN public.inc_empresas e ON e.id = p_empresa_id AND e.estado = 'Activa'
    JOIN public.inc_sucursales s
      ON s.id = p_sucursal_id
     AND s.empresa_id = p_empresa_id
     AND s.activa
    WHERE u.id = auth.uid()
      AND u.activo
      AND (
        u.rol = 'ADMIN_GLOBAL'
        OR (
          u.empresa_id = p_empresa_id
          AND u.sucursal_id = p_sucursal_id
        )
        OR public.inc_es_admin_empresa(p_empresa_id, p_sucursal_id)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.inc_puede_ver_incidente(p_incidente_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.inc_incidentes i
    JOIN public.inc_usuarios u
      ON u.id = auth.uid()
     AND u.activo
    WHERE i.id = p_incidente_id
      AND (
        i.solicitante_id = u.id
        OR i.tecnico_id = u.id
        OR public.inc_es_admin_empresa(i.empresa_id, i.sucursal_id)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.inc_registrar_historial_inicial()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO public.inc_historial_estados (
    empresa_id, incidente_id, estado_anterior, estado_nuevo, comentario, usuario_id
  )
  VALUES (
    NEW.empresa_id, NEW.id, NULL, NEW.estado, 'Incidente registrado', NEW.solicitante_id
  );

  INSERT INTO public.inc_notificaciones (
    empresa_id, incidente_id, usuario_id, tipo, titulo, mensaje
  )
  SELECT
    NEW.empresa_id, NEW.id, u.id, 'nuevo_incidente', 'Nuevo incidente', NEW.titulo
  FROM public.inc_usuarios u
  WHERE u.activo
    AND (
      (
        u.rol = 'ADMIN_EMPRESA'
        AND u.empresa_id = NEW.empresa_id
        AND u.sucursal_id = NEW.sucursal_id
      )
      OR EXISTS (
        SELECT 1
        FROM public.inc_admin_empresa_membresias m
        WHERE m.usuario_id = u.id
          AND m.empresa_id = NEW.empresa_id
          AND m.sucursal_id = NEW.sucursal_id
          AND m.activo
      )
    );

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.inc_asignar_tecnico(
  p_incidente_id UUID,
  p_tecnico_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_incidente public.inc_incidentes%ROWTYPE;
BEGIN
  IF NOT public.inc_usuario_activo() THEN
    RAISE EXCEPTION 'Debe iniciar sesión con un usuario activo de IncidentApp.';
  END IF;

  SELECT * INTO v_incidente
  FROM public.inc_incidentes i
  WHERE i.id = p_incidente_id
  FOR UPDATE;

  IF NOT FOUND
     OR NOT public.inc_es_admin_empresa(v_incidente.empresa_id, v_incidente.sucursal_id) THEN
    RAISE EXCEPTION 'El incidente no existe o no pertenece a una sucursal que puede administrar.';
  END IF;

  IF v_incidente.estado IN ('Resuelto', 'Cerrado') THEN
    RAISE EXCEPTION 'No se puede asignar un incidente finalizado.';
  END IF;

  IF v_incidente.tecnico_id = p_tecnico_id THEN
    RAISE EXCEPTION 'El incidente ya está asignado a este técnico.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.inc_usuarios u
    WHERE u.id = p_tecnico_id
      AND u.empresa_id = v_incidente.empresa_id
      AND u.sucursal_id = v_incidente.sucursal_id
      AND u.rol = 'TECNICO'
      AND u.activo
  ) THEN
    RAISE EXCEPTION 'El técnico debe estar activo y pertenecer a la misma sucursal.';
  END IF;

  UPDATE public.inc_incidentes
  SET tecnico_id = p_tecnico_id,
      actualizado_en = NOW()
  WHERE id = p_incidente_id;

  IF v_incidente.tecnico_id IS NOT NULL THEN
    UPDATE public.inc_ubicaciones_tecnicos
    SET compartiendo = FALSE,
        fecha_actualizacion = NOW()
    WHERE tecnico_id = v_incidente.tecnico_id
      AND incidente_id = v_incidente.id;
  END IF;

  INSERT INTO public.inc_notificaciones (
    empresa_id, incidente_id, usuario_id, tipo, titulo, mensaje
  )
  VALUES
    (v_incidente.empresa_id, v_incidente.id, p_tecnico_id, 'asignacion',
     'Incidente asignado', v_incidente.titulo),
    (v_incidente.empresa_id, v_incidente.id, v_incidente.solicitante_id, 'asignacion',
     'Técnico asignado', v_incidente.titulo);
END;
$$;

CREATE OR REPLACE FUNCTION public.inc_actualizar_usuario(
  p_usuario_id UUID,
  p_nombre TEXT,
  p_rol TEXT,
  p_sucursal_id UUID,
  p_activo BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_rol TEXT := public.inc_rol_actual();
  v_empresa_id UUID;
  v_sucursal_actual UUID;
  v_rol_actual TEXT;
  v_rol_nuevo TEXT;
BEGIN
  IF v_actor_rol IS NULL OR v_actor_rol NOT IN ('ADMIN_GLOBAL', 'ADMIN_EMPRESA') THEN
    RAISE EXCEPTION 'Solo un administrador puede actualizar usuarios.';
  END IF;

  IF NULLIF(BTRIM(p_nombre), '') IS NULL OR LENGTH(BTRIM(p_nombre)) > 150 THEN
    RAISE EXCEPTION 'El nombre es obligatorio y no debe exceder 150 caracteres.';
  END IF;

  v_rol_nuevo := UPPER(TRANSLATE(BTRIM(p_rol), 'ÁÉÍÓÚáéíóú', 'AEIOUaeiou'));

  IF v_rol_nuevo IS NULL OR v_rol_nuevo NOT IN ('ADMIN_EMPRESA', 'TECNICO', 'EMPLEADO') THEN
    RAISE EXCEPTION 'El rol solicitado no está permitido.';
  END IF;

  SELECT u.empresa_id, u.sucursal_id, u.rol
    INTO v_empresa_id, v_sucursal_actual, v_rol_actual
  FROM public.inc_usuarios u
  WHERE u.id = p_usuario_id
  FOR UPDATE;

  IF NOT FOUND OR v_rol_actual = 'ADMIN_GLOBAL' THEN
    RAISE EXCEPTION 'El usuario no existe o requiere administración global especial.';
  END IF;

  IF v_actor_rol = 'ADMIN_EMPRESA'
     AND NOT public.inc_es_admin_empresa(v_empresa_id, v_sucursal_actual) THEN
    RAISE EXCEPTION 'No puede administrar usuarios de otra sucursal.';
  END IF;

  IF v_actor_rol = 'ADMIN_EMPRESA' AND v_rol_actual = 'ADMIN_EMPRESA' THEN
    RAISE EXCEPTION 'Solo el administrador global puede modificar otro administrador de empresa.';
  END IF;

  IF v_actor_rol = 'ADMIN_EMPRESA' AND v_rol_nuevo = 'ADMIN_EMPRESA' THEN
    RAISE EXCEPTION 'Un administrador de empresa no puede asignar ese rol.';
  END IF;

  IF v_rol_actual = 'TECNICO'
     AND (v_rol_nuevo <> 'TECNICO' OR NOT p_activo)
     AND EXISTS (
       SELECT 1
       FROM public.inc_incidentes i
       WHERE i.tecnico_id = p_usuario_id
         AND i.estado IN ('Abierto', 'En proceso')
     ) THEN
    RAISE EXCEPTION 'Reasigne o finalice los incidentes activos antes de desactivar o cambiar el rol del técnico.';
  END IF;

  IF p_sucursal_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.inc_sucursales s
    WHERE s.id = p_sucursal_id
      AND s.empresa_id = v_empresa_id
      AND s.activa
  ) THEN
    RAISE EXCEPTION 'Administradores de empresa, técnicos y empleados requieren una sucursal activa de su empresa.';
  END IF;

  UPDATE public.inc_usuarios
  SET nombre = BTRIM(p_nombre),
      rol = v_rol_nuevo,
      sucursal_id = p_sucursal_id,
      activo = p_activo,
      actualizado_en = NOW()
  WHERE id = p_usuario_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.inc_cambiar_estado(
  p_incidente_id UUID,
  p_estado_nuevo TEXT,
  p_comentario TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usuario_id UUID := auth.uid();
  v_rol TEXT;
  v_incidente public.inc_incidentes%ROWTYPE;
BEGIN
  IF v_usuario_id IS NULL OR NOT public.inc_usuario_activo() THEN
    RAISE EXCEPTION 'Debe iniciar sesión con un usuario activo de IncidentApp.';
  END IF;

  IF NULLIF(BTRIM(p_comentario), '') IS NULL THEN
    RAISE EXCEPTION 'El comentario es obligatorio.';
  END IF;

  IF p_estado_nuevo IS NULL OR p_estado_nuevo NOT IN ('Abierto', 'En proceso', 'Resuelto', 'Cerrado') THEN
    RAISE EXCEPTION 'El estado solicitado no es válido.';
  END IF;

  SELECT * INTO v_incidente
  FROM public.inc_incidentes i
  WHERE i.id = p_incidente_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No tiene permiso para cambiar este incidente.';
  END IF;

  IF public.inc_es_admin_empresa(v_incidente.empresa_id, v_incidente.sucursal_id) THEN
    v_rol := 'ADMIN_EMPRESA';
  ELSIF public.inc_rol_actual() = 'TECNICO'
        AND v_incidente.tecnico_id = v_usuario_id THEN
    v_rol := 'TECNICO';
  ELSE
    RAISE EXCEPTION 'No tiene permiso para cambiar este incidente.';
  END IF;

  IF v_rol = 'TECNICO' AND p_estado_nuevo NOT IN ('En proceso', 'Resuelto') THEN
    RAISE EXCEPTION 'El técnico solo puede cambiar el incidente a En proceso o Resuelto.';
  END IF;

  IF v_incidente.estado = p_estado_nuevo THEN
    RAISE EXCEPTION 'El incidente ya tiene ese estado.';
  END IF;

  IF v_rol = 'TECNICO' AND v_incidente.estado IN ('Resuelto', 'Cerrado') THEN
    RAISE EXCEPTION 'El incidente ya fue finalizado.';
  END IF;

  IF v_rol = 'ADMIN_EMPRESA' AND v_incidente.estado = 'Cerrado'
     AND p_estado_nuevo <> 'Abierto' THEN
    RAISE EXCEPTION 'Para modificar un incidente cerrado debe reabrirlo.';
  END IF;

  IF v_rol = 'ADMIN_EMPRESA' AND v_incidente.estado = 'Resuelto'
     AND p_estado_nuevo NOT IN ('Cerrado', 'Abierto') THEN
    RAISE EXCEPTION 'El incidente está resuelto. Puede cerrarlo o reabrirlo.';
  END IF;

  UPDATE public.inc_incidentes
  SET estado = p_estado_nuevo,
      fecha_resolucion = CASE
        WHEN p_estado_nuevo = 'Resuelto' THEN NOW()
        WHEN p_estado_nuevo = 'Abierto' THEN NULL
        ELSE fecha_resolucion
      END,
      actualizado_en = NOW()
  WHERE id = p_incidente_id;

  INSERT INTO public.inc_historial_estados (
    empresa_id, incidente_id, estado_anterior, estado_nuevo, comentario, usuario_id
  )
  VALUES (
    v_incidente.empresa_id, v_incidente.id, v_incidente.estado,
    p_estado_nuevo, BTRIM(p_comentario), v_usuario_id
  );

  IF p_estado_nuevo <> 'En proceso' AND v_incidente.tecnico_id IS NOT NULL THEN
    UPDATE public.inc_ubicaciones_tecnicos
    SET compartiendo = FALSE,
        fecha_actualizacion = NOW()
    WHERE tecnico_id = v_incidente.tecnico_id
      AND incidente_id = v_incidente.id;
  END IF;

  INSERT INTO public.inc_notificaciones (
    empresa_id, incidente_id, usuario_id, tipo, titulo, mensaje
  )
  VALUES (
    v_incidente.empresa_id, v_incidente.id, v_incidente.solicitante_id,
    'cambio_estado', 'Estado actualizado', p_estado_nuevo || ' — ' || BTRIM(p_comentario)
  );

  IF v_rol = 'TECNICO' THEN
    INSERT INTO public.inc_notificaciones (
      empresa_id, incidente_id, usuario_id, tipo, titulo, mensaje
    )
    SELECT
      v_incidente.empresa_id, v_incidente.id, u.id, 'cambio_estado',
      'Actualización de incidente', p_estado_nuevo || ' — ' || BTRIM(p_comentario)
    FROM public.inc_usuarios u
    WHERE u.activo
      AND (
        (
          u.rol = 'ADMIN_EMPRESA'
          AND u.empresa_id = v_incidente.empresa_id
          AND u.sucursal_id = v_incidente.sucursal_id
        )
        OR EXISTS (
          SELECT 1
          FROM public.inc_admin_empresa_membresias m
          WHERE m.usuario_id = u.id
            AND m.empresa_id = v_incidente.empresa_id
            AND m.sucursal_id = v_incidente.sucursal_id
            AND m.activo
        )
      );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.inc_puede_ver_ubicacion(p_tecnico_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.inc_ubicaciones_tecnicos ut
    JOIN public.inc_usuarios u ON u.id = auth.uid() AND u.activo
    JOIN public.inc_incidentes i ON i.id = ut.incidente_id
    WHERE ut.tecnico_id = p_tecnico_id
      AND ut.compartiendo
      AND ut.fecha_actualizacion >= NOW() - INTERVAL '2 minutes'
      AND i.estado = 'En proceso'
      AND i.tecnico_id = ut.tecnico_id
      AND (
        ut.tecnico_id = u.id
        OR public.inc_es_admin_empresa(ut.empresa_id, ut.sucursal_id)
      )
  );
$$;

DROP POLICY IF EXISTS inc_empresas_select ON public.inc_empresas;
CREATE POLICY inc_empresas_select
  ON public.inc_empresas FOR SELECT TO authenticated
  USING (
    public.inc_rol_actual() = 'ADMIN_GLOBAL'
    OR id = public.inc_empresa_actual()
  );

DROP POLICY IF EXISTS inc_sucursales_select ON public.inc_sucursales;
CREATE POLICY inc_sucursales_select
  ON public.inc_sucursales FOR SELECT TO authenticated
  USING (
    public.inc_rol_actual() = 'ADMIN_GLOBAL'
    OR (
      empresa_id = public.inc_empresa_actual()
      AND (
        public.inc_rol_actual() <> 'ADMIN_EMPRESA'
        OR id = public.inc_sucursal_actual()
      )
    )
    OR public.inc_es_admin_empresa(empresa_id, id)
  );

DROP POLICY IF EXISTS inc_sucursales_insert ON public.inc_sucursales;
CREATE POLICY inc_sucursales_insert
  ON public.inc_sucursales FOR INSERT TO authenticated
  WITH CHECK (public.inc_rol_actual() = 'ADMIN_GLOBAL');

DROP POLICY IF EXISTS inc_sucursales_update ON public.inc_sucursales;
CREATE POLICY inc_sucursales_update
  ON public.inc_sucursales FOR UPDATE TO authenticated
  USING (
    public.inc_rol_actual() = 'ADMIN_GLOBAL'
    OR public.inc_es_admin_empresa(empresa_id, id)
  )
  WITH CHECK (
    public.inc_rol_actual() = 'ADMIN_GLOBAL'
    OR public.inc_es_admin_empresa(empresa_id, id)
  );

DROP POLICY IF EXISTS inc_sucursales_delete ON public.inc_sucursales;
CREATE POLICY inc_sucursales_delete
  ON public.inc_sucursales FOR DELETE TO authenticated
  USING (
    public.inc_rol_actual() = 'ADMIN_GLOBAL'
    OR public.inc_es_admin_empresa(empresa_id, id)
  );

DROP POLICY IF EXISTS inc_usuarios_select ON public.inc_usuarios;
CREATE POLICY inc_usuarios_select
  ON public.inc_usuarios FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.inc_rol_actual() = 'ADMIN_GLOBAL'
    OR public.inc_es_admin_empresa(empresa_id, sucursal_id)
  );

DROP POLICY IF EXISTS inc_activos_select ON public.inc_activos_ti;
CREATE POLICY inc_activos_select
  ON public.inc_activos_ti FOR SELECT TO authenticated
  USING (
    public.inc_rol_actual() = 'ADMIN_GLOBAL'
    OR public.inc_es_admin_empresa(empresa_id, sucursal_id)
    OR (
      empresa_id = public.inc_empresa_actual()
      AND sucursal_id = public.inc_sucursal_actual()
    )
  );

DROP POLICY IF EXISTS inc_activos_insert ON public.inc_activos_ti;
CREATE POLICY inc_activos_insert
  ON public.inc_activos_ti FOR INSERT TO authenticated
  WITH CHECK (
    public.inc_puede_administrar_sucursal(empresa_id, sucursal_id)
    AND EXISTS (
      SELECT 1
      FROM public.inc_sucursales s
      WHERE s.id = sucursal_id
        AND s.empresa_id = empresa_id
        AND s.activa
    )
  );

DROP POLICY IF EXISTS inc_activos_update ON public.inc_activos_ti;
CREATE POLICY inc_activos_update
  ON public.inc_activos_ti FOR UPDATE TO authenticated
  USING (public.inc_puede_administrar_sucursal(empresa_id, sucursal_id))
  WITH CHECK (public.inc_puede_administrar_sucursal(empresa_id, sucursal_id));

DROP POLICY IF EXISTS inc_activos_delete ON public.inc_activos_ti;
CREATE POLICY inc_activos_delete
  ON public.inc_activos_ti FOR DELETE TO authenticated
  USING (public.inc_puede_administrar_sucursal(empresa_id, sucursal_id));

DROP POLICY IF EXISTS inc_notificaciones_select ON public.inc_notificaciones;
CREATE POLICY inc_notificaciones_select
  ON public.inc_notificaciones FOR SELECT TO authenticated
  USING (
    usuario_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.inc_incidentes i
      WHERE i.id = inc_notificaciones.incidente_id
        AND public.inc_es_admin_empresa(i.empresa_id, i.sucursal_id)
    )
  );
