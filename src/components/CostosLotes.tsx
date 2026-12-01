// Costos y rentabilidad por lote: materia prima + mano de obra (planilla del mes) + gastos operativos
// y repuestos, prorrateados por kg de arroz pilado. Muestra costo por kg y margen frente al precio de venta.
import React, { useEffect, useState } from 'react';
import { Download, Plus, RefreshCw } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Modal, Tarjeta, Vacio, useDialogos } from './planillaComponentes';
import { boton, cabecera, campo, descargarTexto, etiquetaCampo, mensajeError, mesActual, nombreMes, secundario, soles, tabla } from './planillaUi';
import { anularGasto, CATEGORIAS_GASTO, costosLotes, listarGastos, registrarGasto, type CostosMes, type GastoOperativo } from '../lib/comprasCostos';

const kgf = (n: number | null) => n === null ? '—' : `${Number(n).toLocaleString('es-PE', { maximumFractionDigits: 0 })} kg`;
const pk = (n: number | null) => n === null ? '—' : `S/ ${Number(n).toFixed(3)}`;

export function CostosLotes({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const puedeGastos = usuarioActual.roles.some(r => r === 'gerente_operaciones' || r === 'gerente_general' || r === 'gerente_finanzas');
  const { dialogos, confirmar } = useDialogos();
  const [mes, setMes] = useState(mesActual());
  const [datos, setDatos] = useState<CostosMes | null>(null);
  const [gastos, setGastos] = useState<GastoOperativo[]>([]);
  const [verGastos, setVerGastos] = useState(false);
  const [nuevo, setNuevo] = useState<{ categoria: string; monto: string; descripcion: string } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  const cargar = async () => {
    setCargando(true); setError('');
    try { const [c, g] = await Promise.all([costosLotes(mes), listarGastos(mes)]); setDatos(c); setGastos(g); }
    catch (e) { setError(mensajeError(e)); } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, [mes]);

  const lotes = datos?.lotes || [];
  const costoTotal = lotes.reduce((s, l) => s + Number(l.costo_total), 0);
  const kgTotal = Number(datos?.kg_pilado || 0);
  const ventas = lotes.reduce((s, l) => s + Number(l.ventas), 0);
  const conMargen = lotes.filter(l => l.margen_kg !== null);
  const margenProm = conMargen.length ? conMargen.reduce((s, l) => s + Number(l.margen_kg) * Number(l.kg_vendidos), 0) / conMargen.reduce((s, l) => s + Number(l.kg_vendidos), 0) : null;
  const activos = gastos.filter(g => !g.anulado);

  async function guardarGasto(e: React.FormEvent) {
    e.preventDefault(); if (!nuevo) return;
    try { await registrarGasto(mes, nuevo.categoria, Number(nuevo.monto), nuevo.descripcion); setNuevo(null); setMensaje('Gasto registrado y prorrateado entre los lotes del mes.'); await cargar(); }
    catch (e) { setError(mensajeError(e)); }
  }
  async function anular(g: GastoOperativo) {
    if (!(await confirmar({ titulo: 'Anular gasto', descripcion: `${g.descripcion} · ${soles(g.monto)}. Dejará de sumarse al costo de los lotes.`, textoConfirmar: 'Anular', peligro: true }))) return;
    try { await anularGasto(g.id); setMensaje('Gasto anulado.'); await cargar(); } catch (e) { setError(mensajeError(e)); }
  }
  const exportar = () => {
    const cab = ['Lote', 'Fecha', 'Kg cáscara', 'Kg pilado', 'Rendimiento %', 'Materia prima', 'Mano de obra', 'Gastos', 'Costo total', 'Costo por kg', 'Ventas', 'Kg vendidos', 'Precio por kg', 'Margen por kg'];
    const filas = lotes.map(l => [l.codigo, l.fecha, l.kg_cascara, l.kg_pilado, l.rendimiento ?? '', l.materia_prima, l.mano_obra, l.gastos, l.costo_total, l.costo_kg ?? '', l.ventas, l.kg_vendidos, l.precio_kg ?? '', l.margen_kg ?? '']);
    descargarTexto(`costos-lotes-${mes}.csv`, '﻿' + [cab, ...filas].map(f => f.map(c => `"${String(c).replaceAll('"', '""')}"`).join(',')).join('\n'), 'text/csv');
  };

  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Costos y rentabilidad por lote" descripcion="Costo de cada lote aprobado: cáscara comprada + planilla del mes + gastos operativos y repuestos, repartidos según los kg de arroz pilado."
      acciones={<><input type="month" aria-label="Mes" className={`${campo} !mt-0 w-40`} value={mes} onChange={e => e.target.value && setMes(e.target.value)} />
        <button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Actualizar</button>
        <button type="button" className={secundario} onClick={exportar} disabled={!lotes.length}><Download className="h-4 w-4" />CSV</button>
        {puedeGastos && <button type="button" className={boton} onClick={() => setVerGastos(true)}>Gastos del mes ({activos.length})</button>}</>}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador etiqueta="Costo total del mes" valor={cargando ? '—' : soles(costoTotal)} detalle={`${lotes.length} lotes · ${kgf(kgTotal)}`} />
        <Indicador etiqueta="Costo promedio por kg" valor={kgTotal ? pk(costoTotal / kgTotal) : '—'} />
        <Indicador etiqueta="Ventas de estos lotes" valor={cargando ? '—' : soles(ventas)} />
        <Indicador etiqueta="Margen promedio por kg" valor={pk(margenProm)} tono={margenProm === null ? 'neutro' : margenProm > 0 ? 'verde' : 'rojo'} detalle="Precio de venta − costo" />
      </div>
      {datos && <p className="mt-3 text-xs text-stone-500">Bases del prorrateo en {nombreMes(mes)}: mano de obra {soles(datos.mano_obra)} · gastos {soles(datos.gastos)} · repuestos {soles(datos.repuestos)}.</p>}
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    {datos && Number(datos.mano_obra) === 0 && lotes.length > 0 && <Alerta tono="aviso">La planilla de {nombreMes(mes)} aún no está calculada: el costo no incluye mano de obra.</Alerta>}
    <Tarjeta titulo="Detalle por lote">
      {cargando ? <p className="py-8 text-sm text-stone-500">Calculando...</p> : !lotes.length ? <Vacio titulo="Sin lotes aprobados en el mes" /> :
        <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Lote</th><th className="px-3 py-2 text-right">Pilado</th><th className="px-3 py-2 text-right">Rend.</th><th className="px-3 py-2 text-right">Materia prima</th><th className="px-3 py-2 text-right">Mano de obra</th><th className="px-3 py-2 text-right">Gastos</th><th className="px-3 py-2 text-right">Costo total</th><th className="px-3 py-2 text-right">Costo/kg</th><th className="px-3 py-2 text-right">Precio/kg</th><th className="px-3 py-2 text-right">Margen/kg</th></tr></thead>
          <tbody className="divide-y divide-stone-100">{lotes.map(l => <tr key={l.lote_id}><td className="px-3 py-2 font-semibold">{l.codigo}</td><td className="px-3 py-2 text-right">{kgf(l.kg_pilado)}</td><td className="px-3 py-2 text-right">{l.rendimiento === null ? '—' : `${l.rendimiento} %`}</td>
            <td className="px-3 py-2 text-right">{soles(l.materia_prima)}</td><td className="px-3 py-2 text-right">{soles(l.mano_obra)}</td><td className="px-3 py-2 text-right">{soles(l.gastos)}</td><td className="px-3 py-2 text-right font-semibold">{soles(l.costo_total)}</td>
            <td className="px-3 py-2 text-right">{pk(l.costo_kg)}</td><td className="px-3 py-2 text-right">{pk(l.precio_kg)}</td>
            <td className="px-3 py-2 text-right">{l.margen_kg === null ? <span className="text-stone-400">Sin ventas</span> : <Etiqueta tono={l.margen_kg > 0 ? 'verde' : 'rojo'}>{pk(l.margen_kg)}</Etiqueta>}</td></tr>)}</tbody></table></div>}
    </Tarjeta>

    <Modal abierto={verGastos} titulo={`Gastos operativos · ${nombreMes(mes)}`} descripcion="Energía, combustible, envases y otros gastos del mes que se reparten entre los lotes." ancho="xl" onCerrar={() => { setVerGastos(false); setNuevo(null); }}
      pie={!nuevo && <button type="button" className={boton} onClick={() => setNuevo({ categoria: 'ENERGIA', monto: '', descripcion: '' })}><Plus className="h-4 w-4" />Registrar gasto</button>}>
      {nuevo && <form onSubmit={guardarGasto} className="mb-4 grid gap-3 rounded-2xl border border-stone-200 bg-stone-50/60 p-4 sm:grid-cols-4">
        <label className={etiquetaCampo}>Categoría<select className={campo} value={nuevo.categoria} onChange={e => setNuevo({ ...nuevo, categoria: e.target.value })}>{CATEGORIAS_GASTO.map(c => <option key={c} value={c}>{c.charAt(0) + c.slice(1).toLowerCase()}</option>)}</select></label>
        <label className={etiquetaCampo}>Monto (S/)<input className={campo} type="number" min={0.01} step="0.01" required value={nuevo.monto} onChange={e => setNuevo({ ...nuevo, monto: e.target.value })} /></label>
        <label className={`${etiquetaCampo} sm:col-span-2`}>Descripción<input className={campo} required maxLength={200} value={nuevo.descripcion} onChange={e => setNuevo({ ...nuevo, descripcion: e.target.value })} placeholder="Recibo de luz de noviembre" /></label>
        <div className="flex gap-2 sm:col-span-4 sm:justify-end"><button type="button" className={secundario} onClick={() => setNuevo(null)}>Cancelar</button><button className={boton}>Guardar gasto</button></div>
      </form>}
      {!gastos.length ? <Vacio titulo="Sin gastos registrados" /> : <table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Categoría</th><th className="px-3 py-2">Descripción</th><th className="px-3 py-2 text-right">Monto</th><th className="px-3 py-2" /></tr></thead>
        <tbody className="divide-y divide-stone-100">{gastos.map(g => <tr key={g.id} className={g.anulado ? 'text-stone-400 line-through' : ''}><td className="px-3 py-2">{g.categoria}</td><td className="px-3 py-2">{g.descripcion}</td><td className="px-3 py-2 text-right">{soles(g.monto)}</td>
          <td className="px-3 py-2 text-right">{!g.anulado && <button type="button" className="text-sm font-semibold text-red-700 hover:underline" onClick={() => void anular(g)}>Anular</button>}</td></tr>)}
          <tr className="font-bold"><td className="px-3 py-2" colSpan={2}>Total vigente</td><td className="px-3 py-2 text-right">{soles(activos.reduce((s, g) => s + Number(g.monto), 0))}</td><td /></tr></tbody></table>}
    </Modal>
  </div>;
}
