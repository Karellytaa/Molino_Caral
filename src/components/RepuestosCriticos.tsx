// BAI04 · Inventario de repuestos críticos por máquina con stock mínimo.
// El stock se descuenta solo cuando se registra un mantenimiento que usa el repuesto.
import React, { useEffect, useState } from 'react';
import { Link2, Plus, RefreshCw, Unlink } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Modal, Tarjeta, Vacio, useDialogos } from './planillaComponentes';
import { boton, cabecera, campo, etiquetaCampo, mensajeError, secundario, tabla } from './planillaUi';
import { crearRepuesto, listarEquipos, listarRepuestosEquipo, vincularRepuesto, type EquipoLinea, type RepuestoEquipo } from '../lib/operaciones';
import { listarControlStock, registrarMovimientoInsumo, type ControlStockItem } from '../lib/inventario';

export function RepuestosCriticos({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const puedeGestionar = usuarioActual.roles.some(r => r === 'gerente_operaciones' || r === 'gerente_general');
  const { dialogos, solicitar, confirmar } = useDialogos();
  const [equipos, setEquipos] = useState<EquipoLinea[]>([]);
  const [vinculos, setVinculos] = useState<RepuestoEquipo[]>([]);
  const [stock, setStock] = useState<ControlStockItem[]>([]);
  const [filtro, setFiltro] = useState('');
  const [nuevo, setNuevo] = useState<{ codigo: string; nombre: string; unidad: string; minimo: string; equipo: string } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  const cargar = async () => {
    setCargando(true); setError('');
    try { const [e, v, s] = await Promise.all([listarEquipos(), listarRepuestosEquipo(), listarControlStock()]); setEquipos(e); setVinculos(v); setStock(s.filter(x => x.origen === 'insumo')); }
    catch (e) { setError(mensajeError(e)); } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, []);

  const repuestos = stock.filter(s => s.categoria === 'REPUESTO' || vinculos.some(v => v.insumo_id === s.id));
  const bajo = repuestos.filter(r => r.bajo_minimo);
  const sinMinimo = repuestos.filter(r => r.minimo === null);
  const visibles = filtro ? repuestos.filter(r => vinculos.some(v => v.insumo_id === r.id && v.equipo_id === filtro)) : repuestos;
  const equiposDe = (id: string) => vinculos.filter(v => v.insumo_id === id).map(v => equipos.find(e => e.id === v.equipo_id)).filter(Boolean) as EquipoLinea[];

  async function ejecutar(fn: () => Promise<unknown>, ok: string) {
    setGuardando(true); setError('');
    try { await fn(); setMensaje(ok); await cargar(); } catch (e) { setError(mensajeError(e)); } finally { setGuardando(false); }
  }
  async function crear(e: React.FormEvent) {
    e.preventDefault(); if (!nuevo) return;
    await ejecutar(() => crearRepuesto(nuevo.codigo, nuevo.nombre, nuevo.unidad, Number(nuevo.minimo || 0), nuevo.equipo || null), 'Repuesto creado. Registra su ingreso para tener stock.');
    setNuevo(null);
  }
  async function vincular(r: ControlStockItem) {
    const libres = equipos.filter(e => e.activo && !vinculos.some(v => v.insumo_id === r.id && v.equipo_id === e.id));
    if (!libres.length) { setError('El repuesto ya está vinculado a todas las máquinas.'); return; }
    const v = await solicitar({ titulo: `Vincular ${r.nombre}`, descripcion: 'Elige la máquina que usa este repuesto. Aparecerá sugerido al registrar su mantenimiento.', campos: [{ nombre: 'equipo', etiqueta: 'Máquina', tipo: 'select', opciones: libres.map(e => [e.id, `${e.orden_linea}. ${e.nombre}`]) }], textoConfirmar: 'Vincular' });
    if (v) await ejecutar(() => vincularRepuesto(r.id, v.equipo, true), 'Repuesto vinculado a la máquina.');
  }
  async function desvincular(r: ControlStockItem, e: EquipoLinea) {
    if (await confirmar({ titulo: 'Quitar vínculo', descripcion: `${r.nombre} dejará de sugerirse para ${e.nombre}.`, textoConfirmar: 'Quitar' })) await ejecutar(() => vincularRepuesto(r.id, e.id, false), 'Vínculo quitado.');
  }
  async function ingreso(r: ControlStockItem) {
    const v = await solicitar({ titulo: `Ingreso de ${r.nombre}`, descripcion: 'Para compras a proveedor usa Finanzas › Órdenes de compra: el ingreso se registra al recibirla.', campos: [
      { nombre: 'cantidad', etiqueta: `Cantidad (${r.unidad})`, tipo: 'number', requerido: true, min: '0.01' },
      { nombre: 'motivo', etiqueta: 'Motivo', requerido: true, valor: 'Ingreso de repuestos' }], textoConfirmar: 'Registrar ingreso' });
    if (v) await ejecutar(() => registrarMovimientoInsumo(r.id, Number(v.cantidad), v.motivo), 'Ingreso registrado.');
  }

  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Repuestos críticos" descripcion="Repuestos de cada máquina con su stock mínimo. Se descuentan automáticamente cuando se registran en un mantenimiento."
      acciones={<><button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Actualizar</button>
        {puedeGestionar && <button type="button" className={boton} onClick={() => setNuevo({ codigo: '', nombre: '', unidad: 'UND', minimo: '1', equipo: '' })}><Plus className="h-4 w-4" />Nuevo repuesto</button>}</>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="Repuestos registrados" valor={cargando ? '—' : repuestos.length} />
        <Indicador etiqueta="Bajo el mínimo" valor={cargando ? '—' : bajo.length} tono={bajo.length ? 'rojo' : 'verde'} detalle="Reponer antes del próximo mantenimiento" />
        <Indicador etiqueta="Sin stock mínimo" valor={cargando ? '—' : sinMinimo.length} tono={sinMinimo.length ? 'dorado' : 'neutro'} detalle="Defínelo en Inventario › Control de stock" />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    {bajo.length > 0 && <Alerta tono="aviso" titulo="Repuestos por reponer">{bajo.map(b => `${b.nombre} (${b.disponible} de ${b.minimo} ${b.unidad})`).join(' · ')}</Alerta>}
    <Tarjeta titulo="Repuestos por máquina" acciones={<select className={`${campo} !mt-0 w-64`} value={filtro} onChange={e => setFiltro(e.target.value)} aria-label="Filtrar por máquina"><option value="">Todas las máquinas</option>{equipos.map(e => <option key={e.id} value={e.id}>{e.orden_linea}. {e.nombre}</option>)}</select>}>
      {cargando ? <p className="py-8 text-sm text-stone-500">Cargando...</p> : !visibles.length ? <Vacio titulo="No hay repuestos" texto="Crea los repuestos críticos (fajas, rodamientos, mallas, rodillos) y vincúlalos a su máquina." /> :
        <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Repuesto</th><th className="px-3 py-2">Máquinas</th><th className="px-3 py-2 text-right">Stock</th><th className="px-3 py-2 text-right">Mínimo</th><th className="px-3 py-2">Estado</th><th className="px-3 py-2" /></tr></thead>
          <tbody className="divide-y divide-stone-100">{visibles.map(r => <tr key={r.id}>
            <td className="px-3 py-2"><p className="font-semibold">{r.nombre}</p><p className="text-xs text-stone-500">{r.codigo}</p></td>
            <td className="px-3 py-2"><div className="flex flex-wrap gap-1">{equiposDe(r.id).map(e => <span key={e.id} className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-700">{e.nombre}{puedeGestionar && <button type="button" aria-label={`Quitar ${e.nombre}`} disabled={guardando} onClick={() => void desvincular(r, e)} className="text-stone-400 hover:text-red-700"><Unlink className="h-3 w-3" /></button>}</span>)}{!equiposDe(r.id).length && <span className="text-xs text-stone-400">Sin vincular</span>}</div></td>
            <td className="px-3 py-2 text-right font-semibold">{r.disponible} {r.unidad}</td><td className="px-3 py-2 text-right">{r.minimo ?? '—'}</td>
            <td className="px-3 py-2">{r.minimo === null ? <Etiqueta tono="dorado">Sin mínimo</Etiqueta> : r.bajo_minimo ? <Etiqueta tono="rojo">Reponer</Etiqueta> : <Etiqueta tono="verde">Suficiente</Etiqueta>}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right">{puedeGestionar && <><button type="button" className="text-sm font-semibold text-[#197348] hover:underline" disabled={guardando} onClick={() => void ingreso(r)}>Ingreso</button>
              <button type="button" className="ml-3 inline-flex items-center gap-1 text-sm font-semibold text-[#197348] hover:underline" disabled={guardando} onClick={() => void vincular(r)}><Link2 className="h-3.5 w-3.5" />Vincular</button></>}</td>
          </tr>)}</tbody></table></div>}
    </Tarjeta>
    <Modal abierto={!!nuevo} titulo="Nuevo repuesto crítico" descripcion="Se crea como insumo de categoría REPUESTO con su stock mínimo." onCerrar={() => setNuevo(null)}
      pie={<><button type="button" className={secundario} onClick={() => setNuevo(null)}>Cancelar</button><button form="form-repuesto" className={boton} disabled={guardando}>Crear repuesto</button></>}>
      {nuevo && <form id="form-repuesto" onSubmit={crear} className="grid gap-3 sm:grid-cols-2">
        <label className={etiquetaCampo}>Código<input className={campo} required maxLength={30} value={nuevo.codigo} placeholder="REP-FAJA-01" onChange={e => setNuevo({ ...nuevo, codigo: e.target.value })} /></label>
        <label className={etiquetaCampo}>Unidad<select className={campo} value={nuevo.unidad} onChange={e => setNuevo({ ...nuevo, unidad: e.target.value })}>{['UND', 'JGO', 'KG', 'M', 'L'].map(u => <option key={u}>{u}</option>)}</select></label>
        <label className={`${etiquetaCampo} sm:col-span-2`}>Nombre<input className={campo} required maxLength={150} value={nuevo.nombre} placeholder="Faja de transmisión B-52" onChange={e => setNuevo({ ...nuevo, nombre: e.target.value })} /></label>
        <label className={etiquetaCampo}>Stock mínimo<input className={campo} type="number" min={0} step="0.01" value={nuevo.minimo} onChange={e => setNuevo({ ...nuevo, minimo: e.target.value })} /></label>
        <label className={etiquetaCampo}>Máquina<select className={campo} value={nuevo.equipo} onChange={e => setNuevo({ ...nuevo, equipo: e.target.value })}><option value="">Vincular después</option>{equipos.filter(e => e.activo).map(e => <option key={e.id} value={e.id}>{e.orden_linea}. {e.nombre}</option>)}</select></label>
      </form>}
    </Modal>
  </div>;
}
