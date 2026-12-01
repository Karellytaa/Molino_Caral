# Backend de IncidentApp

Este backend vive en el mismo proyecto Supabase que el ERP, pero usa tablas y roles `inc_*` independientes. Los roles ERP no se convierten en roles móviles. IF-02 ofrece dos altas: “Nuevo Colaborador” crea el perfil ERP y una cuenta IncidentApp compartiendo correo y contraseña, para los roles móviles `ADMIN_EMPRESA` o `EMPLEADO`; “Nuevo usuario móvil (Técnico)” crea únicamente una cuenta IncidentApp `TECNICO`, sin perfil ERP. El área asignada en IF-02 es el área organizacional del colaborador dentro del ERP; IncidentApp reutiliza esta asignación para delimitar dónde reporta un empleado y qué incidentes puede gestionar un gerente de área. La migración 31 agrega el catálogo jerárquico de áreas, la asignación de una o varias áreas a cada colaborador y las categorías por área. El rol móvil `EMPLEADO` sigue siendo independiente de ser gerente de área.

Para registrar colaboradores con acceso móvil desde IF-02, aplica las migraciones 13 y 14 y despliega la versión actualizada de la Edge Function `admin-create-user`. Quien realiza el alta debe tener `gerente_general` en el ERP y un rol móvil administrador activo (`ADMIN_GLOBAL` o `ADMIN_EMPRESA`); ninguno de esos permisos se hereda del otro. Un administrador de empresa solo puede crear técnicos y empleados de su propia sucursal. El rol `ADMIN_GLOBAL` no se puede asignar ni cambiar desde el formulario y debe aprovisionarse mediante el procedimiento de esta guía. IF-02 sí puede administrar el estado de una cuenta `ADMIN_GLOBAL` existente conservando su rol y su ámbito global. Para habilitar el alta independiente de técnicos, despliega también `incident-create-user` en el mismo proyecto Supabase configurado por el ERP: `supabase functions deploy incident-create-user --project-ref gudmhcdznkgtxqwwvzpw`.

Desde la edición del colaborador, IF-02 permite activar o desactivar su acceso móvil independientemente del acceso ERP. La primera activación crea `inc_usuarios` enlazado al mismo usuario de Supabase Auth y requiere seleccionar rol, empresa y sucursal; se reutilizan las credenciales existentes y nunca se almacena la contraseña en texto plano. Aplica las migraciones `16_incidentapp_collaborator_access.sql`, `17_incidentapp_incident_management_permission.sql` y `18_incidentapp_global_admin_erp_access.sql` para habilitar estas operaciones y los permisos.

`inc_usuarios.puede_gestionar_incidentes` identifica a los gerentes/jefes de área de IncidentApp. Si está activo, el colaborador puede gestionar incidentes solo en las áreas asignadas en `perfil_areas` y dentro de su empresa y sucursal; la RPC y RLS vuelven a verificar ese alcance. Si está desactivado, puede reportar incidentes únicamente para el área asignada y consultar los propios. Tanto gerentes como empleados conservan el rol móvil `EMPLEADO`; los permisos ERP siguen en `usuario_roles` y no se derivan de la jefatura móvil.

La jerarquía inicial es TI, Comercial, Acopio, Finanzas y Operaciones. Operaciones contiene Producción y Calidad, que a su vez contiene las líneas de molienda de pajilla, pilado y añejado. Los empleados tienen exactamente un área asignada; los gerentes pueden tener varias. IncidentApp muestra las categorías Red, Hardware, Software, Acceso, Impresora y Otro en TI. En las demás áreas comienza con Otro y requiere describirlo; los futuros valores específicos se agregan en `inc_categorias` sin cambiar el esquema de incidentes.

Si una versión anterior creó el perfil ERP pero no confirmó la cuenta móvil, despliega la función actualizada antes de procesar nuevas altas. La función verifica las credenciales existentes y completa el alta móvil solo cuando los datos y roles coinciden; no sobrescribe cuentas con datos distintos.

Para conservar y gestionar el estado de lectura del historial de notificaciones de IncidentApp, aplica también `../migrations/15_incidentapp_notification_history.sql`. No crea otra tabla: agrega `leido` a `inc_notificaciones`; la cuenta destinataria puede alternar ese estado y las filas se conservan.

El módulo **Sedes** del ERP administra `inc_sucursales` con las políticas RLS de las migraciones 13 y 14. `ADMIN_GLOBAL` puede crear sedes y administrar todas; `ADMIN_EMPRESA` solo ve y modifica las sedes que administra. Las sedes se desactivan en vez de eliminarse para conservar las referencias de usuarios e incidentes.

Para implementar el cliente, consulta la [guía de integración para Android Studio](./ANDROID_STUDIO_INTEGRATION.md), que documenta autenticación, roles, endpoints, RPC, fotos, FCM y un prompt listo para la IA de Android Studio.

## Contexto de la aplicación e identidad visual

