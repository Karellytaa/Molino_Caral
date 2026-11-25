import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function normalizeIncidentRole(role: string) {
  return role
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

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
  if (!authorization) return respuesta({ error: 'Sesión no autenticada.' }, 401);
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
    if (authError || !authData.user) return respuesta({ error: 'La sesión ya no es válida.' }, 401);

    const { data: actor, error: actorError } = await actorClient
      .from('inc_usuarios')
      .select('id, rol, empresa_id, sucursal_id, activo')
      .eq('id', authData.user.id)
      .maybeSingle();
    if (actorError) {
      console.error('No se pudo validar el rol móvil del actor:', actorError.message);
      return respuesta({ error: 'No se pudo validar el permiso para crear usuarios.' }, 500);
    }
    if (!actor?.activo || !['ADMIN_GLOBAL', 'ADMIN_EMPRESA'].includes(actor.rol)) {
      return respuesta({ error: 'Solo un administrador de IncidentApp puede crear usuarios.' }, 403);
    }

    let payload: Record<string, unknown>;
    try {
      payload = await request.json();
    } catch {
      return respuesta({ error: 'La información enviada no es válida.' }, 400);
    }

    const nombre = String(payload.nombre || '').trim();
    const correo = String(payload.correo || '').trim().toLowerCase();
    const password = typeof payload.password === 'string' ? payload.password : '';
    const rol = normalizeIncidentRole(String(payload.rol || ''));
    const empresaId = actor.rol === 'ADMIN_GLOBAL'
      ? String(payload.empresa_id || '')
      : actor.empresa_id;
    const sucursalId = ['ADMIN_EMPRESA', 'TECNICO', 'EMPLEADO'].includes(rol)
      ? String(payload.sucursal_id || (actor.rol === 'ADMIN_EMPRESA' ? actor.sucursal_id : ''))
      : null;
    const activo = payload.activo !== false;

    if (!nombre || nombre.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || correo.length > 150) {
      return respuesta({ error: 'Ingrese un nombre y un correo válidos.' }, 400);
    }
    if (!['ADMIN_EMPRESA', 'TECNICO', 'EMPLEADO'].includes(rol)) {
      return respuesta({ error: 'El rol solicitado no está permitido.' }, 400);
    }
    if (actor.rol === 'ADMIN_EMPRESA' && rol === 'ADMIN_EMPRESA') {
      return respuesta({ error: 'Un administrador de empresa no puede crear otro administrador.' }, 403);
    }
    if (!empresaId || (actor.rol === 'ADMIN_EMPRESA' && payload.empresa_id
        && String(payload.empresa_id) !== actor.empresa_id)) {
      return respuesta({ error: 'La empresa indicada no está disponible para este administrador.' }, 403);
    }
    if (actor.rol === 'ADMIN_EMPRESA' && sucursalId !== actor.sucursal_id) {
      return respuesta({ error: 'Un administrador de empresa solo puede crear usuarios de su sucursal.' }, 403);
    }
    if (['ADMIN_EMPRESA', 'TECNICO', 'EMPLEADO'].includes(rol) && !sucursalId) {
      return respuesta({ error: 'Debe indicar una sucursal activa para el usuario.' }, 400);
    }

    const { data: empresa, error: empresaError } = await adminClient
      .from('inc_empresas')
      .select('id')
      .eq('id', empresaId)
      .eq('estado', 'Activa')
      .maybeSingle();
    if (empresaError) {
      console.error('No se pudo validar la empresa:', empresaError.message);
      return respuesta({ error: 'No se pudo validar la empresa.' }, 500);
    }
    if (!empresa) return respuesta({ error: 'La empresa no existe o está inactiva.' }, 404);

    const { data: sucursal, error: sucursalError } = await adminClient
      .from('inc_sucursales')
      .select('id')
      .eq('id', sucursalId)
      .eq('empresa_id', empresaId)
      .eq('activa', true)
      .maybeSingle();
    if (sucursalError) {
      console.error('No se pudo validar la sucursal:', sucursalError.message);
      return respuesta({ error: 'No se pudo validar la sucursal.' }, 500);
    }
    if (!sucursal) return respuesta({ error: 'La sucursal no existe o está inactiva.' }, 404);

    const { data: miembroExistente, error: miembroError } = await adminClient
      .from('inc_usuarios')
      .select('id')
      .eq('correo', correo)
      .maybeSingle();
    if (miembroError) {
      console.error('No se pudo revisar la membresía móvil:', miembroError.message);
      return respuesta({ error: 'No se pudo revisar el correo solicitado.' }, 500);
    }
    if (miembroExistente) return respuesta({ error: 'El correo ya pertenece a un usuario de IncidentApp.' }, 409);

    const { data: authUserId, error: lookupError } = await adminClient
      .rpc('inc_buscar_auth_por_correo', { p_correo: correo });
    if (lookupError) {
      console.error('No se pudo revisar la cuenta de autenticación:', lookupError.message);
      return respuesta({ error: 'No se pudo revisar la cuenta de autenticación.' }, 500);
    }

    let userId = authUserId as string | null;
    let createdAuthUser = false;
    if (userId && password) {
      return respuesta({
        error: 'Ese correo ya tiene una cuenta de Supabase. Omita password para vincular la cuenta existente.',
      }, 409);
    }
    if (!userId) {
      if (password.length < 8 || password.length > 128) {
        return respuesta({ error: 'La contraseña inicial debe tener entre 8 y 128 caracteres.' }, 400);
      }
      const { data: created, error: createError } = await adminClient.auth.admin.createUser({
        email: correo,
        password,
        email_confirm: true,
        user_metadata: { full_name: nombre },
      });
      if (createError || !created.user) {
        console.error('No se pudo crear la cuenta de autenticación:', createError?.message);
        return respuesta({ error: createError?.message || 'No se pudo crear la cuenta de acceso.' }, 400);
      }
      userId = created.user.id;
      createdAuthUser = true;
    }

    const { data: usuario, error: insertError } = await adminClient
      .from('inc_usuarios')
      .insert({
        id: userId,
        empresa_id: empresaId,
        sucursal_id: sucursalId,
        nombre,
        correo,
        rol,
        activo,
      })
      .select('id, empresa_id, sucursal_id, nombre, correo, rol, activo, puede_gestionar_incidentes, creado_en')
      .single();

    if (insertError) {
      if (createdAuthUser) {
        const { error: cleanupError } = await adminClient.auth.admin.deleteUser(userId);
        if (cleanupError) console.error('No se pudo retirar la cuenta creada tras el error:', cleanupError.message);
      }
      console.error('No se pudo crear la membresía móvil:', insertError.message);
      return respuesta({ error: `No se pudo crear el usuario móvil: ${insertError.message}` }, 400);
    }

    return respuesta({ usuario });
  } catch (error) {
    console.error('Error inesperado en incident-create-user:', error);
    return respuesta({ error: 'Ocurrió un error al crear el usuario móvil.' }, 500);
  }
});
