import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Download, FileText, RefreshCw } from 'lucide-react';
import {
  cargarDatosReporteIncidentApp,
  ConteoIncidentes,
  DatosReporteIncidentApp,
  TecnicoRendimientoIncidentApp,
} from '../lib/reportesIncidentApp';
import { PerfilUsuario } from '../types/erp';
import { TablePagination, useTablePagination } from './useTablePagination';

interface ReportesIncidentesProps {
  usuarioActual: PerfilUsuario;
}

type Agrupacion = 'prioridad' | 'estado';
type ListaTecnicos = 'top' | 'menor';
type VistaComplementaria = 'sucursales' | 'categorias' | 'pendientes' | 'detalle';

const COLORES_PRIORIDAD: Record<string, string> = {
  Alta: '#E85D04',
  Media: '#F4B82E',
  Baja: '#197348',
};

const COLORES_ESTADO: Record<string, string> = {
  Abierto: '#E85D04',
  'En proceso': '#F4B82E',
  Resuelto: '#197348',
  Cerrado: '#0F472D',
};

function fechaHoyLima(): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const valores = Object.fromEntries(partes.map((parte) => [parte.type, parte.value]));
  return `${valores.year}-${valores.month}-${valores.day}`;
}

function fechaAnterior(fecha: string, dias: number): string {
  const [year, month, day] = fecha.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day - dias)).toISOString().slice(0, 10);
}

function formatearNumero(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return value.toLocaleString('es-PE', { maximumFractionDigits: 2 });
}

function etiquetaFecha(fecha: string): string {
  const [year, month, day] = fecha.split('-');
  return year && month && day ? `${day}/${month}` : fecha;
}

function nombreConteo(item: ConteoIncidentes, agrupacion: Agrupacion): string {
  return agrupacion === 'prioridad'
    ? item.prioridad || 'Sin prioridad'
    : item.estado || 'Sin estado';
}

function colorConteo(item: ConteoIncidentes, agrupacion: Agrupacion): string {
  const nombre = nombreConteo(item, agrupacion);
  const paleta = agrupacion === 'prioridad' ? COLORES_PRIORIDAD : COLORES_ESTADO;
  return paleta[nombre] || '#197348';
}

