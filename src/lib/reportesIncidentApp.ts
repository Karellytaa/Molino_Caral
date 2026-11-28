import { supabase } from './supabase';

export interface ConteoIncidentes {
  prioridad?: string;
  estado?: string;
  fecha?: string;
  total: number;
}

export interface EstadisticasIncidentApp {
  total_incidentes_periodo: number;
  total_resueltos_periodo: number;
  tiempo_promedio_resolucion_horas: number | null;
  por_prioridad: ConteoIncidentes[];
  por_estado: ConteoIncidentes[];
  resueltos_por_dia: ConteoIncidentes[];
}

export interface TecnicoRendimientoIncidentApp {
  posicion: number;
  tecnico_id: string;
  nombre: string;
  sucursal_nombre: string;
  resueltos: number;
  asignados: number;
  pendientes: number;
  tiempo_promedio_horas: number | null;
}

export interface RendimientoTecnicosIncidentApp {
  total_tecnicos: number;
  top: TecnicoRendimientoIncidentApp[];
  menor: TecnicoRendimientoIncidentApp[];
}

export interface IncidentePorSucursal {
  sucursal_id: string;
  sucursal_nombre: string;
  total: number;
  resueltos: number;
  pendientes: number;
  abiertos: number;
  en_proceso: number;
  tiempo_promedio_horas: number | null;
}

export interface IncidentePorCategoria {
  categoria: string;
  total: number;
  resueltos: number;
  pendientes: number;
}

export interface IncidentePendiente {
  id: string;
  titulo: string;
  categoria: string;
  prioridad: string;
  estado: string;
  fecha_registro: string;
  fecha_resolucion: string | null;
  sucursal_id: string;
  sucursal_nombre: string;
  tecnico_id: string | null;
  tecnico_nombre: string | null;
  antiguedad_horas: number;
}

export interface IncidenteDetalleReporte {
  id: string;
  titulo: string;
  descripcion: string;
  categoria: string;
  prioridad: string;
  estado: string;
  fecha_registro: string;
  fecha_resolucion: string | null;
  solicitante_id: string | null;
  solicitante_nombre: string | null;
  tecnico_id: string | null;
  tecnico_nombre: string | null;
  sucursal_id: string;
  sucursal_nombre: string;
  tiempo_resolucion_horas: number | null;
}

export interface ReportesComplementariosIncidentApp {
  por_sucursal: IncidentePorSucursal[];
  por_categoria: IncidentePorCategoria[];
  pendientes: IncidentePendiente[];
  detalle: IncidenteDetalleReporte[];
  tiempos: {
    promedio_resolucion_horas: number | null;
    promedio_antiguedad_pendientes_horas: number | null;
  };
}

export interface SucursalReporteIncidentApp {
  id: string;
  nombre: string;
}

export interface DatosReporteIncidentApp {
  estadisticas: EstadisticasIncidentApp;
  rendimiento: RendimientoTecnicosIncidentApp;
  complementarios: ReportesComplementariosIncidentApp;
  sucursales: SucursalReporteIncidentApp[];
}

export async function cargarDatosReporteIncidentApp(
  fechaInicio: string,
  fechaFin: string,
  sucursalId: string | null
): Promise<DatosReporteIncidentApp> {
  if (!supabase) {
    throw new Error('Supabase no está configurado.');
  }

  const [estadisticasResult, rendimientoResult, sucursalesResult] = await Promise.all([
    supabase.rpc('inc_estadisticas_admin', {
      p_fecha_inicio: fechaInicio,
      p_fecha_fin: fechaFin,
      p_sucursal_id: sucursalId,
    }),
    supabase.rpc('inc_rendimiento_tecnicos', {
      p_fecha_inicio: fechaInicio,
      p_fecha_fin: fechaFin,
      p_sucursal_id: sucursalId,
      p_limite: 10,
    }),
    supabase
      .from('inc_sucursales')
      .select('id, nombre')
      .eq('activa', true)
      .order('nombre'),
  ]);

  if (estadisticasResult.error) throw new Error(estadisticasResult.error.message);
  if (rendimientoResult.error) throw new Error(rendimientoResult.error.message);
  if (sucursalesResult.error) {
    throw new Error(`No se pudieron cargar las sucursales: ${sucursalesResult.error.message}`);
  }
  if (!estadisticasResult.data || !rendimientoResult.data) {
    throw new Error('El servidor no devolvió los datos del reporte de IncidentApp.');
  }

  const complementariosResult = await supabase.rpc('inc_reportes_incidentes', {
    p_fecha_inicio: fechaInicio,
    p_fecha_fin: fechaFin,
    p_sucursal_id: sucursalId,
    p_tecnico_id: null,
    p_estado: null,
    p_prioridad: null,
  });
  if (complementariosResult.error) {
    throw new Error(complementariosResult.error.message);
  }
  if (!complementariosResult.data) {
    throw new Error('El servidor no devolvió los reportes complementarios de IncidentApp.');
  }

  return {
    estadisticas: estadisticasResult.data as EstadisticasIncidentApp,
    rendimiento: rendimientoResult.data as RendimientoTecnicosIncidentApp,
    complementarios: complementariosResult.data as ReportesComplementariosIncidentApp,
    sucursales: sucursalesResult.data || [],
  };
}
