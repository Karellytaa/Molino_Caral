// Cliente Supabase y capa de acceso a datos / RPC para el ERP Ligero Molino Caral
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  AVISOS_SEMILLA,
  BITACORA_SEMILLA,
  ROLES_SEMILLA,
  USUARIOS_SEMILLA,
} from '../data/seedData';
import {
  AvisoSistema,
  EntradaBitacora,
  FormularioUsuarioInput,
  PerfilUsuario,
  RolCodigo,
} from '../types/erp';
import { tienePermisoPorRoles } from '../utils/erpRules';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const tieneSupabaseConfigurado = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl !== 'https://tu-proyecto.supabase.co' &&
    supabaseAnonKey !== 'TU_SUPABASE_ANON_KEY_AQUI' &&
    supabaseUrl.startsWith('http')
);

export const supabase: SupabaseClient | null = tieneSupabaseConfigurado
  ? createClient(supabaseUrl!, supabaseAnonKey!)
  : null;

const STORAGE_KEYS = {
  USUARIOS: 'caral_erp_usuarios_v1',
  BITACORA: 'caral_erp_bitacora_v1',
  AVISOS: 'caral_erp_avisos_v1',
  SESION: 'caral_erp_sesion_v1',
  SIMULAR_FALLO_RED: 'caral_erp_simular_fallo_red_v1',
};

function leerLocal<T>(clave: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(clave);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function guardarLocal<T>(clave: string, valor: T): void {
  try {
    localStorage.setItem(clave, JSON.stringify(valor));
  } catch {
    // Ignorar error de cuota en ambientes restringidos
  }
}

export function obtenerSimulacionFalloRed(): boolean {
  return leerLocal<boolean>(STORAGE_KEYS.SIMULAR_FALLO_RED, false);
}

export function configurarSimulacionFalloRed(activo: boolean): void {
  guardarLocal(STORAGE_KEYS.SIMULAR_FALLO_RED, activo);
}

function verificarConexionORechazar(): void {
  if (obtenerSimulacionFalloRed()) {
    throw new Error(
      'Fallo de conexión con el servidor (Regla 17). No se perdió lo escrito en el formulario; verifica tu señal de internet y pulsa Reintentar.'
    );
  }
}

/**
 * Obtiene el usuario en sesión actual
 */
export function obtenerSesionActual(): PerfilUsuario | null {
  return leerLocal<PerfilUsuario | null>(STORAGE_KEYS.SESION, USUARIOS_SEMILLA[0]);
}

export function guardarSesionActual(usuario: PerfilUsuario | null): void {
  guardarLocal(STORAGE_KEYS.SESION, usuario);
}

/**
 * IF-01: Iniciar sesión por correo y contraseña o cambio rápido de colaborador
 */
export async function iniciarSesionERP(
  email: string,
  password: string
): Promise<PerfilUsuario> {
  verificarConexionORechazar();

  const correoNormalizado = email.trim().toLowerCase();

  // Si Supabase real está configurado, autentica contra Supabase Auth y consulta perfiles + roles
  if (supabase) {
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: correoNormalizado,
      password,
    });
    if (authError) {
      throw new Error(`Error de autenticación Supabase: ${authError.message}`);
    }
    const userId = authData.user?.id;
    const { data: perfil, error: perfilError } = await supabase
      .from('perfiles')
      .select('*, usuario_roles(roles(codigo))')
      .eq('id', userId)
      .single();

    if (perfilError || !perfil) {
      throw new Error('No se encontró el perfil del colaborador en la tabla perfiles.');
    }

    if (!perfil.activo) {
      throw new Error('Tu cuenta de colaborador está desactivada. Contacta al Gerente General.');
    }

    const rolesExtraidos: RolCodigo[] = (perfil.usuario_roles || [])
      .map((ur: { roles?: { codigo?: RolCodigo } }) => ur.roles?.codigo)
      .filter(Boolean);

    const usuarioAutenticado: PerfilUsuario = {
      id: perfil.id,
      email: perfil.email,
      nombre_completo: perfil.nombre_completo,
      dni: perfil.dni,
      cargo: perfil.cargo,
      telefono: perfil.telefono || '',
      activo: perfil.activo,
      roles: rolesExtraidos.length > 0 ? rolesExtraidos : ['operario'],
      creado_en: perfil.creado_en,
      actualizado_en: perfil.actualizado_en,
    };
    guardarSesionActual(usuarioAutenticado);
    return usuarioAutenticado;
  }

  // Modo local sincronizado con el modelo SQL y datos semilla del Molino Caral
  const usuarios = leerLocal<PerfilUsuario[]>(STORAGE_KEYS.USUARIOS, USUARIOS_SEMILLA);
  const encontrado = usuarios.find((u) => u.email.toLowerCase() === correoNormalizado);

  if (!encontrado) {
    throw new Error(
      'No existe ningún colaborador registrado con ese correo en Molino Caral.'
    );
  }

  if (!encontrado.activo) {
    throw new Error(
      'Este colaborador se encuentra INACTIVO. Solo el Gerente General puede reactivar su acceso.'
    );
  }

  guardarSesionActual(encontrado);
  return encontrado;
}

