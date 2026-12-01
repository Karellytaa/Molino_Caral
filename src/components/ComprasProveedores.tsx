// Compras de insumos y cuentas por pagar a proveedores.
// Flujo: orden de compra (EMITIDA) → recepción (ingresa al inventario y genera la deuda) → pagos hasta saldar.
import React, { useEffect, useMemo, useState } from 'react';
import { Download, PackageCheck, Plus, RefreshCw, Trash2, Wallet } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, FilaImporte, Indicador, Modal, Tarjeta, Vacio, useDialogos } from './planillaComponentes';
import { boton, cabecera, campo, descargarTexto, etiquetaCampo, fechaPe, hoy, mensajeError, secundario, soles, tabla } from './planillaUi';
import {
  anularOrdenCompra, crearOrdenCompra, listarCompras, listarCuentasPorPagar, listarProveedores, pagarOrdenCompra, recibirOrdenCompra,
  type CuentaPorPagar, type ItemOrdenCompra, type OrdenCompra, type PagoProveedor, type ProveedorBasico,
} from '../lib/comprasCostos';
import { listarControlStock, type ControlStockItem } from '../lib/inventario';

const tonoEstado = (e: OrdenCompra['estado']) => e === 'RECIBIDA' ? 'verde' : e === 'ANULADA' ? 'gris' : 'azul';
type ItemForm = { insumo_id: string; descripcion: string; cantidad: string; precio_unitario: string };

