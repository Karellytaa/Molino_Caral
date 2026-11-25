import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function respuesta(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function parseCoordinate(value: unknown, minimum: number, maximum: number): number | null | undefined {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
    return null;
  }
  const coordinate = Number(value);
  return Number.isFinite(coordinate) && coordinate >= minimum && coordinate <= maximum
    ? coordinate
    : undefined;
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
      .select('id, rol, activo')
      .eq('id', authData.user.id)
      .maybeSingle();
    if (actorError) {
      console.error('No se pudo validar el rol móvil del actor:', actorError.message);
      return respuesta({ error: 'No se pudo validar el permiso para crear empresas.' }, 500);
    }
    if (!actor?.activo || actor.rol !== 'ADMIN_GLOBAL') {
      return respuesta({ error: 'Solo el administrador global de IncidentApp puede crear empresas.' }, 403);
    }

    let payload: Record<string, unknown>;
    try {
      payload = await request.json();
    } catch {
      return respuesta({ error: 'La información enviada no es válida.' }, 400);
    }

    const nombre = String(payload.nombre || '').trim();
    const ruc = String(payload.ruc || '').trim() || null;
    const correoContacto = String(payload.correo_contacto || '').trim().toLowerCase() || null;
    const telefono = String(payload.telefono || '').trim() || null;
    const sucursalNombre = String(payload.sucursal_nombre || '').trim();
    const sucursalDireccion = String(payload.sucursal_direccion || '').trim() || null;
    const sucursalLatitud = parseCoordinate(payload.sucursal_latitud, -90, 90);
    const sucursalLongitud = parseCoordinate(payload.sucursal_longitud, -180, 180);
    const adminNombre = String(payload.admin_nombre || '').trim();
    const adminCorreo = String(payload.admin_correo || '').trim().toLowerCase();
    const adminPassword = typeof payload.admin_password === 'string' ? payload.admin_password : '';

    if (!nombre || nombre.length > 150) {
      return respuesta({ error: 'El nombre de la empresa es obligatorio y no debe exceder 150 caracteres.' }, 400);
    }
    if (!sucursalNombre || sucursalNombre.length > 150 || (sucursalDireccion && sucursalDireccion.length > 255)) {
      return respuesta({ error: 'Indique una sucursal inicial válida para el administrador de la empresa.' }, 400);
    }
    if (sucursalLatitud === undefined || sucursalLongitud === undefined) {
      return respuesta({ error: 'Las coordenadas de la sucursal inicial no son válidas.' }, 400);
    }
    if (ruc && !/^\d{11}$/.test(ruc)) return respuesta({ error: 'El RUC debe contener 11 dígitos.' }, 400);
    if (correoContacto && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoContacto) || correoContacto.length > 150)) {
      return respuesta({ error: 'El correo de contacto no es válido.' }, 400);
    }
    if (telefono && telefono.length > 30) return respuesta({ error: 'El teléfono supera 30 caracteres.' }, 400);
    if (!adminNombre || adminNombre.length > 150
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminCorreo)
        || adminCorreo.length > 150) {
      return respuesta({ error: 'Ingrese nombre y correo válidos para el administrador de la empresa.' }, 400);
    }

    const { data: miembroExistente, error: miembroError } = await adminClient
      .from('inc_usuarios')
      .select('id')
      .eq('correo', adminCorreo)
      .maybeSingle();
    if (miembroError) {
      console.error('No se pudo revisar la membresía móvil:', miembroError.message);
      return respuesta({ error: 'No se pudo revisar el correo del administrador.' }, 500);
    }
    if (miembroExistente) return respuesta({ error: 'El correo ya pertenece a un usuario de IncidentApp.' }, 409);

    const { data: existingAuthUserId, error: lookupError } = await adminClient
      .rpc('inc_buscar_auth_por_correo', { p_correo: adminCorreo });
    if (lookupError) {
      console.error('No se pudo revisar la cuenta de autenticación:', lookupError.message);
      return respuesta({ error: 'No se pudo revisar la cuenta de autenticación.' }, 500);
    }
    if (existingAuthUserId && adminPassword) {
      return respuesta({
        error: 'Ese correo ya tiene una cuenta de Supabase. Omita admin_password para vincular la cuenta existente.',
      }, 409);
    }
    if (!existingAuthUserId && (adminPassword.length < 8 || adminPassword.length > 128)) {
      return respuesta({ error: 'La contraseña inicial debe tener entre 8 y 128 caracteres.' }, 400);
    }

    const { data: empresa, error: companyError } = await adminClient
      .from('inc_empresas')
      .insert({
        nombre,
        ruc,
        correo_contacto: correoContacto,
        telefono,
        estado: 'Activa',
      })
      .select('id, nombre, ruc, correo_contacto, telefono, estado, creado_en')
      .single();
    if (companyError || !empresa) {
      if (companyError?.code === '23505') {
        return respuesta({ error: 'Ya existe una empresa con ese nombre o RUC.' }, 409);
      }
      console.error('No se pudo crear la empresa:', companyError?.message);
      return respuesta({ error: 'No se pudo crear la empresa.' }, 400);
    }

    const { data: sucursal, error: branchError } = await adminClient
      .from('inc_sucursales')
      .insert({
        empresa_id: empresa.id,
        nombre: sucursalNombre,
        direccion: sucursalDireccion,
        latitud: sucursalLatitud,
        longitud: sucursalLongitud,
        activa: true,
      })
      .select('id, empresa_id, nombre, direccion, latitud, longitud, activa, creado_en')
      .single();
    if (branchError || !sucursal) {
      const { error: companyCleanupError } = await adminClient.from('inc_empresas').delete().eq('id', empresa.id);
      if (companyCleanupError) console.error('No se pudo retirar la empresa tras el error de sucursal:', companyCleanupError.message);
      console.error('No se pudo crear la sucursal inicial:', branchError?.message);
      return respuesta({ error: 'No se pudo crear la sucursal inicial de la empresa.' }, 400);
    }

    let adminUserId = existingAuthUserId as string | null;
    let createdAuthUser = false;
    if (!adminUserId) {
      const { data: created, error: createError } = await adminClient.auth.admin.createUser({
        email: adminCorreo,
        password: adminPassword,
        email_confirm: true,
        user_metadata: { full_name: adminNombre },
      });
      if (createError || !created.user) {
        const { error: branchCleanupError } = await adminClient.from('inc_sucursales').delete().eq('id', sucursal.id);
        if (branchCleanupError) console.error('No se pudo retirar la sucursal tras el error:', branchCleanupError.message);
        const { error: cleanupError } = await adminClient.from('inc_empresas').delete().eq('id', empresa.id);
        if (cleanupError) console.error('No se pudo retirar la empresa tras el error:', cleanupError.message);
        if (createError?.message.toLowerCase().includes('already')) {
          return respuesta({ error: 'El correo ya tiene una cuenta de Supabase; vuelva a intentarlo sin contraseña.' }, 409);
        }
        console.error('No se pudo crear la cuenta del administrador:', createError?.message);
        return respuesta({ error: createError?.message || 'No se pudo crear la cuenta del administrador.' }, 400);
      }
      adminUserId = created.user.id;
      createdAuthUser = true;
    }

    const { data: administrador, error: membershipError } = await adminClient
      .from('inc_usuarios')
      .insert({
        id: adminUserId,
        empresa_id: empresa.id,
        sucursal_id: sucursal.id,
        nombre: adminNombre,
        correo: adminCorreo,
        rol: 'ADMIN_EMPRESA',
        activo: true,
      })
      .select('id, empresa_id, sucursal_id, nombre, correo, rol, activo, puede_gestionar_incidentes, creado_en')
      .single();

    if (membershipError || !administrador) {
      if (createdAuthUser && adminUserId) {
        const { error: authCleanupError } = await adminClient.auth.admin.deleteUser(adminUserId);
        if (authCleanupError) console.error('No se pudo retirar la cuenta creada tras el error:', authCleanupError.message);
      }
      const { error: branchCleanupError } = await adminClient.from('inc_sucursales').delete().eq('id', sucursal.id);
      if (branchCleanupError) console.error('No se pudo retirar la sucursal tras el error:', branchCleanupError.message);
      const { error: companyCleanupError } = await adminClient.from('inc_empresas').delete().eq('id', empresa.id);
      if (companyCleanupError) console.error('No se pudo retirar la empresa tras el error:', companyCleanupError.message);
      console.error('No se pudo crear la membresía del administrador:', membershipError?.message);
      return respuesta({ error: 'No se pudo crear el administrador de la empresa.' }, 400);
    }

    return respuesta({ empresa, sucursal, administrador });
  } catch (error) {
    console.error('Error inesperado en incident-create-company:', error);
    return respuesta({ error: 'Ocurrió un error al crear la empresa.' }, 500);
  }
});