IncidentApp es la aplicación móvil complementaria del ERP Ligero de Molino Caral (DISTRIBUIDORA E IMPORTADORA CARAL S.A.C.), con sede en Chongoyape, Lambayeque. Su propósito es reportar y dar seguimiento a incidentes operativos y de mantenimiento: registrar el problema, asociarlo a una empresa y sucursal, asignar técnicos, actualizar estados y consultar evidencias o notificaciones. El backend usa tablas y roles `inc_*` independientes, aunque comparte el proyecto Supabase con el ERP; no se deben heredar automáticamente los permisos `gerente_general` ni mezclar los roles de ambos sistemas.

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
4. Aplica `../migrations/31_incidentapp_areas_empresa.sql` después de las migraciones 13–30 para habilitar las áreas, categorías y gestión por área.
5. Despliega las Edge Functions `admin-create-user` (versión actualizada para altas conjuntas ERP/IncidentApp), `incident-create-company`, `incident-create-user`, `incident-send-push`, `crear-usuario-incidentapp` y `enviar-push-incidentes`.
6. Configura `FIREBASE_SERVICE_ACCOUNT_JSON` como secreto de Edge Functions con el JSON de Firebase. No lo guardes en Git, Android ni en el frontend web.

La migración incluye el seed de `Molino CARAL` y `Sede Chongoyape`, con dirección `El Choloque 15890, Chongoyape 14620`, coordenadas aproximadas `-6.643, -79.388` y `creado_en` configurado al 1 de junio de 2015 (interpretando `01/06/2015` como DD/MM/AAAA).

## Permisos móviles

| Rol IncidentApp | Alcance |
| --- | --- |
| `ADMIN_GLOBAL` | Administra empresas y sucursales y puede crear usuarios; no ve incidentes salvo los propios o los de sucursales donde tenga una membresía `ADMIN_EMPRESA`. |
| `ADMIN_EMPRESA` | Administra usuarios, activos e incidentes de su sucursal asignada. Puede ser el rol principal de un usuario o una membresía adicional por sucursal. |
| `TECNICO` | Ve incidentes asignados, actualiza estados y comparte ubicación durante el trabajo. |
| `EMPLEADO` | Reporta incidentes del área asignada y consulta los propios. Si `puede_gestionar_incidentes` es `true`, también puede gestionar incidentes de sus áreas asignadas. |

Todo usuario móvil activo con un área asignada puede reportar dentro de esa área y sucursal. Para `ADMIN_GLOBAL`, la empresa y sucursal se envían explícitamente. Una membresía adicional de administrador de empresa habilita la gestión de incidentes de esa sucursal; el gerente global no obtiene por eso acceso a incidentes de otras sucursales.

## Operaciones principales

- Reportar: RPC `inc_crear_incidente` con `p_empresa_id`, `p_sucursal_id`, `p_area_id`, `p_titulo`, `p_descripcion`, `p_categoria`, `p_categoria_detalle`, `p_prioridad` y `p_activo_id` (puede ser `null`). `p_categoria_detalle` es obligatorio si se elige `Otro`; el activo solo se admite para TI.
- Asignar técnico: RPC `inc_asignar_tecnico` con `p_incidente_id` y `p_tecnico_id`.
- Cambiar estado: RPC `inc_cambiar_estado` con `p_incidente_id`, `p_estado_nuevo` y `p_comentario`.
- Actualizar ubicación: RPC `inc_actualizar_ubicacion_tecnico` con `p_incidente_id`, `p_latitud`, `p_longitud` y `p_precision_m`.
- Registrar/quitar token push: RPC `inc_registrar_token_push` o `inc_eliminar_token_push`.
- Crear empresa, sucursal inicial y administrador de sucursal: Edge Function `incident-create-company`; requiere `sucursal_nombre` y acepta dirección/coordenadas opcionales. Para vincular una cuenta Auth ya existente, omite `admin_password`.
- Crear usuarios: Edge Function `incident-create-user`. Acepta `ADMIN_EMPRESA`, `TECNICO` (también `Técnico`) y `EMPLEADO`; todos requieren una sucursal activa. Un administrador de empresa solo puede crear técnicos y empleados de su sucursal. Para vincular una cuenta Auth existente, omite `password`.

El catálogo móvil se consulta en `areas_empresa` y `inc_categorias` usando una sesión autenticada. Para listar las categorías del área seleccionada, filtra `inc_categorias` por `area_id` y `activa=true`. `inc_perfil_usuario_actual()` incluye `tipo_colaborador`, `areas_asignadas` (códigos asignados al usuario) y `areas_autorizadas` (incluye las subáreas de cada área asignada). No uses los roles ERP para inferir el área de un incidente.
- Modificar usuario: RPC `inc_actualizar_usuario` con `p_usuario_id`, `p_nombre`, `p_rol`, `p_sucursal_id` y `p_activo`. Acepta `TECNICO` o `Técnico` y valida que administradores de empresa, técnicos y empleados tengan una sucursal activa. Un administrador de empresa solo puede modificar usuarios de su sucursal. No permite desactivar ni cambiar el rol de un técnico con incidentes abiertos o en proceso. Modifica nombre, rol, sucursal y estado activo; no cambia correo ni contraseña.

