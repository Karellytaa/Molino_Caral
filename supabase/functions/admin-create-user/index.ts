// Edge Function: registrar un colaborador desde Usuarios y Roles.
// La service_role solo existe en el entorno de Supabase, nunca en el navegador.
// @ts-nocheck
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const rolesPermitidos = new Set([
  'gerente_operaciones',
  'gerente_general',
  'gerente_comercial',
  'gerente_finanzas',
  'gerente_acopio',
  'gerente_ti',
]);

function respuesta(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function respuestaCreacion(
  perfil: any,
  roles: string[],
  usuarioMobile: any,
  areasCodigos: string[]
) {
  return respuesta({
    usuario: {
      id: perfil.id,
      email: perfil.email,
      nombre_completo: perfil.nombre_completo,
      dni: perfil.dni,
      cargo: perfil.cargo,
      tipo_colaborador: perfil.tipo_colaborador,
      areas_codigos: areasCodigos,
      telefono: perfil.telefono || '',
      activo: perfil.activo,
      roles,
      creado_en: perfil.creado_en,
      actualizado_en: perfil.actualizado_en,
    },
    usuario_incidentapp: {
      id: usuarioMobile.id,
      rol: usuarioMobile.rol,
      empresa_id: usuarioMobile.empresa_id,
      sucursal_id: usuarioMobile.sucursal_id,
      activo: usuarioMobile.activo,
      puede_gestionar_incidentes: usuarioMobile.puede_gestionar_incidentes,
    },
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
  const eliminarCuentaCreada = async (userId: string) => {
    const { error } = await adminClient.auth.admin.deleteUser(userId);
    if (!error) return null;
    console.error('No se pudo revertir la cuenta recién creada:', error.message);
    return error.message;
  };

  const { data: actorData, error: actorError } = await actorClient.auth.getUser();
  if (actorError || !actorData.user) return respuesta({ error: 'La sesión ya no es válida.' }, 401);

  const { data: actorProfile, error: rolError } = await actorClient
    .from('perfiles')
    .select('activo, usuario_roles!usuario_roles_usuario_id_fkey(roles(codigo))')
    .eq('id', actorData.user.id)
    .eq('activo', true)
    .maybeSingle();
  const actorRoles = actorProfile?.usuario_roles || [];
  const esGerente = actorRoles.some((relacion) => relacion.roles?.codigo === 'gerente_general');
  if (rolError || !actorProfile || !esGerente) {
    return respuesta({ error: 'Solo Gerencia General puede registrar colaboradores.' }, 403);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return respuesta({ error: 'La información enviada no es válida.' }, 400);
  }

  const email = String(payload.email || '').trim().toLowerCase();
  const password = String(payload.password || '');
  const nombre = String(payload.nombre_completo || '').trim();
  const dni = String(payload.dni || '').trim();
  const cargo = String(payload.cargo || '').trim();
  const tipoColaborador = String(payload.tipo_colaborador || '').trim().toUpperCase();
  const areasCodigos = Array.isArray(payload.areas_codigos)
    ? [...new Set(payload.areas_codigos.map((codigo: unknown) => String(codigo).trim()).filter(Boolean))]
    : [];
  const telefono = String(payload.telefono || '').trim();
  const roles = Array.isArray(payload.roles) ? [...new Set(payload.roles)] : [];
  const incidentApp = payload.incidentapp && typeof payload.incidentapp === 'object'
    ? payload.incidentapp
    : {};
  const incidentAppActivo = incidentApp.activo !== false;
  if (
    incidentApp.puede_gestionar_incidentes !== undefined
    && typeof incidentApp.puede_gestionar_incidentes !== 'boolean'
  ) {
    return respuesta({ error: 'El permiso para gestionar incidentes debe ser verdadero o falso.' }, 400);
  }
  const puedeGestionarIncidentes = incidentApp.puede_gestionar_incidentes === true;
  const rolIncidentApp = String(incidentApp.rol || '').trim().toUpperCase();
  const empresaIncidentAppId = String(incidentApp.empresa_id || '').trim();
  const sucursalIncidentAppId = String(incidentApp.sucursal_id || '').trim();

  if (!email || password.length < 8 || password.length > 128 || nombre.length < 3 || !/^\d{8}$/.test(dni)) {
    return respuesta({ error: 'Revisa nombre, DNI, correo y contraseña. La contraseña requiere entre 8 y 128 caracteres.' }, 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !cargo) {
    return respuesta({ error: 'Completa el correo y el cargo.' }, 400);
  }
  if (!['GERENTE', 'EMPLEADO'].includes(tipoColaborador)
      || (tipoColaborador === 'GERENTE') !== puedeGestionarIncidentes
      || (tipoColaborador === 'GERENTE' ? areasCodigos.length < 1 : areasCodigos.length !== 1)) {
    return respuesta({ error: 'Selecciona el tipo de colaborador y las áreas que le corresponden.' }, 400);
  }
  if (tipoColaborador === 'GERENTE' && roles.length === 0) {
    return respuesta({ error: 'Asigna al menos un rol ERP al gerente.' }, 400);
  }
  if (roles.some((rol) => !rolesPermitidos.has(rol))) {
    return respuesta({ error: 'Uno de los roles seleccionados no es válido.' }, 400);
  }
  if (!['ADMIN_EMPRESA', 'EMPLEADO'].includes(rolIncidentApp)
      || !empresaIncidentAppId || !sucursalIncidentAppId) {
    return respuesta({ error: 'Selecciona un rol móvil disponible para un colaborador, una empresa y una sucursal activa. Los técnicos se registran desde el alta móvil exclusiva.' }, 400);
  }

  const { data: actorMobile, error: actorMobileError } = await actorClient
    .from('inc_usuarios')
    .select('rol, empresa_id, sucursal_id, activo')
    .eq('id', actorData.user.id)
    .maybeSingle();
  if (actorMobileError) {
    console.error('No se pudo validar el rol móvil del actor:', actorMobileError.message);
    return respuesta({ error: 'No se pudo validar el permiso para crear el usuario móvil.' }, 500);
  }
  if (!actorMobile?.activo || !['ADMIN_GLOBAL', 'ADMIN_EMPRESA'].includes(actorMobile.rol)) {
    return respuesta({ error: 'Además de Gerencia General, necesitas un rol administrador activo de IncidentApp para crear colaboradores.' }, 403);
  }
  if (actorMobile.rol === 'ADMIN_EMPRESA'
      && (rolIncidentApp === 'ADMIN_EMPRESA'
        || empresaIncidentAppId !== actorMobile.empresa_id
        || sucursalIncidentAppId !== actorMobile.sucursal_id)) {
    return respuesta({ error: 'Un administrador de empresa solo puede crear empleados o técnicos de su sucursal.' }, 403);
  }

  const { data: empresaMobile, error: empresaMobileError } = await adminClient
    .from('inc_empresas')
    .select('id')
    .eq('id', empresaIncidentAppId)
    .eq('estado', 'Activa')
    .maybeSingle();
  if (empresaMobileError) {
    console.error('No se pudo validar la empresa móvil:', empresaMobileError.message);
    return respuesta({ error: 'No se pudo validar la empresa móvil seleccionada.' }, 500);
  }
  if (!empresaMobile) return respuesta({ error: 'La empresa móvil no existe o está inactiva.' }, 404);

  const { data: sucursalMobile, error: sucursalMobileError } = await adminClient
    .from('inc_sucursales')
    .select('id')
    .eq('id', sucursalIncidentAppId)
    .eq('empresa_id', empresaIncidentAppId)
    .eq('activa', true)
    .maybeSingle();
  if (sucursalMobileError) {
    console.error('No se pudo validar la sucursal móvil:', sucursalMobileError.message);
    return respuesta({ error: 'No se pudo validar la sucursal móvil seleccionada.' }, 500);
  }
  if (!sucursalMobile) return respuesta({ error: 'La sucursal móvil no existe o está inactiva.' }, 404);

  let rolesData: Array<{ id: string; codigo: string }> = [];
  if (roles.length > 0) {
    const { data, error: rolesError } = await adminClient
      .from('roles')
      .select('id, codigo')
      .in('codigo', roles);
    if (rolesError || !data || data.length !== roles.length) {
      console.error('No se pudieron resolver los roles seleccionados:', rolesError?.message);
      return respuesta({ error: 'No se pudieron resolver los roles seleccionados.' }, 400);
    }
    rolesData = data;
  }

  const { data: areasData, error: areasError } = await adminClient
    .from('areas_empresa')
    .select('id, codigo')
    .in('codigo', areasCodigos)
    .eq('activa', true);
  if (areasError || !areasData || areasData.length !== areasCodigos.length) {
    console.error('No se pudieron resolver las áreas seleccionadas:', areasError?.message);
    return respuesta({ error: 'Una o más áreas seleccionadas no existen o están inactivas.' }, 400);
  }

  const [{ data: existentePorCorreo, error: correoError }, { data: existentePorDni, error: dniError }] = await Promise.all([
    adminClient.from('perfiles').select('*').eq('email', email).maybeSingle(),
    adminClient.from('perfiles').select('*').eq('dni', dni).maybeSingle(),
  ]);
  if (correoError || dniError) {
    console.error('No se pudo comprobar si el colaborador ya existe:', correoError?.message || dniError?.message);
    return respuesta({ error: 'No se pudo validar el correo y DNI del colaborador.' }, 500);
  }

  if (existentePorCorreo || existentePorDni) {
    const perfilExistente = existentePorCorreo;
    const coincidePerfil = perfilExistente
      && existentePorDni?.id === perfilExistente.id
      && perfilExistente.email === email
      && perfilExistente.dni === dni
      && perfilExistente.nombre_completo === nombre
      && perfilExistente.cargo === cargo
      && perfilExistente.tipo_colaborador === tipoColaborador
      && (perfilExistente.telefono || '') === telefono
      && perfilExistente.activo === (payload.activo !== false);
    if (!coincidePerfil) {
      return respuesta({ error: 'Ya existe un colaborador con ese correo o DNI y sus datos no coinciden con este registro pendiente.' }, 409);
    }

    const verificationClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: verifiedAccount, error: verificationError } = await verificationClient.auth.signInWithPassword({
      email,
      password,
    });
    if (verificationError || verifiedAccount.user?.id !== perfilExistente.id) {
      return respuesta({ error: 'El colaborador ya existe. Para completar este registro parcial, vuelve a intentarlo con la contraseña original del alta.' }, 401);
    }

    const { data: roleAssignments, error: assignmentsError } = await adminClient
      .from('usuario_roles')
      .select('rol_id')
      .eq('usuario_id', perfilExistente.id);
    if (assignmentsError) {
      console.error('No se pudieron consultar los roles del registro pendiente:', assignmentsError.message);
      return respuesta({ error: 'No se pudieron verificar los roles del colaborador existente.' }, 500);
    }
    const { data: mobileExisting, error: mobileExistingError } = await adminClient
      .from('inc_usuarios')
      .select('id, empresa_id, sucursal_id, nombre, correo, rol, activo, puede_gestionar_incidentes')
      .eq('correo', email)
      .maybeSingle();
    if (mobileExistingError) {
      console.error('No se pudo consultar la cuenta IncidentApp pendiente:', mobileExistingError.message);
      return respuesta({ error: 'No se pudo verificar la cuenta móvil del colaborador.' }, 500);
    }
    if (mobileExisting && (
      mobileExisting.id !== perfilExistente.id
      || mobileExisting.empresa_id !== empresaIncidentAppId
      || mobileExisting.sucursal_id !== sucursalIncidentAppId
      || mobileExisting.nombre !== nombre
      || mobileExisting.rol !== rolIncidentApp
    )) {
      return respuesta({ error: 'El correo ya está asociado a una cuenta móvil con datos distintos. No se modificó esa cuenta.' }, 409);
    }

    const assignedRoleIds = new Set((roleAssignments || []).map((assignment) => assignment.rol_id));
    if ([...assignedRoleIds].some((roleId) => !rolesData.some((role) => role.id === roleId))) {
      return respuesta({ error: 'El colaborador existente tiene roles distintos a los seleccionados. No se modificó su cuenta.' }, 409);
    }
    const rolesFaltantes = rolesData.filter((role) => !assignedRoleIds.has(role.id));
    if (rolesFaltantes.length > 0) {
      const { error: completarRolesError } = await adminClient.from('usuario_roles').insert(
        rolesFaltantes.map((role) => ({
          usuario_id: perfilExistente.id,
          rol_id: role.id,
          asignado_por: actorData.user.id,
        }))
      );
      if (completarRolesError) {
        console.error('No se pudieron completar los roles del registro pendiente:', completarRolesError.message);
        return respuesta({ error: `No se pudieron completar los roles del colaborador: ${completarRolesError.message}` }, 400);
      }
    }

    const { data: asignacionesAreaActuales, error: areasActualesError } = await adminClient
      .from('perfil_areas')
      .select('area:areas_empresa!perfil_areas_area_id_fkey(codigo)')
      .eq('usuario_id', perfilExistente.id);
    if (areasActualesError) {
      console.error('No se pudieron consultar las áreas del registro pendiente:', areasActualesError.message);
      return respuesta({ error: 'No se pudieron verificar las áreas del colaborador existente.' }, 500);
    }
    const areasActuales = (asignacionesAreaActuales || [])
      .map((asignacion) => asignacion.area?.codigo)
      .filter(Boolean)
      .sort();
    const areasSolicitadas = [...areasCodigos].sort();
    if (areasActuales.length > 0
        && JSON.stringify(areasActuales) !== JSON.stringify(areasSolicitadas)) {
      return respuesta({ error: 'El colaborador existente tiene áreas distintas a las seleccionadas. No se modificó su cuenta.' }, 409);
    }
    if (areasActuales.length === 0) {
      const { error: completarAreasError } = await adminClient.from('perfil_areas').insert(
        areasData.map((area) => ({
          usuario_id: perfilExistente.id,
          area_id: area.id,
          asignado_por: actorData.user.id,
        }))
      );
      if (completarAreasError) {
        console.error('No se pudieron completar las áreas del registro pendiente:', completarAreasError.message);
        return respuesta({ error: `No se pudieron completar las áreas del colaborador: ${completarAreasError.message}` }, 400);
      }
    }

    let mobileAccount = mobileExisting;
    if (mobileAccount && (
      mobileAccount.activo !== incidentAppActivo
      || mobileAccount.puede_gestionar_incidentes !== puedeGestionarIncidentes
    )) {
      const { data: updatedMobile, error: mobileUpdateError } = await adminClient
        .from('inc_usuarios')
        .update({
          activo: incidentAppActivo,
          puede_gestionar_incidentes: puedeGestionarIncidentes,
          actualizado_en: new Date().toISOString(),
        })
        .eq('id', perfilExistente.id)
        .select('id, empresa_id, sucursal_id, nombre, correo, rol, activo, puede_gestionar_incidentes')
        .single();
      if (mobileUpdateError || !updatedMobile) {
        console.error('No se pudo actualizar el estado móvil pendiente:', mobileUpdateError?.message);
        return respuesta({ error: 'No se pudo actualizar el estado de la cuenta móvil.' }, 400);
      }
      mobileAccount = updatedMobile;
    }
    if (!mobileAccount) {
      const { data: insertedMobile, error: mobileInsertError } = await adminClient
        .from('inc_usuarios')
        .insert({
          id: perfilExistente.id,
          empresa_id: empresaIncidentAppId,
          sucursal_id: sucursalIncidentAppId,
          nombre,
          correo: email,
          rol: rolIncidentApp,
          activo: incidentAppActivo,
          puede_gestionar_incidentes: puedeGestionarIncidentes,
        })
        .select('id, empresa_id, sucursal_id, nombre, correo, rol, activo, puede_gestionar_incidentes')
        .single();
      if (mobileInsertError || !insertedMobile) {
        console.error('No se pudo completar la cuenta móvil pendiente:', mobileInsertError?.message);
        return respuesta({ error: `No se pudo completar la cuenta móvil: ${mobileInsertError?.message || 'respuesta vacía del servidor'}` }, 400);
      }
      mobileAccount = insertedMobile;
    }

    return respuestaCreacion(perfilExistente, roles, mobileAccount, areasCodigos);
  }

  const { data: miembroMobile, error: miembroMobileError } = await adminClient
    .from('inc_usuarios')
    .select('id, empresa_id, sucursal_id, nombre, correo, rol, activo, puede_gestionar_incidentes')
    .eq('correo', email)
    .maybeSingle();
  if (miembroMobileError) {
    console.error('No se pudo comprobar el usuario móvil existente:', miembroMobileError.message);
    return respuesta({ error: 'No se pudo validar el correo para IncidentApp.' }, 500);
  }
  if (miembroMobile) return respuesta({ error: 'El correo ya está registrado en IncidentApp.' }, 409);

  const { data: authDataNew, error: authError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: nombre },
  });
  if (authError || !authDataNew.user) {
    return respuesta({ error: authError?.message || 'No se pudo crear la cuenta de acceso.' }, 400);
  }

  const userId = authDataNew.user.id;
  const { error: perfilError } = await adminClient.from('perfiles').insert({
    id: userId,
    email,
    nombre_completo: nombre,
    dni,
    cargo,
    tipo_colaborador: tipoColaborador,
    telefono: telefono || null,
    activo: payload.activo !== false,
  });
  if (perfilError) {
    const errorLimpieza = await eliminarCuentaCreada(userId);
    return respuesta({
      error: `No se pudo crear el perfil: ${perfilError.message}${errorLimpieza ? ` Además, falló la limpieza de la cuenta: ${errorLimpieza}` : ''}`,
    }, 400);
  }

  const { error: areasAsignacionError } = await adminClient.from('perfil_areas').insert(
    areasData.map((area) => ({
      usuario_id: userId,
      area_id: area.id,
      asignado_por: actorData.user.id,
    }))
  );
  if (areasAsignacionError) {
    const errorLimpieza = await eliminarCuentaCreada(userId);
    return respuesta({
      error: `No se pudieron asignar las áreas: ${areasAsignacionError.message}${errorLimpieza ? ` Además, falló la limpieza de la cuenta: ${errorLimpieza}` : ''}`,
    }, 400);
  }

  if (rolesData.length > 0) {
    const { error: asignacionError } = await adminClient.from('usuario_roles').insert(
      rolesData.map((rol) => ({
        usuario_id: userId,
        rol_id: rol.id,
        asignado_por: actorData.user.id,
      }))
    );
    if (asignacionError) {
      const errorLimpieza = await eliminarCuentaCreada(userId);
      return respuesta({
        error: `No se pudieron asignar los roles: ${asignacionError.message}${errorLimpieza ? ` Además, falló la limpieza de la cuenta: ${errorLimpieza}` : ''}`,
      }, 400);
    }
  }

  const { error: mobileInsertError } = await adminClient.from('inc_usuarios').insert({
    id: userId,
    empresa_id: empresaIncidentAppId,
    sucursal_id: sucursalIncidentAppId,
    nombre,
    correo: email,
    rol: rolIncidentApp,
    activo: incidentAppActivo,
    puede_gestionar_incidentes: puedeGestionarIncidentes,
  });
  if (mobileInsertError) {
    const errorLimpieza = await eliminarCuentaCreada(userId);
    console.error('No se pudo crear el perfil de IncidentApp:', mobileInsertError.message);
    return respuesta({
      error: `No se pudo crear el usuario móvil: ${mobileInsertError.message}${errorLimpieza ? ` Además, falló la limpieza de la cuenta: ${errorLimpieza}` : ''}`,
    }, 400);
  }

  const { data: perfilCreado, error: perfilConsultadoError } = await adminClient
    .from('perfiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (perfilConsultadoError || !perfilCreado) {
    return respuesta({ error: 'El colaborador se creó, pero no se pudo recuperar el perfil para confirmar el registro.' }, 500);
  }
  const { data: mobileCreado, error: mobileConsultadoError } = await adminClient
    .from('inc_usuarios')
    .select('id, empresa_id, sucursal_id, nombre, correo, rol, activo, puede_gestionar_incidentes')
    .eq('id', userId)
    .single();
  if (mobileConsultadoError || !mobileCreado) {
    return respuesta({ error: 'El perfil ERP se creó, pero no se pudo confirmar la cuenta móvil.' }, 500);
  }
  return respuestaCreacion(perfilCreado, roles, mobileCreado, areasCodigos);
});
