import React, { useEffect, useMemo, useState } from 'react';
import { useDialogos } from './planillaComponentes';
import { Catalogos } from './Catalogos';
import { puedeGestionarCatalogo } from '../lib/catalogos';
import { AlertCircle, Ban, CheckCircle2, ClipboardList, DollarSign, Download, Eye, FileText, Plus, RefreshCw, Search, X } from 'lucide-react';
import {
  actualizarEstadoPedido,
  ClienteComercial,
  EstadoPedido,
  listarComercializacion,
  PedidoComercial,
  programarCuotasPedido,
  ProductoComercial,
  registrarPedido,
  StockComercial,
  validarTransicionPedido,
} from '../lib/comercializacion';
import { OpcionComercial } from '../lib/comercializacion';
import { PerfilUsuario } from '../types/erp';
import { tienePermisoPorRoles } from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';
import {
  anularDocumentoInternoVenta,
  DocumentoInternoVenta,
  emitirDocumentoInternoVenta,
  listarDocumentosInternosVenta,
} from '../lib/documentosVentaCompra';
import { generarPdfDocumentoVenta } from '../lib/documentosVentaPdf';

interface ComercializacionProps {
  onVerComprobantes: () => void;
  usuarioActual: PerfilUsuario;
}

interface FormularioPedido {
  numero_pedido: string;
  cliente_id: string;
  producto_id: string;
  presentacion_id: string;
  lote_id: string;
  estiba_id: string;
  calibracion: string;
  sacos: string;
  kg: string;
  precio_venta: string;
  observaciones: string;
}

const inicial: FormularioPedido = {
  numero_pedido: '',
  cliente_id: '',
  producto_id: '',
  presentacion_id: '',
  lote_id: '',
  estiba_id: '',
  calibracion: '',
  sacos: '',
  kg: '',
  precio_venta: '',
  observaciones: '',
};

const estados: EstadoPedido[] = ['REGISTRADO', 'ORDEN_DESPACHO', 'DESPACHADO', 'ANULADO'];
const estadoEtiqueta: Record<EstadoPedido, string> = {
  REGISTRADO: 'Registrado',
  ORDEN_DESPACHO: 'Orden de despacho',
  DESPACHADO: 'Despachado',
  ANULADO: 'Anulado',
};
const estadoClase: Record<EstadoPedido, string> = {
  REGISTRADO: 'bg-blue-50 text-blue-800',
  ORDEN_DESPACHO: 'bg-amber-50 text-amber-800',
  DESPACHADO: 'bg-emerald-50 text-emerald-800',
  ANULADO: 'bg-red-50 text-red-800',
};

