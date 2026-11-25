-- IncidentApp mobile backend. These objects are deliberately isolated from
-- the ERP's perfiles, roles, usuario_roles, and business tables.

CREATE TABLE public.inc_empresas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre VARCHAR(150) NOT NULL,
  ruc VARCHAR(11),
  correo_contacto VARCHAR(150),
  telefono VARCHAR(30),
  estado TEXT NOT NULL DEFAULT 'Activa' CHECK (estado IN ('Activa', 'Inactiva')),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inc_empresas_ruc_formato CHECK (ruc IS NULL OR ruc ~ '^[0-9]{11}$')
);

CREATE UNIQUE INDEX inc_empresas_nombre_unico
  ON public.inc_empresas (LOWER(nombre));
CREATE UNIQUE INDEX inc_empresas_ruc_unico
  ON public.inc_empresas (ruc)
  WHERE ruc IS NOT NULL;

CREATE TABLE public.inc_sucursales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id UUID NOT NULL REFERENCES public.inc_empresas(id) ON DELETE RESTRICT,
  nombre VARCHAR(150) NOT NULL,
  direccion VARCHAR(255),
  latitud NUMERIC(10, 7),
  longitud NUMERIC(10, 7),
  activa BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inc_sucursales_latitud_valida CHECK (latitud IS NULL OR latitud BETWEEN -90 AND 90),
  CONSTRAINT inc_sucursales_longitud_valida CHECK (longitud IS NULL OR longitud BETWEEN -180 AND 180),
  CONSTRAINT inc_sucursales_empresa_id_unico UNIQUE (empresa_id, id)
);

CREATE UNIQUE INDEX inc_sucursales_nombre_unico
  ON public.inc_sucursales (empresa_id, LOWER(nombre));

-- Initial IncidentApp location seed. 01/06/2015 is interpreted as 1 June 2015.
INSERT INTO public.inc_empresas (nombre, estado, creado_en)
VALUES (
  'Molino CARAL',
  'Activa',
  TIMESTAMPTZ '2015-06-01 00:00:00-05:00'
)
ON CONFLICT DO NOTHING;

INSERT INTO public.inc_sucursales (
  empresa_id, nombre, direccion, latitud, longitud, creado_en
)
SELECT
  e.id,
  'Sede Chongoyape',
  'El Choloque 15890, Chongoyape 14620',
  -6.643,
  -79.388,
  TIMESTAMPTZ '2015-06-01 00:00:00-05:00'
FROM public.inc_empresas e
WHERE LOWER(e.nombre) = LOWER('Molino CARAL')
ON CONFLICT DO NOTHING;

CREATE TABLE public.inc_usuarios (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  empresa_id UUID REFERENCES public.inc_empresas(id) ON DELETE RESTRICT,
  sucursal_id UUID,
  nombre VARCHAR(150) NOT NULL,
  correo VARCHAR(150) NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('ADMIN_GLOBAL', 'ADMIN_EMPRESA', 'TECNICO', 'EMPLEADO')),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inc_usuarios_empresa_sucursal_fk
    FOREIGN KEY (empresa_id, sucursal_id)
    REFERENCES public.inc_sucursales(empresa_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT inc_usuarios_rol_ambito CHECK (
    (rol = 'ADMIN_GLOBAL' AND empresa_id IS NULL AND sucursal_id IS NULL)
    OR (rol = 'ADMIN_EMPRESA' AND empresa_id IS NOT NULL AND sucursal_id IS NULL)
    OR (rol IN ('TECNICO', 'EMPLEADO') AND empresa_id IS NOT NULL AND sucursal_id IS NOT NULL)
  ),
  CONSTRAINT inc_usuarios_correo_normalizado CHECK (correo = LOWER(BTRIM(correo)))
);

CREATE UNIQUE INDEX inc_usuarios_correo_unico
  ON public.inc_usuarios (correo);
