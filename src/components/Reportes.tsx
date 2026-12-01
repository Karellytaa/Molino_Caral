import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, BarChart3, Download, RefreshCw } from 'lucide-react';
import { cargarReportes, ReporteDatos } from '../lib/reportes';
import { PerfilUsuario } from '../types/erp';
import { TablePagination, useTablePagination } from './useTablePagination';
import { ReporteMantenimientos } from './ReporteMantenimientos';
import { ReportesIncidentes } from './ReportesIncidentes';

interface ReportesProps { usuarioActual: PerfilUsuario; }
type Seccion = 'ACOPIO' | 'PRODUCCION' | 'INVENTARIO' | 'VENTAS' | 'COBRANZA' | 'SUBPRODUCTOS';

function fechaHoy(): string { return new Date().toISOString().slice(0, 10); }
function numero(value: number): string { return value.toLocaleString('es-PE', { maximumFractionDigits: 2 }); }

const ReportesOperativos: React.FC<ReportesProps> = ({ usuarioActual }) => {
  const [inicio, setInicio] = useState(() => { const date = new Date(); date.setDate(date.getDate() - 30); return date.toISOString().slice(0, 10); });
  const [fin, setFin] = useState(fechaHoy);
  const [seccion, setSeccion] = useState<Seccion>('ACOPIO');
  const [datos, setDatos] = useState<ReporteDatos | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = async () => {
    if (!inicio || !fin || inicio > fin) { setError('El rango de fechas no es válido.'); return; }
    setCargando(true); setError(null);
    try { setDatos(await cargarReportes(inicio, fin)); } catch (err) { setError(err instanceof Error ? err.message : 'No se pudieron cargar los reportes.'); } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, []);

  const filas = useMemo(() => {
    if (!datos) return [];
    if (seccion === 'ACOPIO') return datos.acopio.map((item) => [item.codigo_lote, item.fecha, item.agricultor_nombre, `${numero(item.kg)} kg`]);
    if (seccion === 'PRODUCCION') return datos.produccion.map((item) => [item.codigo_lote, item.fecha, item.estado, `${numero(item.kg_cascara)} kg`, `${numero(item.kg_pilado)} kg`, `${numero(item.rendimiento)}%`]);
    if (seccion === 'INVENTARIO') return datos.inventario.map((item) => [item.producto, item.categoria, item.presentacion, item.estiba, `${numero(item.kg)} kg`, `${numero(item.kg_pendiente)} kg`]);
    if (seccion === 'VENTAS') return datos.ventas.map((item) => [item.numero, item.fecha, item.cliente, `S/ ${numero(item.total)}`, item.estado]);
    if (seccion === 'COBRANZA') return datos.cobranza.cartera.map((item) => [item.cliente, `S/ ${numero(item.saldo)}`, String(item.vencidas), item.estado]);
    return datos.subproductos.map((item) => [item.codigo_lote, item.fecha, item.producto, `${numero(item.kg)} kg`]);
  }, [datos, seccion]);

  const encabezados: Record<Seccion, string[]> = { ACOPIO: ['Lote', 'Fecha', 'Agricultor', 'Cantidad'], PRODUCCION: ['Lote', 'Fecha', 'Estado', 'Cáscara', 'Pilado', 'Rendimiento'], INVENTARIO: ['Producto', 'Categoría', 'Presentación', 'Estiba', 'Disponible', 'Pendiente'], VENTAS: ['Pedido', 'Fecha', 'Cliente', 'Total', 'Estado'], COBRANZA: ['Cliente', 'Saldo', 'Vencidas', 'Estado'], SUBPRODUCTOS: ['Lote', 'Fecha', 'Producto', 'Cantidad'] };
  const paginaFilas = useTablePagination(filas);
  const exportar = () => {
    const csv = [encabezados[seccion], ...filas].map((fila) => fila.map((celda) => `"${String(celda).replaceAll('"', '""')}"`).join(',')).join('\n');
    const enlace = document.createElement('a'); enlace.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); enlace.download = `reporte-${seccion.toLowerCase()}-${inicio}-${fin}.csv`; enlace.click(); URL.revokeObjectURL(enlace.href);
  };

  return <div className="space-y-6"><section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]"><BarChart3 className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-stone-900">Reportes del molino</h2><p className="mt-1 text-sm text-stone-600">Consulta información consolidada de las operaciones reales de Molino Caral.</p></div></div><div className="mt-5 grid gap-3 sm:grid-cols-3"><label className="text-xs font-semibold text-stone-700">Desde<input type="date" value={inicio} onChange={(event) => setInicio(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Hasta<input type="date" value={fin} onChange={(event) => setFin(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><div className="flex items-end gap-2"><button type="button" onClick={() => void cargar()} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-amber-700 px-4 text-sm font-semibold text-white"><RefreshCw className="h-4 w-4" />Consultar</button><button type="button" onClick={exportar} disabled={!filas.length} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700 disabled:opacity-50"><Download className="h-4 w-4" />CSV</button></div></div></section>{error && <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><AlertCircle className="h-5 w-5" />{error}</div>}<div className="flex flex-wrap gap-2">{(Object.keys(encabezados) as Seccion[]).map((item) => <button key={item} type="button" onClick={() => setSeccion(item)} className={`rounded-xl px-4 py-2 text-sm font-semibold ${seccion === item ? 'selected-control bg-amber-100 text-amber-900' : 'bg-stone-100 text-stone-700'}`}>{item === 'SUBPRODUCTOS' ? 'Subproductos' : item.charAt(0) + item.slice(1).toLowerCase()}</button>)}</div><section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><div className="border-b border-stone-200 p-4"><h2 className="font-bold text-stone-900">Reporte de {seccion.toLowerCase()}</h2><p className="mt-1 text-xs text-stone-500">{filas.length} registros · {usuarioActual.nombre_completo}</p></div>{cargando ? <p className="p-10 text-center text-sm text-stone-500">Cargando datos reales...</p> : !filas.length ? <p className="p-10 text-center text-sm text-stone-500">No hay datos para el periodo seleccionado.</p> : <><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr>{encabezados[seccion].map((item) => <th key={item} className="px-4 py-3">{item}</th>)}</tr></thead><tbody className="divide-y divide-stone-200">{paginaFilas.pageRows.map((fila, index) => <tr key={index}>{fila.map((celda, cellIndex) => <td key={cellIndex} className="px-4 py-3.5 text-stone-700">{celda}</td>)}</tr>)}</tbody></table></div><TablePagination page={paginaFilas.page} totalPages={paginaFilas.totalPages} totalRows={paginaFilas.totalRows} onPageChange={paginaFilas.setPage} /></>}</section></div>;
};

export const Reportes: React.FC<ReportesProps> = ({ usuarioActual }) => {
  type Pestana = 'OPERACIONES' | 'INCIDENTES' | 'MANTENIMIENTOS';
  const [pestana, setPestana] = useState<Pestana>('OPERACIONES');
  const [visitadas, setVisitadas] = useState<Pestana[]>([]);

  const seleccionarPestana = (siguiente: Pestana) => {
    setPestana(siguiente);
    setVisitadas((previas) => previas.includes(siguiente) ? previas : [...previas, siguiente]);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Tipo de reporte">
        {([
          ['OPERACIONES', 'Operaciones'],
          ['INCIDENTES', 'Incidentes'],
          ['MANTENIMIENTOS', 'Mantenimientos'],
        ] as const).map(([codigo, etiqueta]) => (
          <button
            key={codigo}
            id={`reporte-tab-${codigo.toLowerCase()}`}
            type="button"
            role="tab"
            aria-selected={pestana === codigo}
            aria-controls={`reporte-panel-${codigo.toLowerCase()}`}
            onClick={() => seleccionarPestana(codigo)}
            className={`rounded-xl px-4 py-2 text-sm font-semibold ${
              pestana === codigo
                ? 'selected-control bg-amber-100 text-amber-900'
                : 'bg-stone-100 text-stone-700'
            }`}
          >
            {etiqueta}
          </button>
        ))}
      </div>
      <div
        id="reporte-panel-operaciones"
        role="tabpanel"
        aria-labelledby="reporte-tab-operaciones"
        hidden={pestana !== 'OPERACIONES'}
      >
        <ReportesOperativos usuarioActual={usuarioActual} />
      </div>
      {visitadas.includes('INCIDENTES') && (
        <div
          id="reporte-panel-incidentes"
          role="tabpanel"
          aria-labelledby="reporte-tab-incidentes"
          hidden={pestana !== 'INCIDENTES'}
        >
          <ReportesIncidentes usuarioActual={usuarioActual} />
        </div>
      )}
      {visitadas.includes('MANTENIMIENTOS') && (
        <div id="reporte-panel-mantenimientos" role="tabpanel" aria-labelledby="reporte-tab-mantenimientos"
          hidden={pestana !== 'MANTENIMIENTOS'}>
          <ReporteMantenimientos />
        </div>
      )}
    </div>
  );
};
