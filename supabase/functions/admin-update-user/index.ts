// Edge Function: actualizar un colaborador y sincronizar su correo de acceso.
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

  const { data: actorData, error: actorError } = await actorClient.auth.getUser();
  if (actorError || !actorData.user) return respuesta({ error: 'La sesión ya no es válida.' }, 401);

  const { data: actorProfile, error: roleError } = await actorClient
    .from('perfiles')
    .select('activo, usuario_roles!usuario_roles_usuario_id_fkey(roles(codigo))')
    .eq('id', actorData.user.id)
    .eq('activo', true)
    .maybeSingle();
  const actorRoles = actorProfile?.usuario_roles || [];
  const isGeneralManager = actorRoles.some((relation) => relation.roles?.codigo === 'gerente_general');
  if (roleError || !actorProfile || !isGeneralManager) {
    return respuesta({ error: 'Solo Gerencia General puede administrar colaboradores.' }, 403);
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
  const email = String(payload.email || '').trim().toLowerCase();
  const dni = String(payload.dni || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    return respuesta({ error: 'El colaborador indicado no es válido.' }, 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150) {
    return respuesta({ error: 'Ingresa un correo institucional válido de hasta 150 caracteres.' }, 400);
  }
  if (!/^\d{8}$/.test(dni)) {
    return respuesta({ error: 'El DNI debe contener exactamente 8 dígitos.' }, 400);
  }

  const [
    { data: perfilDuplicado, error: profileCheckError },
    { data: dniDuplicado, error: dniCheckError },
    { data: mobileDuplicado, error: mobileCheckError },
  ] =
    await Promise.all([
      adminClient.from('perfiles').select('id').eq('email', email).neq('id', userId).maybeSingle(),
      adminClient.from('perfiles').select('id').eq('dni', dni).neq('id', userId).maybeSingle(),
      adminClient.from('inc_usuarios').select('id').eq('correo', email).neq('id', userId).maybeSingle(),
    ]);
  if (profileCheckError || dniCheckError || mobileCheckError) {
    console.error(
      'No se pudo validar la disponibilidad de los datos:',
      profileCheckError?.message || dniCheckError?.message || mobileCheckError?.message
    );
    return respuesta({ error: 'No se pudo validar si el correo y el DNI están disponibles.' }, 500);
  }
  if (perfilDuplicado || mobileDuplicado || dniDuplicado) {
    return respuesta({ error: 'Ese correo o DNI ya está asociado a otro colaborador.' }, 409);
  }

  const { data: authTarget, error: authLookupError } = await adminClient.auth.admin.getUserById(userId);
  if (authLookupError || !authTarget.user) {
    console.error('No se pudo consultar la cuenta de acceso del colaborador:', authLookupError?.message);
    return respuesta({ error: 'No se encontró la cuenta de acceso del colaborador.' }, 404);
  }

  const emailAnterior = authTarget.user.email || '';
  const debeActualizarAuth = emailAnterior.trim().toLowerCase() !== email;
  if (debeActualizarAuth) {
    const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(userId, {
      email,
      email_confirm: true,
    });
    if (authUpdateError) {
      return respuesta({ error: `No se pudo actualizar el correo de acceso: ${authUpdateError.message}` }, 400);
    }
  }

  const { error: updateError } = await actorClient.rpc(
    'rpc_actualizar_usuario_y_roles_incidentapp_con_areas_y_datos',
    {
      p_usuario_id: userId,
      p_nombre_completo: payload.nombre_completo,
      p_dni: dni,
      p_cargo: payload.cargo,
      p_telefono: payload.telefono,
      p_activo: payload.activo,
      p_roles_codigos: payload.roles_codigos,
      p_tipo_colaborador: payload.tipo_colaborador,
      p_areas_codigos: payload.areas_codigos,
      p_gestionar_incidentapp: payload.gestionar_incidentapp,
      p_incidentapp_activo: payload.incidentapp_activo,
      p_rol_incidentapp: payload.rol_incidentapp,
      p_empresa_id: payload.empresa_id,
      p_sucursal_id: payload.sucursal_id,
      p_puede_gestionar_incidentes: payload.puede_gestionar_incidentes,
      p_email: email,
    }
  );
  if (updateError) {
    if (debeActualizarAuth) {
      const { error: rollbackError } = await adminClient.auth.admin.updateUserById(userId, {
        email: emailAnterior,
        email_confirm: true,
      });
      if (rollbackError) {
        console.error('Falló la reversión del correo de acceso tras el error de guardado:', rollbackError.message);
        return respuesta({
          error: 'No se guardaron los datos del colaborador y no se pudo revertir su correo de acceso. Contacta al administrador.',
        }, 500);
      }
    }
    return respuesta({ error: updateError.message }, 400);
  }

  return respuesta({ actualizado: true });
});
