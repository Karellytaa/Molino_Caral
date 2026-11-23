# Backend de IncidentApp

Este backend vive en el mismo proyecto Supabase que el ERP, pero usa tablas y roles `inc_*` independientes. Los roles ERP no se convierten en roles móviles. IF-02 ofrece dos altas: “Nuevo Colaborador” crea el perfil ERP y una cuenta IncidentApp compartiendo correo y contraseña, para los roles móviles `ADMIN_EMPRESA` o `EMPLEADO`; “Nuevo usuario móvil (Técnico)” crea únicamente una cuenta IncidentApp `TECNICO`, sin perfil ERP. La autorización móvil existente sigue dependiendo de `inc_usuarios`; la migración 17 agrega a empleados un permiso opcional de gestión de incidentes y expone sus áreas ERP autorizadas sin sustituir el rol móvil.

Para registrar colaboradores con acceso móvil desde IF-02, aplica las migraciones 13 y 14 y despliega la versión actualizada de la Edge Function `admin-create-user`. Quien realiza el alta debe tener `gerente_general` en el ERP y un rol móvil administrador activo (`ADMIN_GLOBAL` o `ADMIN_EMPRESA`); ninguno de esos permisos se hereda del otro. Un administrador de empresa solo puede crear técnicos y empleados de su propia sucursal. El rol `ADMIN_GLOBAL` no se puede asignar ni cambiar desde el formulario y debe aprovisionarse mediante el procedimiento de esta guía. IF-02 sí puede administrar el estado de una cuenta `ADMIN_GLOBAL` existente conservando su rol y su ámbito global. Para habilitar el alta independiente de técnicos, despliega también `incident-create-user` en el mismo proyecto Supabase configurado por el ERP: `supabase functions deploy incident-create-user --project-ref gudmhcdznkgtxqwwvzpw`.

Desde la edición del colaborador, IF-02 permite activar o desactivar su acceso móvil independientemente del acceso ERP. La primera activación crea `inc_usuarios` enlazado al mismo usuario de Supabase Auth y requiere seleccionar rol, empresa y sucursal; se reutilizan las credenciales existentes y nunca se almacena la contraseña en texto plano. Aplica las migraciones `16_incidentapp_collaborator_access.sql`, `17_incidentapp_incident_management_permission.sql` y `18_incidentapp_global_admin_erp_access.sql` para habilitar estas operaciones y los permisos.

El permiso `inc_usuarios.puede_gestionar_incidentes` tiene valor predeterminado `FALSE`. `inc_perfil_usuario_actual()` devuelve el valor, `rol_movil`, `roles_erp` y `areas_autorizadas` calculadas desde `usuario_roles`: `gerente_operaciones` → `OPERACIONES`, `gerente_comercial` → `COMERCIAL`, `gerente_finanzas` → `FINANZAS`, y `gerente_general` → las tres áreas. `operario` no recibe áreas de gestión. El booleano por sí solo no amplía el alcance. Esta migración no cambia la autorización de las RPC existentes; la gestión por empleados requiere una fase posterior de cambios y validación del backend móvil.

Si una versión anterior creó el perfil ERP pero no confirmó la cuenta móvil, despliega la función actualizada antes de procesar nuevas altas. La función verifica las credenciales existentes y completa el alta móvil solo cuando los datos y roles coinciden; no sobrescribe cuentas con datos distintos.

Para conservar y gestionar el estado de lectura del historial de notificaciones de IncidentApp, aplica también `../migrations/15_incidentapp_notification_history.sql`. No crea otra tabla: agrega `leido` a `inc_notificaciones`; la cuenta destinataria puede alternar ese estado y las filas se conservan.

El módulo **Sedes** del ERP administra `inc_sucursales` con las políticas RLS de las migraciones 13 y 14. `ADMIN_GLOBAL` puede crear sedes y administrar todas; `ADMIN_EMPRESA` solo ve y modifica las sedes que administra. Las sedes se desactivan en vez de eliminarse para conservar las referencias de usuarios e incidentes.

Para implementar el cliente, consulta la [guía de integración para Android Studio](./ANDROID_STUDIO_INTEGRATION.md), que documenta autenticación, roles, endpoints, RPC, fotos, FCM y un prompt listo para la IA de Android Studio.

