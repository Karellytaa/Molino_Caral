import { supabase, listarEmpresasIncidentApp, listarSucursalesIncidentApp } from './supabase';
import {
  EmpresaIncidentApp,
  RolIncidentApp,
  SucursalIncidentApp,
} from '../types/erp';

export type EstadoActivoTI = 'Activo' | 'Inactivo' | 'En reparación' | 'Retirado';

export interface ActivoTI {
  id: string;
  empresa_id: string;
  sucursal_id: string;
  codigo_qr: string;
  nombre: string;
  tipo: string;
  marca: string | null;
  modelo: string | null;
  numero_serie: string | null;
  estado: EstadoActivoTI;
  creado_en: string;
  actualizado_en: string;
}

export interface AccesoActivosTI {
  rol: RolIncidentApp;
  empresa_id: string | null;
  sucursal_id: string | null;
  sucursales_administrables: string[] | null;
}

export interface GestionActivosTI {
  acceso: AccesoActivosTI;
  activos: ActivoTI[];
  empresas: EmpresaIncidentApp[];
  sucursales: SucursalIncidentApp[];
}

export interface NuevoActivoTI {
  empresa_id: string;
  sucursal_id: string;
  codigo_qr: string;
  nombre: string;
  tipo: string;
  marca: string | null;
  modelo: string | null;
  numero_serie: string | null;
  estado: EstadoActivoTI;
  creado_por: string;
}

const columnasActivo =
  'id, empresa_id, sucursal_id, codigo_qr, nombre, tipo, marca, modelo, numero_serie, estado, creado_en, actualizado_en';

function esRolIncidentApp(valor: unknown): valor is RolIncidentApp {
  return ['ADMIN_GLOBAL', 'ADMIN_EMPRESA', 'TECNICO', 'EMPLEADO'].includes(String(valor));
}

async function obtenerAccesoActivosTI(usuarioId: string): Promise<AccesoActivosTI> {
  if (!supabase) {
    throw new Error('Supabase no está configurado; no se pueden consultar los activos TI.');
  }

  const { data, error } = await supabase
    .from('inc_usuarios')
    .select('rol, empresa_id, sucursal_id, activo')
    .eq('id', usuarioId)
    .maybeSingle();

  if (error) {
    throw new Error(`No se pudo validar el acceso a Activos TI: ${error.message}`);
  }
  if (!data || !data.activo) {
    throw new Error('Tu cuenta no tiene un perfil activo de IncidentApp para consultar Activos TI.');
  }
  if (!esRolIncidentApp(data.rol)) {
    throw new Error('El perfil de IncidentApp tiene un rol no válido para consultar Activos TI.');
  }

  const empresaId = typeof data.empresa_id === 'string' ? data.empresa_id : null;
  const sucursalId = typeof data.sucursal_id === 'string' ? data.sucursal_id : null;
  if (
    data.rol !== 'ADMIN_GLOBAL' &&
    (!empresaId || !sucursalId)
  ) {
    throw new Error('El perfil de IncidentApp no tiene empresa y sucursal asignadas.');
  }
  if (data.rol === 'ADMIN_GLOBAL' && (empresaId || sucursalId)) {
    throw new Error('El perfil ADMIN_GLOBAL debe tener empresa y sucursal vacías.');
  }

  let sucursalesAdministrables: string[] | null = [];
  if (data.rol === 'ADMIN_GLOBAL') {
    sucursalesAdministrables = null;
  } else if (data.rol === 'ADMIN_EMPRESA') {
    const { data: membresias, error: membresiasError } = await supabase
      .from('inc_admin_empresa_membresias')
      .select('sucursal_id')
      .eq('usuario_id', usuarioId)
      .eq('activo', true);
    if (membresiasError) {
      throw new Error(`No se pudieron consultar tus sucursales administrables: ${membresiasError.message}`);
    }
    sucursalesAdministrables = [
      ...new Set([sucursalId, ...(membresias || []).map((membresia) => membresia.sucursal_id)].filter(
        (id): id is string => typeof id === 'string'
      )),
    ];
  }

  return {
    rol: data.rol,
    empresa_id: empresaId,
    sucursal_id: sucursalId,
    sucursales_administrables: sucursalesAdministrables,
  };
}

export async function obtenerGestionActivosTI(usuarioId: string): Promise<GestionActivosTI> {
  if (!supabase) {
    throw new Error('Supabase no está configurado; no se pueden consultar los activos TI.');
  }

  const acceso = await obtenerAccesoActivosTI(usuarioId);
  const [activosResult, empresas, sucursales] = await Promise.all([
    supabase
      .from('inc_activos_ti')
      .select(columnasActivo)
      .order('creado_en', { ascending: false }),
    listarEmpresasIncidentApp(),
    listarSucursalesIncidentApp(),
  ]);

  if (activosResult.error) {
    throw new Error(`No se pudieron cargar los activos TI: ${activosResult.error.message}`);
  }

  return {
    acceso,
    activos: (activosResult.data || []) as ActivoTI[],
    empresas,
    sucursales,
  };
}

export async function registrarActivoTI(input: NuevoActivoTI): Promise<ActivoTI> {
  if (!supabase) {
    throw new Error('Supabase no está configurado; no se puede registrar el activo.');
  }

  const { data, error } = await supabase
    .from('inc_activos_ti')
    .insert(input)
    .select(columnasActivo)
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('El código generado ya se usó. Vuelve a pulsar Registrar activo para generar otro.');
    }
    if (error.code === '42501') {
      throw new Error('No tienes permiso para registrar activos en esa sucursal.');
    }
    throw new Error(`No se pudo registrar el activo TI: ${error.message}`);
  }

  return data as ActivoTI;
}

export async function cambiarEstadoActivoTI(
  activoId: string,
  estado: EstadoActivoTI
): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase no está configurado; no se puede cambiar el estado del activo.');
  }

  const { data, error } = await supabase
    .from('inc_activos_ti')
    .update({ estado, actualizado_en: new Date().toISOString() })
    .eq('id', activoId)
    .select('id')
    .maybeSingle();

  if (error) {
    if (error.code === '42501') {
      throw new Error('No tienes permiso para modificar ese activo.');
    }
    throw new Error(`No se pudo actualizar el estado del activo: ${error.message}`);
  }
  if (!data) {
    throw new Error('No se pudo actualizar el activo: no existe o no tienes permiso para modificarlo.');
  }
}
