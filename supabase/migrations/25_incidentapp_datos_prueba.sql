-- Datos de prueba de IncidentApp.
--
-- Antes de ejecutar:
-- 1. Crea cuatro usuarios de prueba en Supabase Auth (email/contraseña).
-- 2. Verifica que los UUID configurados abajo correspondan a esos usuarios.
--    No pongas contraseñas en este archivo.
-- 3. Este script usa la empresa "Molino CARAL" y la sucursal activa
--    "Sede Chongoyape", sembradas por la migración 13.
--
-- Es idempotente: no sobrescribe cuentas existentes y evita duplicar activos
-- e incidentes de prueba.

BEGIN;

DO $$
DECLARE
  v_admin_global_id UUID := '7a961f26-2312-4972-9261-819252be3ca3'; -- karecuenta01@gmail.com
  v_admin_empresa_id UUID := '36e34bd6-ecd0-45a5-9e5d-e62e7341b645'; -- asd@gmail.com
  v_tecnico_id UUID := '83758c42-36e4-4ece-b14e-8b8512f4151f'; -- cristydiaz@gmail.com
  v_empleado_id UUID := '4f900221-caa8-40d7-a90c-dd435759117b'; -- jhon@gmail.com
  v_admin_global_email TEXT;
  v_admin_empresa_email TEXT;
  v_tecnico_email TEXT;
  v_empleado_email TEXT;
  v_empresa_id UUID;
  v_sucursal_id UUID;
  v_activo_id UUID;
  v_perfiles_incompatibles TEXT;
