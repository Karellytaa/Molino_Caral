import React, { useEffect, useState } from 'react';
import { Download, Printer, RefreshCw, Search } from 'lucide-react';
import {
  ComprobanteVentaListado,
  FiltrosComprobantesVenta,
  folioDocumentoVenta,
  listarHistorialComprobantesVenta,
  obtenerComprobanteVenta,
} from '../lib/documentosVentaCompra';
import { generarPdfDocumentoVenta } from '../lib/documentosVentaPdf';
import { formatearFechaPeru } from '../utils/erpRules';
import { TABLE_PAGE_SIZE, TablePagination } from './useTablePagination';

const filtrosIniciales: FiltrosComprobantesVenta = { buscar: '', estado: '', desde: '', hasta: '' };
const campo = 'mt-1 block min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm';
const boton = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-stone-300 px-3 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50';

export function ComprobantesVenta() {
  const [formulario, setFormulario] = useState(filtrosIniciales);
  const [filtros, setFiltros] = useState(filtrosIniciales);
  const [pagina, setPagina] = useState(1);
  const [revision, setRevision] = useState(0);
  const [filas, setFilas] = useState<ComprobanteVentaListado[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [procesando, setProcesando] = useState('');
  const [errorListado, setErrorListado] = useState('');
  const [errorPdf, setErrorPdf] = useState('');

  useEffect(() => {
    const controlador = new AbortController();
    setCargando(true);
    setErrorListado('');
    listarHistorialComprobantesVenta(filtros, pagina, TABLE_PAGE_SIZE, controlador.signal)
      .then(({ filas: comprobantes, total: cantidad }) => {
        if (controlador.signal.aborted) return;
        const ultimaPagina = Math.max(1, Math.ceil(cantidad / TABLE_PAGE_SIZE));
        if (pagina > ultimaPagina) {
          setPagina(ultimaPagina);
          return;
        }
        setFilas(comprobantes);
        setTotal(cantidad);
        setCargando(false);
      })
      .catch((error: unknown) => {
        if (controlador.signal.aborted) return;
        setErrorListado(error instanceof Error ? error.message : 'No se pudo cargar el historial.');
        setCargando(false);
      });
    return () => controlador.abort();
  }, [filtros, pagina, revision]);

  function consultar(event: React.FormEvent) {
    event.preventDefault();
    setPagina(1);
    setFiltros({ ...formulario });
  }

  async function abrirPdf(fila: ComprobanteVentaListado, imprimir: boolean) {
    setErrorPdf('');
    const pestaña = imprimir ? window.open('about:blank', '_blank') : null;
    if (imprimir && !pestaña) {
      setErrorPdf('El navegador bloqueó la pestaña. Puedes descargar el PDF e imprimirlo.');
      return;
    }
    if (pestaña) {
      pestaña.opener = null;
      pestaña.document.title = 'Preparando comprobante';
      pestaña.document.body.textContent = 'Preparando comprobante para impresión…';
    }

    setProcesando(fila.id);
    try {
      const documento = await obtenerComprobanteVenta(fila.id);
      if (documento.estado !== fila.estado) setRevision((anterior) => anterior + 1);
      const pdf = await generarPdfDocumentoVenta(documento, imprimir);
      if (pestaña?.closed) return;
      const url = URL.createObjectURL(pdf);
      if (pestaña) {
        pestaña.location.replace(url);
      } else {
        const enlace = document.createElement('a');
        enlace.href = url;
        enlace.download = `Documento_Interno_CARAL_${folioDocumentoVenta(documento)}.pdf`;
        enlace.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      pestaña?.close();
      setErrorPdf(error instanceof Error ? error.message : 'No se pudo preparar el PDF.');
    } finally {
      setProcesando('');
    }
  }

  return (
    <section className="space-y-5 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-stone-600">DOCUMENTOS INTERNOS · SIN VALIDEZ TRIBUTARIA</p>
        <button type="button" className={boton} onClick={() => setRevision((anterior) => anterior + 1)} disabled={cargando}>
          <RefreshCw className="h-4 w-4" /> Actualizar
        </button>
      </div>
      <form onSubmit={consultar} className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto]">
        <label className="text-sm font-semibold">Buscar
          <input type="search" value={formulario.buscar} maxLength={120} placeholder="Folio, pedido, cliente o documento"
            className={campo} onChange={(event) => setFormulario({ ...formulario, buscar: event.target.value })} />
        </label>
        <div>
          <label htmlFor="estado-comprobante" className="text-sm font-semibold">Estado</label>
          <select id="estado-comprobante" className={campo} value={formulario.estado}
            onChange={(event) => setFormulario({ ...formulario, estado: event.target.value as FiltrosComprobantesVenta['estado'] })}>
            <option value="">Todos</option>
            <option value="EMITIDO">Emitidos</option>
            <option value="ANULADO">Anulados</option>
          </select>
        </div>
        <label className="text-sm font-semibold">Desde
          <input type="date" className={campo} value={formulario.desde} max={formulario.hasta || undefined}
            onChange={(event) => setFormulario({ ...formulario, desde: event.target.value })} />
        </label>
        <label className="text-sm font-semibold">Hasta
          <input type="date" className={campo} value={formulario.hasta} min={formulario.desde || undefined}
            onChange={(event) => setFormulario({ ...formulario, hasta: event.target.value })} />
        </label>
        <button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800">
          <Search className="h-4 w-4" /> Aplicar filtros
        </button>
      </form>

      {errorPdf && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{errorPdf}</p>}
      {errorListado && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{errorListado}</p>}
      {cargando ? <p role="status" className="py-8 text-center text-sm text-stone-600">Consultando comprobantes…</p>
        : !errorListado && (filas.length === 0
          ? <p className="py-8 text-center text-sm text-stone-600">No hay comprobantes para esta consulta.</p>
          : <div className="overflow-hidden rounded-xl border border-stone-200">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-stone-50 text-xs text-stone-600">
                  <tr>{['Folio', 'Emisión', 'Pedido', 'Cliente', 'Total', 'Estado', 'Acciones'].map((titulo) => (
                    <th key={titulo} scope="col" className="whitespace-nowrap p-3">{titulo}</th>
                  ))}</tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {filas.map((fila) => (
                    <tr key={fila.id}>
                      <th scope="row" className="whitespace-nowrap p-3 font-mono text-xs">{folioDocumentoVenta(fila)}</th>
                      <td className="whitespace-nowrap p-3">{formatearFechaPeru(`${fila.fecha_emision}-05:00`)}</td>
                      <td className="p-3">{fila.pedido_numero || '—'}</td>
                      <td className="p-3">{fila.cliente_nombre}<span className="block text-xs text-stone-500">{fila.cliente_documento}</span></td>
                      <td className="whitespace-nowrap p-3 font-semibold">
                        {new Intl.NumberFormat('es-PE', { style: 'currency', currency: fila.moneda }).format(fila.importe_total)}
                      </td>
                      <td className="p-3">
                        <span className={`rounded-full px-2 py-1 text-xs font-semibold ${fila.estado === 'ANULADO' ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'}`}>
                          {fila.estado}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <button type="button" className={boton} disabled={Boolean(procesando)}
                            onClick={() => void abrirPdf(fila, true)}>
                            <Printer className="h-4 w-4" /> {procesando === fila.id ? 'Preparando…' : 'Reimprimir'}
                          </button>
                          <button type="button" className={boton} disabled={Boolean(procesando)} title="Descargar PDF"
                            aria-label={`Descargar PDF de ${folioDocumentoVenta(fila)}`} onClick={() => void abrirPdf(fila, false)}>
                            <Download className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination page={pagina} totalPages={Math.ceil(total / TABLE_PAGE_SIZE)} totalRows={total} onPageChange={setPagina} />
          </div>)}
    </section>
  );
}
