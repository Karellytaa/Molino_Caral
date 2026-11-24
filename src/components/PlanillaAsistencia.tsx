import React, { useEffect, useState } from 'react';
import { CalendarDays, Clock, RefreshCw, ClipboardList } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import type { AsistenciaInput, AsistenciaPlanilla, ColaboradorPlanilla, ContratoPlanilla, IncidenciaPlanilla, TipoIncidenciaPlanilla, TipoDiaPlanilla, EstadoAsistencia } from '../types/planillas';
import { listarPlanillas, listarAsistenciaMensual, guardarAsistencia, registrarIncidencia, resolverIncidencia } from '../lib/planillas';

const campo = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900';
const panel = 'rounded-2xl border border-stone-200 bg-white p-5 shadow-sm';
const boton = 'rounded-xl bg-[#197348] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secundario = 'rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-700 disabled:opacity-50';
const hoy = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(new Date());
const horas = (m: number) => Number.isFinite(m) ? `${(m/60).toLocaleString('es-PE',{maximumFractionDigits:2})} h` : '—';
// Entrada en horas decimales; se conserva la precisión de minuto en PostgreSQL.
function CampoHoras({valor,onChange,min=0,max=1440,disabled=false}:{valor:number;onChange:(m:number)=>void;min?:number;max?:number;disabled?:boolean}) {
  const [editando,setEditando]=useState(false);
  const [texto,setTexto]=useState('');
  const representacion=Number.isFinite(valor)?String(Number((valor/60).toFixed(4))):'';
  return <input className={campo} type="number" min={Number((min/60).toFixed(4))} max={Number((max/60).toFixed(4))} step="any" required disabled={disabled}
    value={editando?texto:representacion} onFocus={()=>{setTexto(representacion);setEditando(true);}} onBlur={()=>setEditando(false)}
    onChange={e=>{const v=e.target.value;setTexto(v);onChange(v.trim()===''?NaN:Math.round(Number(v)*60));}}/>;
}
const etiqueta = (s: string) => s.toLowerCase().replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
const vigente = (c: ContratoPlanilla, d: string) => c.fecha_inicio <= d && (!c.fecha_fin || c.fecha_fin >= d);
const ausencias: TipoIncidenciaPlanilla[] = ['FALTA_INJUSTIFICADA','PERMISO_CON_GOCE','PERMISO_SIN_GOCE','DESCANSO_MEDICO','VACACIONES'];
const opcionesIncidencia = (a: AsistenciaPlanilla): TipoIncidenciaPlanilla[] => a.estado === 'AUSENTE' ? ausencias : a.estado === 'PRESENTE' && a.tipo_dia === 'LABORABLE' && a.minutos_trabajados > a.minutos_programados ? ['HORAS_EXTRA'] : [];
function nueva(c: ContratoPlanilla, fecha: string): AsistenciaInput {
  return { contrato_id: c.id, fecha, tipo_dia: 'LABORABLE', estado: 'PRESENTE', minutos_programados: 480, entrada: null, salida: null, salida_dia_siguiente: false, minutos_refrigerio: 0, minutos_tardanza: 0 };
}
function minutosHora(s: string | null) { if (!s) return 0; const [h,m] = s.split(':').map(Number); return h * 60 + m; }
function trabajados(a: AsistenciaInput) {
  return a.estado === 'PRESENTE' && a.entrada && a.salida ? minutosHora(a.salida) - minutosHora(a.entrada) + (a.salida_dia_siguiente ? 1440 : 0) - a.minutos_refrigerio : 0;
}