## Contexto de la aplicación e identidad visual

IncidentApp es la aplicación móvil complementaria del ERP Ligero Molino Caral S.A.C., con sede en Chongoyape, Lambayeque. Su propósito es reportar y dar seguimiento a incidentes operativos y de mantenimiento: registrar el problema, asociarlo a una empresa y sucursal, asignar técnicos, actualizar estados y consultar evidencias o notificaciones. El backend usa tablas y roles `inc_*` independientes, aunque comparte el proyecto Supabase con el ERP; no se deben heredar automáticamente los permisos `gerente_general` ni mezclar los roles de ambos sistemas.

La interfaz móvil debe conservar la identidad visual del ERP: una apariencia clara, operativa y legible, con verde como color principal y dorado como acento. La paleta existente en `src/index.css` es:

| Uso | Color |
| --- | --- |
| Verde principal y acciones primarias | `#197348` |
| Verde oscuro para estados hover | `#145A38` y `#0F472D` |
| Dorado para acentos e indicadores | `#F4B82E` |
| Fondo claro cálido | `#FFFDF7` |
| Fondo verde suave | `#EAF3EC` |
| Bordes verdes suaves | `#C9DED0` |
| Texto principal | `#26342C` |
| Texto secundario | `#496052` |
| Naranja para acciones destacadas | `#E85D04` |
| Fondo oscuro del tema nocturno | `#18251D` |

Usa el verde en botones principales y navegación activa; reserva el dorado y el naranja para destacar acciones o información, no como sustitutos de los colores semánticos de error o éxito. Mantén contraste suficiente para texto y controles. El ERP también usa `Plus Jakarta Sans` para encabezados, `DM Sans` para texto general y `JetBrains Mono` para datos técnicos; en Android se pueden usar alternativas equivalentes si esas fuentes no están disponibles.

## Preparación

1. Aplica en orden `../migrations/13_incidentapp_mobile_backend.sql`, `../migrations/14_incidentapp_company_admin_memberships.sql`, `../migrations/15_incidentapp_notification_history.sql`, `../migrations/16_incidentapp_collaborator_access.sql`, `../migrations/17_incidentapp_incident_management_permission.sql` y `../migrations/18_incidentapp_global_admin_erp_access.sql` en el proyecto Supabase compartido. Estas migraciones no se ejecutan automáticamente desde el repositorio.
2. Usa la cuenta existente del gerente general en Supabase Auth (no crees otra cuenta). Desde el SQL Editor, vincúlala como administrador global de IncidentApp:

   ```sql
   INSERT INTO public.inc_usuarios (id, nombre, correo, rol)
   SELECT id, 'Administrador global', LOWER(email), 'ADMIN_GLOBAL'
   FROM auth.users
   WHERE LOWER(email) = LOWER('correo-del-admin@example.com');
   ```

   El `correo-del-admin@example.com` es un marcador para reemplazar. No uses `ON CONFLICT` para convertir una membresía existente en administrador global. Esta asignación es independiente del rol ERP: `gerente_general` no se hereda automáticamente.
3. Para que esa misma cuenta también administre la Sede Chongoyape, asígnale esa sucursal en la tabla de membresías:

   ```sql
   INSERT INTO public.inc_admin_empresa_membresias (usuario_id, empresa_id, sucursal_id, creado_por)
   SELECT u.id, e.id, s.id, u.id
   FROM public.inc_usuarios u
   JOIN public.inc_empresas e ON LOWER(e.nombre) = LOWER('Molino CARAL')
   JOIN public.inc_sucursales s
     ON s.empresa_id = e.id
    AND LOWER(s.nombre) = LOWER('Sede Chongoyape')
    AND s.activa
   WHERE LOWER(u.correo) = LOWER('correo-del-admin@gmail.com')
     AND u.rol = 'ADMIN_GLOBAL'
     AND u.activo;
   ```

   Esta fila le da permisos de `ADMIN_EMPRESA` solo en la Sede Chongoyape; no cambia su rol principal `ADMIN_GLOBAL`. Los futuros administradores de empresa deben asignarse a una sucursal y solo administran esa sucursal.