BEGIN
  IF v_admin_global_id IS NULL
     OR v_admin_empresa_id IS NULL
     OR v_tecnico_id IS NULL
     OR v_empleado_id IS NULL THEN
    RAISE EXCEPTION
       'Configura los cuatro UUID con usuarios creados previamente en Supabase Auth.';
  END IF;

  IF v_admin_global_id IN (v_admin_empresa_id, v_tecnico_id, v_empleado_id)
     OR v_admin_empresa_id IN (v_tecnico_id, v_empleado_id)
     OR v_tecnico_id = v_empleado_id THEN
    RAISE EXCEPTION 'Cada rol de prueba debe usar una cuenta Auth distinta.';
  END IF;

  SELECT LOWER(u.email) INTO v_admin_global_email FROM auth.users u WHERE u.id = v_admin_global_id;
  SELECT LOWER(u.email) INTO v_admin_empresa_email FROM auth.users u WHERE u.id = v_admin_empresa_id;
  SELECT LOWER(u.email) INTO v_tecnico_email FROM auth.users u WHERE u.id = v_tecnico_id;
  SELECT LOWER(u.email) INTO v_empleado_email FROM auth.users u WHERE u.id = v_empleado_id;

  IF v_admin_global_email IS NULL OR v_admin_empresa_email IS NULL
     OR v_tecnico_email IS NULL OR v_empleado_email IS NULL THEN
    RAISE EXCEPTION 'Todos los UUID indicados deben existir en auth.users y tener correo.';
  END IF;

  IF (SELECT COUNT(DISTINCT email)
      FROM unnest(ARRAY[
        v_admin_global_email, v_admin_empresa_email, v_tecnico_email, v_empleado_email
      ]) AS emails(email)) <> 4 THEN
    RAISE EXCEPTION 'Las cuatro cuentas de prueba deben tener correos distintos.';
  END IF;

  SELECT e.id INTO v_empresa_id
  FROM public.inc_empresas e
  WHERE LOWER(e.nombre) = LOWER('Molino CARAL')
    AND e.estado = 'Activa';

  IF v_empresa_id IS NULL THEN
    RAISE EXCEPTION 'No se encontró la empresa móvil activa Molino CARAL.';
  END IF;

  SELECT s.id INTO v_sucursal_id
  FROM public.inc_sucursales s
  WHERE s.empresa_id = v_empresa_id
    AND LOWER(s.nombre) = LOWER('Sede Chongoyape')
    AND s.activa;

  IF v_sucursal_id IS NULL THEN
    RAISE EXCEPTION 'No se encontró la sucursal móvil activa Sede Chongoyape.';
  END IF;

  INSERT INTO public.inc_usuarios (
    id, empresa_id, sucursal_id, nombre, correo, rol, activo
  )
  VALUES
    (v_admin_global_id, NULL, NULL, 'Prueba Administrador Global', v_admin_global_email, 'ADMIN_GLOBAL', TRUE),
    (v_admin_empresa_id, v_empresa_id, v_sucursal_id, 'Prueba Administrador Empresa', v_admin_empresa_email, 'ADMIN_EMPRESA', TRUE),
    (v_tecnico_id, v_empresa_id, v_sucursal_id, 'Prueba Técnico', v_tecnico_email, 'TECNICO', TRUE),
    (v_empleado_id, v_empresa_id, v_sucursal_id, 'Prueba Empleado', v_empleado_email, 'EMPLEADO', TRUE)
  ON CONFLICT (id) DO NOTHING;

  SELECT string_agg(
    format(
      '%s: rol esperado %s, actual %s; empresa esperada %s, actual %s; sucursal esperada %s, actual %s; activo actual %s',
      esperado.correo,
      esperado.rol,
      COALESCE(u.rol, '<sin perfil>'),
      COALESCE(esperado.empresa_id::TEXT, 'NULL'),
      COALESCE(u.empresa_id::TEXT, 'NULL'),
      COALESCE(esperado.sucursal_id::TEXT, 'NULL'),
      COALESCE(u.sucursal_id::TEXT, 'NULL'),
      COALESCE(u.activo::TEXT, '<sin perfil>')
    ),
    E'\n'
  )
  INTO v_perfiles_incompatibles
  FROM (
    SELECT *
    FROM (
      VALUES
        (v_admin_global_id, 'ADMIN_GLOBAL'::TEXT, NULL::UUID, NULL::UUID, v_admin_global_email),
        (v_admin_empresa_id, 'ADMIN_EMPRESA'::TEXT, v_empresa_id, v_sucursal_id, v_admin_empresa_email),
        (v_tecnico_id, 'TECNICO'::TEXT, v_empresa_id, v_sucursal_id, v_tecnico_email),
        (v_empleado_id, 'EMPLEADO'::TEXT, v_empresa_id, v_sucursal_id, v_empleado_email)
    ) AS valores(id, rol, empresa_id, sucursal_id, correo)
  ) AS esperado
  LEFT JOIN public.inc_usuarios u ON u.id = esperado.id
  WHERE u.id IS NULL
     OR u.rol <> esperado.rol
     OR u.empresa_id IS DISTINCT FROM esperado.empresa_id
     OR u.sucursal_id IS DISTINCT FROM esperado.sucursal_id
     OR u.correo <> esperado.correo
     OR NOT u.activo;

  IF v_perfiles_incompatibles IS NOT NULL THEN
    RAISE EXCEPTION
      'Una cuenta de prueba ya tenía un perfil móvil incompatible; no se modificó ese perfil.'
      USING DETAIL = v_perfiles_incompatibles,
            HINT = 'Usa una cuenta sin perfil móvil o revisa manualmente si corresponde cambiar su perfil.';
  END IF;

  INSERT INTO public.inc_activos_ti (
    empresa_id, sucursal_id, codigo_qr, nombre, tipo, marca, modelo, estado, creado_por
  )
  VALUES (
    v_empresa_id,
    v_sucursal_id,
    'QA-INCIDENTAPP-ACTIVO-01',
    'Activo de prueba IncidentApp',
    'Equipo de prueba',
    'Molino CARAL',
    'QA',
    'Activo',
    v_admin_global_id
  )
  ON CONFLICT (codigo_qr) DO NOTHING;

  SELECT a.id INTO v_activo_id
  FROM public.inc_activos_ti a
  WHERE a.codigo_qr = 'QA-INCIDENTAPP-ACTIVO-01'
    AND a.empresa_id = v_empresa_id
    AND a.sucursal_id = v_sucursal_id
    AND a.estado = 'Activo';

  IF v_activo_id IS NULL THEN
    RAISE EXCEPTION
      'El QR QA-INCIDENTAPP-ACTIVO-01 ya existe fuera del ámbito de prueba o está inactivo.';
  END IF;

  INSERT INTO public.inc_incidentes (
    empresa_id, sucursal_id, activo_id, solicitante_id, tecnico_id,
    titulo, descripcion, categoria, prioridad, estado
  )
  SELECT
    v_empresa_id, v_sucursal_id, v_activo_id, sample.solicitante_id, sample.tecnico_id,
    sample.titulo, sample.descripcion, sample.categoria, sample.prioridad, 'Abierto'
  FROM (
    VALUES
      (
        v_admin_global_id, v_tecnico_id,
        '[PRUEBA 25] Incidente reportado por Administrador Global',
        'Registro de prueba para validar acceso y detalle de incidente.',
        'Hardware', 'Alta'
      ),
      (
        v_admin_empresa_id, v_tecnico_id,
        '[PRUEBA 25] Incidente reportado por Administrador de Empresa',
        'Registro de prueba para validar asignación y supervisión.',
        'Red', 'Media'
      ),
      (
        v_tecnico_id, v_tecnico_id,
        '[PRUEBA 25] Incidente reportado por Técnico',
        'Registro de prueba asignado al técnico de prueba.',
        'Software', 'Baja'
      ),
      (
        v_empleado_id, NULL::UUID,
        '[PRUEBA 25] Incidente reportado por Empleado',
        'Registro de prueba para validar consulta de incidentes propios.',
        'Otro', 'Media'
      )
  ) AS sample(solicitante_id, tecnico_id, titulo, descripcion, categoria, prioridad)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.inc_incidentes i
    WHERE i.empresa_id = v_empresa_id
      AND i.sucursal_id = v_sucursal_id
      AND i.solicitante_id = sample.solicitante_id
      AND i.titulo = sample.titulo
  );
