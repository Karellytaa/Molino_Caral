import React, { useEffect, useMemo, useState } from 'react';
import { useDialogos } from './planillaComponentes';
import { AlertCircle, CheckCircle2, ClipboardList, Package, Plus, RefreshCw, Search, Truck, X } from 'lucide-react';
import {
  listarSubproductos,
  OpcionSubproducto,
  registrarTicket,
  registrarCobroTicket,
  StockSubproducto,
  SubproductoProduccion,
  TicketDespacho,
  validarTicket,
} from '../lib/subproductos';
import { PerfilUsuario } from '../types/erp';
import { formatearFechaPeru, tienePermisoPorRoles } from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';

interface SubproductosDespachosProps {
  usuarioActual: PerfilUsuario;
}

interface FormularioTicket {
  numero_ticket: string;
  producto_id: string;
  estiba_id: string;
  comprador_nombre: string;
  kg: string;
  importe: string;
}

const inicial: FormularioTicket = {
  numero_ticket: '',
  producto_id: '',
  estiba_id: '',
  comprador_nombre: 'Venta Directa Planta',
  kg: '',
  importe: '',
};

function numero(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function validar(formulario: FormularioTicket, kgDisponible?: number): string | null {
  if (!formulario.numero_ticket.trim() || !formulario.producto_id || !formulario.estiba_id) {
    return 'Completa el número de ticket, producto y estiba.';
  }
  if (!formulario.comprador_nombre.trim()) return 'Indica el comprador o destinatario.';
  if (numero(formulario.kg) <= 0 || numero(formulario.importe) <= 0) {
    return 'Los kg y el importe deben ser mayores que cero.';
  }
  if (kgDisponible === undefined) return 'La ubicación seleccionada no tiene stock disponible.';
  if (numero(formulario.kg) > kgDisponible) {
    return 'La cantidad solicitada supera la existencia disponible.';
  }
  return null;
}

export const SubproductosDespachos: React.FC<SubproductosDespachosProps> = ({ usuarioActual }) => {
  const { dialogos, confirmar, solicitar } = useDialogos();
  const [produccion, setProduccion] = useState<SubproductoProduccion[]>([]);
  const [stock, setStock] = useState<StockSubproducto[]>([]);
  const [tickets, setTickets] = useState<TicketDespacho[]>([]);
  const [productos, setProductos] = useState<OpcionSubproducto[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [soloDisponibles, setSoloDisponibles] = useState(false);
  const [modal, setModal] = useState(false);
  const [formulario, setFormulario] = useState<FormularioTicket>(inicial);
  const [asignaciones, setAsignaciones] = useState<Record<string, string>>({});
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const puedeRegistrar = tienePermisoPorRoles(usuarioActual.roles, ['operario']);
  const puedeValidar = tienePermisoPorRoles(usuarioActual.roles, ['operario']);
  const puedeCobrar = tienePermisoPorRoles(usuarioActual.roles, ['gerente_finanzas']);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const datos = await listarSubproductos(usuarioActual);
      setProduccion(datos.produccion);
      setStock(datos.stock);
      setTickets(datos.tickets);
      setProductos(datos.productos);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar Subproductos y Despachos.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, []);

  const stockFiltrado = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    return stock.filter((item) => {
      const texto = !consulta || `${item.producto_codigo} ${item.producto_nombre} ${item.estiba_codigo} ${item.estiba_ubicacion}`.toLowerCase().includes(consulta);
      return texto && (!soloDisponibles || item.kg_disponible > 0);
    });
  }, [busqueda, soloDisponibles, stock]);

  const produccionFiltrada = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    return produccion.filter((item) => !consulta || `${item.codigo_lote} ${item.producto_codigo} ${item.producto_nombre} ${item.estiba_codigo}`.toLowerCase().includes(consulta));
  }, [busqueda, produccion]);

  const ticketsFiltrados = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    return tickets.filter((item) => !consulta || `${item.numero_ticket} ${item.producto_codigo} ${item.producto_nombre} ${item.comprador_nombre}`.toLowerCase().includes(consulta));
  }, [busqueda, tickets]);
  const paginaStock = useTablePagination(stockFiltrado);
  const paginaProduccion = useTablePagination(produccionFiltrada);
  const paginaTickets = useTablePagination(ticketsFiltrados);

  const lotesPositivos = stock.filter((item) =>
    item.producto_id === formulario.producto_id && item.lote_id && item.kg_disponible > 0
  );
  const stockPorEstiba = new Map<string, { codigo: string; kg: number }>();
  for (const item of lotesPositivos) {
    const estiba = stockPorEstiba.get(item.estiba_id);
    stockPorEstiba.set(item.estiba_id, {
      codigo: item.estiba_codigo, kg: (estiba?.kg ?? 0) + item.kg_disponible,
    });
  }
  const kgEnEstiba = stockPorEstiba.get(formulario.estiba_id)?.kg;
  const stockParaAsignar = lotesPositivos.filter((item) => item.estiba_id === formulario.estiba_id);
  const nombresLote = new Map(produccion.map((item) => [item.lote_produccion_id, item.codigo_lote]));
  const totalDisponible = stock.reduce((total, item) => total + item.kg_disponible, 0);
  const pendientesValidacion = tickets.filter((item) => item.pagado && !item.salida_validada).length;

  const actualizar = (cambio: Partial<FormularioTicket>) =>
    setFormulario((actual) => ({ ...actual, ...cambio }));

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault();
    if (guardando || !puedeRegistrar) return;
    const errorValidacion = validar(formulario, kgEnEstiba);
    if (errorValidacion) {
      setError(errorValidacion);
      return;
    }
    const asignacionesTicket = stockParaAsignar
      .map((item) => ({
        lote_id: item.lote_id!,
        estiba_id: item.estiba_id,
        kg: numero(asignaciones[item.lote_id!]),
      }))
      .filter((item) => item.kg > 0);
    if (asignacionesTicket.length === 0 || Math.abs(asignacionesTicket.reduce((total, item) => total + item.kg, 0) - numero(formulario.kg)) > 0.001) {
      setError('Distribuye exactamente los kg del ticket entre uno o más lotes de origen.');
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await registrarTicket({
        numero_ticket: formulario.numero_ticket,
        producto_id: formulario.producto_id,
        estiba_id: formulario.estiba_id,
        comprador_nombre: formulario.comprador_nombre,
        kg: numero(formulario.kg),
        importe: numero(formulario.importe),
        operario_id: usuarioActual.id,
        asignaciones: asignacionesTicket,
      }, usuarioActual);
      setModal(false);
      setFormulario(inicial);
      setAsignaciones({});
      setMensaje('Ticket registrado. Queda pendiente de pago y validación.');
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el ticket.');
    } finally {
      setGuardando(false);
    }
  };

  const validarSalida = async (ticket: TicketDespacho) => {
    if (!(await confirmar({ titulo: `Validar salida del ticket ${ticket.numero_ticket}`, descripcion: 'Confirma que el vehículo sale de planta con la carga del ticket.', textoConfirmar: 'Validar salida' }))) return;
    setError(null);
    try {
      await validarTicket(ticket.id);
      setMensaje('Salida validada correctamente.');
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo validar la salida.');
    }
  };

  const cobrarTicket = async (ticket: TicketDespacho) => {
    const datos = await solicitar({ titulo: `Cobrar ticket ${ticket.numero_ticket}`, campos: [{ nombre: 'recibo', etiqueta: 'Número de recibo interno', requerido: true }], textoConfirmar: 'Registrar cobro' });
    const recibo = datos?.recibo;
    if (!recibo?.trim()) return;
    setError(null);
    try {
      await registrarCobroTicket(ticket.id, recibo);
      setMensaje('Ticket cobrado correctamente.');
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cobrar el ticket.');
    }
  };

  return (
    <div className="space-y-6">
      {dialogos}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div><div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]"><Truck className="h-5 w-5" /></div><h2 className="text-xl font-bold text-stone-900">Gestión de subproductos y despachos</h2><p className="mt-1 text-sm text-stone-600">Consulta subproductos generados en producción y controla sus salidas mediante tickets.</p></div>
          {puedeRegistrar && <button type="button" onClick={() => { setError(null); setAsignaciones({}); setFormulario(inicial); setModal(true); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-700 px-4 text-sm font-semibold text-white hover:bg-amber-800"><Plus className="h-4 w-4" />Nuevo ticket</button>}
        </div>
        <div className="mt-5 flex flex-col gap-3 lg:flex-row"><div className="relative max-w-lg flex-1"><Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><input value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Buscar subproducto, lote, estiba o ticket..." className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 pl-10 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:bg-white focus:outline-none" /></div><label className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 px-3 text-sm text-stone-700"><input type="checkbox" checked={soloDisponibles} onChange={(event) => setSoloDisponibles(event.target.checked)} />Solo con disponibilidad</label></div>
      </section>
      {mensaje && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><CheckCircle2 className="h-5 w-5" />{mensaje}</div>}
      {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /><span>{error}<button type="button" onClick={() => void cargar()} className="ml-3 font-semibold underline">Reintentar</button></span></div>}
      <section className="grid gap-4 sm:grid-cols-3"><Metric label="Subproductos disponibles" value={`${totalDisponible.toLocaleString('es-PE')} kg`} icon={<Package className="h-5 w-5" />} /><Metric label="Registros de producción" value={produccion.length.toLocaleString('es-PE')} icon={<ClipboardList className="h-5 w-5" />} /><Metric label="Tickets pendientes de validar" value={pendientesValidacion.toLocaleString('es-PE')} icon={<Truck className="h-5 w-5" />} /></section>
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><Header titulo="Inventario de subproductos" subtitulo={`${stockFiltrado.length} ubicaciones visibles`} onRefresh={() => void cargar()} cargando={cargando} />{cargando ? <Empty text="Cargando inventario real..." /> : stockFiltrado.length === 0 ? <Empty text="No hay existencias disponibles." /> : <><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-4 py-3">Subproducto</th><th className="px-4 py-3">Lote origen</th><th className="px-4 py-3">Ubicación</th><th className="px-4 py-3">Disponible</th></tr></thead><tbody className="divide-y divide-stone-200">{paginaStock.pageRows.map((item) => <tr key={`${item.producto_id}-${item.lote_id || 'sin-lote'}-${item.estiba_id}`}><td className="px-4 py-3.5"><p className="font-semibold text-stone-900">{item.producto_nombre}</p><p className="text-xs text-stone-500">{item.producto_codigo}</p></td><td className="px-4 py-3.5 font-mono text-xs text-stone-700">{item.lote_id ? item.lote_id.slice(0, 8) : 'Sin lote'}</td><td className="px-4 py-3.5 text-stone-700">{item.estiba_codigo}<span className="block text-xs text-stone-500">{item.estiba_ubicacion}</span></td><td className="px-4 py-3.5 font-semibold text-[#197348]">{item.kg_disponible.toLocaleString('es-PE')} kg<span className="block text-xs font-normal text-stone-500">{item.sacos_disponible.toLocaleString('es-PE')} sacos</span></td></tr>)}</tbody></table></div><TablePagination page={paginaStock.page} totalPages={paginaStock.totalPages} totalRows={paginaStock.totalRows} onPageChange={paginaStock.setPage} /></>}</section>
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><Header titulo="Subproductos de producción" subtitulo={`${produccionFiltrada.length} salidas aprobadas`} onRefresh={() => void cargar()} cargando={cargando} />{cargando ? <Empty text="Cargando producción..." /> : produccionFiltrada.length === 0 ? <Empty text="No hay salidas de subproductos de lotes aprobados para esta búsqueda." /> : <><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-4 py-3">Producto</th><th className="px-4 py-3">Lote de producción</th><th className="px-4 py-3">Fecha</th><th className="px-4 py-3">Cantidad</th><th className="px-4 py-3">Estiba</th></tr></thead><tbody className="divide-y divide-stone-200">{paginaProduccion.pageRows.map((item) => <tr key={item.id}><td className="px-4 py-3.5"><p className="font-semibold text-stone-900">{item.producto_nombre}</p><p className="text-xs text-stone-500">{item.producto_codigo}</p></td><td className="px-4 py-3.5 font-mono text-xs text-stone-700">{item.codigo_lote}</td><td className="px-4 py-3.5 text-stone-700">{item.fecha}</td><td className="px-4 py-3.5 text-stone-700">{item.kg.toLocaleString('es-PE')} kg<span className="block text-xs text-stone-500">{item.sacos.toLocaleString('es-PE')} sacos</span></td><td className="px-4 py-3.5 text-stone-700">{item.estiba_codigo}</td></tr>)}</tbody></table></div><TablePagination page={paginaProduccion.page} totalPages={paginaProduccion.totalPages} totalRows={paginaProduccion.totalRows} onPageChange={paginaProduccion.setPage} /></>}</section>
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><Header titulo="Tickets e historial de despachos" subtitulo={`${ticketsFiltrados.length} tickets visibles`} onRefresh={() => void cargar()} cargando={cargando} />{cargando ? <Empty text="Cargando tickets..." /> : ticketsFiltrados.length === 0 ? <Empty text="No hay tickets visibles con la búsqueda actual." /> : <><div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-4 py-3">Ticket</th><th className="px-4 py-3">Producto</th><th className="px-4 py-3">Comprador</th><th className="px-4 py-3">Cantidad</th><th className="px-4 py-3">Pago</th><th className="px-4 py-3">Salida</th><th className="px-4 py-3">Acción</th></tr></thead><tbody className="divide-y divide-stone-200">{paginaTickets.pageRows.map((item) => <tr key={item.id}><td className="px-4 py-3.5"><p className="font-mono text-xs font-semibold text-stone-900">{item.numero_ticket}</p><p className="text-xs text-stone-500">{formatearFechaPeru(item.creado_en)}</p></td><td className="px-4 py-3.5 text-stone-700">{item.producto_nombre}<span className="block text-xs text-stone-500">{item.estiba_codigo}</span></td><td className="px-4 py-3.5 text-stone-700">{item.comprador_nombre}</td><td className="px-4 py-3.5 font-semibold text-stone-800">{item.kg.toLocaleString('es-PE')} kg</td><td className="px-4 py-3.5">{item.pagado ? <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">Pagado</span> : <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">Pendiente</span>}</td><td className="px-4 py-3.5">{item.salida_validada ? <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">Validada</span> : <span className="rounded-full bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-700">Pendiente</span>}</td>      <td className="px-4 py-3.5"><div className="flex flex-wrap gap-2">{puedeCobrar && !item.pagado && !item.salida_validada && <button type="button" onClick={() => void cobrarTicket(item)} className="rounded-lg bg-amber-700 px-3 py-2 text-xs font-semibold text-white">Cobrar</button>}{puedeValidar && item.pagado && !item.salida_validada && <button type="button" onClick={() => void validarSalida(item)} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white">Validar salida</button>}</div></td></tr>)}</tbody></table></div><TablePagination page={paginaTickets.page} totalPages={paginaTickets.totalPages} totalRows={paginaTickets.totalRows} onPageChange={paginaTickets.setPage} /></>}</section>
      {modal && <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"><form onSubmit={guardar} className="max-h-[94vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6"><div className="flex items-center justify-between border-b border-stone-200 pb-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Nuevo ticket</p><h2 className="text-lg font-bold text-stone-900">Registrar salida de subproducto</h2></div><button type="button" onClick={() => setModal(false)} className="rounded-lg p-2 text-stone-600 hover:bg-stone-100"><X className="h-5 w-5" /></button></div>{error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</div>}<p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">La existencia mostrada es la aprobada. Al guardar se comprueban las reservas vigentes. El ticket queda pendiente de pago y la salida se valida después del cobro.</p><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-stone-700">Número de ticket<input required value={formulario.numero_ticket} onChange={(e) => actualizar({ numero_ticket: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Comprador o destinatario<input required value={formulario.comprador_nombre} onChange={(e) => actualizar({ comprador_nombre: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Subproducto<select required value={formulario.producto_id}       onChange={(e) => { actualizar({ producto_id: e.target.value, estiba_id: '' }); setAsignaciones({}); }}  className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona un subproducto</option>{productos.map((item) => <option key={item.id} value={item.id}>{item.codigo} · {item.nombre}</option>)}</select></label>      <label className="text-xs font-semibold text-stone-700">Ubicación de salida<select required value={formulario.estiba_id} onChange={(e) => { actualizar({ estiba_id: e.target.value }); setAsignaciones({}); }} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona una estiba</option>{[...stockPorEstiba].map(([id, item]) => <option key={id} value={id}>{item.codigo} · {item.kg.toLocaleString('es-PE')} kg aprobados</option>)}</select></label>      <div className="text-xs font-semibold text-stone-700 sm:col-span-2"><p>Lotes de origen y kg asignados</p><div className="mt-1 space-y-2 rounded-xl border border-stone-300 p-3">{stockParaAsignar.length === 0 ? <p className="text-stone-500">Selecciona producto y estiba para ver lotes disponibles.</p> : stockParaAsignar.map((item) => <label key={item.lote_id} className="flex items-center justify-between gap-3 text-stone-700"><span>{nombresLote.get(item.lote_id!) ?? item.lote_id!.slice(0, 8)} · {item.kg_disponible.toLocaleString('es-PE')} kg</span><input type="number" min="0" max={item.kg_disponible} step="0.01" value={asignaciones[item.lote_id!] || ''} onChange={(e) => setAsignaciones((actual) => ({ ...actual, [item.lote_id!]: e.target.value }))} className="min-h-10 w-32 rounded-lg border border-stone-300 px-2 text-sm text-stone-900" /></label>)}</div></div><label className="text-xs font-semibold text-stone-700">Cantidad (kg)<input required type="number" min="0.01" step="0.01" max={kgEnEstiba} value={formulario.kg} onChange={(e) => actualizar({ kg: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Importe total<input required type="number" min="0.01" step="0.01" value={formulario.importe} onChange={(e) => actualizar({ importe: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label></div><div className="flex justify-end gap-2 border-t border-stone-200 pt-4"><button type="button" onClick={() => setModal(false)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700">Cancelar</button><button type="submit" disabled={guardando} className="min-h-11 rounded-xl bg-amber-700 px-5 text-sm font-semibold text-white disabled:opacity-50">{guardando ? 'Guardando...' : 'Registrar ticket'}</button></div></form></div>}
    </div>
  );
};

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"><div className="mb-3 text-emerald-700">{icon}</div><p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{label}</p><p className="mt-1 text-xl font-bold text-stone-900">{value}</p></div>;
}

function Header({ titulo, subtitulo, onRefresh, cargando }: { titulo: string; subtitulo: string; onRefresh: () => void; cargando: boolean }) {
  return <div className="flex items-center justify-between border-b border-stone-200 p-4"><div><h2 className="font-bold text-stone-900">{titulo}</h2><p className="mt-1 text-xs text-stone-500">{subtitulo}</p></div><button type="button" onClick={onRefresh} disabled={cargando} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Actualizar</button></div>;
}

function Empty({ text }: { text: string }) {
  return <p className="p-10 text-center text-sm text-stone-500">{text}</p>;
}
