import React, { useEffect, useState } from 'react';
import { minutosHora, minutosNetos, salidaPorDuracion } from '../utils/planillaHorario';
import {
  HorarioEditor,
  SalidaEditor,
  EntradaEspecial,
  AusenciaEditor,
  horarioListo,
  horaLima,
  tipoProgramado
} from './MarcacionRapida';
import type { MarcacionPlanilla } from '../types/planillas';
import { listarMarcacionesAbiertas, marcarEntrada, marcarSalida } from '../lib/planillas';
import { CalendarDays, Clock, RefreshCw, ClipboardList } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, AvisoFlotante, Modal, useDialogos } from './planillaComponentes';
import { boton as btnP, campo as campoN, panel as panelN, secundario as secN } from './planillaUi';
import type { AsistenciaInput, AsistenciaPlanilla, ColaboradorPlanilla, ContratoPlanilla, IncidenciaPlanilla, TipoIncidenciaPlanilla, TipoDiaPlanilla, EstadoAsistencia } from '../types/planillas';
import { listarPlanillas, listarAsistenciaMensual, guardarAsistencia, registrarIncidencia, resolverIncidencia } from '../lib/planillas';

const campo = campoN;
const panel = panelN;
const boton = btnP;
const secundario = secN;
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
  const tipo=horarioListo(c)?tipoProgramado(c,fecha):'LABORABLE';
  return { contrato_id: c.id, fecha, tipo_dia: tipo, estado: tipo==='LABORABLE'?'PRESENTE':'NO_PROGRAMADO', minutos_programados: tipo==='LABORABLE'?(c.horario_minutos??480):0, entrada: null, salida: null, salida_dia_siguiente: false, minutos_refrigerio: tipo==='LABORABLE'?c.horario_refrigerio??0:0, minutos_tardanza: 0 };
}
function trabajados(a: AsistenciaInput) {
  return a.estado === 'PRESENTE' && a.entrada && a.salida ? minutosNetos(a.entrada,a.salida,a.salida_dia_siguiente,a.minutos_refrigerio) : 0;
}