4. Despliega las Edge Functions `admin-create-user` (versión actualizada para altas conjuntas ERP/IncidentApp), `incident-create-company`, `incident-create-user` e `incident-send-push`.
5. Configura `FIREBASE_SERVICE_ACCOUNT_JSON` como secreto de Edge Functions con el JSON de Firebase. No lo guardes en Git, Android ni en el frontend web.

La migración incluye el seed de `Molino CARAL` y `Sede Chongoyape`, con dirección `El Choloque 15890, Chongoyape 14620`, coordenadas aproximadas `-6.643, -79.388` y `creado_en` configurado al 1 de junio de 2015 (interpretando `01/06/2015` como DD/MM/AAAA).

## Permisos móviles

| Rol IncidentApp | Alcance |
| --- | --- |
| `ADMIN_GLOBAL` | Administra empresas y sucursales y puede crear usuarios; no ve incidentes salvo los propios o los de sucursales donde tenga una membresía `ADMIN_EMPRESA`. |
| `ADMIN_EMPRESA` | Administra usuarios, activos e incidentes de su sucursal asignada. Puede ser el rol principal de un usuario o una membresía adicional por sucursal. |
| `TECNICO` | Ve incidentes asignados, actualiza estados y comparte ubicación durante el trabajo. |
| `EMPLEADO` | Reporta incidentes y consulta los propios. |

Cualquier usuario móvil activo puede reportar. Para `ADMIN_GLOBAL`, la empresa y sucursal se envían explícitamente. Una membresía adicional de administrador de empresa habilita la gestión de incidentes de esa sucursal; el gerente global no obtiene por eso acceso a incidentes de otras sucursales.

## Operaciones principales

- Reportar: RPC `inc_crear_incidente` con `p_empresa_id`, `p_sucursal_id`, `p_titulo`, `p_descripcion`, `p_categoria`, `p_prioridad` y `p_activo_id` (puede ser `null`).
- Asignar técnico: RPC `inc_asignar_tecnico` con `p_incidente_id` y `p_tecnico_id`.
- Cambiar estado: RPC `inc_cambiar_estado` con `p_incidente_id`, `p_estado_nuevo` y `p_comentario`.
- Actualizar ubicación: RPC `inc_actualizar_ubicacion_tecnico` con `p_incidente_id`, `p_latitud`, `p_longitud` y `p_precision_m`.
- Registrar/quitar token push: RPC `inc_registrar_token_push` o `inc_eliminar_token_push`.
- Crear empresa, sucursal inicial y administrador de sucursal: Edge Function `incident-create-company`; requiere `sucursal_nombre` y acepta dirección/coordenadas opcionales. Para vincular una cuenta Auth ya existente, omite `admin_password`.
- Crear usuarios: Edge Function `incident-create-user`. Acepta `ADMIN_EMPRESA`, `TECNICO` (también `Técnico`) y `EMPLEADO`; todos requieren una sucursal activa. Un administrador de empresa solo puede crear técnicos y empleados de su sucursal. Para vincular una cuenta Auth existente, omite `password`.
- Modificar usuario: RPC `inc_actualizar_usuario` con `p_usuario_id`, `p_nombre`, `p_rol`, `p_sucursal_id` y `p_activo`. Acepta `TECNICO` o `Técnico` y valida que administradores de empresa, técnicos y empleados tengan una sucursal activa. Un administrador de empresa solo puede modificar usuarios de su sucursal. No permite desactivar ni cambiar el rol de un técnico con incidentes abiertos o en proceso. Modifica nombre, rol, sucursal y estado activo; no cambia correo ni contraseña.

Las lecturas de empresas, sucursales, usuarios, activos, incidentes e historial usan RLS. Las fotos son privadas: inserta primero su metadata en `inc_fotos_incidente` con una ruta `<incidente_uuid>/<archivo>`, y después sube el archivo a `incidente-fotos` con esa ruta. El servidor limita cada incidente a dos fotos.

Las RPC de crear/asignar/cambiar estado generan notificaciones pendientes. Después de una operación que pueda notificar, el cliente invoca `incident-send-push` con `{ "incidente_id": "<uuid>" }`; el envío requiere tokens FCM registrados y el secreto de Firebase configurado. Si ningún dispositivo recibe el mensaje, queda pendiente para reintento; las entregas parciales se registran en la notificación.
