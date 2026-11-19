# Contrato de integración Android — IncidentApp

## 1. Qué existe y qué falta desplegar

El backend de IncidentApp está implementado en este repositorio como:

- Tablas PostgreSQL `inc_*`, protegidas con RLS.
- RPC transaccionales (`/rest/v1/rpc/...`) para operaciones que no deben hacerse con un `INSERT` o `UPDATE` directo.
- Edge Functions HTTP para crear empresas, crear usuarios y enviar notificaciones FCM.
- Acceso PostgREST para lecturas y CRUD de sucursales/activos autorizado por RLS.

No son rutas Flask con los nombres `/api_...`; son contratos Supabase. Los archivos están en el repositorio, pero **la migración todavía debe aplicarse y las Edge Functions desplegarse** para que Android pueda usarlos en el proyecto remoto. El código Android no se encuentra en este repositorio y no se ha conectado todavía.

Antes de desarrollar contra estos endpoints:

1. Aplica en orden `../migrations/13_incidentapp_mobile_backend.sql`, `../migrations/14_incidentapp_company_admin_memberships.sql` y `../migrations/15_incidentapp_notification_history.sql`.
2. Despliega `incident-create-company`, `incident-create-user` e `incident-send-push`.
3. Configura `FIREBASE_SERVICE_ACCOUNT_JSON` como secreto del servidor de Edge Functions.
4. Crea y vincula la cuenta inicial `ADMIN_GLOBAL` siguiendo la sección de preparación de `README.md`.

La migración inserta inicialmente `Molino CARAL` y `Sede Chongoyape`. La sucursal tiene dirección `El Choloque 15890, Chongoyape 14620`, latitud `-6.643` y longitud `-79.388`.

## 2. Configuración de Supabase en Android

Estos son los valores actuales del proyecto compartido, tomados de `.env.example` del ERP:

```properties
SUPABASE_URL=https://gudmhcdznkgtxqwwvzpw.supabase.co
SUPABASE_ANON_KEY=sb_publishable_sM2YBdEGhfpT7qbr3cq5gw_UY2MA3oR
```

- `SUPABASE_URL`: URL del proyecto, disponible en Supabase → Project Settings → API.
- `SUPABASE_ANON_KEY`: es la **Publishable key** actual del proyecto. Si Supabase la rota, reemplázala por la nueva publishable key o por la clave pública heredada `anon`. No uses una clave `secret` ni `service_role`.
- Guarda estos valores en la configuración local ignorada por Git del proyecto Android (por ejemplo, `local.properties`) y expónlos a la app con el mecanismo de configuración que ya use su Gradle. No los dupliques en pantallas ni los escribas directamente en el código fuente.

La URL y la publishable/anon key son valores de cliente: pueden extraerse de una app distribuida y no son secretos. Para Supabase, Android no necesita otra clave: `apikey` usa esta clave pública y `Authorization` usa el access token de la sesión Auth, que gestiona el SDK. La seguridad depende de RLS y de las comprobaciones del servidor, no de ocultar la clave pública. **Nunca** incluyas `SUPABASE_SERVICE_ROLE_KEY`, claves `secret` ni contraseñas de administración en Android, `local.properties`, Git o el frontend. La configuración cliente de Firebase/FCM (`google-services.json`) la agregarás desde Android Studio; no la inventes ni la reemplaces con credenciales del servidor. `FIREBASE_SERVICE_ACCOUNT_JSON` es una credencial distinta, privada y exclusiva de las Edge Functions de Supabase; no va en Android.

## 3. Autenticación y sesión

IncidentApp usa **Supabase Auth**, no el JWT de Flask. El inicio de sesión móvil debe usar el correo y contraseña de Supabase Auth (por ejemplo, con `signInWithPassword` del SDK). Si se usa REST directamente, el endpoint es `POST {SUPABASE_URL}/auth/v1/token?grant_type=password`, con `apikey` y el body `{"email":"...","password":"..."}`.

Flujo obligatorio después del login:

1. Obtener el usuario autenticado de Supabase Auth; su `id` UUID es el identificador de la persona.
2. Consultar el RPC `inc_perfil_usuario_actual()` para cargar el perfil móvil y, cuando exista, `puede_gestionar_incidentes`, `roles_erp` y `areas_autorizadas`. La respuesta representa únicamente el perfil del usuario autenticado. También se puede consultar `public.inc_usuarios` por `id = authUser.id` para datos móviles como `id, nombre, correo, rol, empresa_id, sucursal_id, activo, puede_gestionar_incidentes`.
3. Consultar las membresías activas en `public.inc_admin_empresa_membresias` por `usuario_id = authUser.id`, solicitando `empresa_id, sucursal_id`. Cada fila concede permisos `ADMIN_EMPRESA` solo en esa sucursal; para el usuario descrito en README, esto habilita Sede Chongoyape además de su rol principal `ADMIN_GLOBAL`.
4. Si no existe el perfil móvil o `activo` es `false`, cerrar la sesión y mostrar que la cuenta no está habilitada para IncidentApp. La ausencia de filas adicionales en `inc_admin_empresa_membresias` no invalida otros roles.
5. Conservar en sesión el perfil y las sucursales donde tiene membresía de administrador. Los roles `ADMIN_GLOBAL` y `ADMIN_EMPRESA` conservan sus permisos actuales independientemente de `puede_gestionar_incidentes`. Para `EMPLEADO`, el booleano habilita la capacidad de gestión y `areas_autorizadas` limita las áreas que la interfaz debe ofrecer; `false` conserva el flujo de reporte y consulta de incidentes propios. No consultes directamente tablas ERP desde Android: consume los roles y áreas ya calculados por el RPC.
6. Dejar que el SDK renueve el access token. En llamadas REST manuales, cada petición autenticada debe llevar:

   ```text
   apikey: <SUPABASE_ANON_KEY>
   Authorization: Bearer <ACCESS_TOKEN_DE_LA_SESION>
   Content-Type: application/json
   ```

`SUPABASE_URL` y `SUPABASE_ANON_KEY` son configuración del cliente. La clave pública no reemplaza RLS. **Nunca incluir `SUPABASE_SERVICE_ROLE_KEY`, claves `secret`, contraseñas de servicio ni el JSON privado de Firebase en Android.**

Los usuarios y roles ERP (`perfiles`, `roles`, `usuario_roles`, como `gerente_general`) son distintos del rol móvil. Una misma cuenta Auth puede utilizarse en ERP y Android, pero solo tendrá acceso móvil si existe su fila en `inc_usuarios`. La cuenta del gerente general se vincula explícitamente como `ADMIN_GLOBAL`; ese rol ERP no se copia ni se hereda automáticamente. Para un usuario móvil `EMPLEADO`, el permiso opcional `puede_gestionar_incidentes` se combina con `areas_autorizadas` de `inc_perfil_usuario_actual()`, calculadas desde sus roles ERP. La tabla `inc_admin_empresa_membresias` permite además asignar permisos administrativos por sucursal sin cambiar el rol principal.

El RPC `inc_perfil_usuario_actual()` devuelve un objeto JSON o `null`:

```json
{
  "id": "uuid",
  "nombre": "Nombre del colaborador",
  "correo": "colaborador@example.com",
  "rol_movil": "EMPLEADO",
  "empresa_id": "uuid",
  "sucursal_id": "uuid",
  "activo": true,
  "puede_gestionar_incidentes": true,
  "roles_erp": ["gerente_operaciones"],
  "areas_autorizadas": ["OPERACIONES"]
}
```

`areas_autorizadas` se calcula con esta correspondencia: `gerente_operaciones` → `OPERACIONES`, `gerente_comercial` → `COMERCIAL`, `gerente_finanzas` → `FINANZAS`, `gerente_general` → las tres. Los roles ERP se combinan si hay más de uno. El operario no recibe áreas de gestión. El permiso no otorga por sí solo acceso a todas las áreas ni cambia el rol móvil.

### Roles y pantallas

