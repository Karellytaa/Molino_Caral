import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-push-webhook-secret',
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
  tipo: string;
  titulo: string;
  mensaje: string;
  push_intentos: number;
  push_reclamo_id: string;
};

type FcmError = {
  error?: {
    status?: string;
    details?: Array<{ errorCode?: string }>;
  };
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
  if (!response.ok) throw new Error('Firebase rechazó la autenticación del servidor.');

  const tokenData: { access_token?: unknown } = await response.json();
  if (typeof tokenData.access_token !== 'string') {
    throw new Error('Firebase no devolvió un token de acceso válido.');
  }
  return tokenData.access_token;
}

async function leerErrorFcm(response: Response): Promise<FcmError | null> {
  try {
    return await response.json() as FcmError;
  } catch {
    return null;
  }
}

function tokenFcmInvalido(status: number, body: FcmError | null) {
  const error = body?.error;
  return error?.status === 'UNREGISTERED'
    || error?.status === 'INVALID_ARGUMENT'
    || (status === 404 && error?.details?.some((detail) => detail.errorCode === 'UNREGISTERED') === true)
    || (status === 400 && error?.details?.some((detail) => detail.errorCode === 'INVALID_ARGUMENT') === true);
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respuesta({ error: 'Método no permitido.' }, 405);

  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const webhookSecret = Deno.env.get('PUSH_WEBHOOK_SECRET');
  const authorization = request.headers.get('Authorization') || '';
  const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const apiKey = request.headers.get('apikey') || '';
  const suppliedWebhookSecret = request.headers.get('x-push-webhook-secret') || '';
  const serviceRoleAuthorized = !!serviceRoleKey
    && (compararSecreto(bearer, serviceRoleKey) || compararSecreto(apiKey, serviceRoleKey));
  const webhookAuthorized = !!webhookSecret
    && compararSecreto(suppliedWebhookSecret, webhookSecret);

  if (!serviceRoleAuthorized && !webhookAuthorized) {
    return respuesta({ error: 'No autorizado.' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const accountJson = Deno.env.get('FIREBASE_SERVICE_ACCOUNT');
  if (!supabaseUrl || !serviceRoleKey || !accountJson) {
    return respuesta({ error: 'Falta configuración de servidor para el envío push.' }, 500);
  }

  let account: FirebaseServiceAccount;
  try {
    const parsed: unknown = JSON.parse(accountJson);
    if (!parsed || typeof parsed !== 'object') throw new Error('JSON de Firebase inválido.');
    const candidate = parsed as Record<string, unknown>;
    if (typeof candidate.client_email !== 'string'
        || typeof candidate.private_key !== 'string'
        || typeof candidate.project_id !== 'string') {
      return respuesta({ error: 'La credencial de Firebase del servidor está incompleta.' }, 500);
    }
    account = {
      client_email: candidate.client_email,
      private_key: candidate.private_key,
      project_id: candidate.project_id,
    };
  } catch {
    return respuesta({ error: 'La credencial de Firebase del servidor no es JSON válido.' }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  try {
    const { data: pending, error: claimError } = await adminClient
      .rpc('inc_reclamar_notificaciones_push', { p_limite: 50 });
    if (claimError) {
      console.error('No se pudieron reclamar notificaciones push:', claimError.message);
      return respuesta({ error: 'No se pudieron reclamar las notificaciones pendientes.' }, 500);
    }

    const notifications = (pending || []) as PendingNotification[];
    if (!notifications.length) {
      return respuesta({ procesadas: 0, entregadas: 0, pendientes: 0 });
    }

    let accessToken: string;
    try {
      accessToken = await obtenerTokenFirebase(account);
    } catch (error) {
      console.error('No se pudo autenticar con Firebase:', error);
      let failed = 0;
      for (const notification of notifications) {
        const { data: finalized, error } = await adminClient.rpc(
          'inc_finalizar_notificacion_push',
          {
            p_notificacion_id: notification.id,
            p_reclamo_id: notification.push_reclamo_id,
            p_enviada: false,
            p_error: 'No se pudo autenticar con Firebase.',
          },
        );
        if (error || !finalized) {
          console.error('No se pudo registrar el fallo de autenticación FCM:', error?.message);
        }
        failed++;
      }
      return respuesta({ procesadas: notifications.length, entregadas: 0, pendientes: failed }, 502);
    }

    let delivered = 0;
    let failed = 0;

    for (const notification of notifications) {
      const { data: tokens, error: tokenError } = await adminClient
        .from('inc_push_tokens')
        .select('id, token')
        .eq('usuario_id', notification.usuario_id);

      if (tokenError) {
        console.error('No se pudieron consultar tokens FCM:', tokenError.message);
        const { data: finalized, error } = await adminClient.rpc(
          'inc_finalizar_notificacion_push',
          {
            p_notificacion_id: notification.id,
            p_reclamo_id: notification.push_reclamo_id,
            p_enviada: false,
            p_error: 'No se pudieron consultar los dispositivos.',
          },
        );
        if (error || !finalized) console.error('No se pudo liberar la notificación reclamada:', error?.message);
        failed++;
        continue;
      }

      if (!tokens?.length) {
        const { data: finalized, error } = await adminClient.rpc(
          'inc_finalizar_notificacion_push',
          {
            p_notificacion_id: notification.id,
            p_reclamo_id: notification.push_reclamo_id,
            p_enviada: false,
            p_error: 'El usuario no tiene dispositivos registrados.',
          },
        );
        if (error || !finalized) console.error('No se pudo liberar la notificación reclamada:', error?.message);
        failed++;
        continue;
      }

      let deliveredToDevice = 0;
      let failedDevices = 0;
      const failureReasons = new Set<string>();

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
                  android: {
                    notification: { channel_id: 'incidentes' },
                  },
                },
              }),
            },
          );

          if (response.ok) {
            deliveredToDevice++;
            continue;
          }

          const body = await leerErrorFcm(response);
          if (tokenFcmInvalido(response.status, body)) {
            const { error: deleteError } = await adminClient
              .from('inc_push_tokens')
              .delete()
              .eq('id', device.id);
            if (deleteError) {
              console.error('No se pudo eliminar un token FCM inválido:', deleteError.message);
            }
          }
          failureReasons.add(body?.error?.status || `HTTP_${response.status}`);
          failedDevices++;
        } catch (error) {
          console.error('Fallo de red al enviar una notificación FCM:', error);
          failureReasons.add('FALLO_DE_RED');
          failedDevices++;
        }
      }

      const sent = deliveredToDevice > 0;
      const errorMessage = sent
        ? failedDevices > 0
          ? `Entrega parcial: ${failedDevices} dispositivo(s) fallaron (${Array.from(failureReasons).join(', ')}).`
          : null
        : `Firebase rechazó el envío a todos los dispositivos (${Array.from(failureReasons).join(', ')}).`;
      const { data: finalized, error: finalizeError } = await adminClient.rpc(
        'inc_finalizar_notificacion_push',
        {
          p_notificacion_id: notification.id,
          p_reclamo_id: notification.push_reclamo_id,
          p_enviada: sent,
          p_error: errorMessage,
        },
      );

      if (finalizeError || !finalized) {
        console.error('No se pudo finalizar la notificación push:', finalizeError?.message);
        failed++;
      } else if (sent) {
        delivered++;
      } else {
        failed++;
      }
    }

    return respuesta({
      procesadas: notifications.length,
      entregadas: delivered,
      pendientes: failed,
    });
  } catch (error) {
    console.error('Error inesperado en enviar-push-incidentes:', error);
    return respuesta({ error: 'Ocurrió un error al enviar las notificaciones pendientes.' }, 500);
  }
});
