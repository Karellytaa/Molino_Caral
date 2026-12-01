// Cobranza activa: antigüedad de la cartera (por vencer, 1-30, 31-60, 61-90 y más de 90 días),
// alertas de clientes morosos y estado de cuenta imprimible por cliente.
import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileText, Phone, RefreshCw } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, Encabezado, Etiqueta, FilaImporte, Modal, Tarjeta, Vacio } from './planillaComponentes';
import { abrirImpresion, cabecera, descargarTexto, esc, fechaPe, hoy, mensajeError, secundario, soles, tabla } from './planillaUi';
import { listarAntiguedadCartera, type CuotaAntiguedad, type TramoCartera } from '../lib/comprasCostos';
import { EMPRESA } from '../config/empresa';

const TRAMOS: { id: TramoCartera; texto: string; tono: 'verde' | 'azul' | 'dorado' | 'rojo' }[] = [
  { id: 'POR_VENCER', texto: 'Por vencer', tono: 'verde' }, { id: '1_30', texto: '1 a 30 días', tono: 'azul' },
  { id: '31_60', texto: '31 a 60 días', tono: 'dorado' }, { id: '61_90', texto: '61 a 90 días', tono: 'rojo' }, { id: 'MAS_90', texto: 'Más de 90 días', tono: 'rojo' },
];
const textoTramo = (t: TramoCartera) => TRAMOS.find(x => x.id === t)?.texto || t;