END;
$$;

COMMIT;

-- Pruebas SQL manuales: reemplaza el UUID de cada perfil por el correspondiente.
-- Ejecuta cada bloque individualmente en SQL Editor. Cada bloque se revierte.
--
-- ADMIN_GLOBAL: consulta perfil, detalle, estadísticas y prioridad global.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_ADMIN_GLOBAL>', TRUE);
-- SELECT public.inc_perfil_usuario_actual();
-- SELECT public.inc_obtener_incidente_detalle(id)
--   FROM public.inc_incidentes
--   WHERE titulo = '[PRUEBA 25] Incidente reportado por Administrador Global';
-- SELECT public.inc_estadisticas_admin(CURRENT_DATE - 30, CURRENT_DATE, NULL);
-- SELECT public.inc_cambiar_prioridad(
--   id, 'Media', 'Prueba de cambio de prioridad'
-- ) FROM public.inc_incidentes
--   WHERE titulo = '[PRUEBA 25] Incidente reportado por Administrador Global';
-- ROLLBACK;
--
-- ADMIN_EMPRESA: estadísticas quedan limitadas a su sucursal/empresa.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_ADMIN_EMPRESA>', TRUE);
-- SELECT public.inc_perfil_usuario_actual();
-- SELECT public.inc_estadisticas_admin(CURRENT_DATE - 30, CURRENT_DATE, NULL);
-- SELECT public.inc_obtener_incidente_detalle(id)
--   FROM public.inc_incidentes
--   WHERE titulo = '[PRUEBA 25] Incidente reportado por Administrador de Empresa';
-- SELECT public.inc_cambiar_prioridad(
--   id, 'Alta', 'Prueba de cambio de prioridad del administrador de empresa'
-- ) FROM public.inc_incidentes
--   WHERE titulo = '[PRUEBA 25] Incidente reportado por Administrador de Empresa';
-- SELECT public.inc_marcar_notificaciones_leidas();
-- ROLLBACK;
--
-- TECNICO: consulta su incidente asignado y puede cambiarlo a En proceso.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_TECNICO>', TRUE);
-- SELECT public.inc_perfil_usuario_actual();
-- SELECT public.inc_obtener_incidente_detalle(id)
--   FROM public.inc_incidentes
--   WHERE titulo = '[PRUEBA 25] Incidente reportado por Técnico';
-- SELECT public.inc_cambiar_estado(
--   id, 'En proceso', 'Prueba de atención técnica'
-- ) FROM public.inc_incidentes
--   WHERE titulo = '[PRUEBA 25] Incidente reportado por Técnico';
-- ROLLBACK;
--
-- EMPLEADO: consulta su incidente; el cambio de prioridad debe fallar por rol.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_EMPLEADO>', TRUE);
-- SELECT public.inc_perfil_usuario_actual();
-- SELECT public.inc_obtener_incidente_detalle(id)
--   FROM public.inc_incidentes
--   WHERE titulo = '[PRUEBA 25] Incidente reportado por Empleado';
-- SELECT public.inc_marcar_notificaciones_leidas();
-- ROLLBACK;
-- Para comprobar la denegación de asignación/prioridad del empleado, ejecuta
-- cada llamada en su propia transacción: debe producir error de autorización.
-- BEGIN;
-- SET LOCAL ROLE authenticated;
-- SELECT set_config('request.jwt.claim.sub', '<UUID_EMPLEADO>', TRUE);
-- SELECT public.inc_cambiar_prioridad(
--   '<UUID_INCIDENTE_EMPLEADO>', 'Alta', 'Prueba no autorizada'
-- );
-- ROLLBACK;
