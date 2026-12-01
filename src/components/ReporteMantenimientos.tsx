import React, { useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { duracionMinutos, EstadoMantenimiento, estadosMantenimiento, listarMantenimientos, Mantenimiento } from '../lib/mantenimientos';
import { desplazarFecha, fechaCalendarioPeru, formatearFechaPeru } from '../utils/erpRules';
import { IndicadoresMantenimiento } from './IndicadoresMantenimiento';
import { TablePagination, useTablePagination } from './useTablePagination';

const encabezados = [
  'Activo', 'Código', 'Descripción', 'Técnico', 'Estado', 'Registro', 'Inicio previsto', 'Fin previsto',
  'Inicio real', 'Fin real', 'Duración prevista (min)', 'Duración real (min)', 'SLA (min)', 'Cumplimiento', 'Detalle de cierre',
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
    mostrarFecha(item.fin_real), String(previsto ?? '—'), String(real ?? '—'), String(item.sla_minutos ?? '—'),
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
        </div>
      </form>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {cargando ? <p role="status">Consultando mantenimientos…</p> : !error && (filas.length ? (
        <>
          <IndicadoresMantenimiento registros={registros} desde={consulta.desde} hasta={consulta.hasta} />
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