export function AntiguedadCartera(_: { usuarioActual: PerfilUsuario }) {
  const [cuotas, setCuotas] = useState<CuotaAntiguedad[]>([]);
  const [tramo, setTramo] = useState<TramoCartera | null>(null);
  const [cliente, setCliente] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  const cargar = async () => {
    setCargando(true); setError('');
    try { setCuotas(await listarAntiguedadCartera()); } catch (e) { setError(mensajeError(e)); } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, []);

  const total = cuotas.reduce((s, q) => s + Number(q.saldo), 0);
  const porTramo = (t: TramoCartera) => cuotas.filter(q => q.tramo === t).reduce((s, q) => s + Number(q.saldo), 0);
  const clientes = useMemo(() => {
    const m: Record<string, { id: string; nombre: string; telefono: string | null; saldo: number; vencido: number; maxDias: number; tramos: Record<string, number> }> = {};
    for (const q of cuotas) {
      const c = (m[q.cliente_id] ||= { id: q.cliente_id, nombre: q.cliente, telefono: q.telefono, saldo: 0, vencido: 0, maxDias: 0, tramos: {} });
      c.saldo += Number(q.saldo); c.tramos[q.tramo] = (c.tramos[q.tramo] || 0) + Number(q.saldo);
      if (q.dias_vencido > 0) { c.vencido += Number(q.saldo); c.maxDias = Math.max(c.maxDias, q.dias_vencido); }
    }
    return Object.values(m).filter(c => !tramo || c.tramos[tramo]).sort((a, b) => b.maxDias - a.maxDias || b.saldo - a.saldo);
  }, [cuotas, tramo]);
  const criticos = clientes.filter(c => c.maxDias > 60);
  const sel = clientes.find(c => c.id === cliente) || null;
  const cuotasSel = cuotas.filter(q => q.cliente_id === cliente);

  const estadoCuenta = () => {
    if (!sel) return;
    const filas = cuotasSel.map(q => `<tr><td>${esc(q.pedido)}</td><td>${q.numero}</td><td>${fechaPe(q.vencimiento)}</td><td class="num">${soles(q.monto)}</td><td class="num">${soles(q.pagado)}</td><td class="num">${soles(q.saldo)}</td><td>${q.dias_vencido > 0 ? `${q.dias_vencido} días` : 'Por vencer'}</td></tr>`).join('');
    const ok = abrirImpresion(`Estado de cuenta ${sel.nombre}`, `<h1>Estado de cuenta</h1><p>${esc(EMPRESA.razonSocial)} · RUC ${esc(EMPRESA.ruc)}</p><p>${esc(EMPRESA.domicilioFiscal)}</p>
      <h2>Cliente: ${esc(sel.nombre)}</h2><p>Documento: ${esc(cuotasSel[0]?.documento)} · Fecha de emisión: ${fechaPe(hoy())}</p>
      <table><tr><th>Pedido</th><th>Cuota</th><th>Vencimiento</th><th class="num">Monto</th><th class="num">Pagado</th><th class="num">Saldo</th><th>Situación</th></tr>${filas}
      <tr><th colspan="5">Total pendiente</th><th class="num">${soles(sel.saldo)}</th><th></th></tr></table>
      ${sel.vencido > 0 ? `<p class="aviso" style="margin-top:12px">Monto vencido: ${soles(sel.vencido)}. Le agradeceremos regularizar el pago a la brevedad.</p>` : ''}
      <div class="firmas"><div>Área de finanzas y cobranza</div></div>`);
    if (!ok) setError('El navegador bloqueó la ventana. Permite las ventanas emergentes.');
  };
  const exportar = () => descargarTexto(`antiguedad-cartera-${hoy()}.csv`, '﻿' + [['Cliente', 'Documento', 'Pedido', 'Cuota', 'Vencimiento', 'Saldo', 'Días vencido', 'Tramo'], ...cuotas.map(q => [q.cliente, q.documento, q.pedido, q.numero, q.vencimiento, q.saldo, Math.max(q.dias_vencido, 0), textoTramo(q.tramo)])].map(f => f.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n'), 'text/csv');

  return <div className="space-y-5">
    <Encabezado titulo="Antigüedad de la cartera" descripcion="Saldos por cobrar agrupados según los días de atraso. Prioriza la llamada a los clientes con más días vencidos y envíales su estado de cuenta."
      acciones={<><button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Actualizar</button><button type="button" className={secundario} onClick={exportar} disabled={!cuotas.length}><Download className="h-4 w-4" />CSV</button></>}>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <button type="button" onClick={() => setTramo(null)} className={`rounded-2xl border p-3 text-left ${!tramo ? 'border-[#197348] ring-2 ring-[#197348]/20' : 'border-stone-200'}`}><p className="text-xs font-medium uppercase text-stone-500">Total cartera</p><p className="text-lg font-bold">{soles(total)}</p></button>
        {TRAMOS.map(t => { const v = porTramo(t.id); return <button key={t.id} type="button" onClick={() => setTramo(tramo === t.id ? null : t.id)} className={`rounded-2xl border p-3 text-left ${tramo === t.id ? 'border-[#197348] ring-2 ring-[#197348]/20' : 'border-stone-200'}`}>
          <p className="text-xs font-medium uppercase text-stone-500">{t.texto}</p><p className="text-lg font-bold">{soles(v)}</p><p className="text-xs text-stone-500">{total ? Math.round(v / total * 100) : 0} %</p></button>; })}
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    {criticos.length > 0 && <Alerta tono="error" titulo={`${criticos.length} cliente(s) con más de 60 días de atraso`}>{criticos.map(c => `${c.nombre} (${c.maxDias} d · ${soles(c.vencido)})`).join(' · ')}. Considera suspender nuevas ventas a crédito.</Alerta>}
    <Tarjeta titulo={tramo ? `Clientes con saldo ${textoTramo(tramo).toLowerCase()}` : 'Clientes con saldo pendiente'}>
      {cargando ? <p className="py-8 text-sm text-stone-500">Cargando...</p> : !clientes.length ? <Vacio titulo="No hay saldos pendientes" /> :
        <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Cliente</th><th className="px-3 py-2 text-right">Saldo</th><th className="px-3 py-2 text-right">Vencido</th><th className="px-3 py-2">Mayor atraso</th><th className="px-3 py-2">Contacto</th><th className="px-3 py-2" /></tr></thead>
          <tbody className="divide-y divide-stone-100">{clientes.map(c => <tr key={c.id}><td className="px-3 py-2 font-semibold">{c.nombre}</td><td className="px-3 py-2 text-right">{soles(c.saldo)}</td><td className="px-3 py-2 text-right">{c.vencido ? soles(c.vencido) : '—'}</td>
            <td className="px-3 py-2">{c.maxDias > 0 ? <Etiqueta tono={c.maxDias > 60 ? 'rojo' : c.maxDias > 30 ? 'dorado' : 'azul'}>{c.maxDias} días</Etiqueta> : <Etiqueta tono="verde">Al día</Etiqueta>}</td>
            <td className="px-3 py-2">{c.telefono ? <a className="inline-flex items-center gap-1 text-[#197348] hover:underline" href={`tel:${c.telefono}`}><Phone className="h-3.5 w-3.5" />{c.telefono}</a> : <span className="text-stone-400">Sin teléfono</span>}</td>
            <td className="px-3 py-2 text-right"><button type="button" className={secundario} onClick={() => setCliente(c.id)}><FileText className="h-4 w-4" />Estado de cuenta</button></td></tr>)}</tbody></table></div>}
    </Tarjeta>
    <Modal abierto={!!sel} titulo={sel ? `Estado de cuenta · ${sel.nombre}` : ''} descripcion={sel ? `${cuotasSel.length} cuotas pendientes` : ''} ancho="xl" onCerrar={() => setCliente(null)}
      pie={<button type="button" className="inline-flex items-center gap-2 rounded-xl bg-[#197348] px-4 py-2 text-sm font-semibold text-white hover:bg-[#145A38]" onClick={estadoCuenta}><FileText className="h-4 w-4" />Imprimir / PDF</button>}>
      {sel && <div className="space-y-4"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Pedido</th><th className="px-3 py-2">Cuota</th><th className="px-3 py-2">Vence</th><th className="px-3 py-2 text-right">Monto</th><th className="px-3 py-2 text-right">Pagado</th><th className="px-3 py-2 text-right">Saldo</th><th className="px-3 py-2">Tramo</th></tr></thead>
        <tbody className="divide-y divide-stone-100">{cuotasSel.map(q => <tr key={q.cuota_id}><td className="px-3 py-2">{q.pedido}</td><td className="px-3 py-2">{q.numero}</td><td className="px-3 py-2">{fechaPe(q.vencimiento)}</td><td className="px-3 py-2 text-right">{soles(q.monto)}</td><td className="px-3 py-2 text-right">{soles(q.pagado)}</td><td className="px-3 py-2 text-right font-semibold">{soles(q.saldo)}</td>
          <td className="px-3 py-2"><Etiqueta tono={TRAMOS.find(t => t.id === q.tramo)?.tono}>{textoTramo(q.tramo)}</Etiqueta></td></tr>)}</tbody></table>
        <div className="ml-auto max-w-xs"><FilaImporte etiqueta="Vencido" valor={soles(sel.vencido)} negativo={sel.vencido > 0} /><FilaImporte etiqueta="Total pendiente" valor={soles(sel.saldo)} fuerte /></div>
        <p className="text-xs text-stone-500">Para registrar un pago usa «Cartera y cobros».</p></div>}
    </Modal>
  </div>;
}
