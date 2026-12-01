import { duracionMinutos } from './mantenimientos';
import type { EstadoMantenimiento, Mantenimiento } from './mantenimientos';
import { desplazarFecha, fechaCalendarioPeru, formatearFechaPeru } from '../utils/erpRules';

export interface GrupoActividadMantenimiento {
  inicio: string;
  fin: string;
  total: number;
}

export interface CargaTecnicoMantenimiento {
  nombre: string;
  activos: number;
  finalizados: number;
}

export interface ResumenMantenimientos {
  estados: Record<EstadoMantenimiento, number>;
  tecnicos: [string, CargaTecnicoMantenimiento][];
  vencidos: number;
  medidos: number;
  minutos: number;
  evaluados: number;
  dentroSla: number;
}

export interface ComparacionSlaMantenimiento {
  id: string;
  activo: string;
  descripcion: string;
  fecha: string;
  previsto: number;
  real: number;
}

const diaMs = 86_400_000;

export function agruparRegistros(
  registros: Mantenimiento[],
  desde: string,
  hasta: string
): GrupoActividadMantenimiento[] {
  const primerDia = Date.parse(`${desde}T00:00:00Z`);
  const dias = (Date.parse(`${hasta}T00:00:00Z`) - primerDia) / diaMs + 1;
  const amplitud = Math.ceil(dias / 10);
  const grupos = Array.from({ length: Math.ceil(dias / amplitud) }, (_, indice) => {
    const desplazamiento = indice * amplitud;
    const inicio = desplazarFecha(desde, desplazamiento);
    const fin = desplazarFecha(desde, Math.min(desplazamiento + amplitud, dias) - 1);
    return { inicio, fin, total: 0 };
  });

  for (const item of registros) {
    const dia = fechaCalendarioPeru(new Date(item.fecha_registro));
    const indice = Math.floor((Date.parse(`${dia}T00:00:00Z`) - primerDia) / diaMs / amplitud);
    if (grupos[indice]) grupos[indice].total += 1;
  }
  return grupos;
}

export function resumirMantenimientos(registros: Mantenimiento[], ahora = Date.now()): ResumenMantenimientos {
  const estados: Record<EstadoMantenimiento, number> = {
    PENDIENTE: 0, PROGRAMADO: 0, EN_CURSO: 0, FINALIZADO: 0, CANCELADO: 0,
  };
  const porTecnico = new Map<string, CargaTecnicoMantenimiento>();
  let vencidos = 0;
  let medidos = 0;
  let minutos = 0;
  let evaluados = 0;
  let dentroSla = 0;

  for (const item of registros) {
    estados[item.estado] += 1;
    const activo = item.estado === 'PROGRAMADO' || item.estado === 'EN_CURSO';
    if (activo && item.fin_programado && Date.parse(item.fin_programado) < ahora) vencidos += 1;

    if (item.estado === 'FINALIZADO') {
      const duracion = duracionMinutos(item.inicio_real, item.fin_real);
      if (duracion !== null && Number.isFinite(duracion) && duracion >= 0) {
        medidos += 1;
        minutos += duracion;
        if (item.sla_minutos !== null && item.sla_minutos > 0) {
          evaluados += 1;
          if (duracion <= item.sla_minutos) dentroSla += 1;
        }
      }
    }

    if (item.tecnico_id && (activo || item.estado === 'FINALIZADO')) {
      const nombre = item.tecnico?.nombre ?? 'Nombre no disponible';
      const tecnico = porTecnico.get(item.tecnico_id) ?? { nombre, activos: 0, finalizados: 0 };
      if (activo) tecnico.activos += 1;
      else tecnico.finalizados += 1;
      porTecnico.set(item.tecnico_id, tecnico);
    }
  }

  const tecnicos = [...porTecnico.entries()].sort(([, a], [, b]) =>
    b.activos - a.activos || b.finalizados - a.finalizados || a.nombre.localeCompare(b.nombre, 'es')
  );
  return { estados, tecnicos, vencidos, medidos, minutos, evaluados, dentroSla };
}

export function compararSlaMantenimientos(registros: Mantenimiento[]): ComparacionSlaMantenimiento[] {
  return registros.flatMap((item) => {
    if (item.estado !== 'FINALIZADO' || item.sla_minutos === null || item.sla_minutos <= 0) return [];
    const real = duracionMinutos(item.inicio_real, item.fin_real);
    if (real === null || !Number.isFinite(real) || real < 0) return [];
    return [{
      id: item.id,
      activo: item.activo?.nombre ?? 'Activo',
      descripcion: item.descripcion,
      fecha: item.fin_real ? formatearFechaPeru(item.fin_real) : '—',
      previsto: item.sla_minutos,
      real,
    }];
  });
}
