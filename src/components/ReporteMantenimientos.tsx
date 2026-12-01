import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileDown, RefreshCw } from 'lucide-react';
import { duracionMinutos, EstadoMantenimiento, estadosMantenimiento, listarMantenimientos, Mantenimiento } from '../lib/mantenimientos';
import { compararSlaMantenimientos } from '../lib/indicadoresMantenimiento';
import { generarReporteMantenimientosPdf } from '../lib/reporteMantenimientosPdf';
import { desplazarFecha, fechaCalendarioPeru, formatearFechaPeru } from '../utils/erpRules';
import { IndicadoresMantenimiento } from './IndicadoresMantenimiento';
import { TablePagination, useTablePagination } from './useTablePagination';

const encabezados = [
  'Activo', 'Código', 'Descripción', 'Técnico', 'Estado', 'Registro', 'Inicio previsto', 'Fin previsto',
  'Inicio real', 'Fin real', 'Duración prevista (min)', 'Duración real (min)', 'SLA previsto / real (min)', 'Cumplimiento', 'Detalle de cierre',
];
const campo = 'mt-1 block min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm';
const boton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-stone-300 px-4 text-sm font-semibold disabled:opacity-50';
const mostrarFecha = (fecha: string | null) => fecha ? formatearFechaPeru(fecha) : '—';

function celdas(item: Mantenimiento): string[] {
  const real = duracionMinutos(item.inicio_real, item.fin_real);
  const previsto = duracionMinutos(item.inicio_programado, item.fin_programado);
  return [
    item.activo?.nombre ?? '—', item.activo?.codigo_qr ?? '—', item.descripcion || '—',
    item.tecnico?.nombre ?? '—', estadosMantenimiento[item.estado], mostrarFecha(item.fecha_registro),
    mostrarFecha(item.inicio_programado), mostrarFecha(item.fin_programado), mostrarFecha(item.inicio_real),
    mostrarFecha(item.fin_real), String(previsto ?? '—'), String(real ?? '—'),
    `${item.sla_minutos ?? '—'} / ${real ?? '—'}`,
    real === null || item.sla_minutos === null ? '—' : real <= item.sla_minutos ? 'Cumplido' : 'Excedido',
    item.detalle_cierre || '—',
  ];
}

function csvCelda(valor: string): string {
  const texto = /^[\s]*[=+\-@]|^[\t\r\n]/.test(valor) ? "'" + valor : valor;
  return '"' + texto.replaceAll('"', '""') + '"';
}

