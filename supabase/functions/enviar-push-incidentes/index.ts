import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type FirebaseServiceAccount = {
  client_email: string;
  private_key: string;
  project_id: string;
};

type PendingNotification = {
  id: string;
  incidente_id: string;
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

function compararSecreto(actual: string, esperado: string) {
  let diferencia = actual.length ^ esperado.length;
  const longitud = Math.max(actual.length, esperado.length);
  for (let i = 0; i < longitud; i++) {
    diferencia |= (actual.charCodeAt(i) || 0) ^ (esperado.charCodeAt(i) || 0);
  }
  return diferencia === 0;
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
    await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      privateKey,
      new TextEncoder().encode(unsignedToken),
    ),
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

  const tokenData: { access_token?: unknown } = await response.json();
  if (typeof tokenData.access_token !== 'string') {
    throw new Error('Firebase no devolvió un token de acceso válido.');
  }
  return tokenData.access_token;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respuesta({ error: 'Método no permitido.' }, 405);

  const cronSecret = Deno.env.get('INCIDENT_PUSH_CRON_SECRET');
  if (!cronSecret || !compararSecreto(request.headers.get('x-cron-secret') || '', cronSecret)) {
    return respuesta({ error: 'No autorizado.' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const accountJson = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (!supabaseUrl || !serviceRoleKey || !accountJson) {
    return respuesta({ error: 'Falta configuración de servidor para el envío push.' }, 500);
  }

  let account: FirebaseServiceAccount;
  try {
    account = JSON.parse(accountJson) as FirebaseServiceAccount;
  } catch {
    return respuesta({ error: 'La credencial de Firebase del servidor no es JSON válido.' }, 500);
  }
  if (!account.client_email || !account.private_key || !account.project_id) {
    return respuesta({ error: 'La credencial de Firebase del servidor está incompleta.' }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  try {
    const { data: pending, error: pendingError } = await adminClient
      .from('inc_notificaciones')
      .select('id, incidente_id, usuario_id, titulo, mensaje, tipo')
      .is('enviada_en', null)
      .order('creada_en', { ascending: true })
      .limit(100);
    if (pendingError) {
      console.error('No se pudieron consultar notificaciones pendientes:', pendingError.message);
      return respuesta({ error: 'No se pudieron consultar las notificaciones pendientes.' }, 500);
    }

    if (!pending?.length) {
      return respuesta({ procesadas: 0, entregadas: 0, pendientes: 0 });
    }

    const accessToken = await obtenerTokenFirebase(account);
    let delivered = 0;
    let failed = 0;

    for (const notification of pending as PendingNotification[]) {
      const { data: tokens, error: tokenError } = await adminClient
        .from('inc_push_tokens')
        .select('id, token')
        .eq('usuario_id', notification.usuario_id);

      if (tokenError) {
        console.error('No se pudieron consultar tokens FCM:', tokenError.message);
        const { error } = await adminClient
          .from('inc_notificaciones')
          .update({ error_envio: 'No se pudieron consultar los dispositivos.' })
          .eq('id', notification.id);
        if (error) console.error('No se pudo registrar el error de entrega:', error.message);
        failed++;
        continue;
      }

      if (!tokens?.length) {
        const { error } = await adminClient
          .from('inc_notificaciones')
          .update({ error_envio: 'El usuario no tiene dispositivos registrados.' })
          .eq('id', notification.id);
        if (error) console.error('No se pudo registrar el estado sin dispositivos:', error.message);
        failed++;
        continue;
      }

      let deliveredToDevice = 0;
      let failedDevices = 0;
      for (const device of tokens) {
        try {
          const response = await fetch(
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
                    incidente_id: notification.incidente_id,
                    tipo: notification.tipo,
                  },
                },
              }),
            },
          );
          if (response.ok) deliveredToDevice++;
          else failedDevices++;
        } catch (error) {
          console.error('Fallo de red al enviar una notificación FCM:', error);
          failedDevices++;
        }
      }

      if (deliveredToDevice > 0) {
        const { error } = await adminClient
          .from('inc_notificaciones')
          .update({
            enviada_en: new Date().toISOString(),
            error_envio: failedDevices > 0
              ? `Entrega parcial: ${failedDevices} dispositivo(s) no respondieron.`
              : null,
          })
          .eq('id', notification.id)
          .is('enviada_en', null);
        if (error) {
          console.error('No se pudo marcar la notificación como enviada:', error.message);
          failed++;
        } else {
          delivered++;
        }
      } else {
        const { error } = await adminClient
          .from('inc_notificaciones')
          .update({ error_envio: 'Firebase no aceptó el envío a los dispositivos registrados.' })
          .eq('id', notification.id)
          .is('enviada_en', null);
        if (error) console.error('No se pudo registrar el error de entrega:', error.message);
        failed++;
      }
    }

    return respuesta({
      procesadas: pending.length,
      entregadas: delivered,
      pendientes: failed,
    });
  } catch (error) {
    console.error('Error inesperado en enviar-push-incidentes:', error);
    return respuesta({ error: 'Ocurrió un error al enviar las notificaciones pendientes.' }, 500);
  }
});
