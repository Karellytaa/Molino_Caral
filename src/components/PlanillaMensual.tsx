import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Wallet, ClipboardList, AlertTriangle } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import type { PrevisualizacionPlanilla, DetalleBorradorPlanilla, ImportesBorradorPlanilla, ContratoPlanilla, AsistenciaPlanilla, IncidenciaPlanilla } from '../types/planillas';
import { guardarBorradorMensual, listarBorradoresMensuales, sugerirImportes, listarPlanillas, listarAsistenciaMensual } from '../lib/planillas';
import { obtenerParametrosMes } from '../lib/planillaAutomatica';
import type { ConfiguracionMes } from '../types/planillaAutomatica';
import { formatearSoles } from '../utils/erpRules';

const panel = 'rounded-2xl border border-stone-200 bg-white p-5 shadow-sm';
const campo = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900';
const boton = 'rounded-xl bg-[#197348] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secundario = 'rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-700 disabled:opacity-50';
const hoy = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima'}).format(new Date());
const mesActual = () => hoy().slice(0,7);
const soles = (v:number) => formatearSoles(Number(v));
const tiempo = (v:number) => `${(v/60).toLocaleString('es-PE',{maximumFractionDigits:2})} h`;
const campos = [ ['ingreso_basico','Básico devengado'], ['ingreso_extra','Importe de horas extras'], ['bonificaciones','Otros ingresos y bonificaciones'], ['descuento_asistencia','Descuentos de asistencia'] ] as const;
type CampoImporte = typeof campos[number][0];
type Formulario = Record<CampoImporte,string> & { sustento:string };
const vacio:Formulario = {ingreso_basico:'',ingreso_extra:'',bonificaciones:'',descuento_asistencia:'',sustento:''};
type Bases = {dias:string; dia:string; hora:string; r1:string; r2:string};
// Compatible también con la estructura anterior a la migración 24.
type ContratoHorario = ContratoPlanilla & {horario_minutos?:number|null};
const basesVacias: Bases = {dias:'',dia:'',hora:'',r1:'25',r2:'35'};
const errorTexto = (e:unknown) => e instanceof Error?e.message:'No se pudo completar la operación.';

