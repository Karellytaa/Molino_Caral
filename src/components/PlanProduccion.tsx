// BAI04 · Plan de producción y capacidad: programado frente a producido por mes, horas de parada
// y cuellos de botella por máquina. Meta de crecimiento 80 → 90 → 240 toneladas.
import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, RefreshCw, Target } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, AvisoFlotante, Encabezado, Indicador, Modal, Tarjeta, Vacio } from './planillaComponentes';
import { boton, cabecera, campo, etiquetaCampo, mensajeError, mesActual, nombreMes, secundario, tabla } from './planillaUi';
import { guardarPlanProduccion, paradasPorEquipo, resumenProduccion, type ParadasEquipo, type ResumenProduccionMes } from '../lib/operaciones';

const METAS = [{ t: 80, texto: 'Situación actual' }, { t: 90, texto: 'Fase 1 · mantenimiento preventivo' }, { t: 240, texto: 'Fase 2 · exportación' }];
const num = (n: number | null | undefined, d = 1) => n === null || n === undefined ? '—' : Number(n).toLocaleString('es-PE', { maximumFractionDigits: d });
const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const restarMeses = (mes: string, n: number) => { const x = new Date(`${mes}-15T12:00:00`); x.setMonth(x.getMonth() - n); return x.toISOString().slice(0, 7); };

