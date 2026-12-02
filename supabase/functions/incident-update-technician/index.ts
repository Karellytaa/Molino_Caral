// Edge Function: actualizar un usuario técnico de IncidentApp.
// La service_role solo existe en el entorno de Supabase, nunca en el navegador.
// @ts-nocheck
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

  const { data: authData, error: authError } = await actorClient.auth.getUser();
  if (authError || !authData.user) return respuesta({ error: 'La sesión ya no es válida.' }, 401);

  const { data: actor, error: actorError } = await actorClient
    .from('inc_usuarios')
    .select('id, rol, empresa_id, sucursal_id, activo')
    .eq('id', authData.user.id)
    .maybeSingle();
  if (actorError) {
    console.error('No se pudo validar el rol móvil del actor:', actorError.message);
    return respuesta({ error: 'No se pudo validar el permiso para editar técnicos.' }, 500);
  }
  if (!actor?.activo || !['ADMIN_GLOBAL', 'ADMIN_EMPRESA'].includes(actor.rol)) {
    return respuesta({ error: 'Solo un administrador activo de IncidentApp puede editar técnicos.' }, 403);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return respuesta({ error: 'La información enviada no es válida.' }, 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return respuesta({ error: 'La información enviada no es válida.' }, 400);
  }

  const userId = String(payload.usuario_id || '').trim();
  const nombre = String(payload.nombre || '').trim();
  const correo = String(payload.correo || '').trim().toLowerCase();
  const empresaIdSolicitada = String(payload.empresa_id || '').trim();
  const sucursalIdSolicitada = String(payload.sucursal_id || '').trim();
  const password = payload.password === undefined || payload.password === '' ? undefined : payload.password;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    return respuesta({ error: 'El usuario técnico indicado no es válido.' }, 400);
  }
  if (nombre.length < 3 || nombre.length > 150
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || correo.length > 150) {
    return respuesta({ error: 'Ingresa un nombre y un correo válidos.' }, 400);
  }
  if (typeof payload.activo !== 'boolean') {
    return respuesta({ error: 'El estado del técnico debe ser activo o inactivo.' }, 400);
  }
  if (password !== undefined
      && (typeof password !== 'string' || password.length < 8 || password.length > 128)) {
    return respuesta({ error: 'La nueva contraseña debe tener entre 8 y 128 caracteres.' }, 400);
  }

  const { data: tecnico, error: tecnicoError } = await adminClient
    .from('inc_usuarios')
    .select('id, nombre, correo, empresa_id, sucursal_id, activo')
    .eq('id', userId)
    .eq('rol', 'TECNICO')
    .maybeSingle();
  if (tecnicoError) {
    console.error('No se pudo consultar el usuario técnico:', tecnicoError.message);
    return respuesta({ error: 'No se pudo consultar el usuario técnico.' }, 500);
  }
  if (!tecnico) return respuesta({ error: 'No se encontró el usuario técnico.' }, 404);

  const empresaId = actor.rol === 'ADMIN_GLOBAL' ? empresaIdSolicitada : actor.empresa_id;
  const sucursalId = sucursalIdSolicitada;
  if (!empresaId || !sucursalId
      || (actor.rol === 'ADMIN_EMPRESA'
        && empresaIdSolicitada !== actor.empresa_id)) {
    return respuesta({ error: 'No puedes asignar el técnico fuera de tu empresa.' }, 403);
  }
  if (actor.rol === 'ADMIN_EMPRESA'
      && tecnico.empresa_id !== actor.empresa_id) {
    return respuesta({ error: 'No puedes editar técnicos de otra empresa.' }, 403);
  }

  const [{ data: empresa, error: empresaError }, { data: sucursal, error: sucursalError }] =
    await Promise.all([
      adminClient.from('inc_empresas').select('id').eq('id', empresaId).eq('estado', 'Activa').maybeSingle(),
      adminClient.from('inc_sucursales').select('id').eq('id', sucursalId).eq('empresa_id', empresaId).eq('activa', true).maybeSingle(),
    ]);
  if (empresaError || sucursalError) {
    console.error('No se pudo validar la empresa o sucursal:', empresaError?.message || sucursalError?.message);
    return respuesta({ error: 'No se pudo validar la empresa y sucursal.' }, 500);
  }
  if (!empresa || !sucursal) {
    return respuesta({ error: 'La empresa o sucursal no existe o está inactiva.' }, 400);
  }

  const { data: correoDuplicado, error: correoError } = await adminClient
    .from('inc_usuarios')
    .select('id')
    .eq('correo', correo)
    .neq('id', userId)
    .maybeSingle();
  if (correoError) {
    console.error('No se pudo comprobar el correo del técnico:', correoError.message);
    return respuesta({ error: 'No se pudo validar si el correo está disponible.' }, 500);
  }
  if (correoDuplicado) return respuesta({ error: 'Ese correo ya pertenece a otro usuario móvil.' }, 409);

  const { data: authTarget, error: authLookupError } = await adminClient.auth.admin.getUserById(userId);
  if (authLookupError || !authTarget.user) {
    console.error('No se pudo consultar la cuenta de acceso del técnico:', authLookupError?.message);
    return respuesta({ error: 'No se encontró la cuenta de acceso del técnico.' }, 404);
  }

  const emailAnterior = authTarget.user.email || '';
  const metadataAnterior = authTarget.user.user_metadata || {};
  const emailCambiado = emailAnterior.trim().toLowerCase() !== correo;
  const metadataNuevo = { ...metadataAnterior, full_name: nombre };
  const metadataCambiado = metadataAnterior.full_name !== nombre;
  const { data: actualizado, error: updateError } = await adminClient
    .from('inc_usuarios')
    .update({
      nombre,
      correo,
      empresa_id: empresaId,
      sucursal_id: sucursalId,
      activo: payload.activo,
      actualizado_en: new Date().toISOString(),
    })
    .eq('id', userId)
    .eq('rol', 'TECNICO')
    .select('id')
    .maybeSingle();
  if (updateError || !actualizado) {
    console.error('No se pudieron guardar los datos del técnico:', updateError?.message || 'usuario no encontrado');
    return respuesta({ error: 'No se pudieron guardar los datos del técnico móvil.' }, 400);
  }

  if (emailCambiado || metadataCambiado || password !== undefined) {
    const cambiosAuth: Record<string, unknown> = {};
    if (emailCambiado) {
      cambiosAuth.email = correo;
      cambiosAuth.email_confirm = true;
    }
    if (metadataCambiado) cambiosAuth.user_metadata = metadataNuevo;
    if (password !== undefined) cambiosAuth.password = password;

    const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(userId, cambiosAuth);
    if (authUpdateError) {
      const { error: rollbackError } = await adminClient
        .from('inc_usuarios')
        .update({
          nombre: tecnico.nombre,
          correo: tecnico.correo,
          empresa_id: tecnico.empresa_id,
          sucursal_id: tecnico.sucursal_id,
          activo: tecnico.activo,
          actualizado_en: new Date().toISOString(),
        })
        .eq('id', userId)
        .eq('rol', 'TECNICO');
      if (rollbackError) {
        console.error('Falló la reversión de los datos del técnico tras el error de Auth:', rollbackError.message);
        return respuesta({
          error: 'No se pudo actualizar la contraseña o los datos de acceso y falló la reversión de los datos del técnico. Contacta al administrador.',
        }, 500);
      }
      return respuesta({ error: `No se pudieron actualizar los datos de acceso: ${authUpdateError.message}` }, 400);
    }
  }

  return respuesta({ actualizado: true });
});