export function ReporteMantenimientos() {
  const [filtros, setFiltros] = useState(() => {
    const hasta = fechaCalendarioPeru();
    return { desde: desplazarFecha(hasta, -29), hasta, estado: '' as EstadoMantenimiento | '' };
  });
  const [consulta, setConsulta] = useState(filtros);
  const [registros, setRegistros] = useState<Mantenimiento[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [errorPdf, setErrorPdf] = useState('');

  useEffect(() => {
    let vigente = true;
    setCargando(true);
    setError('');
    listarMantenimientos(consulta).then((datos) => {
      if (vigente) setRegistros(datos);
    }).catch((fallo: unknown) => {
      if (vigente) setError(fallo instanceof Error ? fallo.message : 'No se pudo cargar el reporte de mantenimientos.');
    }).finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [consulta]);

  const filas = useMemo(() => registros.map((item) => ({ id: item.id, valores: celdas(item) })), [registros]);
  const comparacionesSla = useMemo(() => compararSlaMantenimientos(registros), [registros]);
  const maximoSla = comparacionesSla.reduce((maximo, item) => Math.max(maximo, item.previsto, item.real), 1);
  const pagina = useTablePagination(filas);

  function consultar(evento: React.FormEvent) {
    evento.preventDefault();
    if (filtros.desde > filtros.hasta) {
      setError('La fecha final debe ser igual o posterior a la fecha inicial.');
      return;
    }
    setConsulta({ ...filtros });
  }

  function exportar() {
    const contenido = [encabezados, ...filas.map((fila) => fila.valores)].map((fila) => fila.map(csvCelda).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', contenido], { type: 'text/csv;charset=utf-8' }));
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `mantenimientos-${consulta.desde}-${consulta.hasta}.csv`;
    enlace.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  function exportarPdf() {
    setErrorPdf('');
    try {
      const pdf = generarReporteMantenimientosPdf({
        registros,
        encabezados,
        filas: filas.map((fila) => fila.valores),
        desde: consulta.desde,
        hasta: consulta.hasta,
        estado: consulta.estado,
      });
      const url = URL.createObjectURL(pdf);
      try {
        const enlace = document.createElement('a');
        enlace.href = url;
        enlace.download = `Reporte_Mantenimientos_${consulta.desde}_${consulta.hasta}.pdf`;
        enlace.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      }
    } catch (fallo) {
      setErrorPdf(fallo instanceof Error ? fallo.message : 'No se pudo generar el PDF del reporte.');
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-lg font-bold text-stone-900">Reporte de mantenimientos</h2>
      <form onSubmit={consultar} className="grid items-end gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_auto]">
        <label className="text-sm font-semibold">Registrados desde
          <input type="date" className={campo} required max={filtros.hasta || undefined} value={filtros.desde}
            onChange={(e) => setFiltros({ ...filtros, desde: e.target.value })} />
        </label>
        <label className="text-sm font-semibold">Registrados hasta
          <input type="date" className={campo} required min={filtros.desde || undefined} value={filtros.hasta}
            onChange={(e) => setFiltros({ ...filtros, hasta: e.target.value })} />
        </label>
        <div>
          <label htmlFor="estado-reporte-mantenimiento" className="text-sm font-semibold">Estado</label>
          <select id="estado-reporte-mantenimiento" className={campo} value={filtros.estado}
            onChange={(e) => setFiltros({ ...filtros, estado: e.target.value as EstadoMantenimiento | '' })}>
            <option value="">Todos los estados</option>
            {Object.entries(estadosMantenimiento).map(([valor, nombre]) => <option key={valor} value={valor}>{nombre}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={boton} disabled={cargando}><RefreshCw className="h-4 w-4" /> Consultar</button>
          <button type="button" onClick={exportar} className={boton} disabled={cargando || Boolean(error) || !filas.length}><Download className="h-4 w-4" /> CSV</button>
          <button type="button" onClick={exportarPdf} className={boton} disabled={cargando || Boolean(error) || !filas.length}>
            <FileDown className="h-4 w-4" /> PDF
          </button>
        </div>
      </form>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {errorPdf && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{errorPdf}</p>}
      {cargando ? <p role="status">Consultando mantenimientos…</p> : !error && (filas.length ? (
        <>
          <IndicadoresMantenimiento registros={registros} desde={consulta.desde} hasta={consulta.hasta} />
          <section aria-labelledby="comparacion-sla-titulo" className="space-y-3 rounded-xl border border-stone-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 id="comparacion-sla-titulo" className="font-bold text-stone-900">Comparación de SLA previsto y real</h3>
                <p className="mt-1 text-xs text-stone-600">Minutos previstos frente a la duración real de cada mantenimiento finalizado.</p>
              </div>
              <ul className="flex flex-wrap gap-4 text-xs text-stone-700" aria-label="Leyenda del gráfico">
                <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-amber-500" aria-hidden="true" /> Previsto</li>
                <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-emerald-700" aria-hidden="true" /> Real</li>
              </ul>
            </div>
            {comparacionesSla.length === 0
              ? <p className="py-5 text-center text-sm text-stone-600">No hay mantenimientos finalizados con SLA y duración real en este periodo.</p>
              : <ol aria-label="Comparación de minutos previstos y reales por mantenimiento" className="max-h-[34rem] space-y-3 overflow-y-auto rounded-lg bg-stone-50 p-3">
                {comparacionesSla.map((item) => (
                  <li key={item.id} className="grid gap-2 border-b border-stone-200 pb-3 last:border-0 last:pb-0 sm:grid-cols-[minmax(10rem,0.8fr)_minmax(0,1.2fr)] sm:items-center">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-stone-900" title={item.activo}>{item.activo}</p>
                      <p className="truncate text-xs text-stone-600" title={item.descripcion}>{item.descripcion} · {item.fecha}</p>
                    </div>
                    <div className="space-y-1.5">
                      {[
                        { etiqueta: 'Previsto', minutos: item.previsto, color: 'bg-amber-500' },
                        { etiqueta: 'Real', minutos: item.real, color: 'bg-emerald-700' },
                      ].map((barra) => (
                        <div key={barra.etiqueta} className="grid grid-cols-[4.5rem_minmax(0,1fr)_5.5rem] items-center gap-2 text-xs">
                          <span className="text-stone-700">{barra.etiqueta}</span>
                          <div className="h-3 overflow-hidden rounded-full bg-stone-200">
                            <div className={`h-full rounded-full ${barra.color}`} style={{ width: `${barra.minutos / maximoSla * 100}%` }} />
                          </div>
                          <span className="text-right font-medium tabular-nums text-stone-800">{barra.minutos.toLocaleString('es-PE')} min</span>
                        </div>
                      ))}
                    </div>
                  </li>
                ))}
              </ol>}
          </section>
          <h3 className="pt-2 font-bold text-stone-900">Detalle de mantenimientos</h3>
          <div className="overflow-hidden rounded-xl border border-stone-200">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50"><tr>{encabezados.map((texto) => <th key={texto} scope="col" className="whitespace-nowrap p-3 text-xs">{texto}</th>)}</tr></thead>
              <tbody className="divide-y divide-stone-200">{pagina.pageRows.map((fila) => (
                <tr key={fila.id}>{fila.valores.map((valor, indice) => indice === 0
                  ? <th scope="row" key={encabezados[indice]} className="min-w-40 p-3 font-semibold">{valor}</th>
                  : <td key={encabezados[indice]} className={indice === 2 || indice === 14 ? 'min-w-52 p-3' : 'whitespace-nowrap p-3'}>{valor}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
          <TablePagination page={pagina.page} totalPages={pagina.totalPages} totalRows={pagina.totalRows} onPageChange={pagina.setPage} />
          </div>
        </>
      ) : <p className="py-6 text-center text-sm text-stone-600">No hay mantenimientos registrados para el periodo y estado seleccionados.</p>)}
    </section>
  );
}