export function PlanProduccion({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const puedeGestionar = usuarioActual.roles.some(r => r === 'gerente_operaciones' || r === 'gerente_general');
  const [hasta, setHasta] = useState(mesActual());
  const [resumen, setResumen] = useState<ResumenProduccionMes[]>([]);
  const [paradas, setParadas] = useState<ParadasEquipo[]>([]);
  const [form, setForm] = useState<{ mes: string; toneladas: string; capacidad: string; observacion: string } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const desde = restarMeses(hasta, 5);
  const finMes = (m: string) => { const x = new Date(`${m}-01T12:00:00`); x.setMonth(x.getMonth() + 1); x.setDate(0); return x.toISOString().slice(0, 10); };

  const cargar = async () => {
    setCargando(true); setError('');
    try { const [r, p] = await Promise.all([resumenProduccion(`${desde}-01`, finMes(hasta)), paradasPorEquipo(`${desde}-01`, finMes(hasta))]); setResumen(r); setParadas(p); }
    catch (e) { setError(mensajeError(e)); } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, [hasta]);

  const actual = resumen.find(r => r.mes.slice(0, 7) === hasta);
  const maxT = Math.max(1, ...resumen.map(r => Math.max(Number(r.programado_t || 0), Number(r.producido_t), Number(r.capacidad_t || 0))));
  const totalHoras = paradas.reduce((s, p) => s + Number(p.horas), 0);
  const cuellos = useMemo(() => paradas.filter(p => Number(p.horas) > 0).slice(0, 5), [paradas]);
  // La ruta de crecimiento se mide con el último mes cerrado (el mes en curso aún está incompleto).
  const cerrado = hasta === mesActual() ? [...resumen].filter(r => r.mes.slice(0, 7) < hasta).pop() : actual;
  const base = Number(cerrado?.producido_t || 0);
  const siguienteMeta = METAS.find(m => m.t > base);

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!form || guardando) return;
    setGuardando(true); setError('');
    try { await guardarPlanProduccion(form.mes, Number(form.toneladas), Number(form.capacidad), form.observacion); setForm(null); setMensaje('Plan del mes guardado.'); await cargar(); }
    catch (e) { setError(mensajeError(e)); } finally { setGuardando(false); }
  }
  const editar = (m: string) => { const r = resumen.find(x => x.mes.slice(0, 7) === m); setForm({ mes: m, toneladas: String(r?.programado_t ?? 90), capacidad: String(r?.capacidad_t ?? 120), observacion: '' }); };

  return <div className="space-y-5">
    <Encabezado titulo="Plan de producción y capacidad" descripcion="Compara lo programado con el arroz pilado de los lotes aprobados y ubica las máquinas que más paran."
      acciones={<><label className="text-sm font-medium text-stone-600">Hasta<input type="month" className={`${campo} !mt-0 ml-2 inline-block w-40`} value={hasta} onChange={e => e.target.value && setHasta(e.target.value)} /></label>
        <button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Actualizar</button>
        {puedeGestionar && <button type="button" className={boton} onClick={() => editar(hasta)}><Pencil className="h-4 w-4" />Programar mes</button>}</>}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador etiqueta={`Programado · ${nombreMes(hasta)}`} valor={actual?.programado_t ? `${num(actual.programado_t)} t` : 'Sin plan'} tono={actual?.programado_t ? 'neutro' : 'dorado'} />
        <Indicador etiqueta="Producido" valor={cargando ? '—' : `${num(actual?.producido_t)} t`} detalle={`${actual?.lotes ?? 0} lotes aprobados`} />
        <Indicador etiqueta="Cumplimiento" valor={actual?.cumplimiento == null ? '—' : `${num(actual.cumplimiento)} %`} tono={actual?.cumplimiento == null ? 'neutro' : actual.cumplimiento >= 95 ? 'verde' : actual.cumplimiento >= 85 ? 'dorado' : 'rojo'} detalle="Meta 95 %" />
        <Indicador etiqueta="Horas de parada" valor={cargando ? '—' : `${num(actual?.horas_parada)} h`} detalle="En el mes" />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />

    <Tarjeta titulo="Ruta de crecimiento" descripcion={`Toneladas mensuales de arroz pilado · referencia: ${cerrado ? nombreMes(cerrado.mes.slice(0, 7)) : 'sin datos'} (${num(base)} t)`}>
      <div className="grid gap-3 sm:grid-cols-3">{METAS.map(m => { const logrado = base >= m.t; return <div key={m.t} className={`rounded-2xl border p-4 ${logrado ? 'border-emerald-200 bg-emerald-50/60' : m === siguienteMeta ? 'border-amber-300 bg-amber-50/60' : 'border-stone-200'}`}>
        <p className="flex items-center gap-2 text-2xl font-bold"><Target className="h-5 w-5 text-[#197348]" />{m.t} t</p><p className="text-sm text-stone-600">{m.texto}</p>
        <p className="mt-1 text-xs font-semibold">{logrado ? 'Alcanzado' : m === siguienteMeta ? `Faltan ${num(m.t - base)} t` : 'Pendiente'}</p></div>; })}</div>
    </Tarjeta>

    <div className="grid gap-5 xl:grid-cols-3">
      <Tarjeta titulo="Programado frente a producido" descripcion="Últimos 6 meses. La línea punteada es la capacidad instalada." className="xl:col-span-2">
        {cargando ? <p className="py-8 text-sm text-stone-500">Cargando...</p> : <div className="flex h-56 items-end gap-3 overflow-x-auto pb-1">{resumen.map(r => { const m = r.mes.slice(0, 7); return <div key={r.mes} className="flex min-w-16 flex-1 flex-col items-center">
          <div className="relative flex h-44 w-full items-end justify-center gap-1">
            {r.capacidad_t && <div className="absolute inset-x-0 border-t-2 border-dashed border-stone-400" style={{ bottom: `${Number(r.capacidad_t) / maxT * 100}%` }} title={`Capacidad ${num(r.capacidad_t)} t`} />}
            <div className="w-5 rounded-t bg-stone-300" style={{ height: `${Number(r.programado_t || 0) / maxT * 100}%` }} title={`Programado ${num(r.programado_t)} t`} />
            <div className={`w-5 rounded-t ${r.cumplimiento != null && r.cumplimiento >= 95 ? 'bg-[#197348]' : 'bg-amber-500'}`} style={{ height: `${Number(r.producido_t) / maxT * 100}%` }} title={`Producido ${num(r.producido_t)} t`} />
          </div>
          <button type="button" disabled={!puedeGestionar} onClick={() => editar(m)} className="mt-1 text-xs font-semibold capitalize text-stone-600 enabled:hover:text-[#197348]">{new Date(`${m}-15T12:00:00`).toLocaleDateString('es-PE', { month: 'short' })}</button>
          <span className="text-[11px] text-stone-500">{r.cumplimiento == null ? 'sin plan' : `${num(r.cumplimiento, 0)} %`}</span>
        </div>; })}</div>}
        <div className="mt-2 flex flex-wrap gap-4 text-xs text-stone-500"><span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-stone-300" />Programado</span><span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-[#197348]" />Producido (≥ 95 %)</span><span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-amber-500" />Producido (bajo meta)</span></div>
      </Tarjeta>
      <Tarjeta titulo="Cuellos de botella" descripcion={`Horas de parada por máquina · ${num(totalHoras)} h en 6 meses`}>
        {!cuellos.length ? <Vacio titulo="Sin paradas registradas" /> : <div className="space-y-3">{cuellos.map((p, i) => <div key={p.equipo_id}>
          <div className="flex justify-between text-sm"><span className="font-semibold">{i + 1}. {p.equipo}</span><span>{num(p.horas)} h · {p.paradas} paradas</span></div>
          <div className="mt-1 h-2 rounded-full bg-stone-100"><div className={`h-2 rounded-full ${i === 0 ? 'bg-red-500' : 'bg-amber-500'}`} style={{ width: `${Number(p.horas) / Number(cuellos[0].horas) * 100}%` }} /></div>
        </div>)}<p className="text-xs text-stone-500">La máquina con más horas detenidas limita la capacidad de toda la línea: prioriza su plan preventivo.</p></div>}
      </Tarjeta>
    </div>

    <Tarjeta titulo="Detalle mensual">
      {!resumen.length ? <Vacio titulo="Sin datos" /> : <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Mes</th><th className="px-3 py-2 text-right">Programado</th><th className="px-3 py-2 text-right">Producido</th><th className="px-3 py-2 text-right">Capacidad</th><th className="px-3 py-2 text-right">Uso de capacidad</th><th className="px-3 py-2 text-right">Cumplimiento</th><th className="px-3 py-2 text-right">Paradas</th><th className="px-3 py-2 text-right">Lotes</th></tr></thead>
        <tbody className="divide-y divide-stone-100">{[...resumen].reverse().map(r => <tr key={r.mes}><td className="px-3 py-2">{mayus(nombreMes(r.mes.slice(0, 7)))}</td><td className="px-3 py-2 text-right">{num(r.programado_t)} t</td><td className="px-3 py-2 text-right font-semibold">{num(r.producido_t)} t</td><td className="px-3 py-2 text-right">{num(r.capacidad_t)} t</td>
          <td className="px-3 py-2 text-right">{r.capacidad_t ? `${num(Number(r.producido_t) / Number(r.capacidad_t) * 100)} %` : '—'}</td><td className="px-3 py-2 text-right">{r.cumplimiento == null ? '—' : `${num(r.cumplimiento)} %`}</td><td className="px-3 py-2 text-right">{num(r.horas_parada)} h</td><td className="px-3 py-2 text-right">{r.lotes}</td></tr>)}</tbody></table></div>}
    </Tarjeta>

    <Modal abierto={!!form} titulo={form ? `Plan de ${nombreMes(form.mes)}` : ''} descripcion="Toneladas de arroz pilado que se espera producir y la capacidad instalada del mes." ancho="md" onCerrar={() => setForm(null)}
      pie={<><button type="button" className={secundario} onClick={() => setForm(null)}>Cancelar</button><button form="form-plan-prod" className={boton} disabled={guardando}>Guardar</button></>}>
      {form && <form id="form-plan-prod" onSubmit={guardar} className="grid gap-3 sm:grid-cols-2">
        <label className={etiquetaCampo}>Mes<input className={campo} type="month" required value={form.mes} onChange={e => setForm({ ...form, mes: e.target.value })} /></label>
        <span />
        <label className={etiquetaCampo}>Toneladas programadas<input className={campo} type="number" min={0.01} step="0.01" required value={form.toneladas} onChange={e => setForm({ ...form, toneladas: e.target.value })} /></label>
        <label className={etiquetaCampo}>Capacidad instalada (t)<input className={campo} type="number" min={0.01} step="0.01" required value={form.capacidad} onChange={e => setForm({ ...form, capacidad: e.target.value })} /></label>
        <label className={`${etiquetaCampo} sm:col-span-2`}>Observación<input className={campo} value={form.observacion} onChange={e => setForm({ ...form, observacion: e.target.value })} placeholder="Ej.: campaña alta, mantenimiento mayor de descascaradora" /></label>
      </form>}
    </Modal>
  </div>;
}
