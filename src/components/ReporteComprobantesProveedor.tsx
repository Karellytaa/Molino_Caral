import React, { useState } from 'react';
import { AlertCircle, Download, RefreshCw } from 'lucide-react';
import { AgricultorCatalogo } from '../types/catalogos';
import { PerfilUsuario } from '../types/erp';
import { tienePermisoPorRoles } from '../utils/erpRules';
import {
  ComprobanteProveedor,
  listarComprobantesProveedor,
  TipoComprobanteProveedor,
} from '../lib/documentosVentaCompra';
import { descargarPdfListadoProveedores } from '../lib/documentosVentaPdf';
import { TablePagination, useTablePagination } from './useTablePagination';

interface ReporteComprobantesProveedorProps {
  agricultores: AgricultorCatalogo[];
  usuarioActual: PerfilUsuario;
}

const TIPOS: Array<{ value: TipoComprobanteProveedor | ''; label: string }> = [
  { value: '', label: 'Todos los tipos' },
  { value: 'FACTURA', label: 'Factura recibida' },
  { value: 'BOLETA', label: 'Boleta recibida' },
  { value: 'NOTA_CREDITO', label: 'Nota de crédito' },
  { value: 'NOTA_DEBITO', label: 'Nota de débito' },
  { value: 'GUIA_REMISION', label: 'Guía de remisión' },
  { value: 'OTRO', label: 'Otro' },
];

function hoyLima(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function hace30Dias(fecha: string): string {
  const [year, month, day] = fecha.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day - 30)).toISOString().slice(0, 10);
}

function formatoImporte(item: ComprobanteProveedor): string {
  const amount = Number(item.importe_total).toLocaleString('es-PE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return item.moneda === 'PEN' ? `S/ ${amount}` : `${item.moneda} ${amount}`;
}

export const ReporteComprobantesProveedor: React.FC<ReporteComprobantesProveedorProps> = ({
  agricultores,
  usuarioActual,
}) => {
  const [hasta, setHasta] = useState(hoyLima);
  const [desde, setDesde] = useState(() => hace30Dias(hoyLima()));
  const [proveedor, setProveedor] = useState('');
  const [tipo, setTipo] = useState<TipoComprobanteProveedor | ''>('');
  const [comprobantes, setComprobantes] = useState<ComprobanteProveedor[]>([]);
  const [consultado, setConsultado] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pagina = useTablePagination(comprobantes);
  const puedeConsultar = tienePermisoPorRoles(usuarioActual.roles, [
    'operario',
    'gerente_operaciones',
    'gerente_general',
    'gerente_acopio',
  ]);

  const consultar = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!desde || !hasta || desde > hasta) {
      setError('El rango de fechas del reporte no es válido.');
      return;
    }
    setCargando(true);
    setError(null);
    try {
      setComprobantes(await listarComprobantesProveedor(desde, hasta, proveedor.trim() || null, tipo || null));
      setConsultado(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo consultar el reporte de comprobantes.');
    } finally {
      setCargando(false);
    }
  };

  const exportar = async () => {
    setExportando(true);
    setError(null);
    try {
      await descargarPdfListadoProveedores(comprobantes, desde, hasta);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el PDF del listado.');
    } finally {
      setExportando(false);
    }
  };

  if (!puedeConsultar) return null;

  return (
    <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div>
        <h2 className="font-bold text-stone-900">Reporte de comprobantes de proveedor</h2>
        <p className="mt-1 text-sm text-stone-600">Filtra los documentos recibidos por período, proveedor y tipo.</p>
        <p className="mt-2 text-xs font-semibold text-amber-900">
          Registro de documentos recibidos del proveedor; no es un comprobante emitido por el molino.
        </p>
      </div>
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}
        </div>
      )}
      <form onSubmit={consultar} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <label className="text-xs font-semibold text-stone-700">
          Desde
          <input required type="date" value={desde} onChange={(event) => setDesde(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm" />
        </label>
        <label className="text-xs font-semibold text-stone-700">
          Hasta
          <input required type="date" value={hasta} onChange={(event) => setHasta(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm" />
        </label>
        <label className="text-xs font-semibold text-stone-700">
          Proveedor
          <input list="proveedores-reporte-acopio" value={proveedor} onChange={(event) => setProveedor(event.target.value)} placeholder="Todos" className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm" />
          <datalist id="proveedores-reporte-acopio">
            {agricultores.map((item) => <option key={item.id} value={item.nombre} />)}
          </datalist>
        </label>
        <label className="text-xs font-semibold text-stone-700">
          Tipo
          <select value={tipo} onChange={(event) => setTipo(event.target.value as TipoComprobanteProveedor | '')} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm">
            {TIPOS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <div className="flex items-end gap-2">
          <button type="submit" disabled={cargando} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Consultar
          </button>
          <button type="button" onClick={() => void exportar()} disabled={!consultado || comprobantes.length === 0 || exportando} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 disabled:opacity-50">
            <Download className="h-4 w-4" />{exportando ? 'PDF...' : 'PDF'}
          </button>
        </div>
      </form>

      {consultado && comprobantes.length === 0 && !cargando && (
        <p className="rounded-xl bg-stone-50 p-5 text-center text-sm text-stone-500">Sin comprobantes para el período y los filtros seleccionados.</p>
      )}
      {comprobantes.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
              <tr><th className="px-3 py-2.5">Fecha</th><th className="px-3 py-2.5">Proveedor</th><th className="px-3 py-2.5">Tipo</th><th className="px-3 py-2.5">Serie-número</th><th className="px-3 py-2.5">Lote</th><th className="px-3 py-2.5">Importe</th><th className="px-3 py-2.5">Estado</th></tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {pagina.pageRows.map((item) => (
                <tr key={item.id}>
                  <td className="px-3 py-3">{item.fecha_emision}</td>
                  <td className="px-3 py-3">{item.proveedor_nombre}<span className="block text-xs text-stone-500">{item.proveedor_documento || 'Sin documento'}</span></td>
                  <td className="px-3 py-3">{item.tipo}</td>
                  <td className="px-3 py-3 font-mono text-xs">{item.serie}-{item.numero}</td>
                  <td className="px-3 py-3">{item.codigo_lote}</td>
                  <td className="px-3 py-3">{formatoImporte(item)}</td>
                  <td className="px-3 py-3">{item.estado}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <TablePagination page={pagina.page} totalPages={pagina.totalPages} totalRows={pagina.totalRows} onPageChange={pagina.setPage} />
        </div>
      )}
    </section>
  );
};
