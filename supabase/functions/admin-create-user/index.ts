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

  if (!email || !password || password.length < 8 || nombre.length < 3 || !/^\d{8}$/.test(dni)) {
    return respuesta({ error: 'Revisa nombre, DNI, correo y contraseña. La contraseña requiere 8 caracteres.' }, 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !cargo || roles.length === 0) {
    return respuesta({ error: 'Completa el correo, cargo y al menos un rol.' }, 400);
  }
  if (roles.some((rol) => !rolesPermitidos.has(rol))) {
    return respuesta({ error: 'Uno de los roles seleccionados no es válido.' }, 400);
  }

  const { data: existente } = await adminClient
    .from('perfiles')
    .select('id')
    .or(`email.eq.${email},dni.eq.${dni}`)
    .maybeSingle();
  if (existente) return respuesta({ error: 'Ya existe un colaborador con ese correo o DNI.' }, 409);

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
    await adminClient.auth.admin.deleteUser(userId);
    return respuesta({ error: `No se pudo crear el perfil: ${perfilError.message}` }, 400);
  }

  const { data: rolesData, error: rolesError } = await adminClient
    .from('roles')
    .select('id, codigo')
    .in('codigo', roles);
  if (rolesError || !rolesData || rolesData.length !== roles.length) {
    await adminClient.from('perfiles').delete().eq('id', userId);
    await adminClient.auth.admin.deleteUser(userId);
    return respuesta({ error: 'No se pudieron resolver los roles seleccionados.' }, 400);
  }

  const { error: asignacionError } = await adminClient.from('usuario_roles').insert(
    rolesData.map((rol) => ({
      usuario_id: userId,
      rol_id: rol.id,
      asignado_por: actorData.user.id,
    }))
  );
  if (asignacionError) {
    await adminClient.from('perfiles').delete().eq('id', userId);
    await adminClient.auth.admin.deleteUser(userId);
    return respuesta({ error: `No se pudieron asignar los roles: ${asignacionError.message}` }, 400);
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
  });
});
