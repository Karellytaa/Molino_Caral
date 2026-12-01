import type { ReactNode } from 'react';
import { CalendarClock, CheckCircle2, Clock, ListChecks, ShieldCheck, TriangleAlert } from 'lucide-react';
import { duracionMinutos, estadosMantenimiento } from '../lib/mantenimientos';
import type { EstadoMantenimiento, Mantenimiento } from '../lib/mantenimientos';
import { desplazarFecha, fechaCalendarioPeru } from '../utils/erpRules';

const coloresEstado: Record<EstadoMantenimiento, string> = {
  PENDIENTE: 'bg-amber-500', PROGRAMADO: 'bg-blue-600', EN_CURSO: 'bg-violet-600',
  FINALIZADO: 'bg-emerald-700', CANCELADO: 'bg-stone-500',
};
const formato = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 });
const fechaCorta = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fechaCompleta = new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeZone: 'UTC' });
const diaMs = 86_400_000;

function agruparRegistros(registros: Mantenimiento[], desde: string, hasta: string) {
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

function resumir(registros: Mantenimiento[]) {
  const estados = { PENDIENTE: 0, PROGRAMADO: 0, EN_CURSO: 0, FINALIZADO: 0, CANCELADO: 0 };
  const porTecnico = new Map<string, { nombre: string; activos: number; finalizados: number }>();
  const ahora = Date.now();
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

function Panel({ titulo, descripcion, children }: { titulo: string; descripcion: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-stone-200 p-4 sm:p-5">
      <h3 className="font-bold text-stone-900">{titulo}</h3>
      <p className="mb-4 mt-1 text-xs text-stone-600">{descripcion}</p>
      {children}
    </section>
  );
}

export function IndicadoresMantenimiento({ registros, desde, hasta }: { registros: Mantenimiento[]; desde: string; hasta: string }) {
  const { estados, tecnicos, vencidos, medidos, minutos, evaluados, dentroSla } = resumir(registros);
  const actividad = agruparRegistros(registros, desde, hasta);
  const sla = evaluados ? dentroSla / evaluados * 100 : null;
  const maxActividad = Math.max(1, ...actividad.map((grupo) => grupo.total));
  const maxEstado = Math.max(1, ...Object.values(estados));
  const maxTecnicos = Math.max(1, ...tecnicos.map(([, tecnico]) => tecnico.activos + tecnico.finalizados));
  const indicadores = [
    { icono: ListChecks, titulo: 'Registrados', valor: registros.length, detalle: 'En el periodo consultado', color: 'text-emerald-800 bg-emerald-50' },
    { icono: CalendarClock, titulo: 'Pendientes de asignación', valor: estados.PENDIENTE, detalle: 'Requieren programación', color: 'text-amber-900 bg-amber-50' },
    { icono: TriangleAlert, titulo: 'Vencidos sin concluir', valor: vencidos, detalle: 'Superaron el fin previsto', color: 'text-rose-800 bg-rose-50' },
    { icono: CheckCircle2, titulo: 'Finalizados', valor: estados.FINALIZADO, detalle: 'Trabajos cerrados', color: 'text-blue-800 bg-blue-50' },
    { icono: ShieldCheck, titulo: 'Cumplimiento SLA', valor: sla === null ? '—' : `${formato.format(sla)} %`, detalle: evaluados ? `${dentroSla} de ${evaluados} cierres evaluados` : 'Sin cierres evaluables', color: 'text-emerald-800 bg-emerald-50' },
    { icono: Clock, titulo: 'Duración real promedio', valor: medidos ? `${formato.format(minutos / medidos)} min` : '—', detalle: medidos ? `${medidos} cierres con tiempo registrado` : 'Sin tiempos registrados', color: 'text-violet-800 bg-violet-50' },
  ];

  return (
    <section aria-label="Indicadores de mantenimientos" className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {indicadores.map(({ icono: Icono, titulo, valor, detalle, color }) => (
          <article key={titulo} className="rounded-xl border border-stone-200 p-4">
            <div className="flex items-center gap-2">
              <span className={`rounded-lg p-2 ${color}`}><Icono className="h-4 w-4" aria-hidden="true" /></span>
              <h3 className="text-sm font-semibold text-stone-700">{titulo}</h3>
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-stone-900">{valor}</p>
            <p className="mt-1 text-xs text-stone-600">{detalle}</p>
          </article>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel titulo="Evolución de registros" descripcion="Mantenimientos agrupados por fecha de registro.">
          <div className="overflow-x-auto">
            <ol className="flex min-w-max border-b border-stone-200">
              {actividad.map((grupo) => {
                const primerDia = new Date(grupo.inicio);
                const ultimoDia = new Date(grupo.fin);
                const rango = grupo.inicio === grupo.fin ? fechaCompleta.format(primerDia) : fechaCompleta.formatRange(primerDia, ultimoDia);
                return (
                  <li key={grupo.inicio} aria-label={`${rango}, ${grupo.total} registros`} title={rango}
                    className="flex h-36 min-w-12 flex-1 flex-col items-center justify-end gap-1 px-1">
                    <div className="flex h-24 w-full flex-col items-center justify-end">
                      <span aria-hidden="true" className="text-xs font-semibold tabular-nums">{grupo.total}</span>
                      <div aria-hidden="true" className="w-7 rounded-t bg-emerald-700" style={{ height: `${grupo.total / maxActividad * 72}%` }} />
                    </div>
                    <span aria-hidden="true" className="pb-1 text-center text-[10px] text-stone-600">{fechaCorta.format(primerDia)}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        </Panel>

        <Panel titulo="Distribución por estado" descripcion="Estado actual de los trabajos registrados en el periodo.">
          <ul className="space-y-3">
            {(Object.keys(estadosMantenimiento) as EstadoMantenimiento[]).map((estado) => (
              <li key={estado} className="grid grid-cols-[minmax(6rem,1fr)_minmax(2rem,1fr)_2rem] items-center gap-2 text-xs">
                <span>{estadosMantenimiento[estado]}</span>
                <div aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-stone-100">
                  <div className={`h-full rounded-full ${coloresEstado[estado]}`} style={{ width: `${estados[estado] / maxEstado * 100}%` }} />
                </div>
                <span className="text-right font-semibold tabular-nums">{estados[estado]}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel titulo="Carga por técnico" descripcion="Trabajos programados o en curso y trabajos finalizados del periodo.">
          {tecnicos.length ? (
            <>
              <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
                <li className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-blue-600" aria-hidden="true" /> Activos</li>
                <li className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-700" aria-hidden="true" /> Finalizados</li>
              </ul>
              <ul className="max-h-64 space-y-3 overflow-y-auto pr-1">
                {tecnicos.map(([id, tecnico]) => (
                  <li key={id} className="space-y-1 text-xs">
                    <div className="flex flex-wrap justify-between gap-x-2">
                      <span className="font-semibold">{tecnico.nombre}</span>
                      <span className="text-stone-600">{tecnico.activos} activos · {tecnico.finalizados} finalizados</span>
                    </div>
                    <div aria-hidden="true" className="flex h-2.5 overflow-hidden rounded-full bg-stone-100">
                      <span className="bg-blue-600" style={{ width: `${tecnico.activos / maxTecnicos * 100}%` }} />
                      <span className="bg-emerald-700" style={{ width: `${tecnico.finalizados / maxTecnicos * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="py-5 text-sm text-stone-600">Aún no hay trabajos asignados o finalizados en el periodo.</p>}
        </Panel>

        <Panel titulo="Cumplimiento del SLA" descripcion="Compara la duración real de los trabajos finalizados con el SLA asignado.">
          {sla === null ? <p className="py-5 text-sm text-stone-600">Se mostrará al finalizar un trabajo con duración registrada y SLA definido.</p> : (
            <>
              <div aria-hidden="true" className="flex h-4 overflow-hidden rounded-full bg-stone-100">
                <span className="bg-emerald-700" style={{ width: `${sla}%` }} />
                <span className="bg-rose-600" style={{ width: `${100 - sla}%` }} />
              </div>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex justify-between gap-2"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-700" aria-hidden="true" /> Dentro del SLA</span><strong>{dentroSla} · {formato.format(sla)} %</strong></li>
                <li className="flex justify-between gap-2"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-rose-600" aria-hidden="true" /> Fuera del SLA</span><strong>{evaluados - dentroSla} · {formato.format(100 - sla)} %</strong></li>
              </ul>
            </>
          )}
        </Panel>
      </div>
    </section>
  );
}