## Migraciones 24–25 y APIs complementarias

Aplica `../migrations/24_incidentapp_app_completa.sql` después de las migraciones 01–23. Agrega las vistas `inc_v_incidentes` y `inc_v_ubicaciones_tecnicos`, el detalle JSON `inc_obtener_incidente_detalle`, estadísticas administrativas `inc_estadisticas_admin`, cambio de prioridad `inc_cambiar_prioridad` y marcado de notificaciones `inc_marcar_notificaciones_leidas`. También amplía `inc_perfil_usuario_actual()` con `rol`, `empresa_nombre` y `sucursal_nombre`, y habilita Realtime para incidentes y notificaciones. El detalle y las vistas aplican las políticas RLS y los helpers de autorización existentes. `inc_cambiar_estado` ya desactiva el envío de ubicación al finalizar; no se reemplaza.

El menú del ERP incluye **Activos TI** para cuentas con un perfil IncidentApp activo. Consulta, registro y cambios de estado usan `inc_activos_ti` y las políticas RLS de las migraciones 13–14: `ADMIN_GLOBAL` y `ADMIN_EMPRESA` pueden administrar las sucursales autorizadas; los demás roles consultan los activos de su alcance. El código QR se genera y se imprime en el navegador; no se requiere otra migración.

`../migrations/25_incidentapp_datos_prueba.sql` es opcional: crea datos de QA para un usuario de cada rol y varios incidentes. Crea antes las cuatro cuentas en Supabase Auth, copia sus UUID al bloque inicial del SQL y ejecútalo en SQL Editor. El script valida que no sobrescribe perfiles existentes y evita duplicar sus datos de ejemplo. Incluye ejemplos comentados de pruebas SQL por rol.

### Reportes de incidentes en el ERP

Aplica `../migrations/28_incidentapp_rendimiento_tecnicos.sql` después de las migraciones 13–27 para habilitar el ranking de técnicos. En el módulo **Reportes** del ERP aparece la pestaña **Incidentes**, que consulta `inc_estadisticas_admin` e `inc_rendimiento_tecnicos` con la sesión actual y exporta el resultado a PDF o CSV. El acceso al módulo conserva su permiso ERP actual; los RPC requieren además un perfil IncidentApp activo con rol administrador y devuelven el error de autorización del servidor si no se cumple.

APIs Edge adicionales:

- `crear-usuario-incidentapp`: `POST` autenticado con JWT de sesión y JSON `{ "nombre": "...", "correo": "...", "password": "...", "rol": "TECNICO", "empresa_id": "<uuid>", "sucursal_id": "<uuid>", "activo": true }`. Acepta `ADMIN_EMPRESA`, `TECNICO` o `EMPLEADO`; nunca crea `ADMIN_GLOBAL`. El administrador de empresa solo puede crear técnicos/empleados dentro de su sucursal. Responde `{ "id": "<uuid-auth>" }`. No vincula silenciosamente una cuenta Auth preexistente.
- `enviar-push-incidentes`: `POST` server-to-server sin body. Procesa hasta 100 notificaciones pendientes por ejecución. Requiere el header `x-cron-secret`; una ejecución programada debe repetirlo hasta vaciar la cola. Responde `{ "procesadas": n, "entregadas": n, "pendientes": n }`.

Despliegue:

```powershell
supabase functions deploy crear-usuario-incidentapp --project-ref gudmhcdznkgtxqwwvzpw
supabase functions deploy enviar-push-incidentes --project-ref gudmhcdznkgtxqwwvzpw
supabase secrets set FIREBASE_SERVICE_ACCOUNT_JSON='<JSON de cuenta de servicio Firebase>' INCIDENT_PUSH_CRON_SECRET='<secreto aleatorio largo>'
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` son variables de entorno del runtime Supabase; nunca las incluyas en Android o en el código fuente. `FIREBASE_SERVICE_ACCOUNT_JSON` y `INCIDENT_PUSH_CRON_SECRET` son secretos del servidor. La función push tiene `verify_jwt = false` porque autentica el `x-cron-secret` por sí misma; protege ese secreto y no lo envíes desde la app móvil.

Las lecturas de empresas, sucursales, usuarios, activos, incidentes e historial usan RLS. Las fotos son privadas: inserta primero su metadata en `inc_fotos_incidente` con una ruta `<incidente_uuid>/<archivo>`, y después sube el archivo a `incidente-fotos` con esa ruta. El servidor limita cada incidente a dos fotos.

Las RPC de crear/asignar/cambiar estado generan notificaciones pendientes. Después de una operación que pueda notificar, el cliente invoca `incident-send-push` con `{ "incidente_id": "<uuid>" }`; el envío requiere tokens FCM registrados y el secreto de Firebase configurado. Si ningún dispositivo recibe el mensaje, queda pendiente para reintento; las entregas parciales se registran en la notificación.
