import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Wallet, ClipboardList, AlertTriangle } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import type { PrevisualizacionPlanilla, DetalleBorradorPlanilla, ImportesBorradorPlanilla } from '../types/planillas';
import { guardarBorradorMensual, listarBorradoresMensuales, sugerirImportes } from '../lib/planillas';
import { formatearSoles } from '../utils/erpRules';

const panel = 'rounded-2xl border border-stone-200 bg-white p-5 shadow-sm';
const campo = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900';
const boton = 'rounded-xl bg-[#197348] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secundario = 'rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-700 disabled:opacity-50';
const mesActual = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima'}).format(new Date()).slice(0,7);
const soles = (v:number) => formatearSoles(Number(v));
const tiempo = (v:number) => `${(v/60).toLocaleString('es-PE',{maximumFractionDigits:2})} h`;
const campos = [ ['ingreso_basico','Básico devengado'], ['ingreso_extra','Importe de horas extras'], ['bonificaciones','Otros ingresos y bonificaciones'], ['descuento_asistencia','Descuentos de asistencia'] ] as const;
type CampoImporte = typeof campos[number][0];
type Formulario = Record<CampoImporte,string> & { sustento:string };
const vacio:Formulario = {ingreso_basico:'',ingreso_extra:'',bonificaciones:'',descuento_asistencia:'',sustento:''};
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
  const [ayuda,setAyuda]=useState({dias:'',dia:'',hora:'',r1:'25',r2:'35'});
  const [tramos,setTramos]=useState('');
  const solicitud = useRef(0);
  const cargar = async () => {
    const id=++solicitud.current;
    setCargando(true);setError('');setFuentes([]);setBorradores([]);setExiste(false);setFila(null);
    try {
      const d=await listarBorradoresMensuales(mes);
      if(id!==solicitud.current)return;
      setFuentes(d.fuentes);setBorradores(d.borradores);setExiste(d.periodoExiste);
    } catch(e) {if(id===solicitud.current)setError(errorTexto(e));}
    finally {if(id===solicitud.current)setCargando(false);}
  };
  useEffect(()=>{setMensaje('');if(permitido && mes)void cargar();return()=>{solicitud.current++;};},[mes,usuarioActual.id,permitido]);
  const guardado=(id:string)=>borradores.find(b=>b.contrato_id===id);
  const vigentes=borradores.filter(b=>fuentes.some(f=>f.contrato_id===b.contrato_id&&f.fuente.huella===b.fuente.huella));
  const desactualizados=borradores.length-vigentes.length;
  const iniciar=(f:PrevisualizacionPlanilla)=>{
    const b=guardado(f.contrato_id);
    const coincide=b?.fuente.huella===f.fuente.huella;
    setFila(f);setError('');setMensaje('');setAyuda({dias:'',dia:'',hora:'',r1:'25',r2:'35'});setTramos('');
    setForm(coincide&&b?{ingreso_basico:String(b.ingreso_basico),ingreso_extra:String(b.ingreso_extra),bonificaciones:String(b.bonificaciones),descuento_asistencia:String(b.descuento_asistencia),sustento:b.sustento}:{...vacio});
  };
  const importes = Object.fromEntries(campos.map(([k])=>[k,Number(form[k])])) as Record<CampoImporte,number>;
  const bruto=importes.ingreso_basico+importes.ingreso_extra+importes.bonificaciones;
  const subtotal=bruto-importes.descuento_asistencia;
  const valido=campos.every(([k])=>form[k].trim()!==''&&/^\d+(\.\d{1,2})?$/.test(form[k])&&Number.isFinite(importes[k])&&importes[k]>=0&&importes[k]<=9999999999.99)&&subtotal>=0&&form.sustento.trim().length>0&&form.sustento.length<=500&&(!fila||fila.fuente.minutos_extra_aprobados>0||importes.ingreso_extra===0);
  async function sugerir(e:React.FormEvent) {
    e.preventDefault();if(!fila||guardando||cargando)return;
    if(Object.values(ayuda).some(v=>!v.trim()||!Number.isFinite(Number(v)))){setError('Completa todos los datos del asistente.');return;}
    setGuardando(true);setError('');setTramos('');
    try{const r=await sugerirImportes(mes,fila,Number(ayuda.dias),Number(ayuda.dia),Number(ayuda.hora),Number(ayuda.r1),Number(ayuda.r2));
      setForm(f=>({...f,ingreso_basico:Number(r.ingreso_basico).toFixed(2),ingreso_extra:Number(r.ingreso_extra).toFixed(2),descuento_asistencia:Number(r.descuento_asistencia).toFixed(2)}));
      setTramos(`Importes sugeridos: ${Number(r.horas_primer_tramo).toFixed(2)} h del primer tramo y ${Number(r.horas_segundo_tramo).toFixed(2)} h del segundo tramo. Revisa antes de guardar.`);
    }catch(e){setError(errorTexto(e));}finally{setGuardando(false);}
  }
  async function guardar(e:React.FormEvent) {
    e.preventDefault();if(!fila||!valido||guardando||cargando)return;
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
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Periodo mensual<input type="month" className={campo} value={mes} max={mesActual()} disabled={guardando} onChange={e=>setMes(e.target.value)}/></label><label className="text-sm">Buscar colaborador<input className={campo} value={busqueda} onChange={e=>setBusqueda(e.target.value)} placeholder="Nombre del colaborador"/></label></div>
      <p className="mt-3 text-xs text-stone-500">{existe?'Periodo con borradores registrados.':'El periodo se crea al guardar el primer borrador.'} Los días calendario no son días remunerados. No se calculan AFP, ONP, EsSalud, renta ni beneficios en esta fase.</p>
    </section>
    {error&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {mensaje&&<div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{mensaje}</div>}
    <div className="grid gap-4 sm:grid-cols-3">{[{label:'Contratos del periodo',valor:fuentes.length,Icon:ClipboardList},{label:'Borradores actualizados',valor:vigentes.length,Icon:ClipboardList},{label:'Subtotal revisado (no neto)',valor:soles(vigentes.reduce((s,b)=>s+Number(b.subtotal_antes_descuentos_legales),0)),Icon:Wallet}].map(({label,valor,Icon})=><div key={label} className={panel}><Icon className="mb-3 h-5 w-5 text-[#197348]"/><p className="text-xs text-stone-500">{label}</p><p className="mt-2 text-2xl font-bold">{cargando?'—':valor}</p></div>)}</div>
    {desactualizados>0&&<div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mr-2 inline h-4 w-4"/>{desactualizados} borrador(es) con fuentes modificadas. Se excluyen del subtotal hasta su revisión.</div>}
    <section className={panel}><h3 className="mb-3 font-semibold">Personal del periodo</h3>{cargando?<p>Cargando...</p>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Colaborador / contrato','Básico contractual','Días calendario / jornadas registradas','Extra aprobada','Estado','Subtotal','Acción'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>
    {fuentes.filter(f=>f.nombre.toLowerCase().includes(busqueda.toLowerCase())).map(f=>{const b=guardado(f.contrato_id);const actual=b?.fuente.huella===f.fuente.huella;return <tr key={f.contrato_id} className="border-b border-stone-100"><td className="p-3 font-medium">{f.nombre}<p className="text-xs text-stone-500">{f.fuente.inicio} — {f.fuente.fin}</p></td><td className="p-3">{soles(f.fuente.sueldo_basico)}</td><td className="p-3">{f.fuente.dias_calendario} / {f.fuente.jornadas}</td><td className="p-3">{tiempo(f.fuente.minutos_extra_aprobados)}</td><td className="p-3">{b?(actual?'Borrador':'Por actualizar'):'Sin borrador'}</td><td className="p-3">{actual&&b?soles(b.subtotal_antes_descuentos_legales):'—'}</td><td className="p-3"><button className={secundario} type="button" disabled={guardando} onClick={()=>iniciar(f)}>{b?'Revisar':'Preparar'}</button></td></tr>;})}
    </tbody></table>{fuentes.length===0&&<p className="py-4 text-sm text-stone-500">No hay contratos para el periodo seleccionado.</p>}{borradores.filter(b=>!fuentes.some(f=>f.contrato_id===b.contrato_id)).map(b=><p key={b.id} className="mt-2 text-sm text-amber-800">Existe un borrador histórico sin contrato vigente en este mes (ID {b.id}). Requiere revisión administrativa; no se incluye en el subtotal.</p>)}</div>}</section>
    {fila&&<section className={panel}><h3 className="font-semibold">Revisar borrador: {fila.nombre}</h3><p className="mb-4 text-xs text-stone-500">{fila.fuente.inicio} — {fila.fuente.fin} · {fila.fuente.regimen_laboral} · {fila.fuente.regimen_pensionario}{fila.fuente.afp?` / ${fila.fuente.afp}`:''}</p>
      <div className="grid gap-3 sm:grid-cols-3 text-sm">{[['Básico mensual contractual',soles(fila.fuente.sueldo_basico)],['Jornadas registradas',fila.fuente.jornadas],['Presentes / ausentes',`${fila.fuente.presentes} / ${fila.fuente.ausentes}`],['Tiempo trabajado',tiempo(fila.fuente.minutos_trabajados)],['Tardanzas',tiempo(fila.fuente.minutos_tardanza)],['Sobretiempo aprobado',tiempo(fila.fuente.minutos_extra_aprobados)],['Ausencias sin goce aprobadas',tiempo(fila.fuente.minutos_ausencia_sin_goce)],['Incidencias pendientes',fila.fuente.pendientes],['Ausencias sin clasificar',fila.fuente.ausencias_sin_clasificar],['Descansos / feriados trabajados',fila.fuente.descansos_feriados_trabajados],['Jornadas mayores de 12 h (revisar)',fila.fuente.jornadas_extensas],['Asignación familiar contractual',fila.fuente.asignacion_familiar?'Por verificar':'No marcada']].map(([k,v])=><div key={k} className="rounded-xl border border-stone-200 p-3"><p className="text-xs text-stone-500">{k}</p><p className="font-semibold">{v}</p></div>)}</div>
      <p className="my-4 text-sm text-amber-800">Ingresa importes revisados por Finanzas. Puedes utilizar el asistente para sugerir importes con bases verificadas. No se presumen días pagados ni se liquidan aquí los descuentos legales. Verifica jornadas extensas, incidencias pendientes, feriados y registros faltantes.</p>
      <form className="mb-5 space-y-3 rounded-xl border border-stone-200 p-4" onSubmit={sugerir}><h4 className="font-semibold">Asistente de importes</h4><p className="text-xs text-stone-500">Confirma días equivalentes antes de descuentos de asistencia, valor día y valor hora aplicables. No descuentes faltas dos veces. Para jornadas con bases horarias distintas o reglas especiales, ingresa los importes revisados manualmente.</p><div className="grid gap-3 sm:grid-cols-3">{([['dias','Días equivalentes (antes de faltas)'],['dia','Valor día (S/)'],['hora','Valor hora (S/)'],['r1','Recargo primeras 2 h (%)'],['r2','Recargo horas siguientes (%)']] as const).map(([k,label])=><label className="text-sm" key={k}>{label}<input className={campo} type="number" step="any" min={k==='r1'?25:k==='r2'?35:k==='hora'?0.0001:0} max={k==='dias'?31:k==='r1'||k==='r2'?1000:1000000} required disabled={guardando} value={ayuda[k]} onChange={e=>setAyuda(a=>({...a,[k]:e.target.value}))}/></label>)}</div><button className={secundario} disabled={guardando||cargando}>Sugerir importes</button>{tramos&&<p className="text-sm text-emerald-800">{tramos}</p>}</form>
      <form className="space-y-4" onSubmit={guardar}><div className="grid gap-3 sm:grid-cols-2">{campos.map(([k,label])=><label key={k} className="text-sm">{label} (S/)<input className={campo} type="number" step="0.01" min="0" max="9999999999.99" required disabled={guardando} value={form[k]} onChange={e=>setForm(f=>({...f,[k]:e.target.value}))}/></label>)}</div><label className="block text-sm">Sustento de los importes (sin diagnósticos ni datos sensibles)<textarea className={campo} required maxLength={500} rows={3} disabled={guardando} value={form.sustento} onChange={e=>setForm(f=>({...f,sustento:e.target.value}))}/></label>
      {!valido&&<div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p className="font-semibold">Antes de guardar:</p>{campos.filter(([k])=>!form[k].trim()||!/^\d+(\.\d{1,2})?$/.test(form[k])||!Number.isFinite(importes[k])||importes[k]<0||importes[k]>9999999999.99).map(([k,t])=><p key={k}>• {t}: ingresa un importe válido (0 si no aplica).</p>)}{fila.fuente.minutos_extra_aprobados===0&&importes.ingreso_extra!==0&&<p>• Horas extras: no existen horas aprobadas en este periodo.</p>}{subtotal<0&&<p>• Los descuentos de asistencia exceden los ingresos.</p>}{!form.sustento.trim()&&<p>• Completa el sustento.</p>}</div>}
      <div className="rounded-xl border border-stone-200 p-3 text-sm"><p>Ingresos: <strong>{valido?soles(bruto):'—'}</strong></p><p>Subtotal antes de descuentos legales: <strong>{valido?soles(subtotal):'—'}</strong></p></div><div className="flex justify-end gap-2"><button type="button" className={secundario} disabled={guardando} onClick={()=>setFila(null)}>Cancelar</button><button className={boton} disabled={!valido||guardando||cargando}>{guardando?'Guardando...':'Guardar borrador'}</button></div></form>
    </section>}
  </div>;
};