| `inc_usuarios.rol` | Comportamiento esperado en Android |
| --- | --- |
| `ADMIN_GLOBAL` | Administra empresas y sucursales y puede crear usuarios. Ve sus propios incidentes y los de las sucursales donde tenga una membresía `ADMIN_EMPRESA`; no obtiene lectura global de incidentes. Al reportar debe seleccionar empresa y sucursal. |
| `ADMIN_EMPRESA` | Administra usuarios, activos e incidentes de la sucursal asignada. Puede ser rol principal o membresía adicional de un usuario global; en ambos casos el permiso queda limitado a esa sucursal. |
| `TECNICO` | Puede reportar; consulta incidentes asignados, cambia estados permitidos y comparte ubicación mientras trabaja en un incidente `En proceso`. |
| `EMPLEADO` | Puede reportar y consultar sus propios incidentes. Si `puede_gestionar_incidentes` es `true`, la interfaz puede ofrecer funciones de gestión solo para `areas_autorizadas`; si es `false`, mantiene el flujo de empleado. |

El servidor vuelve a validar cada acción. La migración 17 agrega el dato y la consulta de perfil, pero no cambia las RPC de asignación/cambio de estado ni las políticas RLS; por ello, no se debe presentar la gestión de empleados autorizados como funcional hasta implementar y verificar la autorización equivalente en el backend. Ocultar pantallas por rol mejora la experiencia, pero **no sustituye** esa autorización del servidor.

## 4. Convenciones de API

- Los IDs de empresas, sucursales, usuarios móviles, activos e incidentes son UUID. En Kotlin pueden representarse como `String` o como `UUID`; no son los `INT` del esquema MySQL antiguo.
- Las fechas se reciben como timestamps ISO-8601 con zona horaria.
- Para el SDK Kotlin, usa las operaciones PostgREST RPC y Edge Functions disponibles en la versión que ya tenga el proyecto Android; revisa su firma real antes de codificar. El SDK debe adjuntar la sesión activa. Si se usa HTTP directo:
  - RPC: `POST {SUPABASE_URL}/rest/v1/rpc/{nombre}`
  - Tablas: `{SUPABASE_URL}/rest/v1/{tabla}`
  - Edge Function: `POST {SUPABASE_URL}/functions/v1/{nombre}`
  - Fotos: usar el SDK Storage con el bucket `incidente-fotos`.
- Las llamadas de tabla usan PostgREST y RLS. Un `GET` puede responder correctamente con una lista vacía cuando RLS oculta filas; no interpretar eso como prueba de que una acción de escritura se completó. Los errores RPC/PostgREST no usan la respuesta Flask `{code, data, msge}`; revisar el error estándar del SDK (`code`, `message`, `details`, `hint`) y no convertir un error en lista vacía o éxito.

## 5. Lecturas y operaciones directas protegidas por RLS

Las lecturas se pueden hacer con el SDK PostgREST o `GET /rest/v1/{tabla}?select=...`. Filtrar por empresa/sucursal en la app ayuda al rendimiento; la autorización real la impone RLS.

| Tabla | Acceso móvil |
| --- | --- |
| `inc_empresas` | Usuario consulta su empresa; `ADMIN_GLOBAL` consulta todas. |
| `inc_sucursales` | `ADMIN_GLOBAL` consulta y gestiona todas; usuarios de empresa consultan sucursales de su empresa y `ADMIN_EMPRESA` solo administra la asignada. Solo `ADMIN_GLOBAL` crea sucursales. |
| `inc_usuarios` | Usuario consulta su perfil; `ADMIN_GLOBAL` consulta todos y `ADMIN_EMPRESA` solo usuarios de su sucursal. La creación se hace por Edge Function y la modificación por RPC, no con `insert`/`update` directo. |
| `inc_admin_empresa_membresias` | Usuario consulta sus membresías por sucursal; `ADMIN_GLOBAL` consulta todas. Solo personal autorizado en Supabase administra estas asignaciones. |
| `inc_activos_ti` | Personal consulta activos de su sucursal; `ADMIN_EMPRESA` administra solo los activos de la suya. Se recomienda cambiar `estado` a `Retirado` en vez de eliminar un activo usado. |
| `inc_incidentes` | Solicitante consulta los propios, técnico los asignados y `ADMIN_EMPRESA` los de su sucursal. No hacer `insert` ni `update` directo: usar RPC. |
| `inc_historial_estados` | Solo el historial de incidentes que el usuario puede consultar. Se genera desde las RPC. |
| `inc_fotos_incidente` | Metadata de fotos de incidentes accesibles para el usuario. |
| `inc_ubicaciones_tecnicos` | Técnico consulta su fila; administrador ve ubicaciones compartidas recientes (menos de 2 minutos) de técnicos de su sucursal asignados a incidentes `En proceso`. |
| `inc_notificaciones` | Usuario consulta sus notificaciones; administrador de empresa consulta las de su sucursal. Cada destinatario puede actualizar solo el estado de lectura de sus propias notificaciones. |
| `inc_push_tokens` | Consultar propios tokens. Para registrar/eliminar usa las RPC indicadas abajo. |

