import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allowedRoles = ['ADMIN_GLOBAL', 'ADMIN_EMPRESA', 'TECNICO', 'EMPLEADO'];

type ActorProfile = {
  id: string;
  rol: string;
  empresa_id: string | null;
  sucursal_id: string | null;
  activo: boolean;
};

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
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!authorization) return respuesta({ error: 'Debe iniciar sesión para crear usuarios.' }, 401);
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

  try {
    const { data: authData, error: authError } = await actorClient.auth.getUser();
    if (authError || !authData.user) {
      return respuesta({ error: 'La sesión no es válida o ha expirado.' }, 401);
    }

    const { data: actorData, error: actorError } = await adminClient
      .from('inc_usuarios')
      .select('id, rol, empresa_id, sucursal_id, activo')
      .eq('id', authData.user.id)
      .maybeSingle();
    if (actorError) {
      console.error('No se pudo consultar el perfil IncidentApp del llamador:', actorError.message);
      return respuesta({ error: 'No se pudo validar el perfil del usuario.' }, 500);
    }

    const actor = actorData as ActorProfile | null;
    if (!actor?.activo) {
      return respuesta({ error: 'El usuario no tiene un perfil IncidentApp activo.' }, 403);
    }
    if (!['ADMIN_GLOBAL', 'ADMIN_EMPRESA'].includes(actor.rol)) {
      return respuesta({ error: 'Solo un administrador de IncidentApp puede crear usuarios.' }, 403);
    }

    let payload: Record<string, unknown>;
    try {
      const body: unknown = await request.json();
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return respuesta({ error: 'El cuerpo de la solicitud no es válido.' }, 400);
      }
      payload = body as Record<string, unknown>;
    } catch {
      return respuesta({ error: 'El cuerpo de la solicitud no contiene JSON válido.' }, 400);
    }

    const nombre = typeof payload.nombre === 'string' ? payload.nombre.trim() : '';
    const correo = typeof payload.correo === 'string' ? payload.correo.trim().toLowerCase() : '';
    const contrasena = typeof payload.contrasena_temporal === 'string'
      ? payload.contrasena_temporal
      : '';
    const rol = typeof payload.rol === 'string' ? payload.rol.trim().toUpperCase() : '';
    const sucursalId = typeof payload.sucursal_id === 'string'
      ? payload.sucursal_id.trim()
      : '';

    if (!nombre || nombre.length > 150
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)
        || correo.length > 150) {
      return respuesta({ error: 'Ingrese un nombre y un correo válidos.' }, 400);
    }
    if (contrasena.length < 8 || contrasena.length > 128) {
      return respuesta({ error: 'La contraseña temporal debe tener entre 8 y 128 caracteres.' }, 400);
    }
    if (!allowedRoles.includes(rol)) {
      return respuesta({ error: 'El rol solicitado no está permitido.' }, 400);
    }
    if (actor.rol === 'ADMIN_EMPRESA' && !['TECNICO', 'EMPLEADO'].includes(rol)) {
      return respuesta({
        error: 'Un administrador de empresa solo puede crear técnicos o empleados de su empresa.',
      }, 403);
    }
    if (rol === 'ADMIN_GLOBAL' && sucursalId) {
      return respuesta({ error: 'Un administrador global no debe tener sucursal asignada.' }, 400);
    }
    if (rol !== 'ADMIN_GLOBAL' && !uuidPattern.test(sucursalId)) {
      return respuesta({ error: 'Debe indicar una sucursal válida y activa.' }, 400);
    }

    let empresaId: string | null = null;
    let perfilSucursalId: string | null = null;
    if (rol !== 'ADMIN_GLOBAL') {
      let branchQuery = adminClient
        .from('inc_sucursales')
        .select('id, empresa_id')
        .eq('id', sucursalId)
        .eq('activa', true);
      if (actor.rol === 'ADMIN_EMPRESA') {
        if (!actor.empresa_id) {
          return respuesta({ error: 'El administrador no tiene una empresa asignada.' }, 403);
        }
        branchQuery = branchQuery.eq('empresa_id', actor.empresa_id);
      }

      const { data: branch, error: branchError } = await branchQuery.maybeSingle();
      if (branchError) {
        console.error('No se pudo validar la sucursal solicitada:', branchError.message);
        return respuesta({ error: 'No se pudo validar la sucursal.' }, 500);
      }
      if (!branch) {
        return respuesta({
          error: 'La sucursal no existe, está inactiva o no pertenece a la empresa autorizada.',
        }, 404);
      }

      const { data: company, error: companyError } = await adminClient
        .from('inc_empresas')
        .select('id')
        .eq('id', branch.empresa_id)
        .eq('estado', 'Activa')
        .maybeSingle();
      if (companyError) {
        console.error('No se pudo validar la empresa de la sucursal:', companyError.message);
        return respuesta({ error: 'No se pudo validar la empresa de la sucursal.' }, 500);
      }
      if (!company) return respuesta({ error: 'La empresa de la sucursal no está activa.' }, 404);

      empresaId = branch.empresa_id;
      perfilSucursalId = branch.id;
    }

    const { data: existingProfile, error: profileError } = await adminClient
      .from('inc_usuarios')
      .select('id')
      .eq('correo', correo)
      .maybeSingle();
    if (profileError) {
      console.error('No se pudo revisar el correo en IncidentApp:', profileError.message);
      return respuesta({ error: 'No se pudo validar el correo solicitado.' }, 500);
    }
    if (existingProfile) {
      return respuesta({ error: 'El correo ya está asociado a un perfil IncidentApp.' }, 409);
    }

    const { data: existingAuthId, error: lookupError } = await adminClient
      .rpc('inc_buscar_auth_por_correo', { p_correo: correo });
    if (lookupError) {
      console.error('No se pudo revisar el correo en Supabase Auth:', lookupError.message);
      return respuesta({ error: 'No se pudo validar el correo en Supabase Auth.' }, 500);
    }
    if (existingAuthId) {
      return respuesta({ error: 'El correo ya tiene una cuenta en Supabase Auth.' }, 409);
    }

    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email: correo,
      password: contrasena,
      email_confirm: true,
      user_metadata: { full_name: nombre },
    });
    if (createError || !created.user) {
      if (createError?.status === 422) {
        return respuesta({ error: 'El correo ya tiene una cuenta o no puede registrarse.' }, 409);
      }
      console.error('No se pudo crear el usuario en Supabase Auth:', createError?.message);
      return respuesta({ error: 'No se pudo crear la cuenta de usuario.' }, 400);
    }

    const userId = created.user.id;
    const { error: insertError } = await adminClient
      .from('inc_usuarios')
      .insert({
        id: userId,
        empresa_id: empresaId,
        sucursal_id: perfilSucursalId,
        nombre,
        correo,
        rol,
        activo: true,
      });

    if (insertError) {
      const { error: cleanupError } = await adminClient.auth.admin.deleteUser(userId);
      if (cleanupError) {
        console.error('No se pudo eliminar la cuenta Auth tras fallar el perfil:', cleanupError.message);
        console.error('No se pudo insertar el perfil IncidentApp:', insertError.message);
        return respuesta({
          error: 'No se creó el perfil y no fue posible eliminar la cuenta Auth; contacte a soporte.',
        }, 500);
      }
      console.error('No se pudo insertar el perfil IncidentApp:', insertError.message);
      return respuesta({ error: 'No se pudo crear el perfil IncidentApp; se revirtió la cuenta Auth.' }, 500);
    }

    return respuesta({ id: userId });
  } catch (error) {
    console.error('Error inesperado en crear-usuario-incidentapp:', error);
    return respuesta({ error: 'Ocurrió un error inesperado al crear el usuario.' }, 500);
  }
});