/**
 * IF-02: Listar todos los usuarios y sus roles asignados
 */
export async function listarUsuariosERP(): Promise<PerfilUsuario[]> {
  if (supabase) {
    const { data, error } = await supabase
      .from('perfiles')
      .select('*, usuario_roles(roles(codigo))')
      .order('creado_en', { ascending: true });

    if (error) throw new Error(error.message);
    return (data || []).map((row: Record<string, any>) => ({
      id: row.id,
      email: row.email,
      nombre_completo: row.nombre_completo,
      dni: row.dni,
      cargo: row.cargo,
      telefono: row.telefono || '',
      activo: row.activo,
      roles: (row.usuario_roles || [])
        .map((ur: { roles?: { codigo?: RolCodigo } }) => ur.roles?.codigo)
        .filter(Boolean),
      creado_en: row.creado_en,
      actualizado_en: row.actualizado_en,
    }));
  }

  return leerLocal<PerfilUsuario[]>(STORAGE_KEYS.USUARIOS, USUARIOS_SEMILLA);
}

/**
 * IF-02: Guardar (crear o actualizar) un colaborador y sus roles mediante RPC transaccional,
 * verificando RLS (solo gerente_general) y disparando trigger automático de bitácora (Regla 15).
 */
export async function guardarUsuarioYRolesRPC(
  input: FormularioUsuarioInput,
  actorActual: PerfilUsuario
): Promise<PerfilUsuario> {
  verificarConexionORechazar();

  // Regla 1 y 2: Verificación estricta de RLS (solo gerente_general)
  if (!tienePermisoPorRoles(actorActual.roles, ['gerente_general'])) {
    throw new Error(
      'Violación de política RLS (Tabla perfiles / usuario_roles): Solo el rol gerente_general puede administrar usuarios y roles.'
    );
  }

  if (supabase && input.id) {
    const { error } = await supabase.rpc('rpc_actualizar_usuario_y_roles', {
      p_usuario_id: input.id,
      p_nombre_completo: input.nombre_completo,
      p_cargo: input.cargo,
      p_telefono: input.telefono,
      p_activo: input.activo,
      p_roles_codigos: input.roles,
    });
    if (error) throw new Error(`Error en RPC rpc_actualizar_usuario_y_roles: ${error.message}`);
  }

  const usuarios = leerLocal<PerfilUsuario[]>(STORAGE_KEYS.USUARIOS, USUARIOS_SEMILLA);
  const bitacora = leerLocal<EntradaBitacora[]>(STORAGE_KEYS.BITACORA, BITACORA_SEMILLA);
  const ahora = new Date().toISOString();
  const siguienteIdBitacora =
    bitacora.reduce((max, item) => Math.max(max, item.id), 1000) + 1;

  if (input.id) {
    // Actualización de colaborador existente
    const idx = usuarios.findIndex((u) => u.id === input.id);
    if (idx === -1) {
      throw new Error('No se encontró el colaborador a actualizar.');
    }

    const anterior = usuarios[idx];
    const actualizado: PerfilUsuario = {
      ...anterior,
      email: input.email.trim().toLowerCase(),
      nombre_completo: input.nombre_completo.trim(),
      dni: input.dni.trim(),
      cargo: input.cargo.trim(),
      telefono: input.telefono.trim(),
      activo: input.activo,
      roles: [...input.roles],
      actualizado_en: ahora,
    };

    usuarios[idx] = actualizado;
    guardarLocal(STORAGE_KEYS.USUARIOS, usuarios);

    // Trigger automático de Bitácora (Regla 15)
    const nuevaEntrada: EntradaBitacora = {
      id: siguienteIdBitacora,
      usuario_id: actorActual.id,
      usuario_nombre: actorActual.nombre_completo,
      accion: 'UPDATE',
      tabla: 'usuario_roles',
      registro_id: actualizado.id,
      fecha: ahora,
      valor_anterior: {
        nombre_completo: anterior.nombre_completo,
        cargo: anterior.cargo,
        activo: anterior.activo,
        roles: anterior.roles,
      },
      valor_nuevo: {
        nombre_completo: actualizado.nombre_completo,
        cargo: actualizado.cargo,
        activo: actualizado.activo,
        roles: actualizado.roles,
      },
    };
    guardarLocal(STORAGE_KEYS.BITACORA, [nuevaEntrada, ...bitacora]);

    // Si el usuario editado es quien tiene la sesión abierta, sincronizar su sesión
    const sesion = obtenerSesionActual();
    if (sesion && sesion.id === actualizado.id) {
      guardarSesionActual(actualizado);
    }

    return actualizado;
  } else {
    // Creación de nuevo colaborador
    const correoLimpio = input.email.trim().toLowerCase();
    if (usuarios.some((u) => u.email.toLowerCase() === correoLimpio)) {
      throw new Error('Ya existe un colaborador registrado con ese correo electrónico.');
    }
    if (usuarios.some((u) => u.dni === input.dni.trim())) {
      throw new Error('Ya existe un colaborador registrado con ese número de DNI.');
    }

    const nuevoUsuario: PerfilUsuario = {
      id: `usr-${Date.now().toString().slice(-5)}`,
      email: correoLimpio,
      nombre_completo: input.nombre_completo.trim(),
      dni: input.dni.trim(),
      cargo: input.cargo.trim(),
      telefono: input.telefono.trim(),
      activo: input.activo,
      roles: [...input.roles],
      creado_en: ahora,
      actualizado_en: ahora,
    };

    const nuevaLista = [nuevoUsuario, ...usuarios];
    guardarLocal(STORAGE_KEYS.USUARIOS, nuevaLista);

    // Trigger automático de Bitácora (Regla 15)
    const nuevaEntrada: EntradaBitacora = {
      id: siguienteIdBitacora,
      usuario_id: actorActual.id,
      usuario_nombre: actorActual.nombre_completo,
      accion: 'INSERT',
      tabla: 'perfiles',
      registro_id: nuevoUsuario.id,
      fecha: ahora,
      valor_anterior: null,
      valor_nuevo: {
        email: nuevoUsuario.email,
        nombre_completo: nuevoUsuario.nombre_completo,
        dni: nuevoUsuario.dni,
        cargo: nuevoUsuario.cargo,
        activo: nuevoUsuario.activo,
        roles: nuevoUsuario.roles,
      },
    };
    guardarLocal(STORAGE_KEYS.BITACORA, [nuevaEntrada, ...bitacora]);

    return nuevoUsuario;
  }
}