CREATE INDEX inc_usuarios_empresa_rol_idx
  ON public.inc_usuarios (empresa_id, rol, activo);
CREATE INDEX inc_usuarios_sucursal_rol_idx
  ON public.inc_usuarios (empresa_id, sucursal_id, rol, activo);

CREATE TABLE public.inc_activos_ti (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id UUID NOT NULL,
  sucursal_id UUID NOT NULL,
  codigo_qr VARCHAR(100) NOT NULL UNIQUE,
  nombre VARCHAR(150) NOT NULL,
  tipo VARCHAR(100) NOT NULL,
  marca VARCHAR(100),
  modelo VARCHAR(100),
  numero_serie VARCHAR(150),
  estado TEXT NOT NULL DEFAULT 'Activo' CHECK (estado IN ('Activo', 'Inactivo', 'En reparación', 'Retirado')),
  creado_por UUID REFERENCES public.inc_usuarios(id) ON DELETE SET NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inc_activos_sucursal_fk
    FOREIGN KEY (empresa_id, sucursal_id)
    REFERENCES public.inc_sucursales(empresa_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT inc_activos_empresa_sucursal_id_unico UNIQUE (empresa_id, sucursal_id, id)
);

CREATE INDEX inc_activos_sucursal_idx
  ON public.inc_activos_ti (empresa_id, sucursal_id, estado);

CREATE TABLE public.inc_incidentes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id UUID NOT NULL,
  sucursal_id UUID NOT NULL,
  activo_id UUID,
  solicitante_id UUID NOT NULL REFERENCES public.inc_usuarios(id) ON DELETE RESTRICT,
  tecnico_id UUID REFERENCES public.inc_usuarios(id) ON DELETE RESTRICT,
  titulo VARCHAR(200) NOT NULL,
  descripcion TEXT NOT NULL,
  categoria TEXT NOT NULL CHECK (categoria IN ('Red', 'Hardware', 'Software', 'Acceso', 'Impresora', 'Otro')),
  prioridad TEXT NOT NULL CHECK (prioridad IN ('Alta', 'Media', 'Baja')),
  estado TEXT NOT NULL DEFAULT 'Abierto' CHECK (estado IN ('Abierto', 'En proceso', 'Resuelto', 'Cerrado')),
  fecha_registro TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fecha_resolucion TIMESTAMPTZ,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inc_incidentes_sucursal_fk
    FOREIGN KEY (empresa_id, sucursal_id)
    REFERENCES public.inc_sucursales(empresa_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT inc_incidentes_activo_fk
    FOREIGN KEY (empresa_id, sucursal_id, activo_id)
    REFERENCES public.inc_activos_ti(empresa_id, sucursal_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT inc_incidentes_empresa_id_unico UNIQUE (empresa_id, id)
);

CREATE INDEX inc_incidentes_empresa_estado_fecha_idx
  ON public.inc_incidentes (empresa_id, estado, fecha_registro DESC);
CREATE INDEX inc_incidentes_solicitante_fecha_idx
  ON public.inc_incidentes (solicitante_id, fecha_registro DESC);
CREATE INDEX inc_incidentes_tecnico_estado_idx
  ON public.inc_incidentes (tecnico_id, estado);

CREATE TABLE public.inc_historial_estados (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id UUID NOT NULL,
  incidente_id UUID NOT NULL,
  estado_anterior TEXT,
  estado_nuevo TEXT NOT NULL CHECK (estado_nuevo IN ('Abierto', 'En proceso', 'Resuelto', 'Cerrado')),
  comentario TEXT NOT NULL,
  usuario_id UUID NOT NULL REFERENCES public.inc_usuarios(id) ON DELETE RESTRICT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inc_historial_incidente_fk
    FOREIGN KEY (empresa_id, incidente_id)
    REFERENCES public.inc_incidentes(empresa_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX inc_historial_incidente_fecha_idx
  ON public.inc_historial_estados (incidente_id, creado_en);

CREATE TABLE public.inc_fotos_incidente (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id UUID NOT NULL,
  incidente_id UUID NOT NULL,
  ruta_archivo TEXT NOT NULL UNIQUE,
  subido_por UUID NOT NULL REFERENCES public.inc_usuarios(id) ON DELETE RESTRICT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inc_fotos_incidente_fk
    FOREIGN KEY (empresa_id, incidente_id)
    REFERENCES public.inc_incidentes(empresa_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX inc_fotos_incidente_idx
  ON public.inc_fotos_incidente (incidente_id, creado_en);

CREATE TABLE public.inc_ubicaciones_tecnicos (
  tecnico_id UUID PRIMARY KEY REFERENCES public.inc_usuarios(id) ON DELETE CASCADE,
  empresa_id UUID NOT NULL,
  sucursal_id UUID NOT NULL,
  incidente_id UUID NOT NULL,
  latitud NUMERIC(10, 7) NOT NULL CHECK (latitud BETWEEN -90 AND 90),
  longitud NUMERIC(10, 7) NOT NULL CHECK (longitud BETWEEN -180 AND 180),
  precision_m NUMERIC(8, 2) CHECK (precision_m IS NULL OR precision_m >= 0),
  compartiendo BOOLEAN NOT NULL DEFAULT TRUE,
  fecha_actualizacion TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inc_ubicaciones_sucursal_fk
    FOREIGN KEY (empresa_id, sucursal_id)
    REFERENCES public.inc_sucursales(empresa_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT inc_ubicaciones_incidente_fk
    FOREIGN KEY (empresa_id, incidente_id)
    REFERENCES public.inc_incidentes(empresa_id, id)
    ON DELETE CASCADE
);

CREATE INDEX inc_ubicaciones_empresa_fecha_idx
  ON public.inc_ubicaciones_tecnicos (empresa_id, compartiendo, fecha_actualizacion DESC);

CREATE TABLE public.inc_push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID NOT NULL REFERENCES public.inc_usuarios(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  plataforma TEXT NOT NULL CHECK (plataforma IN ('android', 'ios', 'web')),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX inc_push_tokens_usuario_idx
  ON public.inc_push_tokens (usuario_id);

CREATE TABLE public.inc_notificaciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id UUID NOT NULL REFERENCES public.inc_empresas(id) ON DELETE RESTRICT,
  incidente_id UUID NOT NULL REFERENCES public.inc_incidentes(id) ON DELETE CASCADE,
  usuario_id UUID NOT NULL REFERENCES public.inc_usuarios(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('nuevo_incidente', 'asignacion', 'cambio_estado')),
  titulo VARCHAR(150) NOT NULL,
  mensaje TEXT NOT NULL,
  creada_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  enviada_en TIMESTAMPTZ,
  error_envio TEXT
);

CREATE INDEX inc_notificaciones_pendientes_idx
  ON public.inc_notificaciones (incidente_id, creada_en)
  WHERE enviada_en IS NULL;
CREATE INDEX inc_notificaciones_usuario_idx
  ON public.inc_notificaciones (usuario_id, creada_en DESC);

CREATE OR REPLACE FUNCTION public.inc_usuario_activo()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.inc_usuarios u
    WHERE u.id = auth.uid()
      AND u.activo
  );
$$;

CREATE OR REPLACE FUNCTION public.inc_rol_actual()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.rol
  FROM public.inc_usuarios u
  WHERE u.id = auth.uid()
    AND u.activo;
$$;

CREATE OR REPLACE FUNCTION public.inc_empresa_actual()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.empresa_id
  FROM public.inc_usuarios u
  WHERE u.id = auth.uid()
    AND u.activo;
$$;

CREATE OR REPLACE FUNCTION public.inc_sucursal_actual()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.sucursal_id
  FROM public.inc_usuarios u
  WHERE u.id = auth.uid()
    AND u.activo;
$$;

CREATE OR REPLACE FUNCTION public.inc_puede_administrar_empresa(p_empresa_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.inc_usuarios u
    WHERE u.id = auth.uid()
      AND u.activo
      AND (
        u.rol = 'ADMIN_GLOBAL'
        OR (u.rol = 'ADMIN_EMPRESA' AND u.empresa_id = p_empresa_id)
      )
  );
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
          AND (
            u.rol = 'ADMIN_EMPRESA'
            OR u.sucursal_id = p_sucursal_id
          )
        )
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
        OR (u.rol = 'ADMIN_EMPRESA' AND u.empresa_id = i.empresa_id)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.inc_puede_subir_foto_por_ruta(p_ruta TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_incidente_id UUID;
BEGIN
  IF split_part(p_ruta, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN FALSE;
  END IF;

  v_incidente_id := split_part(p_ruta, '/', 1)::UUID;
  RETURN public.inc_puede_ver_incidente(v_incidente_id);
EXCEPTION
  WHEN invalid_text_representation THEN
    RETURN FALSE;
END;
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
  WHERE u.empresa_id = NEW.empresa_id
    AND u.rol = 'ADMIN_EMPRESA'
    AND u.activo;

  RETURN NEW;
END;
$$;

CREATE TRIGGER inc_incidentes_al_crear
AFTER INSERT ON public.inc_incidentes
FOR EACH ROW
EXECUTE FUNCTION public.inc_registrar_historial_inicial();

CREATE OR REPLACE FUNCTION public.inc_limitar_fotos_incidente()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_total INTEGER;
BEGIN
  PERFORM 1
  FROM public.inc_incidentes i
  WHERE i.id = NEW.incidente_id
    AND i.empresa_id = NEW.empresa_id
  FOR UPDATE;

  SELECT COUNT(*) INTO v_total
  FROM public.inc_fotos_incidente f
  WHERE f.incidente_id = NEW.incidente_id;

  IF v_total >= 2 THEN
    RAISE EXCEPTION 'Solo se permiten dos fotografías por incidente.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER inc_fotos_limite_por_incidente
BEFORE INSERT ON public.inc_fotos_incidente
FOR EACH ROW
EXECUTE FUNCTION public.inc_limitar_fotos_incidente();

CREATE OR REPLACE FUNCTION public.inc_crear_incidente(
  p_empresa_id UUID,
  p_sucursal_id UUID,
  p_titulo TEXT,
  p_descripcion TEXT,
  p_categoria TEXT,
  p_prioridad TEXT,
  p_activo_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usuario_id UUID := auth.uid();
  v_incidente_id UUID;
BEGIN
  IF v_usuario_id IS NULL OR NOT public.inc_puede_reportar(p_empresa_id, p_sucursal_id) THEN
    RAISE EXCEPTION 'No tiene permiso para reportar en esta empresa y sucursal.';
  END IF;

  IF NULLIF(BTRIM(p_titulo), '') IS NULL OR LENGTH(BTRIM(p_titulo)) > 200
     OR NULLIF(BTRIM(p_descripcion), '') IS NULL THEN
    RAISE EXCEPTION 'El título y la descripción son obligatorios.';
  END IF;

  IF p_categoria IS NULL OR p_categoria NOT IN ('Red', 'Hardware', 'Software', 'Acceso', 'Impresora', 'Otro') THEN
    RAISE EXCEPTION 'La categoría no es válida.';
  END IF;

  IF p_prioridad IS NULL OR p_prioridad NOT IN ('Alta', 'Media', 'Baja') THEN
    RAISE EXCEPTION 'La prioridad no es válida.';
  END IF;

  IF p_activo_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.inc_activos_ti a
    WHERE a.id = p_activo_id
      AND a.empresa_id = p_empresa_id
      AND a.sucursal_id = p_sucursal_id
      AND a.estado <> 'Retirado'
  ) THEN
    RAISE EXCEPTION 'El activo no existe o no pertenece a esta empresa y sucursal.';
  END IF;

  INSERT INTO public.inc_incidentes (
    empresa_id, sucursal_id, activo_id, solicitante_id,
    titulo, descripcion, categoria, prioridad, estado
  )
  VALUES (
    p_empresa_id, p_sucursal_id, p_activo_id, v_usuario_id,
    BTRIM(p_titulo), BTRIM(p_descripcion), p_categoria, p_prioridad, 'Abierto'
  )
  RETURNING id INTO v_incidente_id;

  RETURN v_incidente_id;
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
  IF NOT public.inc_usuario_activo()
     OR public.inc_rol_actual() <> 'ADMIN_EMPRESA' THEN
    RAISE EXCEPTION 'Solo el administrador de la empresa puede asignar técnicos.';
  END IF;

  SELECT * INTO v_incidente
  FROM public.inc_incidentes i
  WHERE i.id = p_incidente_id
    AND i.empresa_id = public.inc_empresa_actual()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El incidente no existe o no pertenece a su empresa.';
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

  SELECT u.empresa_id, u.rol
    INTO v_empresa_id, v_rol_actual
  FROM public.inc_usuarios u
  WHERE u.id = p_usuario_id
  FOR UPDATE;

  IF NOT FOUND OR v_rol_actual = 'ADMIN_GLOBAL' THEN
    RAISE EXCEPTION 'El usuario no existe o requiere administración global especial.';
  END IF;

  IF v_actor_rol = 'ADMIN_EMPRESA' AND v_rol_actual = 'ADMIN_EMPRESA' THEN
    RAISE EXCEPTION 'Solo el administrador global puede modificar otro administrador de empresa.';
  END IF;

  IF v_actor_rol = 'ADMIN_EMPRESA' AND v_empresa_id <> public.inc_empresa_actual() THEN
    RAISE EXCEPTION 'No puede administrar usuarios de otra empresa.';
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

  IF v_rol_nuevo = 'ADMIN_EMPRESA' THEN
    IF p_sucursal_id IS NOT NULL THEN
      RAISE EXCEPTION 'Un administrador de empresa no debe tener sucursal asignada.';
    END IF;
  ELSIF p_sucursal_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.inc_sucursales s
    WHERE s.id = p_sucursal_id
      AND s.empresa_id = v_empresa_id
      AND s.activa
  ) THEN
    RAISE EXCEPTION 'Técnicos y empleados requieren una sucursal activa de su empresa.';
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
  v_rol TEXT := public.inc_rol_actual();
  v_incidente public.inc_incidentes%ROWTYPE;
BEGIN
  IF v_usuario_id IS NULL OR v_rol IS NULL OR v_rol NOT IN ('TECNICO', 'ADMIN_EMPRESA') THEN
    RAISE EXCEPTION 'Rol no autorizado para cambiar estados.';
  END IF;

  IF NULLIF(BTRIM(p_comentario), '') IS NULL THEN
    RAISE EXCEPTION 'El comentario es obligatorio.';
  END IF;

  IF p_estado_nuevo IS NULL OR p_estado_nuevo NOT IN ('Abierto', 'En proceso', 'Resuelto', 'Cerrado') THEN
    RAISE EXCEPTION 'El estado solicitado no es válido.';
  END IF;

  IF v_rol = 'TECNICO' AND p_estado_nuevo NOT IN ('En proceso', 'Resuelto') THEN
    RAISE EXCEPTION 'El técnico solo puede cambiar el incidente a En proceso o Resuelto.';
  END IF;

  SELECT * INTO v_incidente
  FROM public.inc_incidentes i
  WHERE i.id = p_incidente_id
    AND i.empresa_id = public.inc_empresa_actual()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El incidente no existe en su empresa.';
  END IF;

  IF v_rol = 'TECNICO' AND v_incidente.tecnico_id IS DISTINCT FROM v_usuario_id THEN
    RAISE EXCEPTION 'El incidente no está asignado a este técnico.';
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
    WHERE u.empresa_id = v_incidente.empresa_id
      AND u.rol = 'ADMIN_EMPRESA'
      AND u.activo;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.inc_actualizar_ubicacion_tecnico(
  p_incidente_id UUID,
  p_latitud NUMERIC,
  p_longitud NUMERIC,
  p_precision_m NUMERIC DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_usuario_id UUID := auth.uid();
  v_incidente public.inc_incidentes%ROWTYPE;
BEGIN
  IF v_usuario_id IS NULL OR public.inc_rol_actual() IS DISTINCT FROM 'TECNICO' THEN
    RAISE EXCEPTION 'Solo un técnico autenticado puede compartir su ubicación.';
  END IF;

  IF p_latitud NOT BETWEEN -90 AND 90 OR p_longitud NOT BETWEEN -180 AND 180
     OR (p_precision_m IS NOT NULL AND p_precision_m < 0) THEN
    RAISE EXCEPTION 'Las coordenadas o la precisión no son válidas.';
  END IF;

  SELECT * INTO v_incidente
  FROM public.inc_incidentes i
  WHERE i.id = p_incidente_id
    AND i.empresa_id = public.inc_empresa_actual()
    AND i.tecnico_id = v_usuario_id
    AND i.estado = 'En proceso'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La ubicación solo se comparte en un incidente asignado y En proceso.';
  END IF;

  INSERT INTO public.inc_ubicaciones_tecnicos (
    tecnico_id, empresa_id, sucursal_id, incidente_id,
    latitud, longitud, precision_m, compartiendo, fecha_actualizacion
  )
  VALUES (
    v_usuario_id, v_incidente.empresa_id, v_incidente.sucursal_id, v_incidente.id,
    p_latitud, p_longitud, p_precision_m, TRUE, NOW()
  )
  ON CONFLICT (tecnico_id) DO UPDATE
  SET empresa_id = EXCLUDED.empresa_id,
      sucursal_id = EXCLUDED.sucursal_id,
      incidente_id = EXCLUDED.incidente_id,
      latitud = EXCLUDED.latitud,
      longitud = EXCLUDED.longitud,
      precision_m = EXCLUDED.precision_m,
      compartiendo = TRUE,
      fecha_actualizacion = NOW();
END;
$$;

CREATE OR REPLACE FUNCTION public.inc_registrar_token_push(
  p_token TEXT,
  p_plataforma TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_token_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT public.inc_usuario_activo() THEN
    RAISE EXCEPTION 'Debe iniciar sesión con un usuario activo de IncidentApp.';
  END IF;

  IF NULLIF(BTRIM(p_token), '') IS NULL OR LENGTH(p_token) > 4096
     OR p_plataforma NOT IN ('android', 'ios', 'web') THEN
    RAISE EXCEPTION 'El token o la plataforma no son válidos.';
  END IF;

  INSERT INTO public.inc_push_tokens (usuario_id, token, plataforma, actualizado_en)
  VALUES (auth.uid(), BTRIM(p_token), p_plataforma, NOW())
  ON CONFLICT (token) DO UPDATE
  SET usuario_id = EXCLUDED.usuario_id,
      plataforma = EXCLUDED.plataforma,
      actualizado_en = NOW()
  RETURNING id INTO v_token_id;

  RETURN v_token_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.inc_eliminar_token_push(p_token TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  DELETE FROM public.inc_push_tokens
  WHERE usuario_id = auth.uid()
    AND token = BTRIM(p_token);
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
        OR (u.rol = 'ADMIN_EMPRESA' AND u.empresa_id = ut.empresa_id)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.inc_buscar_auth_por_correo(p_correo TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, auth
AS $$
  SELECT u.id
  FROM auth.users u
  WHERE LOWER(u.email) = LOWER(BTRIM(p_correo))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.inc_buscar_auth_por_correo(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inc_buscar_auth_por_correo(TEXT) TO service_role;

ALTER TABLE public.inc_empresas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inc_sucursales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inc_usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inc_activos_ti ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inc_incidentes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inc_historial_estados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inc_fotos_incidente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inc_ubicaciones_tecnicos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inc_push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inc_notificaciones ENABLE ROW LEVEL SECURITY;

GRANT SELECT, UPDATE ON public.inc_empresas TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inc_sucursales TO authenticated;
GRANT SELECT ON public.inc_usuarios TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inc_activos_ti TO authenticated;
GRANT SELECT ON public.inc_incidentes TO authenticated;
GRANT SELECT ON public.inc_historial_estados TO authenticated;
GRANT SELECT, INSERT ON public.inc_fotos_incidente TO authenticated;
GRANT SELECT ON public.inc_ubicaciones_tecnicos TO authenticated;
GRANT SELECT ON public.inc_push_tokens TO authenticated;
GRANT SELECT ON public.inc_notificaciones TO authenticated;
GRANT ALL PRIVILEGES ON TABLE
  public.inc_empresas,
  public.inc_sucursales,
  public.inc_usuarios,
  public.inc_activos_ti,
  public.inc_incidentes,
  public.inc_historial_estados,
  public.inc_fotos_incidente,
  public.inc_ubicaciones_tecnicos,
  public.inc_push_tokens,
  public.inc_notificaciones
TO service_role;

CREATE POLICY inc_empresas_select
  ON public.inc_empresas FOR SELECT TO authenticated
  USING (public.inc_rol_actual() = 'ADMIN_GLOBAL' OR id = public.inc_empresa_actual());
CREATE POLICY inc_empresas_update
  ON public.inc_empresas FOR UPDATE TO authenticated
  USING (public.inc_rol_actual() = 'ADMIN_GLOBAL')
  WITH CHECK (public.inc_rol_actual() = 'ADMIN_GLOBAL');

CREATE POLICY inc_sucursales_select
  ON public.inc_sucursales FOR SELECT TO authenticated
  USING (
    public.inc_rol_actual() = 'ADMIN_GLOBAL'
    OR empresa_id = public.inc_empresa_actual()
  );
CREATE POLICY inc_sucursales_insert
  ON public.inc_sucursales FOR INSERT TO authenticated
  WITH CHECK (public.inc_puede_administrar_empresa(empresa_id));
CREATE POLICY inc_sucursales_update
  ON public.inc_sucursales FOR UPDATE TO authenticated
  USING (public.inc_puede_administrar_empresa(empresa_id))
  WITH CHECK (public.inc_puede_administrar_empresa(empresa_id));
CREATE POLICY inc_sucursales_delete
  ON public.inc_sucursales FOR DELETE TO authenticated
  USING (public.inc_puede_administrar_empresa(empresa_id));

CREATE POLICY inc_usuarios_select
  ON public.inc_usuarios FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.inc_rol_actual() = 'ADMIN_GLOBAL'
    OR (
      public.inc_rol_actual() = 'ADMIN_EMPRESA'
      AND empresa_id = public.inc_empresa_actual()
    )
  );

CREATE POLICY inc_activos_select
  ON public.inc_activos_ti FOR SELECT TO authenticated
  USING (
    public.inc_rol_actual() = 'ADMIN_GLOBAL'
    OR (
      empresa_id = public.inc_empresa_actual()
      AND (
        public.inc_rol_actual() = 'ADMIN_EMPRESA'
        OR sucursal_id = public.inc_sucursal_actual()
      )
    )
  );
CREATE POLICY inc_activos_insert
  ON public.inc_activos_ti FOR INSERT TO authenticated
  WITH CHECK (
    public.inc_puede_administrar_empresa(empresa_id)
    AND EXISTS (
      SELECT 1
      FROM public.inc_sucursales s
      WHERE s.id = sucursal_id
        AND s.empresa_id = empresa_id
        AND s.activa
    )
  );
CREATE POLICY inc_activos_update
  ON public.inc_activos_ti FOR UPDATE TO authenticated
  USING (public.inc_puede_administrar_empresa(empresa_id))
  WITH CHECK (public.inc_puede_administrar_empresa(empresa_id));
CREATE POLICY inc_activos_delete
  ON public.inc_activos_ti FOR DELETE TO authenticated
  USING (public.inc_puede_administrar_empresa(empresa_id));

CREATE POLICY inc_incidentes_select
  ON public.inc_incidentes FOR SELECT TO authenticated
  USING (public.inc_puede_ver_incidente(id));

CREATE POLICY inc_historial_select
  ON public.inc_historial_estados FOR SELECT TO authenticated
  USING (public.inc_puede_ver_incidente(incidente_id));

CREATE POLICY inc_fotos_select
  ON public.inc_fotos_incidente FOR SELECT TO authenticated
  USING (public.inc_puede_ver_incidente(incidente_id));
CREATE POLICY inc_fotos_insert
  ON public.inc_fotos_incidente FOR INSERT TO authenticated
  WITH CHECK (
    subido_por = auth.uid()
    AND ruta_archivo LIKE incidente_id::TEXT || '/%'
    AND public.inc_puede_ver_incidente(incidente_id)
  );

CREATE POLICY inc_ubicaciones_select
  ON public.inc_ubicaciones_tecnicos FOR SELECT TO authenticated
  USING (public.inc_puede_ver_ubicacion(tecnico_id));

CREATE POLICY inc_push_tokens_select
  ON public.inc_push_tokens FOR SELECT TO authenticated
  USING (usuario_id = auth.uid());
CREATE POLICY inc_notificaciones_select
  ON public.inc_notificaciones FOR SELECT TO authenticated
  USING (
    usuario_id = auth.uid()
    OR (
      public.inc_rol_actual() = 'ADMIN_EMPRESA'
      AND empresa_id = public.inc_empresa_actual()
    )
  );

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'incidente-fotos',
  'incidente-fotos',
  FALSE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
  SET public = FALSE,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.inc_storage_foto_visible(p_ruta TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.inc_puede_subir_foto_por_ruta(p_ruta);
$$;

REVOKE ALL ON FUNCTION public.inc_usuario_activo() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_rol_actual() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_empresa_actual() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_sucursal_actual() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_puede_administrar_empresa(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_puede_reportar(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_puede_ver_incidente(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_puede_subir_foto_por_ruta(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_puede_ver_ubicacion(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_storage_foto_visible(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_registrar_historial_inicial() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inc_limitar_fotos_incidente() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inc_crear_incidente(UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_asignar_tecnico(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_actualizar_usuario(UUID, TEXT, TEXT, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_cambiar_estado(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_actualizar_ubicacion_tecnico(UUID, NUMERIC, NUMERIC, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_registrar_token_push(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inc_eliminar_token_push(TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.inc_usuario_activo() TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_rol_actual() TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_empresa_actual() TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_sucursal_actual() TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_puede_administrar_empresa(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_puede_reportar(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_puede_ver_incidente(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_puede_subir_foto_por_ruta(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_puede_ver_ubicacion(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_storage_foto_visible(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_crear_incidente(UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_asignar_tecnico(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_actualizar_usuario(UUID, TEXT, TEXT, UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_cambiar_estado(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_actualizar_ubicacion_tecnico(UUID, NUMERIC, NUMERIC, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_registrar_token_push(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inc_eliminar_token_push(TEXT) TO authenticated;

CREATE POLICY inc_incidente_fotos_select
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'incidente-fotos' AND public.inc_storage_foto_visible(name));
CREATE POLICY inc_incidente_fotos_insert
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'incidente-fotos'
    AND public.inc_storage_foto_visible(name)
    AND EXISTS (
      SELECT 1
      FROM public.inc_fotos_incidente f
      WHERE f.ruta_archivo = name
        AND f.subido_por = auth.uid()
    )
  );