function numero(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function validar(formulario: FormularioPedido, stock?: StockComercial): string | null {
  if (!formulario.numero_pedido.trim() || !formulario.cliente_id || !formulario.producto_id || !formulario.presentacion_id) {
    return 'Completa el número, cliente, producto y presentación del pedido.';
  }
  if (!formulario.calibracion.trim()) return 'Indica la calibración solicitada.';
  if (!Number.isInteger(numero(formulario.sacos)) || numero(formulario.sacos) <= 0) {
    return 'Los sacos deben ser un entero mayor que cero.';
  }
  if (numero(formulario.kg) <= 0 || numero(formulario.precio_venta) <= 0) {
    return 'Los kg y el precio de venta deben ser mayores que cero.';
  }
  if (!formulario.lote_id && !formulario.estiba_id) {
    return 'Selecciona una existencia aprobada por lote y estiba.';
  }
  if (!stock) {
    return 'La existencia seleccionada ya no está disponible. Actualiza la información.';
  }
  if (stock && numero(formulario.kg) > stock.kg_disponible) {
    return 'La cantidad solicitada supera el stock aprobado disponible.';
  }
  return null;
}

export const Comercializacion: React.FC<ComercializacionProps> = ({ usuarioActual, onVerComprobantes }) => {
  const { dialogos, confirmar } = useDialogos();
  const [gestionCatalogo, setGestionCatalogo] = useState(false);
  const [pedidos, setPedidos] = useState<PedidoComercial[]>([]);
  const [clientes, setClientes] = useState<ClienteComercial[]>([]);
  const [productos, setProductos] = useState<ProductoComercial[]>([]);
  const [presentaciones, setPresentaciones] = useState<OpcionComercial[]>([]);
  const [stock, setStock] = useState<StockComercial[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [estadoFiltro, setEstadoFiltro] = useState<'TODOS' | EstadoPedido>('TODOS');
  const [modal, setModal] = useState(false);
  const [formulario, setFormulario] = useState<FormularioPedido>(inicial);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [pedidoCuotas, setPedidoCuotas] = useState<PedidoComercial | null>(null);
  const [cantidadCuotas, setCantidadCuotas] = useState('1');
  const [primerVencimiento, setPrimerVencimiento] = useState('');
  const [errorCuotas, setErrorCuotas] = useState('');
  const [programando, setProgramando] = useState(false);
  const [pedidoDocumentos, setPedidoDocumentos] = useState<PedidoComercial | null>(null);
  const [documentosVenta, setDocumentosVenta] = useState<DocumentoInternoVenta[]>([]);
  const [cargandoDocumentos, setCargandoDocumentos] = useState(false);
  const [procesandoDocumento, setProcesandoDocumento] = useState(false);
  const [documentoPreview, setDocumentoPreview] = useState<DocumentoInternoVenta | null>(null);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [anularDocumento, setAnularDocumento] = useState<DocumentoInternoVenta | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const puedeRegistrar = tienePermisoPorRoles(usuarioActual.roles, ['gerente_comercial', 'gerente_general']);
  const puedeActualizarEstado = tienePermisoPorRoles(usuarioActual.roles, [
    'gerente_comercial',
    'gerente_operaciones',
    'operario',
    'gerente_general',
  ]);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const datos = await listarComercializacion();
      setPedidos(datos.pedidos);
      setClientes(datos.clientes);
      setProductos(datos.productos);
      setPresentaciones(datos.presentaciones);
      setStock(datos.stock);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar Comercialización.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, []);

  const pedidosFiltrados = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    return pedidos.filter((pedido) => {
      const coincideEstado = estadoFiltro === 'TODOS' || pedido.estado === estadoFiltro;
      const coincideTexto = !consulta || `${pedido.numero_pedido} ${pedido.cliente_nombre} ${pedido.estado}`.toLowerCase().includes(consulta);
      return coincideEstado && coincideTexto;
    });
  }, [busqueda, estadoFiltro, pedidos]);
  const paginaPedidos = useTablePagination(pedidosFiltrados);

  const stockOpciones = stock.filter((item) =>
    item.producto_id === formulario.producto_id &&
    item.presentacion_id === formulario.presentacion_id
  );
  const totalVentas = pedidos.filter((pedido) => pedido.estado !== 'ANULADO').reduce((total, pedido) => total + pedido.total_soles, 0);
  const pendientes = pedidos.filter((pedido) => ['REGISTRADO', 'ORDEN_DESPACHO'].includes(pedido.estado)).length;

  const actualizar = (cambio: Partial<FormularioPedido>) =>
    setFormulario((actual) => ({ ...actual, ...cambio }));

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault();
    const existencia = stock.find((item) =>
      item.producto_id === formulario.producto_id &&
      item.presentacion_id === formulario.presentacion_id &&
      item.lote_id === (formulario.lote_id || null) &&
      item.estiba_id === formulario.estiba_id
    );
    const errorValidacion = validar(formulario, existencia);
    if (errorValidacion) {
      setError(errorValidacion);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await registrarPedido({
        numero_pedido: formulario.numero_pedido,
        cliente_id: formulario.cliente_id,
        observaciones: formulario.observaciones.trim() || null,
        vendedor_id: usuarioActual.id,
        item: {
          producto_id: formulario.producto_id,
          presentacion_id: formulario.presentacion_id,
          lote_produccion_id: formulario.lote_id,
          estiba_id: formulario.estiba_id,
          calibracion: formulario.calibracion,
          sacos: numero(formulario.sacos),
          kg: numero(formulario.kg),
          precio_venta: numero(formulario.precio_venta),
        },
      });
      setModal(false);
      setFormulario(inicial);
      setMensaje('Pedido registrado correctamente.');
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el pedido.');
    } finally {
      setGuardando(false);
    }
  };

  const abrirCuotas = (pedido: PedidoComercial) => {
    setPedidoCuotas(pedido);
    setCantidadCuotas('1');
    setPrimerVencimiento('');
    setErrorCuotas('');
  };

  const guardarCuotas = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pedidoCuotas || !puedeRegistrar || programando) return;
    setProgramando(true);
    setErrorCuotas('');
    try {
      await programarCuotasPedido(pedidoCuotas.id, Number(cantidadCuotas), primerVencimiento);
      setPedidoCuotas(null);
      setMensaje('Cuotas programadas. Ya están disponibles en Finanzas y Cobranza.');
      await cargar();
    } catch (err) {
      setErrorCuotas(err instanceof Error ? err.message : 'No se pudieron programar las cuotas.');
    } finally {
      setProgramando(false);
    }
  };

  const cambiarEstado = async (pedido: PedidoComercial, siguiente: EstadoPedido) => {
    const errorTransicion = validarTransicionPedido(pedido.estado, siguiente);
    if (errorTransicion) {
      setError(errorTransicion);
      return;
    }
    if (!(await confirmar({ titulo: `Cambiar estado de ${pedido.numero_pedido}`, descripcion: `El pedido pasará a «${estadoEtiqueta[siguiente]}».`, textoConfirmar: 'Cambiar estado' }))) return;
    try {
      await actualizarEstadoPedido(pedido.id, siguiente);
      setMensaje('Estado del pedido actualizado correctamente.');
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el pedido.');
    }
  };

  const cargarDocumentos = async (pedidoId: string) => {
    setCargandoDocumentos(true);
    setError(null);
    try {
      setDocumentosVenta(await listarDocumentosInternosVenta(pedidoId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el historial del pedido.');
    } finally {
      setCargandoDocumentos(false);
    }
  };

  const abrirDocumentos = async (pedido: PedidoComercial) => {
    if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    setPdfPreviewUrl(null);
    setDocumentoPreview(null);
    setAnularDocumento(null);
    setMotivoAnulacion('');
    setPedidoDocumentos(pedido);
    setDocumentosVenta([]);
    await cargarDocumentos(pedido.id);
  };

  const cerrarDocumentos = () => {
    if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    setPdfPreviewUrl(null);
    setDocumentoPreview(null);
    setPedidoDocumentos(null);
    setAnularDocumento(null);
    setMotivoAnulacion('');
  };

  const mostrarPdf = async (documento: DocumentoInternoVenta) => {
    setProcesandoDocumento(true);
    setError(null);
    try {
      const blob = await generarPdfDocumentoVenta(documento);
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
      setPdfPreviewUrl(URL.createObjectURL(blob));
      setDocumentoPreview(documento);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la vista previa del documento.');
    } finally {
      setProcesandoDocumento(false);
    }
  };

  const generarComprobante = async () => {
    if (!pedidoDocumentos) return;
    setProcesandoDocumento(true);
    setError(null);
    try {
      const id = await emitirDocumentoInternoVenta(pedidoDocumentos.id);
      const actualizados = await listarDocumentosInternosVenta(pedidoDocumentos.id);
      setDocumentosVenta(actualizados);
      const emitido = actualizados.find((documento) => documento.id === id);
      if (!emitido) throw new Error('El documento se emitió, pero no se pudo recuperar para mostrarlo.');
      const blob = await generarPdfDocumentoVenta(emitido);
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
      setPdfPreviewUrl(URL.createObjectURL(blob));
      setDocumentoPreview(emitido);
      setMensaje('Comprobante interno registrado correctamente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el comprobante interno.');
    } finally {
      setProcesandoDocumento(false);
    }
  };

  const confirmarAnulacion = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!anularDocumento || !motivoAnulacion.trim()) {
      setError('Indica el motivo de anulación.');
      return;
    }
    setProcesandoDocumento(true);
    setError(null);
    try {
      const anulacionId = await anularDocumentoInternoVenta(
        anularDocumento.id,
        motivoAnulacion.trim()
      );
      const actualizados = await listarDocumentosInternosVenta(anularDocumento.pedido_venta_id);
      setDocumentosVenta(actualizados);
      setAnularDocumento(null);
      setMotivoAnulacion('');
      const documentoAnulacion = actualizados.find((documento) => documento.id === anulacionId);
      if (documentoAnulacion) await mostrarPdf(documentoAnulacion);
      setMensaje('Documento anulado y comprobante interno de anulación generado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo anular el documento.');
    } finally {
      setProcesandoDocumento(false);
    }
  };

  const descargarPreview = () => {
    if (!pdfPreviewUrl || !documentoPreview) return;
    const enlace = document.createElement('a');
    enlace.href = pdfPreviewUrl;
    enlace.download = `Documento_Interno_CARAL_${documentoPreview.serie}_${String(documentoPreview.correlativo).padStart(8, '0')}.pdf`;
    enlace.click();
  };

  if (gestionCatalogo && puedeGestionarCatalogo('clientes', usuarioActual.roles)) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => { setGestionCatalogo(false); void cargar(); }}
          className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700 hover:bg-stone-50">
          Volver a Comercialización
        </button>
        <Catalogos usuarioActual={usuarioActual} soloCatalogo="clientes" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {dialogos}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div><div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]"><ClipboardList className="h-5 w-5" /></div><h2 className="text-xl font-bold text-stone-900">Pedidos y ventas</h2><p className="mt-1 text-sm text-stone-600">Registra pedidos comerciales y consulta su avance hasta el despacho.</p></div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onVerComprobantes}
              className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700 hover:bg-stone-50">
              Ver comprobantes de venta
            </button>
            {puedeGestionarCatalogo('clientes', usuarioActual.roles) && (
              <button type="button" onClick={() => setGestionCatalogo(true)}
                className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700 hover:bg-stone-50">
                Gestionar clientes
              </button>
            )}
            {puedeRegistrar && <button type="button" onClick={() => { setError(null); setModal(true); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-700 px-4 text-sm font-semibold text-white hover:bg-amber-800"><Plus className="h-4 w-4" />Nuevo pedido</button>}
          </div>
        </div>
        <div className="mt-5 flex flex-col gap-3 lg:flex-row"><div className="relative max-w-lg flex-1"><Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><input value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Buscar por pedido, cliente o estado..." className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 pl-10 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:bg-white focus:outline-none" /></div><select value={estadoFiltro} onChange={(event) => setEstadoFiltro(event.target.value as typeof estadoFiltro)} className="min-h-11 rounded-xl border border-stone-300 bg-stone-50/60 px-3 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"><option value="TODOS">Todos los estados</option>{estados.map((estado) => <option key={estado} value={estado}>{estadoEtiqueta[estado]}</option>)}</select></div>
      </section>
      {mensaje && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><CheckCircle2 className="h-5 w-5" />{mensaje}</div>}
      {error && !modal && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /><span>{error}<button type="button" onClick={() => void cargar()} className="ml-3 font-semibold underline">Reintentar</button></span></div>}
      <section className="grid gap-4 sm:grid-cols-3"><div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"><DollarSign className="mb-3 h-5 w-5 text-emerald-700" /><p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Ventas no anuladas</p><p className="mt-1 text-2xl font-bold text-stone-900">S/ {totalVentas.toLocaleString('es-PE', { minimumFractionDigits: 2 })}</p></div><div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"><ClipboardList className="mb-3 h-5 w-5 text-amber-700" /><p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Pedidos pendientes</p><p className="mt-1 text-2xl font-bold text-stone-900">{pendientes.toLocaleString('es-PE')}</p></div><div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"><BoxesIcon /><p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Stock comercial consultable</p><p className="mt-1 text-2xl font-bold text-stone-900">{stock.reduce((total, item) => total + item.kg_disponible, 0).toLocaleString('es-PE')} kg</p></div></section>
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-stone-200 p-4">
          <div>
            <h2 className="font-bold text-stone-900">Historial de pedidos</h2>
            <p className="mt-1 text-xs text-stone-500">{pedidosFiltrados.length} pedidos visibles</p>
          </div>
          <button type="button" onClick={() => void cargar()} disabled={cargando} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Actualizar
          </button>
        </div>
        {cargando ? <p className="p-10 text-center text-sm text-stone-500">Cargando pedidos reales...</p> : pedidosFiltrados.length === 0 ? <p className="p-10 text-center text-sm text-stone-500">No hay pedidos para los filtros seleccionados.</p> : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1160px] text-left text-sm">
                <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
                  <tr>
                    <th className="px-4 py-3">Pedido</th><th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Fecha</th><th className="px-4 py-3">Detalle</th>
                    <th className="px-4 py-3">Total</th><th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3">Documentos</th><th className="px-4 py-3">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {paginaPedidos.pageRows.map((pedido) => (
                    <tr key={pedido.id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-3.5 font-mono text-xs font-semibold text-stone-900">{pedido.numero_pedido}</td>
                      <td className="px-4 py-3.5 text-stone-700">{pedido.cliente_nombre}</td>
                      <td className="px-4 py-3.5 text-stone-700">{new Date(pedido.fecha).toLocaleString('es-PE')}</td>
                      <td className="px-4 py-3.5 text-stone-700">{pedido.items.map((item) => `${item.producto_nombre} · ${item.sacos} sacos`).join(', ') || 'Sin detalle'}</td>
                      <td className="px-4 py-3.5 font-semibold text-stone-900">S/ {pedido.total_soles.toLocaleString('es-PE', { minimumFractionDigits: 2 })}</td>
                      <td className="px-4 py-3.5"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${estadoClase[pedido.estado]}`}>{estadoEtiqueta[pedido.estado]}</span>{pedido.salida_validada_garita && <span className="mt-1 block text-xs text-emerald-700">Salida validada</span>}</td>
                      <td className="px-4 py-3.5">
                        <button type="button" onClick={() => void abrirDocumentos(pedido)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-300 px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50">
                          <FileText className="h-4 w-4" />Ver documentos
                        </button>
                        {pedido.tiene_cuotas && (
                          <p className="mt-2 text-xs text-stone-600">Cuotas programadas</p>
                        )}
                        {puedeRegistrar && !pedido.tiene_cuotas && pedido.estado !== 'ANULADO' && pedido.total_soles > 0 && (
                          <button type="button" onClick={() => abrirCuotas(pedido)}
                            className="mt-2 block min-h-9 rounded-lg border border-stone-300 px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50">
                            Programar cuotas
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3.5">{puedeActualizarEstado && pedido.estado !== 'ANULADO' && pedido.estado !== 'DESPACHADO' && <select defaultValue="" onChange={(event) => { if (event.target.value) void cambiarEstado(pedido, event.target.value as EstadoPedido); event.currentTarget.value = ''; }} className="rounded-lg border border-stone-300 px-2 py-2 text-xs text-stone-800"><option value="">Cambiar estado</option>{pedido.estado === 'REGISTRADO'
                          ? <option value="ORDEN_DESPACHO">Orden de despacho</option>
                          : <option value="DESPACHADO">Despachado</option>}<option value="ANULADO">Anular pedido</option></select>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination page={paginaPedidos.page} totalPages={paginaPedidos.totalPages} totalRows={paginaPedidos.totalRows} onPageChange={paginaPedidos.setPage} />
          </>
        )}
      </section>
      {pedidoCuotas && (
        <div role="dialog" aria-modal="true" aria-labelledby="titulo-programar-cuotas"
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <form onSubmit={guardarCuotas} className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5">
            <h2 id="titulo-programar-cuotas" className="text-lg font-bold">Programar cuotas · {pedidoCuotas.numero_pedido}</h2>
            <p className="text-sm text-stone-600">
              Total S/ {pedidoCuotas.total_soles.toFixed(2)}. El importe se reparte en cuotas mensuales a partir del primer vencimiento.
            </p>
            {errorCuotas && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{errorCuotas}</p>}
            <label className="block text-sm font-semibold">Cantidad de cuotas
              <input required type="number" min="1" max={pedidoCuotas.plazo_max_cuotas ?? undefined} step="1"
                disabled={programando} value={cantidadCuotas} onChange={(event) => setCantidadCuotas(event.target.value)}
                className="mt-1 block min-h-11 w-full rounded-xl border border-stone-300 px-3" />
            </label>
            <label className="block text-sm font-semibold">Primer vencimiento
              <input required type="date" disabled={programando} value={primerVencimiento}
                onChange={(event) => setPrimerVencimiento(event.target.value)}
                className="mt-1 block min-h-11 w-full rounded-xl border border-stone-300 px-3" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={programando} onClick={() => setPedidoCuotas(null)}
                className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold">Cancelar</button>
              <button type="submit" disabled={programando} className="min-h-11 rounded-xl bg-amber-700 px-4 text-sm font-semibold text-white disabled:opacity-50">
                {programando ? 'Programando…' : 'Programar cuotas'}
              </button>
            </div>
          </form>
        </div>
      )}

      {modal && <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"><form onSubmit={guardar} className="max-h-[94vh] w-full max-w-3xl space-y-5 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6"><div className="flex items-center justify-between border-b border-stone-200 pb-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Comercialización</p><h2 className="text-lg font-bold text-stone-900">Registrar pedido</h2></div><button type="button" onClick={() => setModal(false)} className="rounded-lg p-2 text-stone-600 hover:bg-stone-100"><X className="h-5 w-5" /></button></div>{error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</div>}<div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-stone-700">Número de pedido<input required value={formulario.numero_pedido} onChange={(e) => actualizar({ numero_pedido: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Cliente<select required value={formulario.cliente_id} onChange={(e) => actualizar({ cliente_id: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona un cliente</option>{clientes.map((item) => <option key={item.id} value={item.id}>{item.nombre} · {item.documento}</option>)}</select></label><label className="text-xs font-semibold text-stone-700">Producto<select required value={formulario.producto_id} onChange={(e) => actualizar({ producto_id: e.target.value, presentacion_id: '', lote_id: '', estiba_id: '' })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona un producto</option>{productos.filter((item) => item.categoria === 'ARROZ_PILADO').map((item) => <option key={item.id} value={item.id}>{item.codigo} · {item.nombre}</option>)}</select></label><label className="text-xs font-semibold text-stone-700">Presentación<select required value={formulario.presentacion_id} onChange={(e) => actualizar({ presentacion_id: e.target.value, lote_id: '', estiba_id: '' })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona una presentación</option>{presentaciones.map((item) => <option key={item.id} value={item.id}>{item.codigo} · {item.nombre}</option>)}</select></label><label className="text-xs font-semibold text-stone-700 sm:col-span-2">Existencia aprobada<select value={`${formulario.lote_id}|${formulario.estiba_id}`} onChange={(e) => { const [lote_id, estiba_id] = e.target.value.split('|'); actualizar({ lote_id: lote_id === 'null' ? '' : lote_id, estiba_id }); }} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="|">Selecciona lote y estiba (opcional)</option>{stockOpciones.map((item) => <option key={`${item.lote_id}-${item.estiba_id}`} value={`${item.lote_id || 'null'}|${item.estiba_id}`}>{item.estiba_codigo} · {item.lote_id ? item.lote_id.slice(0, 8) : 'Sin lote'} · {item.kg_disponible.toLocaleString('es-PE')} kg</option>)}</select>{stockOpciones.length === 0 && formulario.producto_id && formulario.presentacion_id && <span className="mt-1 block text-xs text-red-700">No hay stock aprobado para esa combinación.</span>}</label><label className="text-xs font-semibold text-stone-700">Calibración<input required value={formulario.calibracion} onChange={(e) => actualizar({ calibracion: e.target.value })} placeholder="Ej. Extra" className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Sacos<input required type="number" min="1" step="1" value={formulario.sacos} onChange={(e) => actualizar({ sacos: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Kilogramos<input required type="number" min="0.01" step="0.01" value={formulario.kg} onChange={(e) => actualizar({ kg: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Precio por kg (S/)<input required type="number" min="0.01" step="0.01" value={formulario.precio_venta} onChange={(e) => actualizar({ precio_venta: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700 sm:col-span-2">Observaciones<textarea value={formulario.observaciones} onChange={(e) => actualizar({ observaciones: e.target.value })} rows={2} className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900" /></label></div><div className="flex justify-end gap-2 border-t border-stone-200 pt-4"><button type="button" onClick={() => setModal(false)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700">Cancelar</button><button type="submit" disabled={guardando} className="min-h-11 rounded-xl bg-amber-700 px-5 text-sm font-semibold text-white disabled:opacity-50">{guardando ? 'Guardando...' : 'Registrar pedido'}</button></div></form></div>}
      {pedidoDocumentos && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <section className="max-h-[94vh] w-full max-w-5xl space-y-4 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <header className="flex items-start justify-between border-b border-stone-200 pb-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Pedido {pedidoDocumentos.numero_pedido}</p>
                <h2 className="text-lg font-bold text-stone-900">Documentos internos de venta</h2>
                <p className="mt-1 text-xs font-bold text-red-700">DOCUMENTO INTERNO - SIN VALIDEZ TRIBUTARIA</p>
              </div>
              <button type="button" onClick={cerrarDocumentos} className="rounded-lg p-2 text-stone-600 hover:bg-stone-100" aria-label="Cerrar documentos">
                <X className="h-5 w-5" />
              </button>
            </header>
            {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</div>}
            {puedeRegistrar && pedidoDocumentos.estado !== 'ANULADO' && !cargandoDocumentos
              && !documentosVenta.some((documento) => documento.tipo === 'COMPROBANTE_INTERNO' && documento.estado === 'EMITIDO') && (
              <button
                type="button"
                onClick={() => void generarComprobante()}
                disabled={procesandoDocumento}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#197348] px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                <FileText className="h-4 w-4" />
                {procesandoDocumento ? 'Procesando...' : 'Generar comprobante interno'}
              </button>
            )}
            {cargandoDocumentos ? (
              <p className="py-8 text-center text-sm text-stone-500">Cargando historial de documentos...</p>
            ) : documentosVenta.length === 0 ? (
              <p className="rounded-xl bg-stone-50 p-5 text-center text-sm text-stone-600">Este pedido aún no tiene documentos internos.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
                    <tr><th className="px-3 py-2.5">Documento</th><th className="px-3 py-2.5">Fecha Lima</th><th className="px-3 py-2.5">Importe</th><th className="px-3 py-2.5">Estado</th><th className="px-3 py-2.5">Acciones</th></tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200">
                    {documentosVenta.map((documento) => (
                      <tr key={documento.id}>
                        <td className="px-3 py-3 font-semibold text-stone-900">
                          {documento.tipo === 'ANULACION' ? 'Comprobante interno de anulación' : documento.tipo === 'NOTA_PEDIDO' ? 'Nota de pedido' : 'Comprobante interno de venta'}
                          <span className="ml-2 font-mono text-xs font-normal text-stone-500">{documento.serie}-{String(documento.correlativo).padStart(8, '0')}</span>
                        </td>
                        <td className="px-3 py-3 text-stone-700">{documento.fecha_emision.replace('T', ' ')}</td>
                        <td className="px-3 py-3 text-stone-700">{documento.moneda} {Number(documento.importe_total).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${documento.estado === 'ANULADO' ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'}`}>{documento.estado}</span></td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => void mostrarPdf(documento)} disabled={procesandoDocumento} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-stone-300 px-2 text-xs font-semibold text-stone-700 disabled:opacity-50">
                              <Eye className="h-3.5 w-3.5" />Vista previa
                            </button>
                            {puedeRegistrar && documento.estado === 'EMITIDO' && documento.tipo !== 'ANULACION' && (
                              <button type="button" onClick={() => { setError(null); setAnularDocumento(documento); }} disabled={procesandoDocumento} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-red-200 px-2 text-xs font-semibold text-red-700 disabled:opacity-50">
                                <Ban className="h-3.5 w-3.5" />Anular
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {anularDocumento && (
              <form onSubmit={confirmarAnulacion} className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
                <p className="text-sm font-semibold text-red-900">Anular {anularDocumento.serie}-{String(anularDocumento.correlativo).padStart(8, '0')}</p>
                <label className="block text-xs font-semibold text-red-900">
                  Motivo de anulación
                  <textarea required minLength={3} value={motivoAnulacion} onChange={(event) => setMotivoAnulacion(event.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-sm text-stone-900" />
                </label>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setAnularDocumento(null)} className="rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-700">Cancelar</button>
                  <button type="submit" disabled={procesandoDocumento} className="rounded-lg bg-red-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Confirmar anulación</button>
                </div>
              </form>
            )}
            {pdfPreviewUrl && documentoPreview && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-stone-900">Vista previa · {documentoPreview.serie}-{String(documentoPreview.correlativo).padStart(8, '0')}</h3>
                  <button type="button" onClick={descargarPreview} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white">
                    <Download className="h-4 w-4" />Descargar PDF
                  </button>
                </div>
                <iframe title="Vista previa del documento interno" src={pdfPreviewUrl} className="h-[55vh] w-full rounded-xl border border-stone-200" />
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

function BoxesIcon() {
  return <div className="mb-3 flex h-5 w-5 items-center justify-center rounded text-blue-700"><ClipboardList className="h-5 w-5" /></div>;
}