type Vista = 'asistencia' | 'incidencias' | 'consolidado';
export function PlanillaAsistencia({ usuarioActual, vista }: { usuarioActual: PerfilUsuario; vista: Vista }) {
  const [dia, setDia] = useState(hoy);
  const mes = dia.slice(0, 7);
  const [personal, setPersonal] = useState<ColaboradorPlanilla[]>([]);
  const [contratos, setContratos] = useState<ContratoPlanilla[]>([]);
  const [asistencias, setAsistencias] = useState<AsistenciaPlanilla[]>([]);
  const [incidencias, setIncidencias] = useState<IncidenciaPlanilla[]>([]);
  const [form, setForm] = useState<AsistenciaInput | null>(null);
  const [inc, setInc] = useState<{ asistencia_id: string; tipo: TipoIncidenciaPlanilla; minutos: number } | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [revision, setRevision] = useState(0);
  const [mesCargado, setMesCargado] = useState('');
  const permitido = usuarioActual.activo && usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas');
  const puedeAprobar = usuarioActual.roles.includes('gerente_general');
  useEffect(() => {
    if (!permitido) return;
    let cancelado = false;
    setCargando(true); setError('');
    Promise.all([listarPlanillas(), listarAsistenciaMensual(mes)])
      .then(([p, a]) => { if (!cancelado) { setPersonal(p.personal); setContratos(p.contratos); setAsistencias(a.asistencias); setIncidencias(a.incidencias); setMesCargado(mes); } })
      .catch(e => { if (!cancelado) { setError(e instanceof Error ? e.message : 'No se pudo cargar la asistencia.'); setMesCargado(''); } })
      .finally(() => { if (!cancelado) setCargando(false); });
    return () => { cancelado = true; };
  }, [usuarioActual.id, permitido, mes, revision]);
  const listo = !cargando && mesCargado === mes;
  const personaContrato = (id: string) => personal.find(p => p.id === contratos.find(c => c.id === id)?.colaborador_id);
  const nombre = (id: string) => personaContrato(id)?.nombre_completo || 'Colaborador no disponible';
  const coincide = (id: string) => `${nombre(id)} ${personaContrato(id)?.cargo || ''}`.toLowerCase().includes(busqueda.toLowerCase());
  const porDia = asistencias.filter(a => a.fecha === dia);
  const elegibles = contratos.filter(c => vigente(c, dia));
  const activa = (id: string) => incidencias.find(i => i.asistencia_id === id && i.estado !== 'RECHAZADA');
  const filaInc = inc && asistencias.find(a => a.id === inc.asistencia_id);
  const cambiar = <K extends keyof AsistenciaInput,>(k: K,v: AsistenciaInput[K]) => setForm(f => f ? { ...f, [k]: v } : f);
  const cambiarTipo = (tipo: TipoDiaPlanilla) => setForm(f => f ? { ...f, tipo_dia: tipo, estado: tipo === 'LABORABLE' ? 'PRESENTE' : 'NO_PROGRAMADO', minutos_programados: tipo === 'LABORABLE' ? f.minutos_programados : 0, entrada:null,salida:null,salida_dia_siguiente:false,minutos_refrigerio:0,minutos_tardanza:0 } : f);
  const cambiarEstado = (estado: EstadoAsistencia) => setForm(f => f ? { ...f, estado, ...(estado === 'PRESENTE' ? {} : {entrada:null,salida:null,salida_dia_siguiente:false,minutos_refrigerio:0,minutos_tardanza:0}) } : f);
  function abrir(c: ContratoPlanilla) {
    const a = porDia.find(x => x.contrato_id === c.id);
    setForm(a ? {...a,entrada:a.entrada?.slice(0,5) || null,salida:a.salida?.slice(0,5) || null} : nueva(c,dia)); setMensaje(''); setError('');
  }
  async function operar(fn: () => Promise<void>, texto: string) {
    if (!listo || guardando) return;
    setGuardando(true); setError(''); setMensaje('');
    try { await fn(); setForm(null); setInc(null); setMensaje(texto); setRevision(r => r+1); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar.'); }
    finally { setGuardando(false); }
  }
  function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!form) return;
    if (![form.minutos_programados,form.minutos_refrigerio,form.minutos_tardanza].every(Number.isFinite)) { setError('Completa las horas de jornada, refrigerio y tardanza.'); return; }
    if (form.tipo_dia === 'LABORABLE' && form.minutos_programados <= 0) { setError('Indica las horas de la jornada programada.'); return; }
    if (form.estado === 'PRESENTE' && (!form.entrada || !form.salida || trabajados(form) <= 0 || trabajados(form) + form.minutos_refrigerio > 1440)) { setError('Revisa entrada, salida, refrigerio y cambio de día.'); return; }
    void operar(() => guardarAsistencia(form), 'Asistencia guardada correctamente.');
  }
  function abrirInc(a: AsistenciaPlanilla) {
    const tipos = opcionesIncidencia(a); if (!tipos.length) return;
    setInc({asistencia_id:a.id,tipo:tipos[0],minutos:a.estado === 'AUSENTE' ? a.minutos_programados : a.minutos_trabajados-a.minutos_programados}); setError(''); setMensaje('');
  }
  if (!permitido) return <div className={panel}>Acceso no autorizado.</div>;
  return <div className="space-y-5">
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">{vista === 'asistencia' ? 'Control de asistencia' : vista === 'incidencias' ? 'Incidencias laborales' : 'Consolidado mensual'}</h2><p className="text-xs text-stone-500">Jornadas vinculadas a contratos existentes · Hora local de Perú.</p></div><button className={secundario} disabled={cargando || guardando} onClick={() => setRevision(r=>r+1)}><RefreshCw className="mr-2 inline h-4 w-4"/>Actualizar</button></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm">{vista === 'asistencia' ? 'Fecha de jornada' : 'Periodo mensual'}<input className={campo} type={vista === 'asistencia' ? 'date' : 'month'} max={vista === 'asistencia' ? hoy() : hoy().slice(0,7)} value={vista === 'asistencia' ? dia : mes} disabled={guardando} onChange={e=>{if(e.target.value){setDia(vista === 'asistencia'?e.target.value:e.target.value+'-01');setForm(null);setInc(null);setMensaje('');}}}/></label><label className="text-sm">Buscar personal<input className={campo} placeholder="Nombre o cargo" value={busqueda} onChange={e=>setBusqueda(e.target.value)}/></label></div>
    </section>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {mensaje && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{mensaje}</div>}
    {cargando && <p className="text-sm text-stone-500">Cargando información...</p>}
    {listo && vista === 'asistencia' && <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[{label:'Contratos en la fecha',n:elegibles.length,I:ClipboardList},{label:'Presentes',n:porDia.filter(a=>a.estado==='PRESENTE').length,I:CalendarDays},{label:'Ausentes',n:porDia.filter(a=>a.estado==='AUSENTE').length,I:CalendarDays},{label:'Sin registro',n:elegibles.filter(c=>!porDia.some(a=>a.contrato_id===c.id)).length,I:Clock}].map(({label,n,I})=><div className={panel} key={label}><I className="h-5 w-5 text-[#197348]"/><p className="mt-2 text-xs text-stone-500">{label}</p><p className="text-2xl font-bold">{n}</p></div>)}</div>
      <section className={panel}><h3 className="mb-3 font-semibold">Jornadas del día</h3><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Colaborador','Tipo de día','Estado','Entrada / salida','Trabajado','Tardanza','Acción'].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody>{elegibles.filter(c=>coincide(c.id)).map(c=>{const a=porDia.find(x=>x.contrato_id===c.id);return <tr key={c.id} className="border-b border-stone-100"><td className="p-3 font-medium">{nombre(c.id)}</td><td className="p-3">{a?etiqueta(a.tipo_dia):'—'}</td><td className="p-3">{a?etiqueta(a.estado):'Sin registro'}</td><td className="p-3">{a?.entrada?`${a.entrada.slice(0,5)} / ${a.salida?.slice(0,5)}${a.salida_dia_siguiente?' (+1 día)':''}`:'—'}</td><td className="p-3">{a?horas(a.minutos_trabajados):'—'}</td><td className="p-3">{a?horas(a.minutos_tardanza):'—'}</td><td className="p-3"><button className={secundario} disabled={guardando || (!!a && !!activa(a.id))} onClick={()=>abrir(c)}>{a?(activa(a.id)?'Bloqueada':'Editar'):'Registrar'}</button></td></tr>})}</tbody></table></div>{!elegibles.filter(c=>coincide(c.id)).length&&<p className="py-4 text-sm text-stone-500">No hay contratos que cubran esta fecha o búsqueda.</p>}</section>
      {form && <form className={panel+' space-y-4'} onSubmit={guardar}><h3 className="font-bold">Jornada: {nombre(form.contrato_id)}</h3><p className="text-xs text-stone-500">Registra los horarios efectivamente trabajados. Las horas programadas excluyen refrigerio. Verifica las 8 h iniciales según el turno real. Usa horas decimales: 8 = 8 h; 0,5 = media hora. El sistema redondea al minuto más cercano.</p><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Tipo de día<select className={campo} value={form.tipo_dia} onChange={e=>cambiarTipo(e.target.value as TipoDiaPlanilla)}><option value="LABORABLE">Laborable</option><option value="DESCANSO">Descanso</option><option value="FERIADO">Feriado</option></select></label><label className="text-sm">Estado<select className={campo} value={form.estado} onChange={e=>cambiarEstado(e.target.value as EstadoAsistencia)}><option value="PRESENTE">Presente</option>{form.tipo_dia==='LABORABLE'?<option value="AUSENTE">Ausente</option>:<option value="NO_PROGRAMADO">No programado</option>}</select></label><label className="text-sm">Horas de jornada programada<CampoHoras min={form.tipo_dia==='LABORABLE'?1:0} max={1440} disabled={form.tipo_dia!=='LABORABLE'} valor={form.minutos_programados} onChange={v=>cambiar('minutos_programados',v)}/></label>{form.estado==='PRESENTE'&&<><label className="text-sm">Entrada<input className={campo} required type="time" value={form.entrada||''} onChange={e=>cambiar('entrada',e.target.value)}/></label><label className="text-sm">Salida<input className={campo} required type="time" value={form.salida||''} onChange={e=>cambiar('salida',e.target.value)}/></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.salida_dia_siguiente} onChange={e=>cambiar('salida_dia_siguiente',e.target.checked)}/>Salida al día siguiente</label><label className="text-sm">Refrigerio (horas)<CampoHoras valor={form.minutos_refrigerio} onChange={v=>cambiar('minutos_refrigerio',v)}/></label><label className="text-sm">Tardanza verificada (horas)<CampoHoras max={Number.isFinite(form.minutos_programados)?form.minutos_programados:1440} valor={form.minutos_tardanza} onChange={v=>cambiar('minutos_tardanza',v)}/></label></>}</div><p className="text-sm font-medium">Trabajo efectivo: {horas(Math.max(0,trabajados(form)))}</p><div className="flex justify-end gap-2"><button type="button" className={secundario} disabled={guardando} onClick={()=>setForm(null)}>Cancelar</button><button className={boton} disabled={guardando}>Guardar asistencia</button></div></form>}
    </>}
    {listo && vista === 'incidencias' && <>
      <section className={panel}><h3 className="font-semibold">Jornadas que admiten incidencia</h3><p className="my-2 text-xs text-stone-500">Ausencias de jornada completa y sobretiempo en días laborables. Una incidencia activa por jornada.</p><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Fecha','Colaborador','Jornada','Incidencia','Acción'].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody>{asistencias.filter(a=>coincide(a.contrato_id)&&opcionesIncidencia(a).length>0).sort((a,b)=>b.fecha.localeCompare(a.fecha)).map(a=><tr key={a.id} className="border-b border-stone-100"><td className="p-3">{a.fecha}</td><td className="p-3">{nombre(a.contrato_id)}</td><td className="p-3">{etiqueta(a.estado)}</td><td className="p-3">{activa(a.id)?etiqueta(activa(a.id)!.tipo):'Sin incidencia'}</td><td className="p-3"><button className={secundario} disabled={guardando||!!activa(a.id)} onClick={()=>abrirInc(a)}>Registrar</button></td></tr>)}</tbody></table></div>{!asistencias.some(a=>coincide(a.contrato_id)&&opcionesIncidencia(a).length>0)&&<p className="py-3 text-sm text-stone-500">No hay jornadas elegibles.</p>}</section>
      {inc&&filaInc&&<form className={panel+' space-y-3'} onSubmit={e=>{e.preventDefault();if(!Number.isFinite(inc.minutos)||inc.minutos<=0){setError('Indica una duración válida.');return;}void operar(()=>registrarIncidencia(inc.asistencia_id,inc.tipo,inc.minutos),'Incidencia registrada, pendiente de aprobación.')}}><h3 className="font-bold">Incidencia: {nombre(filaInc.contrato_id)} · {filaInc.fecha}</h3><label className="block text-sm">Tipo<select className={campo} value={inc.tipo} onChange={e=>setInc({...inc,tipo:e.target.value as TipoIncidenciaPlanilla})}>{opcionesIncidencia(filaInc).map(t=><option key={t} value={t}>{etiqueta(t)}</option>)}</select></label><label className="block text-sm">Duración (horas)<CampoHoras min={1} max={filaInc.estado==='AUSENTE'?filaInc.minutos_programados:filaInc.minutos_trabajados-filaInc.minutos_programados} disabled={filaInc.estado==='AUSENTE'} valor={inc.minutos} onChange={v=>setInc({...inc,minutos:v})}/></label><div className="flex justify-end gap-2"><button type="button" className={secundario} disabled={guardando} onClick={()=>setInc(null)}>Cancelar</button><button className={boton} disabled={guardando}>Registrar incidencia</button></div></form>}
      <section className={panel}><h3 className="mb-3 font-semibold">Historial y aprobación</h3><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Fecha','Colaborador','Concepto','Horas','Estado','Acciones'].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody>{incidencias.filter(i=>{const a=asistencias.find(a=>a.id===i.asistencia_id);return a&&coincide(a.contrato_id)}).map(i=>{const a=asistencias.find(a=>a.id===i.asistencia_id)!;return <tr key={i.id} className="border-b border-stone-100"><td className="p-3">{a.fecha}</td><td className="p-3">{nombre(a.contrato_id)}</td><td className="p-3">{etiqueta(i.tipo)}</td><td className="p-3">{horas(i.minutos)}</td><td className="p-3">{etiqueta(i.estado)}</td><td className="p-3">{puedeAprobar&&i.estado==='PENDIENTE'?<div className="flex flex-wrap gap-2"><button className={boton} disabled={guardando} onClick={()=>{if(window.confirm('¿Aprobar esta incidencia? La jornada quedará bloqueada.'))void operar(()=>resolverIncidencia(i.id,'APROBADA'),'Incidencia aprobada.')}}>Aprobar</button><button className={secundario} disabled={guardando} onClick={()=>{if(window.confirm('¿Rechazar esta incidencia?'))void operar(()=>resolverIncidencia(i.id,'RECHAZADA'),'Incidencia rechazada.')}}>Rechazar</button></div>:'—'}</td></tr>})}</tbody></table></div>{!incidencias.length&&<p className="py-3 text-sm text-stone-500">No hay incidencias registradas.</p>}</section>
    </>}
    {listo && vista === 'consolidado' && <section className={panel}><h3 className="font-semibold">Resumen de registros de {mes}</h3><p className="my-2 text-xs text-stone-500">No equivale a días remunerables. Las jornadas sin registrar no cuentan como faltas. Los días de descanso y feriados trabajados se muestran aparte.</p><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Colaborador','Presentes','Ausentes','Trabajado','Tardanza','Extra aprobada','Descanso/feriado trabajado','Pendientes'].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody>{personal.filter(p=>`${p.nombre_completo} ${p.cargo}`.toLowerCase().includes(busqueda.toLowerCase())&&contratos.some(c=>c.colaborador_id===p.id&&c.fecha_inicio<=`${mes}-31`&&(!c.fecha_fin||c.fecha_fin>=`${mes}-01`))).map(p=>{const ids=new Set(contratos.filter(c=>c.colaborador_id===p.id).map(c=>c.id));const a=asistencias.filter(a=>ids.has(a.contrato_id));const ai=new Set(a.map(x=>x.id));const i=incidencias.filter(i=>ai.has(i.asistencia_id));return <tr key={p.id} className="border-b border-stone-100"><td className="p-3 font-medium">{p.nombre_completo}</td><td className="p-3">{a.filter(x=>x.estado==='PRESENTE').length}</td><td className="p-3">{a.filter(x=>x.estado==='AUSENTE').length}</td><td className="p-3">{horas(a.reduce((s,x)=>s+x.minutos_trabajados,0))}</td><td className="p-3">{horas(a.reduce((s,x)=>s+x.minutos_tardanza,0))}</td><td className="p-3">{horas(i.filter(x=>x.tipo==='HORAS_EXTRA'&&x.estado==='APROBADA').reduce((s,x)=>s+x.minutos,0))}</td><td className="p-3">{horas(a.filter(x=>x.tipo_dia!=='LABORABLE').reduce((s,x)=>s+x.minutos_trabajados,0))}</td><td className="p-3">{i.filter(x=>x.estado==='PENDIENTE').length}</td></tr>})}</tbody></table></div></section>}
  </div>;
}
