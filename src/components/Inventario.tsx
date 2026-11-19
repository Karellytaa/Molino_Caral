import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Boxes, CheckCircle2, ClipboardList, Plus, RefreshCw, Search, X } from 'lucide-react';
import {
  listarInventario,
  MovimientoInventario,
  OpcionInventario,
  registrarAjusteInventario,
  StockInventario,
} from '../lib/inventario';
import { PerfilUsuario } from '../types/erp';
import { tienePermisoPorRoles } from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';

interface InventarioProps {
  usuarioActual: PerfilUsuario;
}

interface FormularioAjuste {
  producto_id: string;
  presentacion_id: string;
  lote_id: string;
  estiba_id: string;
  sacos: string;
  kg: string;
  motivo: string;
}

const formularioInicial: FormularioAjuste = {
  producto_id: '',
  presentacion_id: '',
  lote_id: '',
  estiba_id: '',
  sacos: '0',
  kg: '',
  motivo: '',
};

function numero(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function validar(formulario: FormularioAjuste): string | null {
  if (!formulario.producto_id || !formulario.estiba_id) {
    return 'Selecciona el producto y la estiba del ajuste.';
  }
  if (!Number.isInteger(numero(formulario.sacos))) {
    return 'Los sacos deben ser un número entero; usa valores negativos para disminuir.';
  }
  if (numero(formulario.kg) === 0) {
    return 'Los kilogramos del ajuste no pueden ser cero.';
  }
  if (formulario.motivo.trim().length < 5) {
    return 'Indica un motivo detallado de al menos 5 caracteres.';
  }
  return null;
}

const tipoEtiqueta: Record<MovimientoInventario['tipo'], string> = {
  acopio: 'Acopio',
  produccion: 'Producción',
  traslado: 'Traslado',
  despacho: 'Despacho',
  ajuste: 'Ajuste',
};

const estadoClase: Record<MovimientoInventario['estado'], string> = {
  PENDIENTE: 'bg-amber-50 text-amber-800',
  APROBADO: 'bg-emerald-50 text-emerald-800',
  RECHAZADO: 'bg-red-50 text-red-800',
};

export const Inventario: React.FC<InventarioProps> = ({ usuarioActual }) => {
  const [stock, setStock] = useState<StockInventario[]>([]);
  const [movimientos, setMovimientos] = useState<MovimientoInventario[]>([]);
  const [productos, setProductos] = useState<OpcionInventario[]>([]);
  const [presentaciones, setPresentaciones] = useState<OpcionInventario[]>([]);
  const [estibas, setEstibas] = useState<OpcionInventario[]>([]);
  const [lotes, setLotes] = useState<Awaited<ReturnType<typeof listarInventario>>['lotes']>([]);
  const [busqueda, setBusqueda] = useState('');
  const [estadoFiltro, setEstadoFiltro] = useState<'TODOS' | MovimientoInventario['estado']>('TODOS');
  const [modal, setModal] = useState(false);
  const [formulario, setFormulario] = useState<FormularioAjuste>(formularioInicial);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const puedeAjustar = tienePermisoPorRoles(usuarioActual.roles, ['gerente_general', 'gerente_operaciones']);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const datos = await listarInventario();
      setStock(datos.stock);
      setMovimientos(datos.movimientos);
      setProductos(datos.productos);
      setPresentaciones(datos.presentaciones);
      setEstibas(datos.estibas);
      setLotes(datos.lotes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar Inventario.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, []);

  const stockFiltrado = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    if (!consulta) return stock;
    return stock.filter((item) =>
      [item.producto_codigo, item.producto_nombre, item.presentacion_nombre, item.estiba_codigo, item.estiba_ubicacion]
        .some((valor) => valor.toLowerCase().includes(consulta))
    );
  }, [busqueda, stock]);

  const movimientosFiltrados = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    return movimientos.filter((item) => {
      const coincideEstado = estadoFiltro === 'TODOS' || item.estado === estadoFiltro;
      const producto = productos.find((option) => option.id === item.producto_id);
      const coincideTexto = !consulta || `${producto?.codigo || ''} ${producto?.nombre || ''} ${item.tipo} ${item.estado} ${item.motivo || ''}`.toLowerCase().includes(consulta);
      return coincideEstado && coincideTexto;
    });
  }, [busqueda, estadoFiltro, movimientos, productos]);
  const paginaStock = useTablePagination(stockFiltrado);
  const paginaMovimientos = useTablePagination(movimientosFiltrados);

  const totalKg = stock.reduce((total, item) => total + item.kg_disponible, 0);
  const totalSacos = stock.reduce((total, item) => total + item.sacos_disponible, 0);
  const pendienteKg = stock.reduce((total, item) => total + item.kg_pendiente, 0);

  const actualizar = (cambio: Partial<FormularioAjuste>) =>
    setFormulario((actual) => ({ ...actual, ...cambio }));

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault();
    const errorValidacion = validar(formulario);
    if (errorValidacion) {
      setError(errorValidacion);
      return;
    }
    const stockCoincidente = stock.find(
      (item) =>
        item.producto_id === formulario.producto_id &&
        item.presentacion_id === (formulario.presentacion_id || null) &&
        item.lote_id === (formulario.lote_id || null) &&
        item.estiba_id === formulario.estiba_id
    );
    if (numero(formulario.kg) < 0 && (!stockCoincidente || Math.abs(numero(formulario.kg)) > stockCoincidente.kg_disponible)) {
      setError('La reducción supera los kilogramos disponibles en la ubicación seleccionada.');
      return;
    }
    if (!window.confirm('¿Deseas registrar este ajuste de inventario? Esta acción quedará en el historial.')) return;
    setGuardando(true);
    setError(null);
    try {
      await registrarAjusteInventario({
        producto_id: formulario.producto_id,
        presentacion_id: formulario.presentacion_id || null,
        lote_id: formulario.lote_id || null,
        estiba_id: formulario.estiba_id,
        sacos: numero(formulario.sacos),
        kg: numero(formulario.kg),
        motivo: formulario.motivo,
      }, usuarioActual);
      setModal(false);
      setFormulario(formularioInicial);
      setMensaje('Ajuste registrado y aprobado correctamente.');
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el ajuste.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]"><Boxes className="h-5 w-5" /></div>
            <h2 className="text-xl font-bold text-stone-900">Existencias y movimientos</h2>
            <p className="mt-1 text-sm text-stone-600">Consulta el stock aprobado por producto, lote, presentación y estiba.</p>
          </div>
          {puedeAjustar && <button type="button" onClick={() => { setError(null); setModal(true); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-700 px-4 text-sm font-semibold text-white hover:bg-amber-800"><Plus className="h-4 w-4" />Registrar ajuste</button>}
        </div>
        <div className="mt-5 flex flex-col gap-3 lg:flex-row">
          <div className="relative max-w-lg flex-1"><Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><input value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Buscar producto, presentación o estiba..." className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 pl-10 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:bg-white focus:outline-none" /></div>
          <select value={estadoFiltro} onChange={(event) => setEstadoFiltro(event.target.value as typeof estadoFiltro)} className="min-h-11 rounded-xl border border-stone-300 bg-stone-50/60 px-3 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"><option value="TODOS">Todos los movimientos</option><option value="PENDIENTE">Pendientes</option><option value="APROBADO">Aprobados</option><option value="RECHAZADO">Rechazados</option></select>
        </div>
      </section>

      {mensaje && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><CheckCircle2 className="h-5 w-5" />{mensaje}</div>}
      {error && !modal && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /><span>{error}<button type="button" onClick={() => void cargar()} className="ml-3 font-semibold underline">Reintentar</button></span></div>}

      <section className="grid gap-4 sm:grid-cols-3">
        {[['Stock aprobado', `${totalKg.toLocaleString('es-PE')} kg`, 'bg-[#eaf3ec] text-[#197348]'], ['Sacos disponibles', totalSacos.toLocaleString('es-PE'), 'bg-amber-50 text-amber-800'], ['Pendiente de aprobación', `${pendienteKg.toLocaleString('es-PE')} kg`, 'bg-blue-50 text-blue-800']].map(([label, value, clase]) => <div key={label} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"><div className={`mb-3 flex h-10 w-10 items-center justify-center rounded-xl ${clase}`}><Boxes className="h-5 w-5" /></div><p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{label}</p><p className="mt-1 text-2xl font-bold text-stone-900">{value}</p></div>)}
      </section>

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-stone-200 p-4"><div><h2 className="font-bold text-stone-900">Stock por ubicación</h2><p className="mt-1 text-xs text-stone-500">{stockFiltrado.length} registros de existencias</p></div><button type="button" onClick={() => void cargar()} disabled={cargando} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Actualizar</button></div>
        {cargando ? <p className="p-10 text-center text-sm text-stone-500">Cargando existencias reales...</p> : stockFiltrado.length === 0 ? <p className="p-10 text-center text-sm text-stone-500">No hay existencias para los filtros seleccionados.</p> : <><div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-4 py-3">Producto</th><th className="px-4 py-3">Presentación</th><th className="px-4 py-3">Lote</th><th className="px-4 py-3">Estiba</th><th className="px-4 py-3">Disponible</th><th className="px-4 py-3">Pendiente</th></tr></thead><tbody className="divide-y divide-stone-200">{paginaStock.pageRows.map((item) => <tr key={`${item.producto_id}-${item.presentacion_id || 'granel'}-${item.lote_id || 'sin-lote'}-${item.estiba_id}`} className="hover:bg-stone-50/70"><td className="px-4 py-3.5"><p className="font-semibold text-stone-900">{item.producto_nombre}</p><p className="text-xs text-stone-500">{item.producto_codigo} · {item.producto_categoria}</p></td><td className="px-4 py-3.5 text-stone-700">{item.presentacion_nombre}</td><td className="px-4 py-3.5 font-mono text-xs text-stone-700">{item.lote_id ? lotes.find((lote) => lote.id === item.lote_id)?.codigo_lote || item.lote_id.slice(0, 8) : 'Sin lote'}</td><td className="px-4 py-3.5 text-stone-700">{item.estiba_codigo}<span className="block text-xs text-stone-500">{item.estiba_ubicacion}</span></td><td className="px-4 py-3.5 font-semibold text-[#197348]">{item.kg_disponible.toLocaleString('es-PE')} kg<span className="block text-xs font-normal text-stone-500">{item.sacos_disponible.toLocaleString('es-PE')} sacos</span></td><td className="px-4 py-3.5 text-amber-800">{item.kg_pendiente.toLocaleString('es-PE')} kg<span className="block text-xs text-stone-500">{item.sacos_pendiente.toLocaleString('es-PE')} sacos</span></td></tr>)}</tbody></table></div><TablePagination page={paginaStock.page} totalPages={paginaStock.totalPages} totalRows={paginaStock.totalRows} onPageChange={paginaStock.setPage} /></>}
      </section>

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="border-b border-stone-200 p-4"><div className="flex items-center gap-2"><ClipboardList className="h-5 w-5 text-amber-700" /><div><h2 className="font-bold text-stone-900">Historial de movimientos</h2><p className="mt-1 text-xs text-stone-500">Los movimientos son permanentes; los ajustes se registran con motivo.</p></div></div></div>
        {cargando ? <p className="p-10 text-center text-sm text-stone-500">Cargando movimientos...</p> : movimientosFiltrados.length === 0 ? <p className="p-10 text-center text-sm text-stone-500">No hay movimientos para los filtros seleccionados.</p> : <><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-4 py-3">Fecha</th><th className="px-4 py-3">Tipo</th><th className="px-4 py-3">Producto</th><th className="px-4 py-3">Cantidad</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3">Motivo</th></tr></thead><tbody className="divide-y divide-stone-200">{paginaMovimientos.pageRows.map((item) => { const producto = productos.find((option) => option.id === item.producto_id); return <tr key={item.id} className="hover:bg-stone-50/70"><td className="px-4 py-3.5 text-stone-700">{new Date(item.creado_en).toLocaleString('es-PE')}</td><td className="px-4 py-3.5 font-semibold text-stone-900">{tipoEtiqueta[item.tipo]}</td><td className="px-4 py-3.5 text-stone-700">{producto?.codigo || item.producto_id.slice(0, 8)} · {producto?.nombre || 'Producto'}</td><td className={`px-4 py-3.5 font-semibold ${item.kg < 0 ? 'text-red-700' : 'text-stone-800'}`}>{item.kg.toLocaleString('es-PE')} kg<span className="block text-xs font-normal text-stone-500">{item.sacos.toLocaleString('es-PE')} sacos</span></td><td className="px-4 py-3.5"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${estadoClase[item.estado]}`}>{item.estado}</span></td><td className="max-w-xs px-4 py-3.5 text-stone-600">{item.motivo || '—'}</td></tr>; })}</tbody></table></div><TablePagination page={paginaMovimientos.page} totalPages={paginaMovimientos.totalPages} totalRows={paginaMovimientos.totalRows} onPageChange={paginaMovimientos.setPage} /></>}
      </section>

      {modal && <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"><form onSubmit={guardar} className="max-h-[94vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6"><div className="flex items-center justify-between border-b border-stone-200 pb-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Inventario</p><h2 className="text-lg font-bold text-stone-900">Registrar ajuste</h2></div><button type="button" onClick={() => setModal(false)} className="rounded-lg p-2 text-stone-600 hover:bg-stone-100"><X className="h-5 w-5" /></button></div>{error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</div>}<p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">Los ajustes se registran como movimientos aprobados y requieren un motivo. Usa cantidades negativas para disminuir una existencia.</p><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-stone-700">Producto<select required value={formulario.producto_id} onChange={(e) => actualizar({ producto_id: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona un producto</option>{productos.map((item) => <option key={item.id} value={item.id}>{item.codigo} · {item.nombre}</option>)}</select></label><label className="text-xs font-semibold text-stone-700">Presentación (opcional)<select value={formulario.presentacion_id} onChange={(e) => actualizar({ presentacion_id: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Granel / sin presentación</option>{presentaciones.map((item) => <option key={item.id} value={item.id}>{item.codigo} · {item.nombre}</option>)}</select></label><label className="text-xs font-semibold text-stone-700">Lote de producción (opcional)<select value={formulario.lote_id} onChange={(e) => actualizar({ lote_id: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Sin lote</option>{lotes.map((item) => <option key={item.id} value={item.id}>{item.codigo_lote} · {item.fecha}</option>)}</select></label><label className="text-xs font-semibold text-stone-700">Estiba<select required value={formulario.estiba_id} onChange={(e) => actualizar({ estiba_id: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona una estiba</option>{estibas.map((item) => <option key={item.id} value={item.id}>{item.codigo} · {item.nombre}</option>)}</select></label><label className="text-xs font-semibold text-stone-700">Sacos (+/-)<input required type="number" step="1" value={formulario.sacos} onChange={(e) => actualizar({ sacos: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Kilogramos (+/-)<input required type="number" step="0.01" value={formulario.kg} onChange={(e) => actualizar({ kg: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700 sm:col-span-2">Motivo<input required value={formulario.motivo} onChange={(e) => actualizar({ motivo: e.target.value })} placeholder="Describe por qué se realiza el ajuste" className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label></div><div className="flex justify-end gap-2 border-t border-stone-200 pt-4"><button type="button" onClick={() => setModal(false)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700">Cancelar</button><button type="submit" disabled={guardando} className="min-h-11 rounded-xl bg-amber-700 px-5 text-sm font-semibold text-white disabled:opacity-50">{guardando ? 'Guardando...' : 'Registrar ajuste'}</button></div></form></div>}
    </div>
  );
};