### Crear o modificar sucursales y activos

No hay Edge Function separada para sucursales o activos: se usa CRUD PostgREST, siempre con la sesión autorizada. `ADMIN_GLOBAL` crea sucursales; un administrador de empresa solo puede editar su sucursal asignada y administrar activos dentro de ella.

- `POST /rest/v1/inc_sucursales`: solo `ADMIN_GLOBAL`; `empresa_id`, `nombre`; opcionales `direccion`, `latitud`, `longitud`, `activa`.
- `PATCH /rest/v1/inc_sucursales?id=eq.<uuid>`: `ADMIN_GLOBAL` o administrador de esa sucursal; campos permitidos por RLS.
- `DELETE /rest/v1/inc_sucursales?id=eq.<uuid>`: `ADMIN_GLOBAL` o administrador de esa sucursal, pero puede ser rechazado si usuarios, activos, membresías o incidentes todavía la referencian.
- `POST /rest/v1/inc_activos_ti`: `empresa_id`, `sucursal_id`, `codigo_qr`, `nombre`, `tipo`; opcionales `marca`, `modelo`, `numero_serie`, `estado`.
- `PATCH /rest/v1/inc_activos_ti?id=eq.<uuid>`: actualizar activo dentro del ámbito autorizado.

`codigo_qr` es único. Para `inc_activos_ti.estado` se admiten `Activo`, `Inactivo`, `En reparación` y `Retirado`.

Consultas habituales (siempre con `apikey` y el access token del usuario):

```text
POST /rest/v1/rpc/inc_perfil_usuario_actual  body: {}
GET /rest/v1/inc_usuarios?id=eq.<auth-user-uuid>&select=id,nombre,correo,rol,empresa_id,sucursal_id,activo,puede_gestionar_incidentes
GET /rest/v1/inc_admin_empresa_membresias?usuario_id=eq.<auth-user-uuid>&activo=eq.true&select=empresa_id,sucursal_id,activo
GET /rest/v1/inc_empresas?select=id,nombre,estado
GET /rest/v1/inc_sucursales?empresa_id=eq.<empresa-uuid>&activa=eq.true&select=id,nombre,direccion,latitud,longitud
GET /rest/v1/inc_usuarios?empresa_id=eq.<empresa-uuid>&sucursal_id=eq.<sucursal-uuid>&rol=eq.TECNICO&activo=eq.true&select=id,nombre,correo
GET /rest/v1/inc_activos_ti?sucursal_id=eq.<sucursal-uuid>&select=id,codigo_qr,nombre,tipo,marca,modelo,estado
GET /rest/v1/inc_incidentes?select=*&order=fecha_registro.desc
GET /rest/v1/inc_historial_estados?incidente_id=eq.<incidente-uuid>&select=*&order=creado_en.asc
GET /rest/v1/inc_fotos_incidente?incidente_id=eq.<incidente-uuid>&select=id,ruta_archivo,subido_por,creado_en
GET /rest/v1/inc_ubicaciones_tecnicos?select=tecnico_id,incidente_id,latitud,longitud,precision_m,fecha_actualizacion&compartiendo=eq.true
GET /rest/v1/inc_notificaciones?select=id,incidente_id,tipo,titulo,mensaje,creada_en,enviada_en,leido&order=creada_en.desc
```