type Vista = 'asistencia' | 'incidencias' | 'consolidado';
export function PlanillaAsistencia({ usuarioActual, vista }: { usuarioActual: PerfilUsuario; vista: Vista }) {
  const [dia, setDia] = useState(hoy);
  const mes = dia.slice(0, 7);
  const [personal, setPersonal] = useState<ColaboradorPlanilla[]>([]);
  const [contratos, setContratos] = useState<ContratoPlanilla[]>([]);
  const [asistencias, setAsistencias] = useState<AsistenciaPlanilla[]>([]);
  const [incidencias, setIncidencias] = useState<IncidenciaPlanilla[]>([]);
  const [abiertas,setAbiertas]=useState<MarcacionPlanilla[]>([]);
  const [horario,setHorario]=useState<string|null>(null);
  const [corregir,setCorregir]=useState<MarcacionPlanilla|null>(null);
  const [ausencia,setAusencia]=useState<string|null>(null);
  const [especial,setEspecial]=useState<string|null>(null);
  const [form, setForm] = useState<AsistenciaInput | null>(null);
  const { dialogos, confirmar } = useDialogos();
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
    Promise.all([listarPlanillas(), listarAsistenciaMensual(mes), listarMarcacionesAbiertas()])
      .then(([p, a, m]) => { if (!cancelado) { setAbiertas(m); setPersonal(p.personal); setContratos(p.contratos); setAsistencias(a.asistencias); setIncidencias(a.incidencias); setMesCargado(mes); } })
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
  const hoySeleccionado=dia===hoy();
  const marca=(id:string)=>abiertas.find(m=>m.contrato_id===id);
  const formatoDuracion=(m:number)=>Number.isFinite(m)?`${Math.floor(m/60)} h ${m%60} min`:'—';
  const contratoForm=contratos.find(c=>c.id===form?.contrato_id);
  const horarioManual=form?.fecha===hoy()?contratoForm?.horario_entrada:null;
  function fijarDuracion(m:number){setForm(f=>{if(!f||!f.entrada)return f;const salida=salidaPorDuracion(f.entrada,m,f.minutos_refrigerio);return salida?{...f,...salida}:f;});}
  function ponerHora(k:'entrada'|'salida'){const ahora=new Date();const hh=horaLima(ahora.toISOString());setForm(f=>f?{...f,[k]:hh,...(k==='salida'?{salida_dia_siguiente:hoy()>f.fecha}:{})}:f);}
  const activa = (id: string) => incidencias.find(i => i.asistencia_id === id && i.estado !== 'RECHAZADA');
  const filaInc = inc && asistencias.find(a => a.id === inc.asistencia_id);
  const cambiar = <K extends keyof AsistenciaInput,>(k: K,v: AsistenciaInput[K]) => setForm(f => f ? { ...f, [k]: v } : f);
  const cambiarTipo = (tipo: TipoDiaPlanilla) => setForm(f => f ? { ...f, tipo_dia: tipo, estado: tipo === 'LABORABLE' ? 'PRESENTE' : 'NO_PROGRAMADO', minutos_programados: tipo === 'LABORABLE' ? (f.minutos_programados||contratos.find(c=>c.id===f.contrato_id)?.horario_minutos||480) : 0, entrada:null,salida:null,salida_dia_siguiente:false,minutos_refrigerio:0,minutos_tardanza:0 } : f);
  const cambiarEstado = (estado: EstadoAsistencia) => setForm(f => f ? { ...f, estado, ...(estado === 'PRESENTE' ? {} : {entrada:null,salida:null,salida_dia_siguiente:false,minutos_refrigerio:0,minutos_tardanza:0}) } : f);
  function limpiarEditores(){setForm(null);setHorario(null);setEspecial(null);setCorregir(null);setAusencia(null);}
  function abrir(c: ContratoPlanilla) {
    limpiarEditores();
    const a = porDia.find(x => x.contrato_id === c.id);
    setForm(a ? {...a,entrada:a.entrada?.slice(0,5) || null,salida:a.salida?.slice(0,5) || null} : nueva(c,dia)); setMensaje(''); setError('');
  }
  async function operar(fn: () => Promise<void>, texto: string) {
    if (!listo || guardando) return;
    setGuardando(true); setError(''); setMensaje('');
    try { await fn(); setForm(null); setInc(null); setHorario(null);setCorregir(null);setEspecial(null);setAusencia(null);setMensaje(texto); setRevision(r => r+1); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar.'); }
    finally { setGuardando(false); }
  }
  function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!form) return;
    if (![form.minutos_programados,form.minutos_refrigerio,form.minutos_tardanza].every(Number.isFinite)) { setError('Completa las horas de jornada, refrigerio y tardanza.'); return; }
    if (form.tipo_dia === 'LABORABLE' && form.minutos_programados <= 0) { setError('Indica las horas de la jornada programada.'); return; }
    if (form.estado === 'PRESENTE' && (!form.entrada || !form.salida || trabajados(form) <= 0 || trabajados(form) + form.minutos_refrigerio > 1440)) { setError('Revisa entrada, salida, refrigerio y cambio de día.'); return; }
    const tardanza=form.estado==='PRESENTE'&&form.tipo_dia==='LABORABLE'&&horarioManual?Math.min(form.minutos_programados,Math.max(0,minutosHora(form.entrada)-minutosHora(horarioManual))):form.minutos_tardanza;
    void operar(() => guardarAsistencia({...form,minutos_tardanza:tardanza}), 'Asistencia guardada correctamente.');
  }
  function abrirInc(a: AsistenciaPlanilla) {
    const tipos = opcionesIncidencia(a); if (!tipos.length) return;
    setInc({asistencia_id:a.id,tipo:tipos[0],minutos:a.estado === 'AUSENTE' ? a.minutos_programados : a.minutos_trabajados-a.minutos_programados}); setError(''); setMensaje('');
  }
  if (!permitido) return <div className={panel}>Acceso no autorizado.</div>;
  return <div className="space-y-5">
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">{vista === 'asistencia' ? 'Control de asistencia' : vista === 'incidencias' ? 'Incidencias laborales' : 'Consolidado mensual'}</h2><p className="text-xs text-stone-500">Jornadas vinculadas a contratos existentes · Hora local de Perú.</p></div><button className={secundario} disabled={cargando || guardando} onClick={() => setRevision(r=>r+1)}><RefreshCw className="mr-2 inline h-4 w-4"/>Actualizar</button></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-stone-700">{vista === 'asistencia' ? 'Fecha de jornada' : 'Periodo mensual'}<input className={campo} type={vista === 'asistencia' ? 'date' : 'month'} max={vista === 'asistencia' ? hoy() : hoy().slice(0,7)} value={vista === 'asistencia' ? dia : mes} disabled={guardando} onChange={e=>{if(e.target.value){setDia(vista === 'asistencia'?e.target.value:e.target.value+'-01');setForm(null);setInc(null);setHorario(null);setCorregir(null);setEspecial(null);setAusencia(null);setMensaje('');}}}/></label><label className="text-sm font-medium text-stone-700">Buscar personal<input className={campo} placeholder="Nombre o cargo" value={busqueda} onChange={e=>setBusqueda(e.target.value)}/></label></div>
    </section>
    {dialogos}{error && <Alerta tono="error" onCerrar={()=>setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={()=>setMensaje('')}/>
    {cargando && <p className="text-sm text-stone-500">Cargando información...</p>}
    {listo && vista === 'asistencia' && <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[{label:'Contratos en la fecha',n:elegibles.length,I:ClipboardList},{label:'Presentes / en jornada',n:porDia.filter(a=>a.estado==='PRESENTE').length+abiertas.filter(m=>m.fecha===dia).length,I:CalendarDays},{label:'Ausentes',n:porDia.filter(a=>a.estado==='AUSENTE').length,I:CalendarDays},{label:'Sin registro',n:elegibles.filter(c=>!porDia.some(a=>a.contrato_id===c.id)&&!abiertas.some(m=>m.contrato_id===c.id&&m.fecha===dia)).length,I:Clock}].map(({label,n,I})=><div className={panel} key={label}><I className="h-5 w-5 text-[#197348]"/><p className="mt-2 text-xs text-stone-500">{label}</p><p className="text-2xl font-bold">{n}</p></div>)}</div>
      <section className={panel}><h3 className="font-semibold">Marcación rápida</h3><p className="mb-3 text-sm text-stone-500">Marca entrada al llegar y salida al retirarse. La hora se guarda en el servidor; no necesitas digitarla.</p>
      {abiertas.filter(m=>m.fecha!==dia&&coincide(m.contrato_id)).map(m=><div key={m.id} className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 p-3 text-sm"><strong>{nombre(m.contrato_id)}</strong> · Entrada pendiente del {m.fecha} a las {horaLima(m.entrada_real)} <button className={boton} disabled={guardando} onClick={()=>void operar(()=>marcarSalida(m.contrato_id),'Salida registrada.')}>Marcar salida ahora</button><button className={secundario} disabled={guardando} onClick={()=>{limpiarEditores();setCorregir(m);}}>Corregir salida</button></div>)}
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Colaborador','Estado','Entrada','Salida','Horas trabajadas','Acción'].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody>{elegibles.filter(c=>coincide(c.id)).map(c=>{const a=porDia.find(x=>x.contrato_id===c.id);const m=marca(c.id);const abierta=m?.fecha===dia?m:null;return <tr key={c.id} className="border-b border-stone-100"><td className="p-3 font-medium">{nombre(c.id)}<p className="text-xs text-stone-500">{horarioListo(c)?`${c.horario_entrada?.slice(0,5)} · ${formatoDuracion(c.horario_minutos!)} habitual`:'Horario sin configurar'}</p></td><td className="p-3">{abierta?'En jornada':a?etiqueta(a.estado):'Sin registro'}</td><td className="p-3">{abierta?horaLima(abierta.entrada_real):a?.entrada?.slice(0,5)||'—'}</td><td className="p-3">{a?.salida?`${a.salida.slice(0,5)}${a.salida_dia_siguiente?' (+1 día)':''}`:'—'}</td><td className="p-3">{a?formatoDuracion(a.minutos_trabajados):'—'}</td><td className="p-3"><div className="flex flex-wrap gap-2">{abierta?<><button className={boton} disabled={guardando} onClick={()=>void operar(()=>marcarSalida(c.id),'Salida registrada. Horas calculadas automáticamente.')}>Marcar salida</button><button className={secundario} disabled={guardando} onClick={()=>{limpiarEditores();setCorregir(abierta);}}>Corregir</button></>:a?<button className={secundario} disabled={guardando||!!activa(a.id)} onClick={()=>abrir(c)}>{activa(a.id)?'Bloqueada':'Ver / corregir'}</button>:<>{hoySeleccionado&&!m&&<button className={boton} disabled={guardando} onClick={()=>{limpiarEditores();if(horarioListo(c))void operar(()=>marcarEntrada(c.id),'Entrada registrada con hora del servidor.');else setHorario(c.id);}}>{horarioListo(c)?'Marcar entrada':'Configurar horario'}</button>}<button className={secundario} disabled={guardando} onClick={()=>abrir(c)}>Registro manual</button>{horarioListo(c)&&tipoProgramado(c,dia)==='LABORABLE'&&!m&&<button className={secundario} disabled={guardando} onClick={()=>{limpiarEditores();setAusencia(c.id);}}>Ausencia</button>}{hoySeleccionado&&horarioListo(c)&&!m&&<button className={secundario} disabled={guardando} onClick={()=>{limpiarEditores();setEspecial(c.id);}}>Día especial</button>}</>}{horarioListo(c)&&<button className={secundario} disabled={guardando} onClick={()=>{limpiarEditores();setHorario(c.id);}}>Horario</button>}</div></td></tr>})}</tbody></table></div>{!elegibles.filter(c=>coincide(c.id)).length&&<p className="py-4 text-sm text-stone-500">No hay contratos que cubran esta fecha o búsqueda.</p>}
      <Modal abierto={Boolean(horario&&contratos.find(c=>c.id===horario))} titulo="Configurar horario" onCerrar={()=>setHorario(null)}>{horario&&contratos.find(c=>c.id===horario)&&<HorarioEditor key={horario} c={contratos.find(c=>c.id===horario)!} nombre={nombre(horario)} ocupado={guardando} operar={(fn,msg)=>void operar(fn,msg)} cancelar={()=>setHorario(null)}/>}</Modal>
      <Modal abierto={Boolean(corregir)} titulo="Corregir salida" onCerrar={()=>setCorregir(null)}>{corregir&&<SalidaEditor key={corregir.id} m={corregir} nombre={nombre(corregir.contrato_id)} ocupado={guardando} operar={(fn,msg)=>void operar(fn,msg)} cancelar={()=>setCorregir(null)}/>}</Modal>
      <Modal abierto={Boolean(ausencia&&contratos.find(c=>c.id===ausencia))} titulo="Registrar ausencia" onCerrar={()=>setAusencia(null)}>{ausencia&&contratos.find(c=>c.id===ausencia)&&<AusenciaEditor key={ausencia} c={contratos.find(c=>c.id===ausencia)!} nombre={nombre(ausencia)} fecha={dia} ocupado={guardando} operar={(fn,msg)=>void operar(fn,msg)} cancelar={()=>setAusencia(null)}/>}</Modal>
      <Modal abierto={Boolean(especial&&contratos.find(c=>c.id===especial))} titulo="Entrada en día especial" onCerrar={()=>setEspecial(null)}>{especial&&contratos.find(c=>c.id===especial)&&<EntradaEspecial key={especial} c={contratos.find(c=>c.id===especial)!} nombre={nombre(especial)} ocupado={guardando} operar={(fn,msg)=>void operar(fn,msg)} cancelar={()=>setEspecial(null)}/>}</Modal>
      </section>
      <Modal abierto={!!form} ancho="xl" titulo="Registrar jornada" onCerrar={()=>setForm(null)}>{form && <form className='space-y-4' onSubmit={guardar}><h3 className="font-bold">Jornada: {nombre(form.contrato_id)}</h3><p className="text-xs text-stone-500">Usa este formulario solo para excepciones. Introduce entrada y salida o entrada y horas netas trabajadas; la salida se calcula automáticamente.</p><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-stone-700">Tipo de día<select className={campo} value={form.tipo_dia} onChange={e=>cambiarTipo(e.target.value as TipoDiaPlanilla)}><option value="LABORABLE">Laborable</option><option value="DESCANSO">Descanso</option><option value="FERIADO">Feriado</option></select></label><label className="text-sm font-medium text-stone-700">Estado<select className={campo} value={form.estado} onChange={e=>cambiarEstado(e.target.value as EstadoAsistencia)}><option value="PRESENTE">Presente</option>{form.tipo_dia==='LABORABLE'?<option value="AUSENTE">Ausente</option>:<option value="NO_PROGRAMADO">No programado</option>}</select></label><label className="text-sm font-medium text-stone-700">Horas de jornada programada<CampoHoras min={form.tipo_dia==='LABORABLE'?1:0} max={1440} disabled={form.tipo_dia!=='LABORABLE'} valor={form.minutos_programados} onChange={v=>cambiar('minutos_programados',v)}/></label>{form.estado==='PRESENTE'&&<><label className="text-sm font-medium text-stone-700">Entrada<input className={campo} required type="time" value={form.entrada||''} onChange={e=>cambiar('entrada',e.target.value)}/>{form.fecha===hoy()&&<button type="button" className={secundario} onClick={()=>ponerHora('entrada')}>Hora actual (manual)</button>}</label><label className="text-sm font-medium text-stone-700">Salida<input className={campo} required type="time" value={form.salida||''} onChange={e=>setForm(f=>f?{...f,salida:e.target.value,salida_dia_siguiente:!!f.entrada&&e.target.value<f.entrada}:f)}/>{form.fecha===hoy()&&<button type="button" className={secundario} onClick={()=>ponerHora('salida')}>Hora actual (manual)</button>}</label><label className="text-sm font-medium text-stone-700">Horas netas trabajadas (calcula salida)<CampoHoras valor={trabajados(form)} min={1} disabled={!form.entrada} onChange={fijarDuracion}/></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.salida_dia_siguiente} onChange={e=>cambiar('salida_dia_siguiente',e.target.checked)}/>Salida al día siguiente</label><label className="text-sm font-medium text-stone-700">Refrigerio (horas)<CampoHoras valor={form.minutos_refrigerio} onChange={v=>cambiar('minutos_refrigerio',v)}/></label><label className="text-sm font-medium text-stone-700">{horarioManual?'Tardanza (automática)':'Tardanza verificada (horas)'}<CampoHoras disabled={!!horarioManual} max={Number.isFinite(form.minutos_programados)?form.minutos_programados:1440} valor={horarioManual&&form.entrada?Math.min(form.minutos_programados,Math.max(0,minutosHora(form.entrada)-minutosHora(horarioManual))):form.minutos_tardanza} onChange={v=>cambiar('minutos_tardanza',v)}/></label></>}</div><p className="text-sm font-medium">Trabajo efectivo: {formatoDuracion(Math.max(0,trabajados(form)))} · Extra: {formatoDuracion(form.tipo_dia==='LABORABLE'?Math.max(0,trabajados(form)-form.minutos_programados):0)}</p><div className="flex justify-end gap-2"><button type="button" className={secundario} disabled={guardando} onClick={()=>setForm(null)}>Cancelar</button><button className={boton} disabled={guardando}>Guardar asistencia</button></div></form>}</Modal>
    </>}
    {listo && vista === 'incidencias' && <>
      <section className={panel}><h3 className="font-semibold">Jornadas que admiten incidencia</h3><p className="my-2 text-xs text-stone-500">Ausencias de jornada completa y sobretiempo en días laborables. Una incidencia activa por jornada.</p><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Fecha','Colaborador','Jornada','Incidencia','Acción'].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody>{asistencias.filter(a=>coincide(a.contrato_id)&&opcionesIncidencia(a).length>0).sort((a,b)=>b.fecha.localeCompare(a.fecha)).map(a=><tr key={a.id} className="border-b border-stone-100"><td className="p-3">{a.fecha}</td><td className="p-3">{nombre(a.contrato_id)}</td><td className="p-3">{etiqueta(a.estado)}</td><td className="p-3">{activa(a.id)?etiqueta(activa(a.id)!.tipo):'Sin incidencia'}</td><td className="p-3"><button className={secundario} disabled={guardando||!!activa(a.id)} onClick={()=>abrirInc(a)}>Registrar</button></td></tr>)}</tbody></table></div>{!asistencias.some(a=>coincide(a.contrato_id)&&opcionesIncidencia(a).length>0)&&<p className="py-3 text-sm text-stone-500">No hay jornadas elegibles.</p>}</section>
      <Modal abierto={!!(inc&&filaInc)} titulo="Registrar incidencia" onCerrar={()=>setInc(null)}>{inc&&filaInc&&<form className='space-y-3' onSubmit={e=>{e.preventDefault();if(!Number.isFinite(inc.minutos)||inc.minutos<=0){setError('Indica una duración válida.');return;}void operar(()=>registrarIncidencia(inc.asistencia_id,inc.tipo,inc.minutos),'Incidencia registrada, pendiente de aprobación.')}}><h3 className="font-bold">Incidencia: {nombre(filaInc.contrato_id)} · {filaInc.fecha}</h3><label className="block text-sm">Tipo<select className={campo} value={inc.tipo} onChange={e=>setInc({...inc,tipo:e.target.value as TipoIncidenciaPlanilla})}>{opcionesIncidencia(filaInc).map(t=><option key={t} value={t}>{etiqueta(t)}</option>)}</select></label><label className="block text-sm">Duración (horas)<CampoHoras min={1} max={filaInc.estado==='AUSENTE'?filaInc.minutos_programados:filaInc.minutos_trabajados-filaInc.minutos_programados} disabled={filaInc.estado==='AUSENTE'} valor={inc.minutos} onChange={v=>setInc({...inc,minutos:v})}/></label><div className="flex justify-end gap-2"><button type="button" className={secundario} disabled={guardando} onClick={()=>setInc(null)}>Cancelar</button><button className={boton} disabled={guardando}>Registrar incidencia</button></div></form>}</Modal>
      <section className={panel}><h3 className="mb-3 font-semibold">Historial y aprobación</h3><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Fecha','Colaborador','Concepto','Horas','Estado','Acciones'].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody>{incidencias.filter(i=>{const a=asistencias.find(a=>a.id===i.asistencia_id);return a&&coincide(a.contrato_id)}).map(i=>{const a=asistencias.find(a=>a.id===i.asistencia_id)!;return <tr key={i.id} className="border-b border-stone-100"><td className="p-3">{a.fecha}</td><td className="p-3">{nombre(a.contrato_id)}</td><td className="p-3">{etiqueta(i.tipo)}</td><td className="p-3">{horas(i.minutos)}</td><td className="p-3">{etiqueta(i.estado)}</td><td className="p-3">{puedeAprobar&&i.estado==='PENDIENTE'?<div className="flex flex-wrap gap-2"><button className={boton} disabled={guardando} onClick={async()=>{if(await confirmar({titulo:'Aprobar incidencia',descripcion:'La jornada quedará bloqueada.',textoConfirmar:'Aprobar'}))void operar(()=>resolverIncidencia(i.id,'APROBADA'),'Incidencia aprobada.')}}>Aprobar</button><button className={secundario} disabled={guardando} onClick={async()=>{if(await confirmar({titulo:'Rechazar incidencia',peligro:true,textoConfirmar:'Rechazar'}))void operar(()=>resolverIncidencia(i.id,'RECHAZADA'),'Incidencia rechazada.')}}>Rechazar</button></div>:'—'}</td></tr>})}</tbody></table></div>{!incidencias.length&&<p className="py-3 text-sm text-stone-500">No hay incidencias registradas.</p>}</section>
    </>}
    {listo && vista === 'consolidado' && <section className={panel}><h3 className="font-semibold">Resumen de registros de {mes}</h3><p className="my-2 text-xs text-stone-500">No equivale a días remunerables. Las jornadas sin registrar no cuentan como faltas. Los días de descanso y feriados trabajados se muestran aparte.</p><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Colaborador','Presentes','Ausentes','Trabajado','Tardanza','Extra aprobada','Descanso/feriado trabajado','Pendientes'].map(x=><th className="p-3" key={x}>{x}</th>)}</tr></thead><tbody>{personal.filter(p=>`${p.nombre_completo} ${p.cargo}`.toLowerCase().includes(busqueda.toLowerCase())&&contratos.some(c=>c.colaborador_id===p.id&&c.fecha_inicio<=`${mes}-31`&&(!c.fecha_fin||c.fecha_fin>=`${mes}-01`))).map(p=>{const ids=new Set(contratos.filter(c=>c.colaborador_id===p.id).map(c=>c.id));const a=asistencias.filter(a=>ids.has(a.contrato_id));const ai=new Set(a.map(x=>x.id));const i=incidencias.filter(i=>ai.has(i.asistencia_id));return <tr key={p.id} className="border-b border-stone-100"><td className="p-3 font-medium">{p.nombre_completo}</td><td className="p-3">{a.filter(x=>x.estado==='PRESENTE').length}</td><td className="p-3">{a.filter(x=>x.estado==='AUSENTE').length}</td><td className="p-3">{horas(a.reduce((s,x)=>s+x.minutos_trabajados,0))}</td><td className="p-3">{horas(a.reduce((s,x)=>s+x.minutos_tardanza,0))}</td><td className="p-3">{horas(i.filter(x=>x.tipo==='HORAS_EXTRA'&&x.estado==='APROBADA').reduce((s,x)=>s+x.minutos,0))}</td><td className="p-3">{horas(a.filter(x=>x.tipo_dia!=='LABORABLE').reduce((s,x)=>s+x.minutos_trabajados,0))}</td><td className="p-3">{i.filter(x=>x.estado==='PENDIENTE').length}</td></tr>})}</tbody></table></div></section>}
  </div>;
}
