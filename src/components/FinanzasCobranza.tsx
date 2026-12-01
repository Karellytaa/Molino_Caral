import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDialogos } from './planillaComponentes';
import { AlertCircle, CheckCircle2, ClipboardList, CreditCard, DollarSign, RefreshCw, Search } from 'lucide-react';
import {
  CarteraCliente,
  CobroFinanciero,
  CuotaFinanciera,
  listarFinanzas,
  registrarCobro,
} from '../lib/finanzas';
import { listarTicketsPendientesCobro, registrarCobroTicket, TicketPendienteCobro } from '../lib/subproductos';
import { PerfilUsuario } from '../types/erp';
import { formatearFechaPeru, tienePermisoPorRoles } from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';

interface FinanzasCobranzaProps {
  usuarioActual: PerfilUsuario;
}

type FiltroCuota = 'TODAS' | 'PENDIENTES' | 'VENCIDAS' | 'PROXIMAS' | 'PAGADAS';

function esVencida(cuota: CuotaFinanciera): boolean {
  return !cuota.pagada && cuota.vencimiento < new Date().toISOString().slice(0, 10);
}

function esProxima(cuota: CuotaFinanciera): boolean {
  const hoy = new Date();
  const limite = new Date();
  limite.setDate(hoy.getDate() + 7);
  const fecha = new Date(`${cuota.vencimiento}T00:00:00`);
  return !cuota.pagada && fecha >= new Date(`${hoy.toISOString().slice(0, 10)}T00:00:00`) && fecha <= limite;
}