Para marcar una notificación propia como leída o no leída, usa la sesión autenticada y actualiza únicamente `leido`:

```text
PATCH /rest/v1/inc_notificaciones?id=eq.<notificacion-uuid>&usuario_id=eq.<auth-user-uuid>
Prefer: return=representation
Content-Type: application/json

{"leido": true}
```

Envía `false` para volver a marcarla como no leída. La migración 15 habilita este campo; no se deben borrar filas para limpiar el historial. RLS y los permisos de columna impiden que el usuario actualice notificaciones de otra persona o campos distintos de `leido`.

RLS aplica además los límites por usuario/rol; por ejemplo, el filtro de incidentes puede omitirse sin revelar filas no autorizadas, aunque se recomienda filtrar para paginar y reducir datos. `ADMIN_GLOBAL` puede usar la gestión global de empresas; las vistas y acciones de incidentes como `ADMIN_EMPRESA` solo se habilitan para las sucursales devueltas por `inc_admin_empresa_membresias` (además de los incidentes propios). No codificar UUIDs en la app.

## 6. Edge Functions

Todas requieren una sesión válida en el header Authorization. Aunque `verify_jwt` está desactivado en la configuración de estas funciones, cada función valida manualmente el token con Supabase Auth y vuelve a comprobar el rol. Al invocarlas desde el SDK, conserva la sesión iniciada.

### Crear empresa y su primer administrador

`POST /functions/v1/incident-create-company` — solo `ADMIN_GLOBAL`.

```json
{
  "nombre": "Empresa Ejemplo",
  "ruc": "12345678901",
  "correo_contacto": "contacto@example.com",
  "telefono": "999999999",
  "sucursal_nombre": "Sede Principal",
  "sucursal_direccion": "Dirección de la sucursal",
  "sucursal_latitud": -6.643,
  "sucursal_longitud": -79.388,
  "admin_nombre": "Nombre Administrador",
  "admin_correo": "admin@example.com",
  "admin_password": "solo-para-una-cuenta-nueva"
}
```

`sucursal_nombre` es obligatorio; dirección y coordenadas pueden omitirse. La función crea la sucursal inicial y asigna al administrador a ella. `ruc`, `correo_contacto` y `telefono` pueden omitirse o enviarse vacíos. `admin_password` es obligatorio (8–128 caracteres) si el correo no tiene una cuenta Auth. Si ya existe una cuenta Supabase sin perfil en `inc_usuarios`, **omitir** `admin_password`; se vinculará esa cuenta sin cambiar su contraseña. Si ya tiene perfil móvil, esta función responde conflicto; no crea una segunda membresía. La función devuelve `{ "empresa": {...}, "sucursal": {...}, "administrador": {...} }`.

### Crear usuario móvil

`POST /functions/v1/incident-create-user` — `ADMIN_GLOBAL` o `ADMIN_EMPRESA`.

```json
{
  "nombre": "Nombre Técnico",
  "correo": "tecnico@example.com",
  "password": "solo-para-una-cuenta-nueva",
  "rol": "TECNICO",
  "empresa_id": "<uuid-empresa>",
  "sucursal_id": "<uuid-sucursal>",
  "activo": true
}
```

- Roles admitidos: `ADMIN_EMPRESA`, `TECNICO` (también acepta `Técnico`) y `EMPLEADO`.
- `ADMIN_EMPRESA`, `TECNICO` y `EMPLEADO` requieren una sucursal activa; el rol de administrador de empresa queda limitado a esa sucursal.
- `ADMIN_GLOBAL` debe indicar `empresa_id` y `sucursal_id`. Un `ADMIN_EMPRESA` queda ligado a su empresa y sucursal; puede omitir esos campos o enviar sus mismos IDs, pero no seleccionar otra sucursal.
- Un `ADMIN_EMPRESA` solo puede crear `TECNICO` y `EMPLEADO` de su sucursal. Solo `ADMIN_GLOBAL` puede crear otro `ADMIN_EMPRESA` e indicar su sucursal.
- `ADMIN_GLOBAL` no se crea por esta función: se habilita manualmente como cuenta inicial, para evitar autoasignaciones de privilegios.
- Para una cuenta Auth nueva, `password` es obligatorio (8–128 caracteres). Si el correo ya existe en Supabase Auth, omitir `password` para vincular esa cuenta existente. Una cuenta que ya tenga membresía `inc_usuarios` no se duplica.

