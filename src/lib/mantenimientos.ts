import { desplazarFecha } from '../utils/erpRules';
import { supabase } from './supabase';

export type EstadoMantenimiento = 'PENDIENTE' | 'PROGRAMADO' | 'EN_CURSO' | 'FINALIZADO' | 'CANCELADO';

export interface Mantenimiento {
  id: string;
  activo_id: string;
  tecnico_id: string | null;
  descripcion: string;
  estado: EstadoMantenimiento;
  fecha_registro: string;
  inicio_programado: string | null;
  fin_programado: string | null;
  sla_minutos: number | null;
  inicio_real: string | null;
  fin_real: string | null;
  detalle_cierre: string | null;
  activo: { nombre: string; codigo_qr: string } | null;
  tecnico: { nombre: string } | null;
}

export interface TecnicoDisponible {
  id: string;
  nombre: string;
  incidentes: number;
  mantenimientos: number;
  disponible: boolean;
}

export const estadosMantenimiento: Record<EstadoMantenimiento, string> = {
  PENDIENTE: 'Pendiente de asignación', PROGRAMADO: 'Programado',
  EN_CURSO: 'En curso', FINALIZADO: 'Finalizado', CANCELADO: 'Cancelado',
};

function cliente() {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}

export async function listarMantenimientos(filtros?: {
  desde: string; hasta: string; estado: EstadoMantenimiento | '';
}): Promise<Mantenimiento[]> {
  const columnas = 'id, activo_id, tecnico_id, descripcion, estado, fecha_registro, inicio_programado, fin_programado, sla_minutos, inicio_real, fin_real, detalle_cierre, activo:inc_activos_ti(nombre,codigo_qr), tecnico:inc_usuarios!inc_mantenimientos_tecnico_id_fkey(nombre)';
  const tamano = 500;
  const filas: Mantenimiento[] = [];
  for (let inicio = 0; ; inicio += tamano) {
    let consulta = cliente().from('inc_mantenimientos').select(columnas);
    if (filtros) {
      consulta = consulta.gte('fecha_registro', `${filtros.desde}T00:00:00-05:00`)
        .lt('fecha_registro', `${desplazarFecha(filtros.hasta, 1)}T00:00:00-05:00`);
      if (filtros.estado) consulta = consulta.eq('estado', filtros.estado);
    }
    const { data, error } = await consulta.order('fecha_registro', { ascending: false })
      .order('id').range(inicio, inicio + tamano - 1);
    if (error) {
      if (error.code === 'PGRST205') throw new Error('El módulo requiere la migración 36 en Supabase.');
      throw new Error(error.message);
    }
    filas.push(...((data ?? []) as unknown as Mantenimiento[]));
    if (!data || data.length < tamano) return filas;
  }
}

export async function listarTecnicosMantenimiento(activo: string, inicio: string, fin: string, id?: string): Promise<TecnicoDisponible[]> {
  const { data, error } = await cliente().rpc('inc_tecnicos_mantenimiento', {
    p_activo_id: activo, p_inicio: fechaLimaIso(inicio), p_fin: fechaLimaIso(fin), p_mantenimiento_id: id ?? null,
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as TecnicoDisponible[]).sort((a, b) =>
    Number(b.disponible) - Number(a.disponible)
    || (Number(a.incidentes) + Number(a.mantenimientos)) - (Number(b.incidentes) + Number(b.mantenimientos))
    || a.nombre.localeCompare(b.nombre, 'es')
  );
}

function fechaLimaIso(valor: string): string {
  return new Date(valor + '-05:00').toISOString();
}

export function campoFechaLima(valor: Date | string): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(valor)).replace(' ', 'T');
}

export function duracionMinutos(inicio: string | null, fin: string | null): number | null {
  if (!inicio || !fin) return null;
  return Math.ceil((new Date(fin).getTime() - new Date(inicio).getTime()) / 60_000);
}

export async function programarMantenimiento(input: {
  id?: string; activo: string; descripcion: string; inicio: string; fin: string; tecnico: string;
}): Promise<void> {
  const inicio = fechaLimaIso(input.inicio);
  const fin = fechaLimaIso(input.fin);
  const sla = duracionMinutos(inicio, fin);
  if (sla === null || sla <= 0) throw new Error('El fin programado debe ser posterior al inicio.');
  const { error } = await cliente().rpc('inc_programar_mantenimiento', {
    p_mantenimiento_id: input.id ?? null, p_activo_id: input.activo, p_descripcion: input.descripcion,
    p_inicio: inicio, p_fin: fin, p_sla_minutos: sla, p_tecnico_id: input.tecnico,
  });
  if (error) throw new Error(error.message);
}

export async function avanzarMantenimiento(id: string, accion: 'INICIAR' | 'FINALIZAR' | 'CANCELAR', detalle?: string): Promise<void> {
  const { error } = await cliente().rpc('inc_avanzar_mantenimiento', {
    p_mantenimiento_id: id, p_accion: accion, p_detalle: detalle ?? null,
  });
  if (error) throw new Error(error.message);
}