export const PlanillaMensual:React.FC<{usuarioActual:PerfilUsuario}> = ({usuarioActual}) => {
  const permitido = usuarioActual.activo && usuarioActual.roles.some(r=>r==='gerente_general'||r==='gerente_finanzas');
  const [mes,setMes] = useState(mesActual);
  const [fuentes,setFuentes] = useState<PrevisualizacionPlanilla[]>([]);
  const [borradores,setBorradores] = useState<DetalleBorradorPlanilla[]>([]);
  const [existe,setExiste] = useState(false);
  const [cargando,setCargando] = useState(true);
  const [guardando,setGuardando] = useState(false);
  const [error,setError] = useState('');
  const [mensaje,setMensaje] = useState('');
  const [busqueda,setBusqueda] = useState('');
  const [fila,setFila] = useState<PrevisualizacionPlanilla|null>(null);
  const [form,setForm] = useState<Formulario>(vacio);
  const [ayuda,setAyuda]=useState<Bases>(basesVacias);
  const [contratos,setContratos]=useState<ContratoHorario[]>([]);
  const [asistencias,setAsistencias]=useState<AsistenciaPlanilla[]>([]);
  const [incidencias,setIncidencias]=useState<IncidenciaPlanilla[]>([]);
  const [config,setConfig]=useState<ConfiguracionMes|null>(null);
  const [revisado,setRevisado]=useState(false);
  const [avanzado,setAvanzado]=useState(false);
  const [aviso,setAviso]=useState('');
  const [tramos,setTramos]=useState('');
  const solicitud = useRef(0);
  const cargar = async () => {
    const id=++solicitud.current;
    setCargando(true);setError('');setFuentes([]);setBorradores([]);setExiste(false);setFila(null);
    try {
      const [d,p,a,cfg]=await Promise.all([
        listarBorradoresMensuales(mes),listarPlanillas(),
        listarAsistenciaMensual(mes),obtenerParametrosMes(mes)
      ]);
      if(id!==solicitud.current)return;
      setFuentes(d.fuentes);setBorradores(d.borradores);setExiste(d.periodoExiste);
      setContratos(p.contratos);setAsistencias(a.asistencias);setIncidencias(a.incidencias);setConfig(cfg);
    } catch(e) {if(id===solicitud.current)setError(errorTexto(e));}
    finally {if(id===solicitud.current)setCargando(false);}
  };
  useEffect(()=>{setMensaje('');if(permitido && mes)void cargar();return()=>{solicitud.current++;};},[mes,usuarioActual.id,permitido]);
  const guardado=(id:string)=>borradores.find(b=>b.contrato_id===id);
  const vigentes=borradores.filter(b=>fuentes.some(f=>f.contrato_id===b.contrato_id&&f.fuente.huella===b.fuente.huella));
  const desactualizados=borradores.length-vigentes.length;
  // Detecta bases faltantes y casos que requieren una revisión real.
  const observaciones=(f:PrevisualizacionPlanilla)=>{
    const q=f.fuente;
    const alertas:string[]=[];
    if(q.pendientes>0)alertas.push('Hay incidencias pendientes de resolución.');
    if(q.ausencias_sin_clasificar>0)alertas.push('Hay ausencias sin clasificar.');
    if(q.descansos_feriados_trabajados>0)alertas.push('Hay descansos o feriados trabajados.');
    if(q.jornadas_extensas>0)alertas.push('Hay jornadas efectivas superiores a 12 horas.');
    if(q.regimen_laboral!=='GENERAL'&&q.regimen_laboral!=='PEQUENA_EMPRESA')alertas.push('El régimen laboral requiere revisar las bases.');
    if(fuentes.filter(x=>x.colaborador_id===f.colaborador_id).length>1)alertas.push('Hay varios contratos del trabajador en el periodo.');
    const sinResolver=asistencias.some(a=>a.contrato_id===f.contrato_id&&a.tipo_dia==='LABORABLE'&&a.estado==='PRESENTE'&&
      Math.max(0,a.minutos_trabajados-a.minutos_programados)>
        incidencias.filter(i=>i.asistencia_id===a.id&&i.tipo==='HORAS_EXTRA'&&i.estado==='APROBADA').reduce((s,i)=>s+Number(i.minutos),0));
    if(sinResolver)alertas.push('Hay sobretiempo trabajado que aún no está aprobado.');
    return alertas;
  };

  async function calcular(f:PrevisualizacionPlanilla,bases:Bases,baseForm:Formulario){
    setRevisado(false);setError('');setTramos('');
    if(Object.values(bases).some(v=>!v.trim()||!Number.isFinite(Number(v)))){
      setAviso('Faltan bases de cálculo. Revisa únicamente los datos pendientes.');
      setAvanzado(true);return;
    }
    setGuardando(true);
    // No se permite conservar importes calculados con bases diferentes.
    setForm({...baseForm,ingreso_basico:'',ingreso_extra:'',descuento_asistencia:'',sustento:''});
    try{
      const r=await sugerirImportes(mes,f,Number(bases.dias),Number(bases.dia),Number(bases.hora),Number(bases.r1),Number(bases.r2));
      const sustento=`Cálculo provisional ${mes}. Días equivalentes: ${bases.dias}; valor día: ${bases.dia}; valor hora: ${bases.hora}; recargos: ${bases.r1}% y ${bases.r2}%; extras aprobadas: ${tiempo(f.fuente.minutos_extra_aprobados)}. Descuentos según asistencia e incidencias registradas.`;
      setForm({...baseForm,ingreso_basico:Number(r.ingreso_basico).toFixed(2),ingreso_extra:Number(r.ingreso_extra).toFixed(2),descuento_asistencia:Number(r.descuento_asistencia).toFixed(2),sustento});
      setTramos(`${Number(r.horas_primer_tramo).toFixed(2)} h con recargo de ${bases.r1}% y ${Number(r.horas_segundo_tramo).toFixed(2)} h con recargo de ${bases.r2}%.`);
      setAviso('Importes calculados. Verifica los conceptos y la cobertura de asistencia antes de guardar.');
    }catch(e){setError(errorTexto(e));setAvanzado(true);}
    finally{setGuardando(false);}
  }

  const iniciar=(f:PrevisualizacionPlanilla,recalcular=false)=>{
    const b=guardado(f.contrato_id);
    const coincide=b?.fuente.huella===f.fuente.huella;
    setFila(f);setError('');setMensaje('');setTramos('');setRevisado(false);setAvanzado(false);setAviso('');
    const q=f.fuente;
    const c=contratos.find(x=>x.id===f.contrato_id);
    const minutos=[...new Set(asistencias.filter(a=>a.contrato_id===f.contrato_id&&a.tipo_dia==='LABORABLE'&&a.minutos_programados>0).map(a=>Number(a.minutos_programados)))];
    // Se utiliza una jornada uniforme registrada o el turno configurado; no se presume 8 h.
    const jornada=minutos.length===1?minutos[0]:minutos.length===0?Number(c?.horario_minutos||0):0;
    const [y,m]=mes.split('-').map(Number);
    const mesCompleto=q.inicio===mes+'-01'&&q.dias_calendario===new Date(y,m,0).getDate();
    const dias=mesCompleto?30:Math.min(30,Number(q.dias_calendario));
    const familiar=q.asignacion_familiar?(config?Number(config.parametros.asignacion):null):0;
    const dia=Number(q.sueldo_basico)/30;
    const bases:Bases={dias:String(dias),dia:String(dia),hora:jornada>0&&familiar!==null?String((Number(q.sueldo_basico)+familiar)/30/(jornada/60)):'',r1:'25',r2:'35'};
    setAyuda(bases);
    if(coincide&&b&&!recalcular){
      setForm({ingreso_basico:String(b.ingreso_basico),ingreso_extra:String(b.ingreso_extra),bonificaciones:String(b.bonificaciones),descuento_asistencia:String(b.descuento_asistencia),sustento:b.sustento});
      setAviso('Se muestran los importes guardados. Puedes recalcularlos si lo necesitas.');
      return;
    }
    // No se elimina una bonificación que ya se había registrado.
    const inicial:Formulario={...vacio,bonificaciones:b?String(b.bonificaciones):familiar===null?'':familiar.toFixed(2)};
    setForm(inicial);
    const alertas=observaciones(f);
    if(minutos.length>1)alertas.push('Hay jornadas programadas diferentes.');
    if(!jornada)alertas.push('Falta configurar una jornada diaria uniforme.');
    if(familiar===null)alertas.push('Falta configurar la asignación familiar del periodo.');
    if(alertas.length){setAviso(alertas.join(' '));setAvanzado(true);return;}
    void calcular(f,bases,inicial);
  };
  const importes = Object.fromEntries(campos.map(([k])=>[k,Number(form[k])])) as Record<CampoImporte,number>;
  const bruto=importes.ingreso_basico+importes.ingreso_extra+importes.bonificaciones;
  const subtotal=bruto-importes.descuento_asistencia;
  const valido=campos.every(([k])=>form[k].trim()!==''&&/^\d+(\.\d{1,2})?$/.test(form[k])&&Number.isFinite(importes[k])&&importes[k]>=0&&importes[k]<=9999999999.99)&&subtotal>=0&&form.sustento.trim().length>0&&form.sustento.length<=500&&(!fila||fila.fuente.minutos_extra_aprobados>0||importes.ingreso_extra===0);
  async function sugerir(e:React.FormEvent){
    e.preventDefault();if(!fila||guardando||cargando)return;
    const alertas=observaciones(fila);
    if(alertas.length){setAviso(alertas.join(' ')+' Resuelve las incidencias o utiliza los importes manuales con sustento.');return;}
    await calcular(fila,ayuda,form);
  }
  function editarImporte(k:CampoImporte,v:string){
    setForm(f=>({...f,[k]:v,sustento:''}));setRevisado(false);
  }
  function editarBase(k:keyof Bases,v:string){
    setAyuda(a=>({...a,[k]:v}));setRevisado(false);setTramos('');
    setForm(f=>({...f,ingreso_basico:'',ingreso_extra:'',descuento_asistencia:'',sustento:''}));
  }
  async function guardar(e:React.FormEvent) {
    e.preventDefault();if(!fila||!valido||!revisado||guardando||cargando)return;
    if(guardado(fila.contrato_id)&&!window.confirm('Se actualizará el borrador existente. ¿Continuar?'))return;
    setGuardando(true);setError('');setMensaje('');
    try {
      const datos:ImportesBorradorPlanilla={...importes,sustento:form.sustento.trim()};
      await guardarBorradorMensual(mes,fila,datos);
      await cargar();setMensaje('Borrador guardado. No constituye una planilla aprobada ni un pago.');
    } catch(e){setError(errorTexto(e));}
    finally{setGuardando(false);}
  }
  if(!permitido)return <div className={panel}>Acceso no autorizado.</div>;
  return <div className="space-y-5">
    <section className={panel}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">Procesamiento mensual</h2><p className="text-xs text-stone-500">Borradores de remuneraciones vinculados a contratos y asistencias.</p></div><button type="button" className={secundario} disabled={cargando||guardando||!mes} onClick={()=>{setMensaje('');void cargar();}}><RefreshCw className="mr-2 inline h-4 w-4"/>Actualizar</button></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Periodo mensual<input type="month" className={campo} value={mes} max={mesActual()} disabled={guardando||cargando} onChange={e=>{if(e.target.value)setMes(e.target.value);}}/></label><label className="text-sm">Buscar colaborador<input className={campo} value={busqueda} onChange={e=>setBusqueda(e.target.value)} placeholder="Nombre del colaborador"/></label></div>
      <p className="mt-3 text-xs text-stone-500">{existe?'Periodo con borradores registrados.':'El periodo se crea al guardar el primer borrador.'} Cálculo provisional antes de descuentos legales.</p>
    </section>
    {error&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {mensaje&&<div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{mensaje}</div>}
    <div className="grid gap-4 sm:grid-cols-3">{[{label:'Contratos del periodo',valor:fuentes.length,Icon:ClipboardList},{label:'Borradores actualizados',valor:vigentes.length,Icon:ClipboardList},{label:'Subtotal revisado (no neto)',valor:soles(vigentes.reduce((s,b)=>s+Number(b.subtotal_antes_descuentos_legales),0)),Icon:Wallet}].map(({label,valor,Icon})=><div key={label} className={panel}><Icon className="mb-3 h-5 w-5 text-[#197348]"/><p className="text-xs text-stone-500">{label}</p><p className="mt-2 text-2xl font-bold">{cargando?'—':valor}</p></div>)}</div>
    {desactualizados>0&&<div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mr-2 inline h-4 w-4"/>{desactualizados} borrador(es) con fuentes modificadas. Se excluyen del subtotal hasta su revisión.</div>}
    <section className={panel}><h3 className="mb-3 font-semibold">Personal del periodo</h3>{cargando?<p>Cargando...</p>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Colaborador / contrato','Básico contractual','Días calendario / jornadas registradas','Extra aprobada','Estado','Subtotal','Acción'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>
    {fuentes.filter(f=>f.nombre.toLowerCase().includes(busqueda.toLowerCase())).map(f=>{const b=guardado(f.contrato_id);const actual=b?.fuente.huella===f.fuente.huella;return <tr key={f.contrato_id} className="border-b border-stone-100"><td className="p-3 font-medium">{f.nombre}<p className="text-xs text-stone-500">{f.fuente.inicio} — {f.fuente.fin}</p></td><td className="p-3">{soles(f.fuente.sueldo_basico)}</td><td className="p-3">{f.fuente.dias_calendario} / {f.fuente.jornadas}</td><td className="p-3">{tiempo(f.fuente.minutos_extra_aprobados)}</td><td className="p-3">{b?(actual?'Borrador':'Por actualizar'):'Sin borrador'}</td><td className="p-3">{actual&&b?soles(b.subtotal_antes_descuentos_legales):'—'}</td><td className="p-3"><button className={secundario} type="button" disabled={guardando} onClick={()=>iniciar(f)}>{b?'Revisar':'Calcular'}</button></td></tr>;})}
    </tbody></table>{fuentes.length===0&&<p className="py-4 text-sm text-stone-500">No hay contratos para el periodo seleccionado.</p>}{borradores.filter(b=>!fuentes.some(f=>f.contrato_id===b.contrato_id)).map(b=><p key={b.id} className="mt-2 text-sm text-amber-800">Existe un borrador histórico sin contrato vigente en este mes (ID {b.id}). Requiere revisión administrativa; no se incluye en el subtotal.</p>)}</div>}</section>
    {fila&&<section className={panel}><h3 className="font-semibold">Revisar borrador: {fila.nombre}</h3><p className="mb-4 text-xs text-stone-500">{fila.fuente.inicio} — {fila.fuente.fin} · {fila.fuente.regimen_laboral} · {fila.fuente.regimen_pensionario}{fila.fuente.afp?` / ${fila.fuente.afp}`:''}</p>
      <div className="grid gap-3 sm:grid-cols-3 text-sm">{[['Básico mensual contractual',soles(fila.fuente.sueldo_basico)],['Jornadas registradas',fila.fuente.jornadas],['Presentes / ausentes',`${fila.fuente.presentes} / ${fila.fuente.ausentes}`],['Tiempo trabajado',tiempo(fila.fuente.minutos_trabajados)],['Tardanzas',tiempo(fila.fuente.minutos_tardanza)],['Sobretiempo aprobado',tiempo(fila.fuente.minutos_extra_aprobados)],['Ausencias sin goce aprobadas',tiempo(fila.fuente.minutos_ausencia_sin_goce)],['Incidencias pendientes',fila.fuente.pendientes],['Ausencias sin clasificar',fila.fuente.ausencias_sin_clasificar],['Descansos / feriados trabajados',fila.fuente.descansos_feriados_trabajados],['Jornadas mayores de 12 h (revisar)',fila.fuente.jornadas_extensas],['Asignación familiar contractual',fila.fuente.asignacion_familiar?'Por verificar':'No marcada']].map(([k,v])=><div key={k} className="rounded-xl border border-stone-200 p-3"><p className="text-xs text-stone-500">{k}</p><p className="font-semibold">{v}</p></div>)}</div>
      {fila.fuente.fin>=hoy()&&<p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Periodo en curso: los días contractuales sugeridos representan una proyección, no asistencia certificada.</p>}
      {observaciones(fila).length>0&&<p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{observaciones(fila).join(' ')}</p>}
      {aviso&&<p role="status" className="mt-4 text-sm text-stone-600">{aviso}</p>}
      {guardando&&<p className="mt-3 text-sm text-stone-500">Procesando...</p>}
      <div className="my-4 grid gap-3 sm:grid-cols-3">
        {[["Días remunerables sugeridos",ayuda.dias],["Valor día",ayuda.dia?soles(Number(ayuda.dia)):'Pendiente'],["Valor hora",ayuda.hora?soles(Number(ayuda.hora)):'Pendiente']].map(([k,v])=><div key={k} className="rounded-xl border border-stone-200 p-3"><p className="text-xs text-stone-500">{k}</p><strong>{v}</strong></div>)}
      </div>
      {tramos&&<p className="mb-3 text-sm text-emerald-800">{tramos}</p>}
      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" className={secundario} disabled={guardando||cargando} onClick={()=>iniciar(fila,true)}>Recalcular desde registros</button>
        <button type="button" className={secundario} disabled={guardando} onClick={()=>setAvanzado(x=>!x)}>{avanzado?'Ocultar ajustes':'Ajustes excepcionales'}</button>
      </div>
      {avanzado&&<form className="mb-5 space-y-3 rounded-xl border border-stone-200 p-4" onSubmit={sugerir}>
        <h4 className="font-semibold">Bases del cálculo</h4>
        <p className="text-xs text-stone-500">Ajusta solo si corresponde. El valor hora debe incluir los conceptos ordinarios computables que apliquen.</p>
        <div className="grid gap-3 sm:grid-cols-3">{([['dias','Días equivalentes antes de faltas'],['dia','Valor día (S/)'],['hora','Valor hora (S/)'],['r1','Recargo primeras 2 h (%)'],['r2','Recargo horas siguientes (%)']] as const).map(([k,label])=><label className="text-sm" key={k}>{label}<input className={campo} type="number" step="any" min={k==='r1'?25:k==='r2'?35:k==='hora'?0.0001:0} max={k==='dias'?31:k==='r1'||k==='r2'?1000:1000000} required disabled={guardando} value={ayuda[k]} onChange={e=>editarBase(k,e.target.value)}/></label>)}</div>
        <button className={secundario} disabled={guardando||cargando}>Calcular con estas bases</button>
      </form>}
      <form className="space-y-4" onSubmit={guardar}>
        <div className="grid gap-3 sm:grid-cols-2">{campos.map(([k,label])=><label key={k} className="text-sm">{label} (S/)<input className={`${campo} ${!avanzado&&k!=='bonificaciones'?'bg-stone-50':''}`} type="number" step="0.01" min="0" max="9999999999.99" required disabled={guardando} readOnly={!avanzado&&k!=='bonificaciones'} value={form[k]} onChange={e=>editarImporte(k,e.target.value)}/></label>)}</div>
        <label className="block text-sm">Sustento de los importes<textarea className={campo} required maxLength={500} rows={2} disabled={guardando} readOnly={!avanzado&&!!form.sustento} value={form.sustento} placeholder="Justifica los ajustes manuales cuando corresponda" onChange={e=>{setForm(f=>({...f,sustento:e.target.value}));setRevisado(false);}}/></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={guardando||!valido} checked={revisado} onChange={e=>setRevisado(e.target.checked)}/>Confirmo los días remunerables, la cobertura de asistencia, las bases y las bonificaciones; el cálculo sigue siendo provisional.</label>
      {!valido&&<div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p className="font-semibold">Antes de guardar:</p>{campos.filter(([k])=>!form[k].trim()||!/^\d+(\.\d{1,2})?$/.test(form[k])||!Number.isFinite(importes[k])||importes[k]<0||importes[k]>9999999999.99).map(([k,t])=><p key={k}>• {t}: ingresa un importe válido (0 si no aplica).</p>)}{fila.fuente.minutos_extra_aprobados===0&&importes.ingreso_extra!==0&&<p>• Horas extras: no existen horas aprobadas en este periodo.</p>}{subtotal<0&&<p>• Los descuentos de asistencia exceden los ingresos.</p>}{!form.sustento.trim()&&<p>• Completa el sustento.</p>}</div>}
      <div className="rounded-xl border border-stone-200 p-3 text-sm"><p>Ingresos: <strong>{valido?soles(bruto):'—'}</strong></p><p>Subtotal antes de descuentos legales: <strong>{valido?soles(subtotal):'—'}</strong></p></div><div className="flex justify-end gap-2"><button type="button" className={secundario} disabled={guardando} onClick={()=>setFila(null)}>Cancelar</button><button className={boton} disabled={!valido||!revisado||guardando||cargando}>{guardando?'Guardando...':'Guardar borrador'}</button></div></form>
    </section>}
  </div>;
};
