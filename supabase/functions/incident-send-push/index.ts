import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type FirebaseServiceAccount = {
  client_email: string;
  private_key: string;
  project_id: string;
};

type QueuedNotification = {
  id: string;
  usuario_id: string;
  titulo: string;
  mensaje: string;
  tipo: string;
};

function respuesta(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function base64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function encodeJson(value: unknown) {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

async function obtenerTokenFirebase(account: FirebaseServiceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = encodeJson({ alg: 'RS256', typ: 'JWT' });
  const claims = encodeJson({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  });
  const unsignedToken = `${header}.${claims}`;
  const privateKeyDer = Uint8Array.from(
    atob(account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '')),
    (character) => character.charCodeAt(0),
  );
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    privateKeyDer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(unsignedToken)),
  );
  const assertion = `${unsignedToken}.${base64Url(signature)}`;

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) throw new Error('No se pudo obtener el token de acceso de Firebase.');

  const tokenData = await response.json();
  if (typeof tokenData.access_token !== 'string') {
    throw new Error('La respuesta de autenticación de Firebase no contiene un token.');
  }
  return tokenData.access_token as string;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respuesta({ error: 'Método no permitido.' }, 405);

  const authorization = request.headers.get('Authorization');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const accountJson = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!authorization) return respuesta({ error: 'Sesión no autenticada.' }, 401);
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !accountJson) {
    return respuesta({ error: 'Falta configuración de servidor para el envío push.' }, 500);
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

    let payload: Record<string, unknown>;
    try {
      payload = await request.json();
    } catch {
      return respuesta({ error: 'La información enviada no es válida.' }, 400);
    }

    const incidenteId = String(payload.incidente_id || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(incidenteId)) {
      return respuesta({ error: 'Debe indicar un incidente válido.' }, 400);
    }

    const { data: incidente, error: incidenteError } = await actorClient
      .from('inc_incidentes')
      .select('id')
      .eq('id', incidenteId)
      .maybeSingle();
    if (incidenteError) {
      console.error('No se pudo validar el acceso al incidente:', incidenteError.message);
      return respuesta({ error: 'No se pudo validar el acceso al incidente.' }, 500);
    }
    if (!incidente) return respuesta({ error: 'No tiene acceso a este incidente.' }, 403);

    let account: FirebaseServiceAccount;
    try {
      account = JSON.parse(accountJson) as FirebaseServiceAccount;
    } catch {
      return respuesta({ error: 'La credencial de Firebase del servidor no es válida.' }, 500);
    }
    if (!account.client_email || !account.private_key || !account.project_id) {
      return respuesta({ error: 'La credencial de Firebase del servidor está incompleta.' }, 500);
    }

    const { data: pending, error: pendingError } = await adminClient
      .from('inc_notificaciones')
      .select('id, usuario_id, titulo, mensaje, tipo')
      .eq('incidente_id', incidenteId)
      .is('enviada_en', null)
      .order('creada_en', { ascending: true })
      .limit(100);
    if (pendingError) {
      console.error('No se pudieron consultar las notificaciones pendientes:', pendingError.message);
      return respuesta({ error: 'No se pudieron consultar las notificaciones pendientes.' }, 500);
    }
    if (!pending?.length) return respuesta({ entregadas: 0, pendientes: 0 });

    const accessToken = await obtenerTokenFirebase(account);
    let delivered = 0;
    let pendingCount = 0;

    for (const notification of pending as QueuedNotification[]) {
      const { data: tokens, error: tokenError } = await adminClient
        .from('inc_push_tokens')
        .select('id, token')
        .eq('usuario_id', notification.usuario_id);
      if (tokenError) {
        console.error('No se pudieron consultar tokens FCM:', tokenError.message);
        const { error: updateError } = await adminClient
          .from('inc_notificaciones')
          .update({ error_envio: 'No se pudieron consultar los dispositivos.' })
          .eq('id', notification.id);
        if (updateError) console.error('No se pudo registrar el error de entrega:', updateError.message);
        pendingCount++;
        continue;
      }

      if (!tokens?.length) {
        const { error: updateError } = await adminClient
          .from('inc_notificaciones')
          .update({ error_envio: 'El usuario no tiene dispositivos registrados.' })
          .eq('id', notification.id);
        if (updateError) console.error('No se pudo registrar el estado sin dispositivos:', updateError.message);
        pendingCount++;
        continue;
      }

      let tokenDelivered = 0;
      let tokenFailed = 0;
      for (const device of tokens) {
        const fcmResponse = await fetch(
          `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: device.token,
                notification: {
                  title: notification.titulo,
                  body: notification.mensaje,
                },
                data: {
                  incidente_id: incidenteId,
                  tipo: notification.tipo,
                },
              },
            }),
          },
        );

        if (fcmResponse.ok) {
          tokenDelivered++;
          continue;
        }

        tokenFailed++;
        if (fcmResponse.status === 404) {
          const { error: deleteTokenError } = await adminClient
            .from('inc_push_tokens')
            .delete()
            .eq('id', device.id);
          if (deleteTokenError) {
            console.error('No se pudo retirar un token FCM inválido:', deleteTokenError.message);
          }
        }
      }

      if (tokenDelivered > 0) {
        const { error: updateError } = await adminClient
          .from('inc_notificaciones')
          .update({
            enviada_en: new Date().toISOString(),
            error_envio: tokenFailed ? `Entrega parcial: ${tokenFailed} dispositivo(s) no respondieron.` : null,
          })
          .eq('id', notification.id);
        if (updateError) {
          console.error('No se pudo marcar la notificación como enviada:', updateError.message);
          pendingCount++;
        } else {
          delivered++;
        }
      } else {
        const { error: updateError } = await adminClient
          .from('inc_notificaciones')
          .update({ error_envio: 'Firebase no aceptó el envío a los dispositivos registrados.' })
          .eq('id', notification.id);
        if (updateError) console.error('No se pudo registrar el error de entrega:', updateError.message);
        pendingCount++;
      }
    }

    return respuesta({ entregadas: delivered, pendientes: pendingCount });
  } catch (error) {
    console.error('Error inesperado en incident-send-push:', error);
    return respuesta({ error: 'Ocurrió un error al enviar las notificaciones.' }, 500);
  }
});