function soles(value: number): string {
  return `S/ ${value.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const estadoCartera: Record<CarteraCliente['estado_pago_calculado'], string> = {
  AL_DIA: 'bg-emerald-50 text-emerald-800',
  EN_ATRASO: 'bg-red-50 text-red-800',
};

export const FinanzasCobranza: React.FC<FinanzasCobranzaProps> = ({ usuarioActual }) => {
  const { dialogos, confirmar, solicitar } = useDialogos();
  const [cartera, setCartera] = useState<CarteraCliente[]>([]);
  const [cuotas, setCuotas] = useState<CuotaFinanciera[]>([]);
  const [cobros, setCobros] = useState<CobroFinanciero[]>([]);
  const [ticketsSubproducto, setTicketsSubproducto] = useState<TicketPendienteCobro[]>([]);
  const [errorTickets, setErrorTickets] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [filtroCartera, setFiltroCartera] = useState<'TODOS' | CarteraCliente['estado_pago_calculado']>('TODOS');
  const [filtroCuota, setFiltroCuota] = useState<FiltroCuota>('PENDIENTES');
  const [cuotaSeleccionada, setCuotaSeleccionada] = useState('');
  const [monto, setMonto] = useState('');
  const [recibo, setRecibo] = useState('');
  const campoMonto = useRef<HTMLInputElement>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const puedeCobrar = tienePermisoPorRoles(usuarioActual.roles, ['gerente_finanzas']);
  const puedeVerTickets = tienePermisoPorRoles(usuarioActual.roles, ['gerente_finanzas', 'gerente_general']);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    setErrorTickets(null);
    const [finanzas, tickets] = await Promise.allSettled([
      listarFinanzas(),
      puedeVerTickets ? listarTicketsPendientesCobro() : Promise.resolve([]),
    ]);

    if (finanzas.status === 'fulfilled') {
      setCartera(finanzas.value.cartera);
      setCuotas(finanzas.value.cuotas);
      setCobros(finanzas.value.cobros);
    } else {
      setError(finanzas.reason instanceof Error ? finanzas.reason.message : 'No se pudo cargar Finanzas y Cobranza.');
    }

    if (tickets.status === 'fulfilled') {
      setTicketsSubproducto(tickets.value);
    } else {
      setTicketsSubproducto([]);
      setErrorTickets(tickets.reason instanceof Error ? tickets.reason.message : 'No se pudieron cargar los tickets de subproductos.');
    }
    setCargando(false);
  };

  useEffect(() => {
    void cargar();
  }, []);

  const carteraFiltrada = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    return cartera.filter((item) => {
      const estado = filtroCartera === 'TODOS' || item.estado_pago_calculado === filtroCartera;
      const texto = !consulta || `${item.cliente_nombre} ${item.documento} ${item.destino}`.toLowerCase().includes(consulta);
      return estado && texto;
    });
  }, [busqueda, cartera, filtroCartera]);

  const cuotasFiltradas = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    return cuotas.filter((cuota) => {
      const estado =
        filtroCuota === 'TODAS' ||
        (filtroCuota === 'PENDIENTES' && !cuota.pagada) ||
        (filtroCuota === 'VENCIDAS' && esVencida(cuota)) ||
        (filtroCuota === 'PROXIMAS' && esProxima(cuota)) ||
        (filtroCuota === 'PAGADAS' && cuota.pagada);
      const texto = !consulta || `${cuota.cliente_nombre} ${cuota.numero_pedido} ${cuota.numero}`.toLowerCase().includes(consulta);
      return estado && texto;
    });
  }, [busqueda, cuotas, filtroCuota]);
  const paginaCartera = useTablePagination(carteraFiltrada);
  const paginaCuotas = useTablePagination(cuotasFiltradas);
  const paginaCobros = useTablePagination(cobros);
  const paginaTicketsSubproducto = useTablePagination(ticketsSubproducto);

  const deudaTotal = cartera.reduce((sum, item) => sum + item.saldo_pendiente_soles, 0);
  const clientesConDeuda = cartera.filter((item) => item.saldo_pendiente_soles > 0).length;
  const vencidas = cuotas.filter(esVencida).length;
  const proximas = cuotas.filter(esProxima).length;
  const cobrosPeriodo = cobros
    .filter((item) => item.fecha.slice(0, 7) === new Date().toISOString().slice(0, 7))
    .reduce((sum, item) => sum + item.monto, 0);
  const cuotaElegida = cuotas.find((item) => item.id === cuotaSeleccionada);

  const guardarCobro = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!puedeCobrar || guardando) return;
    const valor = Number(monto);
    if (!cuotaElegida || cuotaElegida.pagada) {
      setError('Selecciona una cuota pendiente.');
      return;
    }
    if (!Number.isFinite(valor) || valor <= 0 || valor > cuotaElegida.saldo) {
      setError('El monto debe ser mayor que cero y no superar el saldo pendiente.');
      return;
    }
    if (!recibo.trim()) {
      setError('Ingresa el número de recibo interno.');
      return;
    }
    if (!(await confirmar({ titulo: 'Registrar cobro', descripcion: `Se registrará ${soles(valor)} para la cuota ${cuotaElegida.numero} del pedido ${cuotaElegida.numero_pedido}.`, textoConfirmar: 'Registrar cobro' }))) return;
    setGuardando(true);
    setError(null);
    try {
      await registrarCobro(cuotaElegida.id, valor, recibo);
      setCuotaSeleccionada('');
      setMonto('');
      setRecibo('');
      setMensaje('Cobro registrado correctamente.');
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el cobro.');
    } finally {
      setGuardando(false);
    }
  };

  const guardarCobroTicket = async (ticket: TicketPendienteCobro) => {
    if (!puedeCobrar || guardando) return;
    const datos = await solicitar({ titulo: `Cobrar ticket ${ticket.numero_ticket}`, descripcion: `Importe: ${soles(ticket.importe)}`, campos: [{ nombre: 'recibo', etiqueta: 'Número de recibo interno', requerido: true }], textoConfirmar: 'Registrar cobro' });
    const reciboTicket = datos?.recibo;
    if (!reciboTicket?.trim()) return;
    setGuardando(true);
    setError(null);
    try {
      await registrarCobroTicket(ticket.id, reciboTicket);
      setMensaje(`Ticket ${ticket.numero_ticket} cobrado correctamente.`);
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cobrar el ticket de subproducto.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-6">
      {dialogos}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]"><DollarSign className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-stone-900">Gestión financiera y cobranza</h2><p className="mt-1 text-sm text-stone-600">Controla cuentas por cobrar, cuotas, vencimientos y cobros realizados.</p></div></div>
        <div className="mt-5 flex flex-col gap-3 lg:flex-row"><div className="relative max-w-lg flex-1"><Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><input value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Buscar cliente, documento o pedido..." className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 pl-10 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:bg-white focus:outline-none" /></div><select value={filtroCartera} onChange={(event) => setFiltroCartera(event.target.value as typeof filtroCartera)} className="min-h-11 rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="TODOS">Toda la cartera</option><option value="AL_DIA">Al día</option><option value="EN_ATRASO">En atraso</option></select></div>
      </section>
      {mensaje && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><CheckCircle2 className="h-5 w-5" />{mensaje}</div>}
      {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /><span>{error}<button type="button" onClick={() => void cargar()} className="ml-3 font-semibold underline">Reintentar</button></span></div>}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"><Metric label="Saldo pendiente" value={soles(deudaTotal)} icon={<DollarSign className="h-5 w-5" />} /><Metric label="Clientes con deuda" value={clientesConDeuda.toLocaleString('es-PE')} icon={<ClipboardList className="h-5 w-5" />} /><Metric label="Cuotas vencidas" value={vencidas.toLocaleString('es-PE')} icon={<AlertCircle className="h-5 w-5" />} /><Metric label="Próximas a vencer" value={proximas.toLocaleString('es-PE')} icon={<CreditCard className="h-5 w-5" />} /><Metric label="Cobros del mes" value={soles(cobrosPeriodo)} icon={<CheckCircle2 className="h-5 w-5" />} /></section>
      {puedeVerTickets && <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><Header titulo="Tickets de subproducto pendientes de cobro" subtitulo={errorTickets ? 'Consulta pendiente' : `${ticketsSubproducto.length} tickets pendientes`} onRefresh={() => void cargar()} cargando={cargando} />{cargando ? <Empty text="Cargando tickets pendientes..." /> : errorTickets ? <p role="alert" className="m-4 rounded-xl bg-red-50 p-3 text-sm text-red-900">{errorTickets}</p> : ticketsSubproducto.length === 0 ? <Empty text="No hay tickets de subproducto pendientes de cobro." /> : <><div className="overflow-x-auto"><table className="w-full min-w-[950px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-4 py-3">Ticket</th><th className="px-4 py-3">Subproducto</th><th className="px-4 py-3">Comprador</th><th className="px-4 py-3">Cantidad</th><th className="px-4 py-3">Importe</th><th className="px-4 py-3">Registrado</th><th className="px-4 py-3">Acción</th></tr></thead><tbody className="divide-y divide-stone-200">{paginaTicketsSubproducto.pageRows.map((ticket) => <tr key={ticket.id}><td className="px-4 py-3.5 font-mono text-xs font-semibold text-stone-900">{ticket.numero_ticket}</td><td className="px-4 py-3.5 text-stone-700">{ticket.producto_nombre}<span className="block text-xs text-stone-500">{ticket.producto_codigo}</span></td><td className="px-4 py-3.5 text-stone-700">{ticket.comprador_nombre}</td><td className="px-4 py-3.5 text-stone-700">{ticket.kg.toLocaleString('es-PE')} kg</td><td className="px-4 py-3.5 font-semibold text-stone-900">{soles(ticket.importe)}</td><td className="px-4 py-3.5 text-stone-700">{formatearFechaPeru(ticket.creado_en)}</td><td className="px-4 py-3.5">{puedeCobrar && <button type="button" onClick={() => void guardarCobroTicket(ticket)} disabled={guardando} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"><CreditCard className="h-4 w-4" />Cobrar</button>}</td></tr>)}</tbody></table></div><TablePagination page={paginaTicketsSubproducto.page} totalPages={paginaTicketsSubproducto.totalPages} totalRows={paginaTicketsSubproducto.totalRows} onPageChange={paginaTicketsSubproducto.setPage} /></>}</section>}
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><Header titulo="Cartera de clientes" subtitulo={`${carteraFiltrada.length} clientes visibles`} onRefresh={() => void cargar()} cargando={cargando} />{cargando ? <Empty text="Cargando cartera real..." /> : carteraFiltrada.length === 0 ? <Empty text="No hay clientes para los filtros seleccionados." /> : <><div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-4 py-3">Cliente</th><th className="px-4 py-3">Destino</th><th className="px-4 py-3">Saldo pendiente</th><th className="px-4 py-3">Cuotas vencidas</th><th className="px-4 py-3">Estado</th></tr></thead><tbody className="divide-y divide-stone-200">{paginaCartera.pageRows.map((item) => <tr key={item.cliente_id}><td className="px-4 py-3.5"><p className="font-semibold text-stone-900">{item.cliente_nombre}</p><p className="text-xs text-stone-500">{item.documento}</p></td><td className="px-4 py-3.5 text-stone-700">{item.destino}</td><td className="px-4 py-3.5 font-semibold text-stone-900">{soles(item.saldo_pendiente_soles)}</td><td className="px-4 py-3.5 text-stone-700">{item.cuotas_vencidas}</td><td className="px-4 py-3.5"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${estadoCartera[item.estado_pago_calculado]}`}>{item.estado_pago_calculado === 'AL_DIA' ? 'Al día' : 'En atraso'}</span></td></tr>)}</tbody></table></div><TablePagination page={paginaCartera.page} totalPages={paginaCartera.totalPages} totalRows={paginaCartera.totalRows} onPageChange={paginaCartera.setPage} /></>}</section>
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><div className="flex flex-col gap-3 border-b border-stone-200 p-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-bold text-stone-900">Cuotas y vencimientos</h2><p className="mt-1 text-xs text-stone-500">{cuotasFiltradas.length} cuotas visibles</p></div><select value={filtroCuota} onChange={(event) => setFiltroCuota(event.target.value as FiltroCuota)} className="min-h-10 rounded-lg border border-stone-300 px-3 text-xs text-stone-800"><option value="PENDIENTES">Pendientes</option><option value="VENCIDAS">Vencidas</option><option value="PROXIMAS">Próximas a vencer</option><option value="PAGADAS">Pagadas</option><option value="TODAS">Todas</option></select></div>{cargando ? <Empty text="Cargando cuotas..." /> : cuotasFiltradas.length === 0 ? <Empty text="No hay cuotas para los filtros seleccionados." /> : <><div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-4 py-3">Cliente / pedido</th><th className="px-4 py-3">Cuota</th><th className="px-4 py-3">Importe</th><th className="px-4 py-3">Pagado</th><th className="px-4 py-3">Saldo</th><th className="px-4 py-3">Vencimiento</th><th className="px-4 py-3">Acción</th></tr></thead><tbody className="divide-y divide-stone-200">{paginaCuotas.pageRows.map((item) => <tr key={item.id}><td className="px-4 py-3.5"><p className="font-semibold text-stone-900">{item.cliente_nombre}</p><p className="text-xs text-stone-500">{item.numero_pedido}</p></td><td className="px-4 py-3.5 text-stone-700">#{item.numero}</td><td className="px-4 py-3.5 text-stone-700">{soles(item.monto)}</td><td className="px-4 py-3.5 text-stone-700">{soles(item.monto_pagado)}</td><td className="px-4 py-3.5 font-semibold text-stone-900">{soles(item.saldo)}</td><td className={`px-4 py-3.5 ${esVencida(item) ? 'font-semibold text-red-700' : 'text-stone-700'}`}>{formatearFechaPeru(`${item.vencimiento}T00:00:00`, false)}{esVencida(item) && <span className="block text-xs">Vencida</span>}</td><td className="px-4 py-3.5">{puedeCobrar && !item.pagada && <button type="button" onClick={() => { setCuotaSeleccionada(item.id); setMonto(String(item.saldo)); campoMonto.current?.focus(); }} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white">Cobrar</button>}</td></tr>)}</tbody></table></div><TablePagination page={paginaCuotas.page} totalPages={paginaCuotas.totalPages} totalRows={paginaCuotas.totalRows} onPageChange={paginaCuotas.setPage} /></>}</section>
      {puedeCobrar && <form onSubmit={guardarCobro} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6"><div className="mb-4 flex items-center gap-2"><CreditCard className="h-5 w-5 text-emerald-700" /><div><h2 className="font-bold text-stone-900">Registrar cobro</h2><p className="text-xs text-stone-500">La operación se registra mediante el flujo autorizado.</p></div></div><div className="grid gap-3 sm:grid-cols-3"><label className="text-xs font-semibold text-stone-700 sm:col-span-1">Cuota<select required value={cuotaSeleccionada} onChange={(event) => { const cuota = cuotas.find((item) => item.id === event.target.value); setCuotaSeleccionada(event.target.value); setMonto(cuota ? String(cuota.saldo) : ''); }} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona una cuota pendiente</option>{cuotas.filter((item) => !item.pagada).map((item) => <option key={item.id} value={item.id}>{item.cliente_nombre} · {item.numero_pedido} · saldo {soles(item.saldo)}</option>)}</select></label><label className="text-xs font-semibold text-stone-700">Monto recibido<input ref={campoMonto} required type="number" min="0.01" step="0.01" max={cuotaElegida?.saldo} value={monto} onChange={(event) => setMonto(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Recibo interno<input required value={recibo} onChange={(event) => setRecibo(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label></div><button type="submit" disabled={guardando} className="mt-4 min-h-11 rounded-xl bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-50">{guardando ? 'Registrando...' : 'Registrar cobro'}</button></form>}
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><Header titulo="Historial de cobros" subtitulo={`${cobros.length} registros recientes`} onRefresh={() => void cargar()} cargando={cargando} />{cobros.length === 0 ? <Empty text="No hay cobros registrados." /> : <><div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-4 py-3">Fecha</th><th className="px-4 py-3">Cliente / pedido</th><th className="px-4 py-3">Importe</th><th className="px-4 py-3">Recibo</th><th className="px-4 py-3">Responsable</th></tr></thead><tbody className="divide-y divide-stone-200">{paginaCobros.pageRows.map((item) => <tr key={item.id}><td className="px-4 py-3.5 text-stone-700">{formatearFechaPeru(item.fecha)}</td><td className="px-4 py-3.5"><p className="font-semibold text-stone-900">{item.cliente_nombre}</p><p className="text-xs text-stone-500">{item.numero_pedido}</p></td><td className="px-4 py-3.5 font-semibold text-emerald-700">{soles(item.monto)}</td><td className="px-4 py-3.5 font-mono text-xs text-stone-700">{item.recibo_numero}</td><td className="px-4 py-3.5 text-stone-700">{item.cajero_nombre}</td></tr>)}</tbody></table></div><TablePagination page={paginaCobros.page} totalPages={paginaCobros.totalPages} totalRows={paginaCobros.totalRows} onPageChange={paginaCobros.setPage} /></>}</section>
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
