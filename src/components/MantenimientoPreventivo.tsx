// BAI04 · Mantenimiento preventivo de la maquinaria: plan por equipo con frecuencia y responsable,
// calendario con alertas, registro de ejecución (a tiempo o tarde) y descuento de repuestos.
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, List, Plus, RefreshCw, Trash2, Wrench } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Modal, Tarjeta, Vacio } from './planillaComponentes';
import { boton, cabecera, campo, etiquetaCampo, fechaPe, hoy, mensajeError, nombreMes, secundario, tabla } from './planillaUi';
const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
import {
  guardarPlanMantenimiento, listarEquipos, listarMantenimientoPreventivo, listarRepuestosEquipo, listarResponsables, registrarEjecucion,
  type EjecucionMantenimiento, type EquipoLinea, type PlanMantenimiento, type PlanMantenimientoInput, type RepuestoEquipo, type Responsable,
} from '../lib/operaciones';
import { listarControlStock, type ControlStockItem } from '../lib/inventario';

const sumarDias = (f: string, d: number) => { const x = new Date(`${f}T12:00:00`); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
const diasEntre = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400000);
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function estadoPlan(p: PlanMantenimiento, d: string): { texto: string; tono: 'rojo' | 'dorado' | 'verde' | 'gris' } {
  if (!p.activo) return { texto: 'Inactivo', tono: 'gris' };
  const dif = diasEntre(d, p.proxima_fecha);
  if (dif < 0) return { texto: `Vencido hace ${-dif} d`, tono: 'rojo' };
  if (dif <= 7) return { texto: dif === 0 ? 'Toca hoy' : `En ${dif} d`, tono: 'dorado' };
  return { texto: `En ${dif} d`, tono: 'verde' };
}