Devuelve `{ "usuario": {...} }`. Posibles errores HTTP: `400` datos inválidos, `401` sesión inválida, `403` rol/ámbito no autorizado, `404` empresa o sucursal inactiva/inexistente y `409` correo duplicado o conflicto de cuenta.

### Enviar notificaciones push pendientes

`POST /functions/v1/incident-send-push`

```json
{ "incidente_id": "<uuid-incidente>" }
```

Devuelve `{ "entregadas": n, "pendientes": n }`. El usuario llamador debe poder consultar el incidente. La función envía los mensajes pendientes de ese incidente usando FCM; el JSON privado de Firebase vive solo en `FIREBASE_SERVICE_ACCOUNT_JSON` del servidor.

Las RPC de reportar, asignar y cambiar estado ponen mensajes en cola, pero **no invocan esta Edge Function automáticamente**. Android debe llamarla después de que una de esas RPC termine correctamente. Si no hay tokens o no se entrega ningún mensaje, queda pendiente para intentar nuevamente; las entregas parciales se registran pero no se reintentan automáticamente.

## 7. RPC de incidentes y usuarios

Invoca cada función con el método RPC del módulo PostgREST del SDK Kotlin instalado, enviando un objeto JSON con los nombres exactos que aparecen aquí. La forma Kotlin del objeto puede variar según la versión del SDK.

Ejemplo HTTP directo para reportar: `POST {SUPABASE_URL}/rest/v1/rpc/inc_crear_incidente`, con los headers de la sección 3 y el JSON de parámetros que aparece abajo.

### Reportar incidente

`inc_crear_incidente` devuelve el UUID del incidente.

```json
{
  "p_empresa_id": "<uuid>",
  "p_sucursal_id": "<uuid>",
  "p_titulo": "Sin conexión a la red",
  "p_descripcion": "El equipo no puede acceder a internet.",
  "p_categoria": "Red",
  "p_prioridad": "Media",
  "p_activo_id": null
}
```

Categorías admitidas: `Red`, `Hardware`, `Software`, `Acceso`, `Impresora`, `Otro`. Prioridades: `Alta`, `Media`, `Baja`. Cualquier usuario móvil activo puede reportar. Empleado, técnico y administrador de empresa usan la sucursal asignada; administrador global debe seleccionar empresa y sucursal. El activo, si se envía, debe pertenecer a la misma empresa y sucursal. La RPC inicia el estado `Abierto`, crea historial y pone notificaciones para los administradores de esa sucursal.

### Asignar técnico

`inc_asignar_tecnico` — solo administradores de esa sucursal, ya sea por rol principal `ADMIN_EMPRESA` o por una membresía activa en `inc_admin_empresa_membresias`; devuelve `void` en éxito.

```json
{
  "p_incidente_id": "<uuid-incidente>",
  "p_tecnico_id": "<uuid-auth-del-tecnico>"
}
```

El técnico debe estar activo, tener rol `TECNICO` y pertenecer a la misma empresa y sucursal. No se asignan incidentes `Resuelto` o `Cerrado`. La RPC encola notificaciones para el técnico y el solicitante.

### Cambiar estado

`inc_cambiar_estado` — técnico asignado o administrador de la sucursal del incidente (rol principal o membresía activa); devuelve `void`.

```json
{
  "p_incidente_id": "<uuid-incidente>",
  "p_estado_nuevo": "En proceso",
  "p_comentario": "Estoy revisando el equipo."
}
```