function useCompras() {
  const [ordenes, setOrdenes] = useState<OrdenCompra[]>([]);
  const [items, setItems] = useState<ItemOrdenCompra[]>([]);
  const [pagos, setPagos] = useState<PagoProveedor[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorBasico[]>([]);
  const [cuentas, setCuentas] = useState<CuentaPorPagar[]>([]);
  const [insumos, setInsumos] = useState<ControlStockItem[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const cargar = async () => {
    setCargando(true); setError('');
    try {
      const [c, p, cx, s] = await Promise.all([listarCompras(), listarProveedores(), listarCuentasPorPagar(), listarControlStock()]);
      setOrdenes(c.ordenes); setItems(c.items); setPagos(c.pagos); setProveedores(p); setCuentas(cx); setInsumos(s.filter(x => x.origen === 'insumo'));
    } catch (e) { setError(mensajeError(e)); } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, []);
  return { ordenes, items, pagos, proveedores, cuentas, insumos, cargando, error, setError, cargar };
}

export function OrdenesCompra({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const roles = usuarioActual.roles;
  const puedeComprar = roles.some(r => r === 'gerente_operaciones' || r === 'gerente_general' || r === 'gerente_finanzas');
  const { dialogos, solicitar, confirmar } = useDialogos();
  const c = useCompras();
  const [filtro, setFiltro] = useState<'TODAS' | OrdenCompra['estado']>('TODAS');
  const [form, setForm] = useState<{ proveedor: string; fecha: string; condicion: string; observacion: string; items: ItemForm[] } | null>(null);
  const [detalle, setDetalle] = useState<OrdenCompra | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const prov = (id: string) => c.proveedores.find(p => p.id === id)?.nombre || '—';
  const visibles = c.ordenes.filter(o => filtro === 'TODAS' || o.estado === filtro);
  const emitidas = c.ordenes.filter(o => o.estado === 'EMITIDA');
  const totalForm = form?.items.reduce((s, i) => s + Number(i.cantidad || 0) * Number(i.precio_unitario || 0), 0) || 0;

  async function ejecutar(fn: () => Promise<unknown>, ok: string) {
    setGuardando(true); c.setError('');
    try { await fn(); setMensaje(ok); setDetalle(null); await c.cargar(); return true; } catch (e) { c.setError(mensajeError(e)); return false; } finally { setGuardando(false); }
  }
  async function crear(e: React.FormEvent) {
    e.preventDefault(); if (!form) return;
    const it = form.items.filter(i => i.descripcion.trim() && Number(i.cantidad) > 0).map(i => ({ insumo_id: i.insumo_id || null, descripcion: i.descripcion, cantidad: Number(i.cantidad), precio_unitario: Number(i.precio_unitario) }));
    if (!it.length) { c.setError('Agrega al menos un ítem con cantidad.'); return; }
    if (await ejecutar(() => crearOrdenCompra(form.proveedor, form.fecha, Number(form.condicion), form.observacion, it), 'Orden de compra emitida.')) setForm(null);
  }
  async function recibir(o: OrdenCompra) {
    const v = await solicitar({ titulo: `Recibir ${o.numero}`, descripcion: 'Los ítems vinculados a un insumo ingresan al inventario y se genera la cuenta por pagar.', campos: [{ nombre: 'fecha', etiqueta: 'Fecha de recepción', tipo: 'date', valor: hoy(), max: hoy(), min: o.fecha, requerido: true }], textoConfirmar: 'Confirmar recepción' });
    if (v) await ejecutar(() => recibirOrdenCompra(o.id, v.fecha), `${o.numero} recibida. Vence el ${fechaPe(new Date(new Date(`${v.fecha}T12:00:00`).getTime() + o.condicion_pago_dias * 86400000).toISOString())}.`);
  }
  async function anular(o: OrdenCompra) {
    const v = await solicitar({ titulo: `Anular ${o.numero}`, peligro: true, campos: [{ nombre: 'motivo', etiqueta: 'Motivo de anulación', tipo: 'textarea', requerido: true }], textoConfirmar: 'Anular orden' });
    if (v) await ejecutar(() => anularOrdenCompra(o.id, v.motivo), 'Orden anulada.');
  }
  const nuevaOrden = () => setForm({ proveedor: c.proveedores.find(p => p.activo)?.id || '', fecha: hoy(), condicion: '30', observacion: '', items: [{ insumo_id: '', descripcion: '', cantidad: '1', precio_unitario: '' }] });
  const setItem = (i: number, cambio: Partial<ItemForm>) => form && setForm({ ...form, items: form.items.map((x, j) => j === i ? { ...x, ...cambio } : x) });

  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Órdenes de compra" descripcion="Compra de insumos, envases y repuestos a proveedores. Al recibir la orden, el inventario aumenta y nace la cuenta por pagar."
      acciones={<><button type="button" className={secundario} onClick={() => void c.cargar()} disabled={c.cargando}><RefreshCw className="h-4 w-4" />Actualizar</button>
        {puedeComprar && <button type="button" className={boton} disabled={!c.proveedores.length} onClick={nuevaOrden}><Plus className="h-4 w-4" />Nueva orden</button>}</>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="Por recibir" valor={c.cargando ? '—' : emitidas.length} detalle={soles(emitidas.reduce((s, o) => s + Number(o.total), 0))} tono={emitidas.length ? 'dorado' : 'neutro'} />
        <Indicador etiqueta="Recibidas este mes" valor={c.cargando ? '—' : c.ordenes.filter(o => o.estado === 'RECIBIDA' && (o.recibida_en || '').slice(0, 7) === hoy().slice(0, 7)).length} />
        <Indicador etiqueta="Deuda con proveedores" valor={c.cargando ? '—' : soles(c.cuentas.reduce((s, x) => s + Number(x.saldo), 0))} tono={c.cuentas.some(x => x.dias_vencido > 0) ? 'rojo' : 'neutro'} detalle="Ver Cuentas por pagar" />
      </div>
    </Encabezado>
    {c.error && <Alerta tono="error" onCerrar={() => c.setError('')}>{c.error}</Alerta>}
    {!c.cargando && !c.proveedores.length && <Alerta tono="aviso">Registra primero los proveedores en Catálogos.</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    <Tarjeta titulo="Órdenes" acciones={<div className="flex flex-wrap gap-1">{(['TODAS', 'EMITIDA', 'RECIBIDA', 'ANULADA'] as const).map(f => <button key={f} type="button" onClick={() => setFiltro(f)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${filtro === f ? 'bg-[#197348] text-white' : 'bg-stone-100 text-stone-600'}`}>{f === 'TODAS' ? 'Todas' : f.charAt(0) + f.slice(1).toLowerCase() + 's'}</button>)}</div>}>
      {c.cargando ? <p className="py-8 text-sm text-stone-500">Cargando...</p> : !visibles.length ? <Vacio titulo="Sin órdenes" /> :
        <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Número</th><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Proveedor</th><th className="px-3 py-2">Condición</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2">Estado</th><th className="px-3 py-2" /></tr></thead>
          <tbody className="divide-y divide-stone-100">{visibles.map(o => <tr key={o.id} className="cursor-pointer hover:bg-stone-50" onClick={() => setDetalle(o)}>
            <td className="px-3 py-2 font-semibold">{o.numero}</td><td className="px-3 py-2">{fechaPe(o.fecha)}</td><td className="px-3 py-2">{prov(o.proveedor_id)}</td><td className="px-3 py-2">{o.condicion_pago_dias ? `${o.condicion_pago_dias} días` : 'Contado'}</td>
            <td className="px-3 py-2 text-right">{soles(o.total)}</td><td className="px-3 py-2"><Etiqueta tono={tonoEstado(o.estado)}>{o.estado}</Etiqueta></td>
            <td className="whitespace-nowrap px-3 py-2 text-right" onClick={e => e.stopPropagation()}>{puedeComprar && o.estado === 'EMITIDA' && <><button type="button" className={secundario} disabled={guardando} onClick={() => void recibir(o)}><PackageCheck className="h-4 w-4" />Recibir</button>
              <button type="button" className="ml-2 text-sm font-semibold text-red-700 hover:underline" disabled={guardando} onClick={() => void anular(o)}>Anular</button></>}</td>
          </tr>)}</tbody></table></div>}
    </Tarjeta>

    <Modal abierto={!!form} titulo="Nueva orden de compra" ancho="xl" onCerrar={() => setForm(null)}
      pie={<><span className="mr-auto self-center text-sm font-bold">Total: {soles(totalForm)}</span><button type="button" className={secundario} onClick={() => setForm(null)}>Cancelar</button><button form="form-oc" className={boton} disabled={guardando}>Emitir orden</button></>}>
      {form && <form id="form-oc" onSubmit={crear} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={etiquetaCampo}>Proveedor<select className={campo} required value={form.proveedor} onChange={e => setForm({ ...form, proveedor: e.target.value })}>{c.proveedores.filter(p => p.activo).map(p => <option key={p.id} value={p.id}>{p.nombre} · {p.rubro}</option>)}</select></label>
          <label className={etiquetaCampo}>Fecha<input className={campo} type="date" required value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} /></label>
          <label className={etiquetaCampo}>Condición de pago<select className={campo} value={form.condicion} onChange={e => setForm({ ...form, condicion: e.target.value })}>{[['0', 'Contado'], ['15', '15 días'], ['30', '30 días'], ['45', '45 días'], ['60', '60 días'], ['90', '90 días']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold text-stone-700">Ítems</p><button type="button" className="text-sm font-semibold text-[#197348] hover:underline" onClick={() => setForm({ ...form, items: [...form.items, { insumo_id: '', descripcion: '', cantidad: '1', precio_unitario: '' }] })}>+ Agregar ítem</button></div>
          <div className="space-y-2">{form.items.map((it, i) => <div key={i} className="grid items-center gap-2 rounded-xl border border-stone-200 p-2 sm:grid-cols-[1.2fr_1.5fr_90px_110px_100px_36px]">
            <select aria-label="Insumo" className={`${campo} !mt-0`} value={it.insumo_id} onChange={e => { const s = c.insumos.find(x => x.id === e.target.value); setItem(i, { insumo_id: e.target.value, descripcion: s ? s.nombre : it.descripcion }); }}>
              <option value="">Servicio / sin inventario</option>{c.insumos.map(s => <option key={s.id} value={s.id}>{s.codigo} · {s.nombre}</option>)}</select>
            <input aria-label="Descripción" className={`${campo} !mt-0`} required placeholder="Descripción" value={it.descripcion} onChange={e => setItem(i, { descripcion: e.target.value })} />
            <input aria-label="Cantidad" className={`${campo} !mt-0`} type="number" min={0.01} step="0.01" required value={it.cantidad} onChange={e => setItem(i, { cantidad: e.target.value })} />
            <input aria-label="Precio unitario" className={`${campo} !mt-0`} type="number" min={0} step="0.0001" required placeholder="P. unit." value={it.precio_unitario} onChange={e => setItem(i, { precio_unitario: e.target.value })} />
            <span className="text-right text-sm font-semibold">{soles(Number(it.cantidad || 0) * Number(it.precio_unitario || 0))}</span>
            <button type="button" aria-label="Quitar ítem" disabled={form.items.length === 1} className="rounded-lg p-2 text-stone-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-30" onClick={() => setForm({ ...form, items: form.items.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button>
          </div>)}</div>
        </div>
        <label className={etiquetaCampo}>Observación<input className={campo} value={form.observacion} onChange={e => setForm({ ...form, observacion: e.target.value })} /></label>
      </form>}
    </Modal>

    <Modal abierto={!!detalle} titulo={detalle ? `${detalle.numero} · ${prov(detalle.proveedor_id)}` : ''} descripcion={detalle ? `Emitida el ${fechaPe(detalle.fecha)}${detalle.recibida_en ? ` · recibida el ${fechaPe(detalle.recibida_en)} · vence el ${fechaPe(detalle.vencimiento)}` : ''}` : ''} ancho="xl" onCerrar={() => setDetalle(null)}>
      {detalle && <div className="space-y-4">
        {detalle.estado === 'ANULADA' && <Alerta tono="aviso">Anulada: {detalle.motivo_anulacion}</Alerta>}
        <table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Descripción</th><th className="px-3 py-2 text-right">Cantidad</th><th className="px-3 py-2 text-right">P. unit.</th><th className="px-3 py-2 text-right">Subtotal</th></tr></thead>
          <tbody className="divide-y divide-stone-100">{c.items.filter(i => i.orden_id === detalle.id).map(i => <tr key={i.id}><td className="px-3 py-2">{i.descripcion}{i.insumo_id && <span className="ml-2"><Etiqueta tono="verde">Inventario</Etiqueta></span>}</td><td className="px-3 py-2 text-right">{i.cantidad}</td><td className="px-3 py-2 text-right">{soles(i.precio_unitario)}</td><td className="px-3 py-2 text-right">{soles(i.subtotal)}</td></tr>)}</tbody></table>
        <div className="ml-auto max-w-xs"><FilaImporte etiqueta="Total" valor={soles(detalle.total)} fuerte />
          {c.pagos.filter(p => p.orden_id === detalle.id).map(p => <FilaImporte key={p.id} etiqueta={`Pago ${fechaPe(p.fecha)} · ${p.medio}`} valor={`− ${soles(p.monto)}`} negativo />)}
          {detalle.estado === 'RECIBIDA' && <FilaImporte etiqueta="Saldo" valor={soles(Number(detalle.total) - c.pagos.filter(p => p.orden_id === detalle.id).reduce((s, p) => s + Number(p.monto), 0))} fuerte />}</div>
      </div>}
    </Modal>
  </div>;
}

export function CuentasPorPagar({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const puedePagar = usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas');
  const { dialogos, solicitar } = useDialogos();
  const c = useCompras();
  const [mensaje, setMensaje] = useState('');
  const vencidas = c.cuentas.filter(x => x.dias_vencido > 0);
  const semana = c.cuentas.filter(x => x.dias_vencido === 0 && (new Date(`${x.vencimiento}T12:00:00`).getTime() - Date.now()) / 86400000 <= 7);
  const porProveedor = useMemo(() => {
    const m: Record<string, { saldo: number; vencido: number }> = {};
    for (const x of c.cuentas) { m[x.proveedor] ||= { saldo: 0, vencido: 0 }; m[x.proveedor].saldo += Number(x.saldo); if (x.dias_vencido > 0) m[x.proveedor].vencido += Number(x.saldo); }
    return Object.entries(m).sort((a, b) => b[1].saldo - a[1].saldo);
  }, [c.cuentas]);

  async function pagar(x: CuentaPorPagar) {
    const v = await solicitar({ titulo: `Pagar ${x.numero}`, descripcion: `${x.proveedor} · saldo ${soles(x.saldo)}`, campos: [
      { nombre: 'monto', etiqueta: 'Monto (S/)', tipo: 'number', valor: String(x.saldo), min: '0.01', max: String(x.saldo), requerido: true },
      { nombre: 'fecha', etiqueta: 'Fecha de pago', tipo: 'date', valor: hoy(), max: hoy(), requerido: true },
      { nombre: 'medio', etiqueta: 'Medio de pago', tipo: 'select', opciones: [['Transferencia', 'Transferencia'], ['Depósito', 'Depósito'], ['Efectivo', 'Efectivo'], ['Cheque', 'Cheque'], ['Yape/Plin', 'Yape/Plin']] },
      { nombre: 'referencia', etiqueta: 'N.º de operación (opcional)' }], textoConfirmar: 'Registrar pago' });
    if (!v) return;
    try { const saldo = await pagarOrdenCompra(x.orden_id, v.fecha, Number(v.monto), v.medio, v.referencia); setMensaje(Number(saldo) > 0 ? `Pago registrado. Saldo pendiente: ${soles(saldo)}.` : `${x.numero} quedó cancelada.`); await c.cargar(); }
    catch (e) { c.setError(mensajeError(e)); }
  }
  const exportar = () => descargarTexto(`cuentas-por-pagar-${hoy()}.csv`, '﻿' + [['Orden', 'Proveedor', 'Recibida', 'Vence', 'Total', 'Pagado', 'Saldo', 'Días vencido'], ...c.cuentas.map(x => [x.numero, x.proveedor, x.recibida_en, x.vencimiento, x.total, x.pagado, x.saldo, x.dias_vencido])].map(f => f.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n'), 'text/csv');

  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Cuentas por pagar" descripcion="Deudas con proveedores por órdenes recibidas, ordenadas por vencimiento."
      acciones={<><button type="button" className={secundario} onClick={() => void c.cargar()} disabled={c.cargando}><RefreshCw className="h-4 w-4" />Actualizar</button><button type="button" className={secundario} onClick={exportar} disabled={!c.cuentas.length}><Download className="h-4 w-4" />CSV</button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="Total por pagar" valor={c.cargando ? '—' : soles(c.cuentas.reduce((s, x) => s + Number(x.saldo), 0))} detalle={`${c.cuentas.length} órdenes`} />
        <Indicador etiqueta="Vencido" valor={c.cargando ? '—' : soles(vencidas.reduce((s, x) => s + Number(x.saldo), 0))} tono={vencidas.length ? 'rojo' : 'verde'} detalle={`${vencidas.length} órdenes`} />
        <Indicador etiqueta="Vence en 7 días" valor={c.cargando ? '—' : soles(semana.reduce((s, x) => s + Number(x.saldo), 0))} tono={semana.length ? 'dorado' : 'neutro'} />
      </div>
    </Encabezado>
    {c.error && <Alerta tono="error" onCerrar={() => c.setError('')}>{c.error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    <div className="grid gap-5 xl:grid-cols-3">
      <Tarjeta titulo="Vencimientos" className="xl:col-span-2">
        {c.cargando ? <p className="py-8 text-sm text-stone-500">Cargando...</p> : !c.cuentas.length ? <Vacio titulo="No hay deudas pendientes" /> :
          <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Orden</th><th className="px-3 py-2">Proveedor</th><th className="px-3 py-2">Vence</th><th className="px-3 py-2 text-right">Saldo</th><th className="px-3 py-2">Estado</th><th className="px-3 py-2" /></tr></thead>
            <tbody className="divide-y divide-stone-100">{c.cuentas.map(x => <tr key={x.orden_id}><td className="px-3 py-2 font-semibold">{x.numero}</td><td className="px-3 py-2">{x.proveedor}</td><td className="px-3 py-2">{fechaPe(x.vencimiento)}</td><td className="px-3 py-2 text-right font-semibold">{soles(x.saldo)}<p className="text-xs font-normal text-stone-500">de {soles(x.total)}</p></td>
              <td className="px-3 py-2">{x.dias_vencido > 0 ? <Etiqueta tono="rojo">Vencida {x.dias_vencido} d</Etiqueta> : <Etiqueta tono="verde">Al día</Etiqueta>}</td>
              <td className="px-3 py-2 text-right">{puedePagar && <button type="button" className={secundario} onClick={() => void pagar(x)}><Wallet className="h-4 w-4" />Pagar</button>}</td></tr>)}</tbody></table></div>}
      </Tarjeta>
      <Tarjeta titulo="Por proveedor">{!porProveedor.length ? <Vacio titulo="Sin deudas" /> : <div className="space-y-1">{porProveedor.map(([n, v]) => <FilaImporte key={n} etiqueta={<span>{n}{v.vencido > 0 && <span className="ml-2 text-xs text-red-700">({soles(v.vencido)} vencido)</span>}</span>} valor={soles(v.saldo)} />)}</div>}</Tarjeta>
    </div>
  </div>;
}