function descargarCsv(datos: DatosReporteIncidentApp, fechaInicio: string, fechaFin: string) {
  const rows: Array<Array<string | number>> = [
    ['Resumen', 'Valor'],
    ['Total del período', datos.estadisticas.total_incidentes_periodo],
    ['Resueltos', datos.estadisticas.total_resueltos_periodo],
    ['Tiempo promedio de resolución (horas)', datos.estadisticas.tiempo_promedio_resolucion_horas ?? '—'],
    [],
    ['Incidentes por prioridad', 'Cantidad'],
    ...datos.estadisticas.por_prioridad.map((item) => [item.prioridad || '', item.total]),
    [],
    ['Incidentes por estado', 'Cantidad'],
    ...datos.estadisticas.por_estado.map((item) => [item.estado || '', item.total]),
    [],
    ['Resueltos por día', 'Cantidad'],
    ...datos.estadisticas.resueltos_por_dia.map((item) => [item.fecha || '', item.total]),
    [],
    ['Top Técnicos'],
    ['Posición', 'Técnico', 'Sucursal', 'Resueltos', 'Asignados', 'Pendientes', 'Tiempo promedio (horas)'],
    ...datos.rendimiento.top.map((item) => [
      item.posicion,
      item.nombre,
      item.sucursal_nombre,
      item.resueltos,
      item.asignados,
      item.pendientes,
      item.tiempo_promedio_horas ?? '—',
    ]),
    [],
    ['Menor Resolución'],
    ['Posición', 'Técnico', 'Sucursal', 'Resueltos', 'Asignados', 'Pendientes', 'Tiempo promedio (horas)'],
    ...datos.rendimiento.menor.map((item) => [
      item.posicion,
      item.nombre,
      item.sucursal_nombre,
      item.resueltos,
      item.asignados,
      item.pendientes,
      item.tiempo_promedio_horas ?? '—',
    ]),
    [],
    ['Incidentes por sucursal', 'Total', 'Resueltos', 'Pendientes', 'Abiertos', 'En proceso', 'Tiempo promedio (horas)'],
    ...datos.complementarios.por_sucursal.map((item) => [
      item.sucursal_nombre,
      item.total,
      item.resueltos,
      item.pendientes,
      item.abiertos,
      item.en_proceso,
      item.tiempo_promedio_horas ?? '—',
    ]),
    [],
    ['Incidentes por categoría', 'Total', 'Resueltos', 'Pendientes'],
    ...datos.complementarios.por_categoria.map((item) => [
      item.categoria,
      item.total,
      item.resueltos,
      item.pendientes,
    ]),
    [],
    ['Incidentes pendientes'],
    ['Título', 'Sucursal', 'Categoría', 'Prioridad', 'Estado', 'Técnico', 'Antigüedad (horas)'],
    ...datos.complementarios.pendientes.map((item) => [
      item.titulo,
      item.sucursal_nombre,
      item.categoria,
      item.prioridad,
      item.estado,
      item.tecnico_nombre || 'Sin asignar',
      item.antiguedad_horas,
    ]),
    [],
    ['Detalle de incidentes'],
    ['Título', 'Sucursal', 'Categoría', 'Prioridad', 'Estado', 'Técnico', 'Fecha registro', 'Fecha resolución'],
    ...datos.complementarios.detalle.map((item) => [
      item.titulo,
      item.sucursal_nombre,
      item.categoria,
      item.prioridad,
      item.estado,
      item.tecnico_nombre || 'Sin asignar',
      item.fecha_registro,
      item.fecha_resolucion || '—',
    ]),
  ];
  const csv = rows
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    .join('\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `reporte-incidentes-${fechaInicio}-${fechaFin}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

const TablaTecnicos: React.FC<{ tecnicos: TecnicoRendimientoIncidentApp[] }> = ({ tecnicos }) => {
  const paginaTecnicos = useTablePagination(tecnicos);

  return tecnicos.length === 0 ? (
    <p className="p-8 text-center text-sm text-stone-600">Sin técnicos en este período</p>
  ) : (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[850px] text-left text-sm">
        <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
          <tr>
            <th className="px-3 py-3">Posición</th>
            <th className="px-3 py-3">Técnico</th>
            <th className="px-3 py-3">Sucursal</th>
            <th className="px-3 py-3">Resueltos</th>
            <th className="px-3 py-3">Asignados</th>
            <th className="px-3 py-3">Pendientes</th>
            <th className="px-3 py-3">Tiempo promedio (h)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-200">
          {paginaTecnicos.pageRows.map((tecnico) => (
            <tr key={tecnico.tecnico_id}>
              <td className="px-3 py-3.5 text-stone-700">{tecnico.posicion}</td>
              <td className="px-3 py-3.5 font-semibold text-stone-900">{tecnico.nombre}</td>
              <td className="px-3 py-3.5 text-stone-700">{tecnico.sucursal_nombre}</td>
              <td className="px-3 py-3.5 text-stone-700">{formatearNumero(tecnico.resueltos)}</td>
              <td className="px-3 py-3.5 text-stone-700">{formatearNumero(tecnico.asignados)}</td>
              <td className="px-3 py-3.5 text-stone-700">{formatearNumero(tecnico.pendientes)}</td>
              <td className="px-3 py-3.5 text-stone-700">{formatearNumero(tecnico.tiempo_promedio_horas)}</td>
            </tr>
          ))}
        </tbody>
        </table>
      </div>
      <TablePagination
        page={paginaTecnicos.page}
        totalPages={paginaTecnicos.totalPages}
        totalRows={paginaTecnicos.totalRows}
        onPageChange={paginaTecnicos.setPage}
      />
    </>
  );
};

export const ReportesIncidentes: React.FC<ReportesIncidentesProps> = ({ usuarioActual }) => {
  const hoy = useMemo(fechaHoyLima, []);
  const [fechaInicio, setFechaInicio] = useState(() => fechaAnterior(hoy, 30));
  const [fechaFin, setFechaFin] = useState(hoy);
  const [sucursalId, setSucursalId] = useState('');
  const [datos, setDatos] = useState<DatosReporteIncidentApp | null>(null);
  const [agrupacion, setAgrupacion] = useState<Agrupacion>('prioridad');
  const [listaTecnicos, setListaTecnicos] = useState<ListaTecnicos>('top');
  const [vistaComplementaria, setVistaComplementaria] = useState<VistaComplementaria>('sucursales');
  const [cargando, setCargando] = useState(false);
  const [exportandoPdf, setExportandoPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = async () => {
    if (!fechaInicio || !fechaFin || fechaInicio > fechaFin) {
      setError('El rango de fechas no es válido.');
      setDatos(null);
      return;
    }

    setCargando(true);
    setError(null);
    try {
      const resultado = await cargarDatosReporteIncidentApp(
        fechaInicio,
        fechaFin,
        sucursalId || null
      );
      setDatos(resultado);
    } catch (err) {
      setDatos(null);
      setError(err instanceof Error ? err.message : 'No se pudo cargar el reporte de incidentes.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, []);

  const conteos = datos
    ? agrupacion === 'prioridad'
      ? datos.estadisticas.por_prioridad
      : datos.estadisticas.por_estado
    : [];
  const maxConteo = Math.max(1, ...conteos.map((item) => item.total));
  const tecnicos = datos
    ? listaTecnicos === 'top'
      ? datos.rendimiento.top
      : datos.rendimiento.menor
    : [];
  const paginaSucursales = useTablePagination(datos?.complementarios.por_sucursal || []);
  const paginaCategorias = useTablePagination(datos?.complementarios.por_categoria || []);
  const paginaPendientes = useTablePagination(datos?.complementarios.pendientes || []);
  const paginaDetalle = useTablePagination(datos?.complementarios.detalle || []);
  const maxResueltosDia = Math.max(
    1,
    ...(datos?.estadisticas.resueltos_por_dia || []).map((item) => item.total)
  );
  const sucursalSeleccionada = datos?.sucursales.find((sucursal) => sucursal.id === sucursalId);

  const exportarPdf = async () => {
    if (!datos) return;
    setExportandoPdf(true);
    setError(null);
    try {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const { exportarReporteIncidentAppPdf } = await import('../lib/reportesIncidentAppPdf');
      exportarReporteIncidentAppPdf({
        datos,
        fechaInicio,
        fechaFin,
        sucursalNombre: sucursalSeleccionada?.nombre || 'Todas',
        usuarioNombre: usuarioActual.nombre_completo || usuarioActual.email,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el PDF.');
    } finally {
      setExportandoPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-stone-900">Reportes de IncidentApp</h2>
            <p className="mt-1 text-sm text-stone-600">
              Consulta incidentes y rendimiento con los permisos de tu perfil móvil.
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <label className="text-xs font-semibold text-stone-700">
            Desde
            <input
              type="date"
              value={fechaInicio}
              onChange={(event) => setFechaInicio(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"
            />
          </label>
          <label className="text-xs font-semibold text-stone-700">
            Hasta
            <input
              type="date"
              value={fechaFin}
              onChange={(event) => setFechaFin(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"
            />
          </label>
          <label className="text-xs font-semibold text-stone-700">
            Sucursal
            <select
              value={sucursalId}
              onChange={(event) => setSucursalId(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"
            >
              <option value="">Todas</option>
              {(datos?.sucursales || []).map((sucursal) => (
                <option key={sucursal.id} value={sucursal.id}>{sucursal.nombre}</option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => void cargar()}
              disabled={cargando}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-700 px-4 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />
              {cargando ? 'Consultando...' : 'Consultar'}
            </button>
          </div>
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={() => datos && descargarCsv(datos, fechaInicio, fechaFin)}
              disabled={!datos || cargando}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-stone-300 px-3 text-sm font-semibold text-stone-700 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => void exportarPdf()}
              disabled={!datos || cargando || exportandoPdf}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#197348] px-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              <FileText className={`h-4 w-4 ${exportandoPdf ? 'animate-pulse' : ''}`} />
              {exportandoPdf ? 'PDF...' : 'PDF'}
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {cargando && !datos && (
        <section className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-600">
          Consultando reportes de IncidentApp...
        </section>
      )}

      {datos && (
        <>
          {datos.estadisticas.total_incidentes_periodo === 0 && (
            <p className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-600">
              No hay incidentes para el período y sucursal seleccionados.
            </p>
          )}

          <section aria-label="Resumen de incidentes" className="grid gap-4 sm:grid-cols-3">
            {[
              {
                etiqueta: 'Total del período',
                valor: datos.estadisticas.total_incidentes_periodo,
              },
              {
                etiqueta: 'Resueltos',
                valor: datos.estadisticas.total_resueltos_periodo,
              },
              {
                etiqueta: 'Tiempo promedio de resolución (h)',
                valor: datos.estadisticas.tiempo_promedio_resolucion_horas,
              },
            ].map((metrica) => (
              <article key={metrica.etiqueta} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-medium text-stone-600">{metrica.etiqueta}</p>
                <p className="mt-2 text-3xl font-bold text-[#197348]">{formatearNumero(metrica.valor)}</p>
              </article>
            ))}
          </section>

          <div className="grid gap-5 xl:grid-cols-2">
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-stone-900">Incidentes por</h3>
                  <p className="mt-1 text-xs text-stone-600">Distribución devuelta por IncidentApp.</p>
                </div>
                <div className="flex rounded-xl bg-stone-100 p-1" role="group" aria-label="Agrupar incidentes por">
                  {(['prioridad', 'estado'] as Agrupacion[]).map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setAgrupacion(value)}
                      aria-pressed={agrupacion === value}
                      className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                        agrupacion === value
                          ? 'selected-control bg-amber-400 text-stone-900'
                          : 'text-stone-600 hover:bg-white'
                      }`}
                    >
                      {value === 'prioridad' ? 'Prioridad' : 'Estado'}
                    </button>
                  ))}
                </div>
              </div>
              {conteos.length === 0 ? (
                <p className="py-12 text-center text-sm text-stone-600">Sin datos para mostrar.</p>
              ) : (
                <div className="mt-5 space-y-4">
                  {conteos.map((item) => {
                    const nombre = nombreConteo(item, agrupacion);
                    return (
                      <div key={nombre} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-3">
                        <span className="truncate text-sm font-medium text-stone-700">{nombre}</span>
                        <div className="h-3 overflow-hidden rounded-full bg-stone-100">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${(item.total / maxConteo) * 100}%`,
                              backgroundColor: colorConteo(item, agrupacion),
                            }}
                          />
                        </div>
                        <span className="text-right text-sm font-bold text-stone-900">{formatearNumero(item.total)}</span>
                      </div>
                    );
                  })}
                  <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-stone-200 pt-4">
                    {conteos.map((item) => (
                      <span key={nombreConteo(item, agrupacion)} className="inline-flex items-center gap-2 text-xs text-stone-600">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: colorConteo(item, agrupacion) }}
                        />
                        {nombreConteo(item, agrupacion)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="font-bold text-stone-900">Resueltos por día</h3>
              <p className="mt-1 text-xs text-stone-600">Conteo diario según la zona horaria de Lima.</p>
              {datos.estadisticas.resueltos_por_dia.length === 0 ? (
                <p className="py-12 text-center text-sm text-stone-600">Sin incidentes resueltos en este período.</p>
              ) : (
                <div className="mt-5 overflow-x-auto pb-2">
                  <div className="flex h-48 min-w-max items-end gap-2 border-b border-stone-200 px-1">
                    {datos.estadisticas.resueltos_por_dia.map((item) => {
                      const height = Math.max(4, (item.total / maxResueltosDia) * 150);
                      return (
                        <div
                          key={item.fecha}
                          className="flex h-full w-9 flex-col items-center justify-end gap-1"
                          title={`${etiquetaFecha(item.fecha || '')}: ${item.total}`}
                        >
                          <span className="text-[10px] font-semibold text-stone-600">{item.total}</span>
                          <div
                            className="w-5 rounded-t-md bg-[#197348]"
                            style={{ height: `${height}px` }}
                          />
                          <span className="pb-1 text-[9px] text-stone-600">{etiquetaFecha(item.fecha || '')}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          </div>

          <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
            <div className="border-b border-stone-200 p-4">
              <h3 className="font-bold text-stone-900">Reportes complementarios</h3>
              <p className="mt-1 text-xs text-stone-600">
                Comparaciones, pendientes y detalle calculados en Supabase.
              </p>
              <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Reportes complementarios">
                {([
                  ['sucursales', 'Por sucursal'],
                  ['categorias', 'Por categoría'],
                  ['pendientes', 'Abiertos / En proceso'],
                  ['detalle', 'Detalle'],
                ] as const).map(([codigo, etiqueta]) => (
                  <button
                    key={codigo}
                    type="button"
                    role="tab"
                    aria-selected={vistaComplementaria === codigo}
                    onClick={() => setVistaComplementaria(codigo)}
                    className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                      vistaComplementaria === codigo
                        ? 'selected-control bg-amber-100 text-amber-900'
                        : 'bg-stone-100 text-stone-700'
                    }`}
                  >
                    {etiqueta}
                  </button>
                ))}
              </div>
            </div>

            {vistaComplementaria === 'sucursales' && (
              datos.complementarios.por_sucursal.length === 0 ? (
                <p className="p-8 text-center text-sm text-stone-600">Sin datos por sucursal.</p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] text-left text-sm">
                    <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
                      <tr>
                        <th className="px-3 py-3">Sucursal</th>
                        <th className="px-3 py-3">Total</th>
                        <th className="px-3 py-3">Resueltos</th>
                        <th className="px-3 py-3">Pendientes</th>
                        <th className="px-3 py-3">Abiertos</th>
                        <th className="px-3 py-3">En proceso</th>
                        <th className="px-3 py-3">Promedio (h)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200">
                      {paginaSucursales.pageRows.map((item) => (
                        <tr key={item.sucursal_id}>
                          <td className="px-3 py-3.5 font-semibold text-stone-900">{item.sucursal_nombre}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.total}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.resueltos}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.pendientes}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.abiertos}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.en_proceso}</td>
                          <td className="px-3 py-3.5 text-stone-700">{formatearNumero(item.tiempo_promedio_horas)}</td>
                        </tr>
                      ))}
                    </tbody>
                    </table>
                  </div>
                  <TablePagination
                    page={paginaSucursales.page}
                    totalPages={paginaSucursales.totalPages}
                    totalRows={paginaSucursales.totalRows}
                    onPageChange={paginaSucursales.setPage}
                  />
                </>
              )
            )}

            {vistaComplementaria === 'categorias' && (
              datos.complementarios.por_categoria.length === 0 ? (
                <p className="p-8 text-center text-sm text-stone-600">Sin datos por categoría.</p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left text-sm">
                    <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
                      <tr>
                        <th className="px-3 py-3">Categoría</th>
                        <th className="px-3 py-3">Total</th>
                        <th className="px-3 py-3">Resueltos</th>
                        <th className="px-3 py-3">Pendientes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200">
                      {paginaCategorias.pageRows.map((item) => (
                        <tr key={item.categoria}>
                          <td className="px-3 py-3.5 font-semibold text-stone-900">{item.categoria}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.total}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.resueltos}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.pendientes}</td>
                        </tr>
                      ))}
                    </tbody>
                    </table>
                  </div>
                  <TablePagination
                    page={paginaCategorias.page}
                    totalPages={paginaCategorias.totalPages}
                    totalRows={paginaCategorias.totalRows}
                    onPageChange={paginaCategorias.setPage}
                  />
                </>
              )
            )}

            {vistaComplementaria === 'pendientes' && (
              datos.complementarios.pendientes.length === 0 ? (
                <p className="p-8 text-center text-sm text-stone-600">No hay incidentes abiertos ni en proceso.</p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[900px] text-left text-sm">
                    <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
                      <tr>
                        <th className="px-3 py-3">Incidente</th>
                        <th className="px-3 py-3">Sucursal</th>
                        <th className="px-3 py-3">Prioridad</th>
                        <th className="px-3 py-3">Estado</th>
                        <th className="px-3 py-3">Técnico</th>
                        <th className="px-3 py-3">Antigüedad (h)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200">
                      {paginaPendientes.pageRows.map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-3.5 font-semibold text-stone-900">{item.titulo}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.sucursal_nombre}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.prioridad}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.estado}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.tecnico_nombre || 'Sin asignar'}</td>
                          <td className="px-3 py-3.5 text-stone-700">{formatearNumero(item.antiguedad_horas)}</td>
                        </tr>
                      ))}
                    </tbody>
                    </table>
                  </div>
                  <TablePagination
                    page={paginaPendientes.page}
                    totalPages={paginaPendientes.totalPages}
                    totalRows={paginaPendientes.totalRows}
                    onPageChange={paginaPendientes.setPage}
                  />
                </>
              )
            )}

            {vistaComplementaria === 'detalle' && (
              datos.complementarios.detalle.length === 0 ? (
                <p className="p-8 text-center text-sm text-stone-600">Sin incidentes para el período seleccionado.</p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1050px] text-left text-sm">
                    <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
                      <tr>
                        <th className="px-3 py-3">Incidente</th>
                        <th className="px-3 py-3">Sucursal</th>
                        <th className="px-3 py-3">Prioridad</th>
                        <th className="px-3 py-3">Estado</th>
                        <th className="px-3 py-3">Solicitante</th>
                        <th className="px-3 py-3">Técnico</th>
                        <th className="px-3 py-3">Registro</th>
                        <th className="px-3 py-3">Resolución (h)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200">
                      {paginaDetalle.pageRows.map((item) => (
                        <tr key={item.id}>
                          <td className="max-w-[280px] px-3 py-3.5 font-semibold text-stone-900">
                            {item.titulo}
                          </td>
                          <td className="px-3 py-3.5 text-stone-700">{item.sucursal_nombre}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.prioridad}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.estado}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.solicitante_nombre || '—'}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.tecnico_nombre || 'Sin asignar'}</td>
                          <td className="px-3 py-3.5 text-stone-700">{item.fecha_registro}</td>
                          <td className="px-3 py-3.5 text-stone-700">{formatearNumero(item.tiempo_resolucion_horas)}</td>
                        </tr>
                      ))}
                    </tbody>
                    </table>
                  </div>
                  <TablePagination
                    page={paginaDetalle.page}
                    totalPages={paginaDetalle.totalPages}
                    totalRows={paginaDetalle.totalRows}
                    onPageChange={paginaDetalle.setPage}
                  />
                </>
              )
            )}
          </section>

          <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 p-4">
              <div>
                <h3 className="font-bold text-stone-900">Rendimiento de técnicos</h3>
                <p className="mt-1 text-xs text-stone-600">
                  {datos.rendimiento.total_tecnicos} técnicos activos en el ámbito consultado.
                </p>
              </div>
              <label className="text-xs font-semibold text-stone-700">
                Lista
                <select
                  value={listaTecnicos}
                  onChange={(event) => setListaTecnicos(event.target.value as ListaTecnicos)}
                  className="ml-2 min-h-10 rounded-xl border border-stone-300 px-3 text-sm text-stone-900"
                >
                  <option value="top">Top Técnicos</option>
                  <option value="menor">Menor Resolución</option>
                </select>
              </label>
            </div>
            <TablaTecnicos tecnicos={tecnicos} />
          </section>
        </>
      )}
    </div>
  );
};