El comentario es obligatorio. Técnico: solo `En proceso` o `Resuelto`, y solo incidentes asignados a su usuario. Administrador de empresa: `Abierto`, `En proceso`, `Resuelto` o `Cerrado`, sujeto a estas reglas: un incidente `Cerrado` solo puede reabrirse a `Abierto`; uno `Resuelto` puede cerrarse o reabrirse. La RPC actualiza historial/resolución, detiene el seguimiento al salir de `En proceso` y encola notificaciones.

### Modificar usuario

`inc_actualizar_usuario` — `ADMIN_GLOBAL` o `ADMIN_EMPRESA` de la sucursal del usuario; devuelve `void`.

```json
{
  "p_usuario_id": "<uuid-auth-del-usuario>",
  "p_nombre": "Nombre actualizado",
  "p_rol": "Técnico",
  "p_sucursal_id": "<uuid-sucursal-activa>",
  "p_activo": true
}
```

También acepta `p_rol: "TECNICO"`. Los roles de destino permitidos son `ADMIN_EMPRESA`, `TECNICO` y `EMPLEADO`; todos requieren `p_sucursal_id` activa de la empresa del usuario. Un administrador de empresa solo puede modificar usuarios de su sucursal y no puede crear otro administrador de empresa. No se puede modificar un `ADMIN_GLOBAL` desde esta RPC ni desactivar/cambiar de rol a un técnico que tenga incidentes `Abierto` o `En proceso`. Esta operación cambia nombre, rol, sucursal y activo; **no cambia correo ni contraseña**.

### Ubicación del técnico

`inc_actualizar_ubicacion_tecnico` — técnico asignado a un incidente `En proceso`; devuelve `void`.

```json
{
  "p_incidente_id": "<uuid-incidente>",
  "p_latitud": -6.643,
  "p_longitud": -79.388,
  "p_precision_m": 12.5
}
```

Se conserva una ubicación actual por técnico. El administrador solo la ve si se actualizó en los últimos dos minutos y el incidente sigue `En proceso`. Android debe solicitar el permiso de ubicación y compartirla únicamente durante el trabajo activo; si deja de actualizarse, no se considera vigente.

### Tokens FCM

- Registrar/actualizar: `inc_registrar_token_push` con `{ "p_token": "<token-fcm>", "p_plataforma": "android" }`; devuelve UUID del registro.
- Eliminar al cerrar sesión: `inc_eliminar_token_push` con `{ "p_token": "<token-fcm>" }`.

Registrar después del login y cuando Firebase indique que el token cambió. Antes de cerrar sesión, intentar eliminarlo mientras todavía haya sesión. La app no debe enviar notificaciones directamente a FCM.

## 8. Fotos de incidentes

Bucket privado: `incidente-fotos`; máximo 5 MiB por archivo; MIME admitidos `image/jpeg`, `image/png`, `image/webp`; máximo dos filas de metadata por incidente.

1. Después de crear el incidente, construir una ruta única: `<incidente_uuid>/<uuid-archivo>.jpg` (usar extensión acorde al MIME).
2. Insertar primero una fila en `inc_fotos_incidente` con `empresa_id`, `incidente_id`, `ruta_archivo` y `subido_por = auth.uid()`.
3. Subir los bytes con Storage SDK a `incidente-fotos` en exactamente esa ruta, sin `upsert`.
4. Para mostrar la imagen, generar una URL firmada del bucket privado; no crear URLs públicas.

El orden importa: la política de Storage exige que exista primero la metadata creada por el mismo usuario. Si la subida falla por red, conservar la ruta. Si se perdió la respuesta y no se sabe si el archivo alcanzó a subirse, comprobar primero en Storage si esa ruta ya existe; no usar `upsert`.

## 9. Errores y UX

- `401`: sesión vencida/no válida; renovar sesión con Auth o pedir login.
- `403`: el rol o su empresa/sucursal no permite la acción.
- `400`: validación, estado, límite de fotos o integridad de datos.
- `404`: empresa/sucursal/inactivo inexistente en Edge Functions.
- `409`: duplicado o conflicto de cuenta al crear usuario/empresa.
- `500`: configuración o error del servidor; mostrar error, no fingir éxito.