/**
 * IF-03: Consultar registros de la bitácora (Exclusivo gerente_general por RLS)
 */
export async function listarBitacoraERP(actorActual: PerfilUsuario): Promise<EntradaBitacora[]> {
  if (!tienePermisoPorRoles(actorActual.roles, ['gerente_general'])) {
    throw new Error(
      'Política RLS (Tabla bitacora): Acceso restringido exclusivamente a Gerencia General.'
    );
  }

  if (supabase) {
    const { data, error } = await supabase
      .from('bitacora')
      .select('*')
      .order('fecha', { ascending: false })
      .limit(200);

    if (error) throw new Error(error.message);
    return (data || []) as EntradaBitacora[];
  }

  return leerLocal<EntradaBitacora[]>(STORAGE_KEYS.BITACORA, BITACORA_SEMILLA);
}

/**
 * Regla 9: Listar y marcar como leídos los avisos del sistema
 */
export async function listarAvisosERP(): Promise<AvisoSistema[]> {
  if (supabase) {
    const { data, error } = await supabase
      .from('avisos')
      .select('*')
      .order('fecha', { ascending: false });
    if (!error && data) return data as AvisoSistema[];
  }
  return leerLocal<AvisoSistema[]>(STORAGE_KEYS.AVISOS, AVISOS_SEMILLA);
}

export async function marcarAvisoLeidoERP(avisoId: string): Promise<AvisoSistema[]> {
  if (supabase) {
    await supabase.from('avisos').update({ leido: true }).eq('id', avisoId);
  }
  const avisos = leerLocal<AvisoSistema[]>(STORAGE_KEYS.AVISOS, AVISOS_SEMILLA);
  const actualizados = avisos.map((a) => (a.id === avisoId ? { ...a, leido: true } : a));
  guardarLocal(STORAGE_KEYS.AVISOS, actualizados);
  return actualizados;
}

export { ROLES_SEMILLA };