export function MantenimientoPreventivo({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const roles = usuarioActual.roles;
  const puedeGestionar = roles.some(r => r === 'gerente_operaciones' || r === 'gerente_general');
  const puedeEjecutar = puedeGestionar || roles.includes('operario');
  const [planes, setPlanes] = useState<PlanMantenimiento[]>([]);
  const [ejecuciones, setEjecuciones] = useState<EjecucionMantenimiento[]>([]);
  const [equipos, setEquipos] = useState<EquipoLinea[]>([]);
  const [responsables, setResponsables] = useState<Responsable[]>([]);
  const [vinculos, setVinculos] = useState<RepuestoEquipo[]>([]);
  const [stock, setStock] = useState<ControlStockItem[]>([]);
  const [modo, setModo] = useState<'calendario' | 'lista'>('calendario');
  const [mes, setMes] = useState(hoy().slice(0, 7));
  const [form, setForm] = useState<{ id: string | null; datos: PlanMantenimientoInput } | null>(null);
  const [ejec, setEjec] = useState<{ plan: PlanMantenimiento; fecha: string; horas: string; observacion: string; repuestos: { insumo_id: string; cantidad: string }[] } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  const cargar = async () => {
    setCargando(true); setError('');
    try {
      const [m, e, r, v, s] = await Promise.all([listarMantenimientoPreventivo(), listarEquipos(), listarResponsables(), listarRepuestosEquipo(), listarControlStock()]);
      setPlanes(m.planes); setEjecuciones(m.ejecuciones); setEquipos(e); setResponsables(r); setVinculos(v); setStock(s.filter(x => x.origen === 'insumo'));
    } catch (e) { setError(mensajeError(e)); } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, []);

  const d = hoy();
  const equipo = (id: string) => equipos.find(e => e.id === id);
  const persona = (id: string | null) => responsables.find(r => r.id === id)?.nombre || '—';
  const activos = planes.filter(p => p.activo);
  const vencidos = activos.filter(p => p.proxima_fecha < d);
  const semana = activos.filter(p => p.proxima_fecha >= d && diasEntre(d, p.proxima_fecha) <= 7);
  const recientes = ejecuciones.filter(e => diasEntre(e.fecha_ejecucion, d) <= 90);
  const pctATiempo = recientes.length ? Math.round(recientes.filter(e => e.a_tiempo).length / recientes.length * 100) : null;

  // Calendario: la próxima fecha y sus repeticiones dentro del mes visible.
  const eventos = useMemo(() => {
    const ini = `${mes}-01`; const fin = sumarDias(sumarDias(ini, 32).slice(0, 8) + '01', -1);
    const r: Record<string, PlanMantenimiento[]> = {};
    for (const p of activos) {
      let f = p.proxima_fecha;
      while (f < ini) f = sumarDias(f, p.frecuencia_dias);
      for (let n = 0; f <= fin && n < 40; n++, f = sumarDias(f, p.frecuencia_dias)) (r[f] ||= []).push(p);
    }
    return { r, ini, fin };
  }, [activos, mes]);
  const celdas = useMemo(() => {
    const primero = new Date(`${eventos.ini}T12:00:00`); const desfase = (primero.getDay() + 6) % 7;
    const total = Number(eventos.fin.slice(8, 10));
    return [...Array(desfase).fill(null), ...Array.from({ length: total }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`)];
  }, [eventos, mes]);
  const moverMes = (n: number) => { const x = new Date(`${mes}-15T12:00:00`); x.setMonth(x.getMonth() + n); setMes(x.toISOString().slice(0, 7)); };

  const nuevoPlan = (): PlanMantenimientoInput => ({ equipo_id: equipos.find(e => e.activo)?.id || '', tarea: '', frecuencia_dias: 30, duracion_horas: 2, responsable_id: null, proxima_fecha: d, activo: true });
  async function guardarPlan(e: React.FormEvent) {
    e.preventDefault(); if (!form || guardando) return;
    setGuardando(true); setError('');
    try { await guardarPlanMantenimiento(form.id, form.datos); setForm(null); setMensaje('Plan de mantenimiento guardado.'); await cargar(); }
    catch (e) { setError(mensajeError(e)); } finally { setGuardando(false); }
  }
  function abrirEjecucion(p: PlanMantenimiento) {
    const sugeridos = vinculos.filter(v => v.equipo_id === p.equipo_id).map(v => ({ insumo_id: v.insumo_id, cantidad: '' }));
    setEjec({ plan: p, fecha: d, horas: String(p.duracion_horas), observacion: '', repuestos: sugeridos });
  }
  async function guardarEjecucion(e: React.FormEvent) {
    e.preventDefault(); if (!ejec || guardando) return;
    const usados = ejec.repuestos.filter(r => r.insumo_id && Number(r.cantidad) > 0).map(r => ({ insumo_id: r.insumo_id, cantidad: Number(r.cantidad) }));
    setGuardando(true); setError('');
    try {
      await registrarEjecucion(ejec.plan.id, ejec.fecha, Number(ejec.horas), ejec.observacion, usados);
      const tarde = ejec.fecha > ejec.plan.proxima_fecha;
      setEjec(null); setMensaje(tarde ? 'Ejecución registrada fuera de plazo. Se reprogramó la siguiente fecha.' : 'Ejecución registrada a tiempo. Se reprogramó la siguiente fecha.'); await cargar();
    } catch (e) { setError(mensajeError(e)); } finally { setGuardando(false); }
  }
  const nombreInsumo = (id: string) => { const s = stock.find(x => x.id === id); return s ? `${s.codigo} · ${s.nombre}` : 'Insumo'; };

  return <div className="space-y-5">
    <Encabezado titulo="Mantenimiento preventivo" descripcion="Plan de cada máquina de la línea con su frecuencia y responsable. Al registrar la ejecución se descuentan los repuestos usados y se programa la siguiente fecha."
      acciones={<><button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Actualizar</button>
        {puedeGestionar && <button type="button" className={boton} disabled={!equipos.length} onClick={() => setForm({ id: null, datos: nuevoPlan() })}><Plus className="h-4 w-4" />Nuevo plan</button>}</>}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador etiqueta="Planes activos" valor={cargando ? '—' : activos.length} detalle={`${new Set(activos.map(p => p.equipo_id)).size} máquinas cubiertas`} />
        <Indicador etiqueta="Vencidos" valor={cargando ? '—' : vencidos.length} tono={vencidos.length ? 'rojo' : 'verde'} detalle="Pendientes de ejecutar" />
        <Indicador etiqueta="Próximos 7 días" valor={cargando ? '—' : semana.length} tono={semana.length ? 'dorado' : 'neutro'} />
        <Indicador etiqueta="Ejecutados a tiempo" valor={pctATiempo === null ? '—' : `${pctATiempo} %`} tono={pctATiempo === null ? 'neutro' : pctATiempo >= 90 ? 'verde' : 'rojo'} detalle="Últimos 90 días · meta 90 %" />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    {vencidos.length > 0 && <Alerta tono="aviso" titulo={`${vencidos.length} mantenimiento(s) vencido(s)`}>
      {vencidos.slice(0, 4).map(p => `${equipo(p.equipo_id)?.nombre}: ${p.tarea} (${fechaPe(p.proxima_fecha)})`).join(' · ')}{vencidos.length > 4 ? '…' : ''}
    </Alerta>}

    <Tarjeta titulo={modo === 'calendario' ? 'Calendario de mantenimientos' : 'Planes por máquina'}
      acciones={<div className="flex rounded-xl border border-stone-300 p-0.5">
        <button type="button" onClick={() => setModo('calendario')} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${modo === 'calendario' ? 'bg-[#197348] text-white' : 'text-stone-600'}`}><CalendarDays className="h-4 w-4" />Calendario</button>
        <button type="button" onClick={() => setModo('lista')} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${modo === 'lista' ? 'bg-[#197348] text-white' : 'text-stone-600'}`}><List className="h-4 w-4" />Lista</button>
      </div>}>
      {cargando ? <p className="py-8 text-sm text-stone-500">Cargando...</p> : !planes.length ? <Vacio titulo="Aún no hay planes" texto="Crea el plan preventivo de cada máquina: tarea, cada cuántos días y quién la hace." /> : modo === 'calendario' ? <div>
        <div className="mb-3 flex items-center justify-between">
          <button type="button" className={secundario} onClick={() => moverMes(-1)} aria-label="Mes anterior"><ChevronLeft className="h-4 w-4" /></button>
          <p className="font-bold">{mayus(nombreMes(mes))}</p>
          <button type="button" className={secundario} onClick={() => moverMes(1)} aria-label="Mes siguiente"><ChevronRight className="h-4 w-4" /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-stone-500">{DIAS.map(x => <div key={x} className="py-1">{x}</div>)}</div>
        <div className="grid grid-cols-7 gap-1">{celdas.map((f, i) => {
          if (!f) return <div key={i} />;
          const lista = eventos.r[f] || [];
          return <div key={f} className={`min-h-20 rounded-xl border p-1 text-left ${f === d ? 'border-[#197348] bg-emerald-50/50' : 'border-stone-200'}`}>
            <p className="text-xs font-bold text-stone-500">{Number(f.slice(8))}</p>
            {lista.slice(0, 3).map(p => { const venc = f < d && f === p.proxima_fecha; return <button key={p.id + f} type="button" disabled={!puedeEjecutar} onClick={() => abrirEjecucion(p)} title={`${equipo(p.equipo_id)?.nombre}: ${p.tarea}`}
              className={`mt-0.5 block w-full truncate rounded px-1 py-0.5 text-left text-[11px] font-semibold ${venc ? 'bg-red-100 text-red-800' : f === p.proxima_fecha ? 'bg-amber-100 text-amber-900' : 'bg-stone-100 text-stone-600'}`}>{equipo(p.equipo_id)?.nombre}</button>; })}
            {lista.length > 3 && <p className="text-[11px] text-stone-500">+{lista.length - 3} más</p>}
          </div>;
        })}</div>
        <p className="mt-2 text-xs text-stone-500">Ámbar: próxima fecha programada · Rojo: vencido · Gris: repeticiones proyectadas. Haz clic en una tarea para registrar su ejecución.</p>
      </div> : <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Máquina</th><th className="px-3 py-2">Tarea</th><th className="px-3 py-2">Cada</th><th className="px-3 py-2">Responsable</th><th className="px-3 py-2">Próxima</th><th className="px-3 py-2">Estado</th><th className="px-3 py-2" /></tr></thead>
        <tbody className="divide-y divide-stone-100">{[...planes].sort((a, b) => Number(b.activo) - Number(a.activo) || a.proxima_fecha.localeCompare(b.proxima_fecha)).map(p => { const e = estadoPlan(p, d); return <tr key={p.id}>
          <td className="px-3 py-2 font-semibold">{equipo(p.equipo_id)?.nombre}</td><td className="px-3 py-2">{p.tarea}</td><td className="px-3 py-2">{p.frecuencia_dias} días</td>
          <td className="px-3 py-2">{persona(p.responsable_id)}</td><td className="px-3 py-2">{fechaPe(p.proxima_fecha)}</td><td className="px-3 py-2"><Etiqueta tono={e.tono}>{e.texto}</Etiqueta></td>
          <td className="whitespace-nowrap px-3 py-2 text-right">{puedeEjecutar && p.activo && <button type="button" className={secundario} onClick={() => abrirEjecucion(p)}><Wrench className="h-4 w-4" />Registrar</button>}
            {puedeGestionar && <button type="button" className="ml-2 text-sm font-semibold text-[#197348] hover:underline" onClick={() => setForm({ id: p.id, datos: { equipo_id: p.equipo_id, tarea: p.tarea, frecuencia_dias: p.frecuencia_dias, duracion_horas: Number(p.duracion_horas), responsable_id: p.responsable_id, proxima_fecha: p.proxima_fecha, activo: p.activo } })}>Editar</button>}</td>
        </tr>; })}</tbody></table></div>}
    </Tarjeta>

    <Tarjeta titulo="Historial de ejecuciones" descripcion="Cada registro indica si se hizo en la fecha programada o después.">
      {!ejecuciones.length ? <Vacio titulo="Sin ejecuciones registradas" /> : <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Ejecutado</th><th className="px-3 py-2">Programado</th><th className="px-3 py-2">Máquina · tarea</th><th className="px-3 py-2">Horas</th><th className="px-3 py-2">Resultado</th><th className="px-3 py-2">Observación</th></tr></thead>
        <tbody className="divide-y divide-stone-100">{ejecuciones.slice(0, 50).map(e => { const p = planes.find(x => x.id === e.plan_id); return <tr key={e.id}>
          <td className="px-3 py-2">{fechaPe(e.fecha_ejecucion)}</td><td className="px-3 py-2">{fechaPe(e.fecha_programada)}</td><td className="px-3 py-2">{equipo(p?.equipo_id || '')?.nombre} · {p?.tarea}</td><td className="px-3 py-2">{e.horas}</td>
          <td className="px-3 py-2">{e.a_tiempo ? <Etiqueta tono="verde">A tiempo</Etiqueta> : <Etiqueta tono="rojo">Tarde ({diasEntre(e.fecha_programada, e.fecha_ejecucion)} d)</Etiqueta>}</td><td className="px-3 py-2 text-stone-600">{e.observacion || '—'}</td>
        </tr>; })}</tbody></table></div>}
    </Tarjeta>

    <Modal abierto={!!form} titulo={form?.id ? 'Editar plan preventivo' : 'Nuevo plan preventivo'} descripcion="Define la tarea, cada cuántos días se repite y quién la realiza." onCerrar={() => setForm(null)}
      pie={<><button type="button" className={secundario} onClick={() => setForm(null)} disabled={guardando}>Cancelar</button><button form="form-plan-mant" className={boton} disabled={guardando}>{guardando ? 'Guardando...' : 'Guardar plan'}</button></>}>
      {form && <form id="form-plan-mant" onSubmit={guardarPlan} className="grid gap-3 sm:grid-cols-2">
        <label className={etiquetaCampo}>Máquina<select className={campo} required value={form.datos.equipo_id} onChange={e => setForm({ ...form, datos: { ...form.datos, equipo_id: e.target.value } })}>{equipos.filter(e => e.activo || e.id === form.datos.equipo_id).map(e => <option key={e.id} value={e.id}>{e.orden_linea}. {e.nombre}</option>)}</select></label>
        <label className={etiquetaCampo}>Responsable<select className={campo} value={form.datos.responsable_id || ''} onChange={e => setForm({ ...form, datos: { ...form.datos, responsable_id: e.target.value || null } })}><option value="">Sin asignar</option>{responsables.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label>
        <label className={`${etiquetaCampo} sm:col-span-2`}>Tarea<input className={campo} required minLength={3} maxLength={200} value={form.datos.tarea} placeholder="Ej.: Lubricar rodamientos y revisar fajas" onChange={e => setForm({ ...form, datos: { ...form.datos, tarea: e.target.value } })} /></label>
        <label className={etiquetaCampo}>Frecuencia (días)<input className={campo} type="number" min={1} max={730} required value={form.datos.frecuencia_dias} onChange={e => setForm({ ...form, datos: { ...form.datos, frecuencia_dias: Number(e.target.value) } })} /></label>
        <label className={etiquetaCampo}>Duración estimada (h)<input className={campo} type="number" min={0.25} step={0.25} max={240} required value={form.datos.duracion_horas} onChange={e => setForm({ ...form, datos: { ...form.datos, duracion_horas: Number(e.target.value) } })} /></label>
        <label className={etiquetaCampo}>Próxima fecha<input className={campo} type="date" required value={form.datos.proxima_fecha} onChange={e => setForm({ ...form, datos: { ...form.datos, proxima_fecha: e.target.value } })} /></label>
        {form.id && <label className="flex items-center gap-2 self-end rounded-xl bg-stone-50 p-3 text-sm"><input type="checkbox" checked={form.datos.activo} onChange={e => setForm({ ...form, datos: { ...form.datos, activo: e.target.checked } })} />Plan activo</label>}
      </form>}
    </Modal>

    <Modal abierto={!!ejec} titulo="Registrar ejecución" ancho="xl" descripcion={ejec ? `${equipo(ejec.plan.equipo_id)?.nombre} · ${ejec.plan.tarea} · programado para el ${fechaPe(ejec.plan.proxima_fecha)}` : ''} onCerrar={() => setEjec(null)}
      pie={<><button type="button" className={secundario} onClick={() => setEjec(null)} disabled={guardando}>Cancelar</button><button form="form-ejec" className={boton} disabled={guardando}>{guardando ? 'Guardando...' : 'Registrar ejecución'}</button></>}>
      {ejec && <form id="form-ejec" onSubmit={guardarEjecucion} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={etiquetaCampo}>Fecha de ejecución<input className={campo} type="date" max={d} required value={ejec.fecha} onChange={e => setEjec({ ...ejec, fecha: e.target.value })} /></label>
          <label className={etiquetaCampo}>Horas empleadas<input className={campo} type="number" min={0.25} step={0.25} max={240} required value={ejec.horas} onChange={e => setEjec({ ...ejec, horas: e.target.value })} /></label>
        </div>
        {ejec.fecha > ejec.plan.proxima_fecha && <Alerta tono="aviso">Se registrará como <strong>tarde</strong> ({diasEntre(ejec.plan.proxima_fecha, ejec.fecha)} días después de lo programado).</Alerta>}
        <div>
          <div className="mb-2 flex items-center justify-between"><p className="text-sm font-semibold text-stone-700">Repuestos usados</p>
            <button type="button" className="text-sm font-semibold text-[#197348] hover:underline" onClick={() => setEjec({ ...ejec, repuestos: [...ejec.repuestos, { insumo_id: '', cantidad: '' }] })}>+ Agregar repuesto</button></div>
          {!ejec.repuestos.length && <p className="text-sm text-stone-500">No se usaron repuestos. Los repuestos vinculados a la máquina aparecen aquí automáticamente.</p>}
          <div className="space-y-2">{ejec.repuestos.map((r, i) => { const s = stock.find(x => x.id === r.insumo_id); return <div key={i} className="flex flex-wrap items-center gap-2">
            <select className={`${campo} !mt-0 min-w-0 flex-1`} value={r.insumo_id} onChange={e => setEjec({ ...ejec, repuestos: ejec.repuestos.map((x, j) => j === i ? { ...x, insumo_id: e.target.value } : x) })}>
              <option value="">Seleccionar insumo</option>{stock.map(x => <option key={x.id} value={x.id}>{nombreInsumo(x.id)} ({x.disponible} {x.unidad})</option>)}</select>
            <input className={`${campo} !mt-0 w-28`} type="number" min={0} step="0.01" max={s?.disponible} placeholder="Cant." value={r.cantidad} onChange={e => setEjec({ ...ejec, repuestos: ejec.repuestos.map((x, j) => j === i ? { ...x, cantidad: e.target.value } : x) })} />
            <button type="button" aria-label="Quitar" className="rounded-lg p-2 text-stone-400 hover:bg-red-50 hover:text-red-700" onClick={() => setEjec({ ...ejec, repuestos: ejec.repuestos.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button>
          </div>; })}</div>
        </div>
        <label className={etiquetaCampo}>Observación<textarea className={campo} rows={2} value={ejec.observacion} onChange={e => setEjec({ ...ejec, observacion: e.target.value })} placeholder="Hallazgos, piezas en mal estado, recomendaciones" /></label>
        <p className="text-xs text-stone-500">La siguiente fecha será el {fechaPe(sumarDias(ejec.fecha || d, ejec.plan.frecuencia_dias))}.</p>
      </form>}
    </Modal>
  </div>;
}