Los RPC pueden devolver errores de PostgreSQL/PostgREST. Mostrar mensajes útiles al usuario, registrar detalles técnicos sin contraseñas/tokens, y actualizar las pantallas recargando los registros luego de una operación exitosa.

Los códigos HTTP anteriores describen principalmente Auth y Edge Functions. Una excepción SQL de RPC normalmente llega como error PostgREST con su mensaje/código PostgreSQL; una lectura bloqueada por RLS puede llegar como lista vacía. La app debe diferenciar esos casos.

## 10. Instrucción para pegar en la IA de Android Studio

```text
Integra este proyecto Android con el backend Supabase de IncidentApp usando
el contrato del archivo ANDROID_STUDIO_INTEGRATION.md. Antes de cambiar código,
inspecciona la arquitectura y las dependencias Android existentes y reutiliza
sus patrones; no agregues una segunda implementación del SDK sin necesidad.

Requisitos:
1. Usa Supabase Auth email/contraseña. Mantén sesión/renovación con el SDK.
   Tras login consulta inc_perfil_usuario_actual() y las membresías activas en
   inc_admin_empresa_membresias; rechaza perfiles inexistentes o inactivos.
   Conserva rol_movil, puede_gestionar_incidentes, roles_erp y
   areas_autorizadas devueltos por el RPC. No consultes directamente tablas
   perfiles/roles/usuario_roles del ERP.
2. Usa los valores actuales de SUPABASE_URL y SUPABASE_ANON_KEY indicados en
   la sección 2. Configúralos con el mecanismo local/Gradle del proyecto y
   consúmelos desde la configuración de la app; no los escribas en pantallas
   ni los dupliques en código fuente. No se requiere otra clave de Supabase.
   Nunca incluyas SUPABASE_SERVICE_ROLE_KEY ni claves secret. No configures
   Firebase ni agregues google-services.json: eso lo configuraré desde
   Android Studio. No solicites ni incluyas FIREBASE_SERVICE_ACCOUNT_JSON,
   que es una credencial privada exclusiva del backend.
3. Implementa repositorios para el perfil, empresas/sucursales, usuarios,
   activos, incidentes, historial, fotos, ubicación y FCM, usando los nombres
   de tablas/RPC/Edge Functions y los parámetros exactos de esta guía.
4. Usa RLS como autorización real; adapta navegación y pantallas al rol
   principal, al alcance de las membresías y, para EMPLEADO, a
   puede_gestionar_incidentes + areas_autorizadas. Los roles administrativos
   móviles conservan sus permisos aunque el booleano sea false.
   ADMIN_GLOBAL no obtiene acceso
   global a incidentes: solo a los propios y a los de empresas donde tenga
   membresía de administrador. No confíes solo en esconder controles.
5. Crear usuarios va por incident-create-user; crear empresa por
   incident-create-company. El rol técnico se envía como TECNICO (también se
   acepta Técnico). Modificar usuarios va por inc_actualizar_usuario; no uses
   UPDATE directo sobre inc_usuarios.
6. Reportar, asignar, cambiar estado, registrar ubicación y tokens FCM usa
   las RPC indicadas. Incidentes no se insertan/actualizan directamente.
7. Las fotos se registran en metadata antes de subir al bucket privado.
   Notificaciones requieren llamar incident-send-push después de las RPC que
   generan mensajes pendientes. Ubicación solo mientras el técnico trabaja
   en un incidente En proceso y con permiso del usuario.
8. Maneja estados de carga, errores 401/403/400, conflictos y falta de perfil;
   nunca conviertas errores en éxito ni en listas vacías silenciosas.
9. Añade pruebas para autenticación, permisos por rol, reportar, asignar,
   cambios de estado y errores de red usando los patrones de pruebas existentes.
10. La migración 17 solo expone el permiso y las áreas; las RPC actuales aún
    no autorizan la gestión por EMPLEADO. No simules éxito: identifica las
    operaciones que rechaza el backend y documenta qué cambios del servidor
    son necesarios antes de habilitar asignación, reasignación o supervisión.
No cambies la interfaz del ERP ni mezcles sus roles o tablas con IncidentApp.
```
