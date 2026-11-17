// Edge Function: registrar un colaborador desde Usuarios y Roles.
// La service_role solo existe en el entorno de Supabase, nunca en el navegador.
// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const rolesPermitidos = new Set([
  'operario',
  'gerente_operaciones',
  'gerente_general',
  'gerente_comercial',
  'gerente_finanzas',
]);

function respuesta(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respuesta({ error: 'Método no permitido.' }, 405);

  const authorization = request.headers.get('Authorization');
  if (!authorization) return respuesta({ error: 'Sesión no autenticada.' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respuesta({ error: 'La función no está configurada correctamente en Supabase.' }, 500);
  }

  const actorClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });
  const eliminarCuentaCreada = async (userId: string) => {
    const { error } = await adminClient.auth.admin.deleteUser(userId);
    if (!error) return null;
    console.error('No se pudo revertir la cuenta recién creada:', error.message);
    return error.message;
  };

  const { data: actorData, error: actorError } = await actorClient.auth.getUser();
  if (actorError || !actorData.user) return respuesta({ error: 'La sesión ya no es válida.' }, 401);

  const { data: actorProfile, error: rolError } = await actorClient
    .from('perfiles')
    .select('activo, usuario_roles!usuario_roles_usuario_id_fkey(roles(codigo))')
    .eq('id', actorData.user.id)
    .eq('activo', true)
    .maybeSingle();
  const actorRoles = actorProfile?.usuario_roles || [];
  const esGerente = actorRoles.some((relacion) => relacion.roles?.codigo === 'gerente_general');
  if (rolError || !actorProfile || !esGerente) {
    return respuesta({ error: 'Solo Gerencia General puede registrar colaboradores.' }, 403);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return respuesta({ error: 'La información enviada no es válida.' }, 400);
  }

  const email = String(payload.email || '').trim().toLowerCase();
  const password = String(payload.password || '');
  const nombre = String(payload.nombre_completo || '').trim();
  const dni = String(payload.dni || '').trim();
  const cargo = String(payload.cargo || '').trim();
  const telefono = String(payload.telefono || '').trim();
  const roles = Array.isArray(payload.roles) ? [...new Set(payload.roles)] : [];
  const incidentApp = payload.incidentapp && typeof payload.incidentapp === 'object'
    ? payload.incidentapp
    : {};
  const rolIncidentApp = String(incidentApp.rol || '').trim().toUpperCase();
  const empresaIncidentAppId = String(incidentApp.empresa_id || '').trim();
  const sucursalIncidentAppId = String(incidentApp.sucursal_id || '').trim();

  if (!email || password.length < 8 || password.length > 128 || nombre.length < 3 || !/^\d{8}$/.test(dni)) {
    return respuesta({ error: 'Revisa nombre, DNI, correo y contraseña. La contraseña requiere entre 8 y 128 caracteres.' }, 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !cargo || roles.length === 0) {
    return respuesta({ error: 'Completa el correo, cargo y al menos un rol.' }, 400);
  }
  if (roles.some((rol) => !rolesPermitidos.has(rol))) {
    return respuesta({ error: 'Uno de los roles seleccionados no es válido.' }, 400);
  }
  if (!['ADMIN_EMPRESA', 'EMPLEADO'].includes(rolIncidentApp)
      || !empresaIncidentAppId || !sucursalIncidentAppId) {
    return respuesta({ error: 'Selecciona un rol móvil disponible para un colaborador, una empresa y una sucursal activa. Los técnicos se registran desde el alta móvil exclusiva.' }, 400);
  }

  const { data: actorMobile, error: actorMobileError } = await actorClient
    .from('inc_usuarios')
    .select('rol, empresa_id, sucursal_id, activo')
    .eq('id', actorData.user.id)
    .maybeSingle();
  if (actorMobileError) {
    console.error('No se pudo validar el rol móvil del actor:', actorMobileError.message);
    return respuesta({ error: 'No se pudo validar el permiso para crear el usuario móvil.' }, 500);
  }
  if (!actorMobile?.activo || !['ADMIN_GLOBAL', 'ADMIN_EMPRESA'].includes(actorMobile.rol)) {
    return respuesta({ error: 'Además de Gerencia General, necesitas un rol administrador activo de IncidentApp para crear colaboradores.' }, 403);
  }
  if (actorMobile.rol === 'ADMIN_EMPRESA'
      && (rolIncidentApp === 'ADMIN_EMPRESA'
        || empresaIncidentAppId !== actorMobile.empresa_id
        || sucursalIncidentAppId !== actorMobile.sucursal_id)) {
    return respuesta({ error: 'Un administrador de empresa solo puede crear empleados o técnicos de su sucursal.' }, 403);
  }

  const { data: empresaMobile, error: empresaMobileError } = await adminClient
    .from('inc_empresas')
    .select('id')
    .eq('id', empresaIncidentAppId)
    .eq('estado', 'Activa')
    .maybeSingle();
  if (empresaMobileError) {
    console.error('No se pudo validar la empresa móvil:', empresaMobileError.message);
    return respuesta({ error: 'No se pudo validar la empresa móvil seleccionada.' }, 500);
  }
  if (!empresaMobile) return respuesta({ error: 'La empresa móvil no existe o está inactiva.' }, 404);

  const { data: sucursalMobile, error: sucursalMobileError } = await adminClient
    .from('inc_sucursales')
    .select('id')
    .eq('id', sucursalIncidentAppId)
    .eq('empresa_id', empresaIncidentAppId)
    .eq('activa', true)
    .maybeSingle();
  if (sucursalMobileError) {
    console.error('No se pudo validar la sucursal móvil:', sucursalMobileError.message);
    return respuesta({ error: 'No se pudo validar la sucursal móvil seleccionada.' }, 500);
  }
  if (!sucursalMobile) return respuesta({ error: 'La sucursal móvil no existe o está inactiva.' }, 404);

  const [{ data: existentePorCorreo, error: correoError }, { data: existentePorDni, error: dniError }] = await Promise.all([
    adminClient.from('perfiles').select('id').eq('email', email).maybeSingle(),
    adminClient.from('perfiles').select('id').eq('dni', dni).maybeSingle(),
  ]);
  if (correoError || dniError) {
    console.error('No se pudo comprobar si el colaborador ya existe:', correoError?.message || dniError?.message);
    return respuesta({ error: 'No se pudo validar el correo y DNI del colaborador.' }, 500);
  }
  if (existentePorCorreo || existentePorDni) {
    return respuesta({ error: 'Ya existe un colaborador con ese correo o DNI.' }, 409);
  }

  const { data: miembroMobile, error: miembroMobileError } = await adminClient
    .from('inc_usuarios')
    .select('id')
    .eq('correo', email)
    .maybeSingle();
  if (miembroMobileError) {
    console.error('No se pudo comprobar el usuario móvil existente:', miembroMobileError.message);
    return respuesta({ error: 'No se pudo validar el correo para IncidentApp.' }, 500);
  }
  if (miembroMobile) return respuesta({ error: 'El correo ya está registrado en IncidentApp.' }, 409);

  const { data: authDataNew, error: authError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: nombre },
  });
  if (authError || !authDataNew.user) {
    return respuesta({ error: authError?.message || 'No se pudo crear la cuenta de acceso.' }, 400);
  }

  const userId = authDataNew.user.id;
  const { error: perfilError } = await adminClient.from('perfiles').insert({
    id: userId,
    email,
    nombre_completo: nombre,
    dni,
    cargo,
    telefono: telefono || null,
    activo: payload.activo !== false,
  });
  if (perfilError) {
    const errorLimpieza = await eliminarCuentaCreada(userId);
    return respuesta({
      error: `No se pudo crear el perfil: ${perfilError.message}${errorLimpieza ? ` Además, falló la limpieza de la cuenta: ${errorLimpieza}` : ''}`,
    }, 400);
  }

  const { data: rolesData, error: rolesError } = await adminClient
    .from('roles')
    .select('id, codigo')
    .in('codigo', roles);
  if (rolesError || !rolesData || rolesData.length !== roles.length) {
    const errorLimpieza = await eliminarCuentaCreada(userId);
    return respuesta({
      error: `No se pudieron resolver los roles seleccionados.${errorLimpieza ? ` Además, falló la limpieza de la cuenta: ${errorLimpieza}` : ''}`,
    }, 400);
  }

  const { error: asignacionError } = await adminClient.from('usuario_roles').insert(
    rolesData.map((rol) => ({
      usuario_id: userId,
      rol_id: rol.id,
      asignado_por: actorData.user.id,
    }))
  );
  if (asignacionError) {
    const errorLimpieza = await eliminarCuentaCreada(userId);
    return respuesta({
      error: `No se pudieron asignar los roles: ${asignacionError.message}${errorLimpieza ? ` Además, falló la limpieza de la cuenta: ${errorLimpieza}` : ''}`,
    }, 400);
  }

  const { error: mobileInsertError } = await adminClient.from('inc_usuarios').insert({
    id: userId,
    empresa_id: empresaIncidentAppId,
    sucursal_id: sucursalIncidentAppId,
    nombre,
    correo: email,
    rol: rolIncidentApp,
    activo: payload.activo !== false,
  });
  if (mobileInsertError) {
    const errorLimpieza = await eliminarCuentaCreada(userId);
    console.error('No se pudo crear el perfil de IncidentApp:', mobileInsertError.message);
    return respuesta({
      error: `No se pudo crear el usuario móvil: ${mobileInsertError.message}${errorLimpieza ? ` Además, falló la limpieza de la cuenta: ${errorLimpieza}` : ''}`,
    }, 400);
  }

  return respuesta({
    usuario: {
      id: userId,
      email,
      nombre_completo: nombre,
      dni,
      cargo,
      telefono,
      activo: payload.activo !== false,
      roles,
      creado_en: new Date().toISOString(),
      actualizado_en: new Date().toISOString(),
    },
    usuario_incidentapp: {
      id: userId,
      rol: rolIncidentApp,
      empresa_id: empresaIncidentAppId,
      sucursal_id: sucursalIncidentAppId,
      activo: payload.activo !== false,
    },
  });
});
