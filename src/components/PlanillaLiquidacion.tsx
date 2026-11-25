import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import type { DetalleBorradorPlanilla, PrevisualizacionPlanilla, ParametrosLiquidacion, ResultadoLiquidacion, LiquidacionPlanilla } from '../types/planillas';
import { calcularLiquidacion, listarBorradoresMensuales, listarLiquidaciones } from '../lib/planillas';
import { obtenerParametrosMes } from '../lib/planillaAutomatica';
import { formatearSoles } from '../utils/erpRules';

const panel='rounded-2xl border border-stone-200 bg-white p-5 shadow-sm';
const campo='w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900';
const boton='rounded-xl bg-[#197348] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secundario='rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-700 disabled:opacity-50';
const actual=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima'}).format(new Date()).slice(0,7);
const soles=(v:number)=>formatearSoles(Number(v));
const campos=[['base_pension','Base pensionaria (S/)'],['tasa_pension','Tasa pensionaria (%)'],['base_seguro','Base del seguro AFP, con tope verificado (S/)'],['tasa_seguro','Prima del seguro AFP (%)'],['tasa_comision','Comisión sobre flujo (%)'],['base_essalud','Base EsSalud, mínimo aplicable verificado (S/)'],['tasa_essalud','Tasa EsSalud (%)'],['quinta_categoria','Retención de quinta categoría revisada (S/)'],['otros_descuentos','Otros descuentos (S/)'],['otros_aportes','Otros aportes del empleador (S/)']] as const;
type Numerico=typeof campos[number][0];
type Form=Record<Numerico,string>&{modalidad:ParametrosLiquidacion['modalidad'];sustento:string;verificado:boolean};
const msg=(e:unknown)=>e instanceof Error?e.message:'No se pudo completar la operación.';
function inicial(f:PrevisualizacionPlanilla,b:DetalleBorradorPlanilla,l?:LiquidacionPlanilla):Form {
  const afp=f.fuente.regimen_pensionario==='AFP';
  if(l){const p=l.parametros;return {...Object.fromEntries(campos.map(([k])=>[k,String(p[k])])) as Record<Numerico,string>,modalidad:p.modalidad,sustento:p.sustento,verificado:false};}
  return {base_pension:'',tasa_pension:afp?'10':'13',base_seguro:afp?'':'0',tasa_seguro:afp?'':'0',tasa_comision:afp?'':'0',base_essalud:'',tasa_essalud:'9',quinta_categoria:'',otros_descuentos:'',otros_aportes:'',modalidad:afp?'FLUJO':'NO_APLICA',sustento:'',verificado:false};
}
export function PlanillaLiquidacion({usuarioActual}:{usuarioActual:PerfilUsuario}) {
  const permitido=usuarioActual.activo&&usuarioActual.roles.some(r=>r==='gerente_general'||r==='gerente_finanzas');
  const [mes,setMes]=useState(actual);const [versionParametros,setVersionParametros]=useState<string|null>(null);const [fuentes,setFuentes]=useState<PrevisualizacionPlanilla[]>([]);
  const [borradores,setBorradores]=useState<DetalleBorradorPlanilla[]>([]);const [liquidaciones,setLiquidaciones]=useState<LiquidacionPlanilla[]>([]);
  const [seleccion,setSeleccion]=useState('');const [form,setForm]=useState<Form|null>(null);const [resultado,setResultado]=useState<ResultadoLiquidacion|null>(null);
  const [cargando,setCargando]=useState(true);const [ocupado,setOcupado]=useState(false);const [error,setError]=useState('');const [mensaje,setMensaje]=useState('');
  const solicitud=useRef(0);
  async function cargar(){const id=++solicitud.current;setCargando(true);setError('');setSeleccion('');setForm(null);setResultado(null);setFuentes([]);setBorradores([]);setLiquidaciones([]);
    try{const [d,cfg]=await Promise.all([listarBorradoresMensuales(mes),obtenerParametrosMes(mes)]);const l=await listarLiquidaciones(d.borradores.map(b=>b.id));if(id!==solicitud.current)return;setVersionParametros(cfg?.actualizado_en||null);setFuentes(d.fuentes);setBorradores(d.borradores);setLiquidaciones(l);}
    catch(e){if(id===solicitud.current)setError(msg(e));}finally{if(id===solicitud.current)setCargando(false);}}
  useEffect(()=>{setMensaje('');if(permitido&&mes)void cargar();return()=>{solicitud.current++;};},[mes,usuarioActual.id,permitido]);
  const b=borradores.find(x=>x.id===seleccion);const f=fuentes.find(x=>x.contrato_id===b?.contrato_id);
  const vigente=(d:DetalleBorradorPlanilla)=>fuentes.some(x=>x.contrato_id===d.contrato_id&&x.fuente.huella===d.fuente.huella);
  const guardada=(d:DetalleBorradorPlanilla)=>liquidaciones.find(l=>l.detalle_id===d.id);
  const actualizada=(d:DetalleBorradorPlanilla,l:LiquidacionPlanilla|undefined)=>{if(!l||!vigente(d)||l.borrador_actualizado_en!==d.actualizado_en)return false;const version=(l.parametros as unknown as Record<string,unknown>).parametros_mes_actualizado_en;return !version||version===versionParametros;};
  function abrir(d:DetalleBorradorPlanilla){const fuente=fuentes.find(x=>x.contrato_id===d.contrato_id);if(!fuente||!vigente(d))return;setSeleccion(d.id);setForm(inicial(fuente,d,actualizada(d,guardada(d))?guardada(d):undefined));setResultado(null);setError('');setMensaje('');}
  function cambiar<K extends keyof Form>(k:K,v:Form[K]){setForm(old=>old?{...old,[k]:v,...(k==='modalidad'&&v==='SALDO'?{tasa_comision:'0'}:{})}:old);setResultado(null);setMensaje('');}
  const afp=f?.fuente.regimen_pensionario==='AFP';
  const valido=!!form&&form.verificado&&form.sustento.trim().length>0&&campos.every(([k])=>form[k].trim()!==''&&/^\d+(\.\d{1,4})?$/.test(form[k])&&Number.isFinite(Number(form[k])));
  async function procesar(guardar:boolean){if(!b||!form||!valido||ocupado||cargando||!vigente(b)||(guardar&&!resultado))return;setOcupado(true);setError('');setMensaje('');
    try{const p:ParametrosLiquidacion={...Object.fromEntries(campos.map(([k])=>[k,Number(form[k])])) as Record<Numerico,number>,modalidad:form.modalidad,verificado:form.verificado,sustento:form.sustento.trim()};
      const r=await calcularLiquidacion(b.id,p,guardar,guardar?resultado!.huella:null);setResultado(r);
      if(guardar){setLiquidaciones(await listarLiquidaciones(borradores.map(x=>x.id)));setMensaje('Liquidación provisional guardada. No constituye aprobación ni pago.');}}
    catch(e){setError(msg(e));setResultado(null);}finally{setOcupado(false);}}
  if(!permitido)return <div className={panel}>Acceso no autorizado.</div>;
  return <div className="space-y-5">
    <section className={panel}><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">Descuentos y aportes</h2><p className="text-xs text-stone-500">Cálculo provisional desde el borrador mensual revisado. No es una planilla aprobada.</p></div><button className={secundario} disabled={ocupado||cargando||!mes} onClick={()=>void cargar()}><RefreshCw className="mr-2 inline h-4 w-4"/>Actualizar</button></div><label className="mt-3 block max-w-sm text-sm">Periodo mensual<input type="month" className={campo} value={mes} max={actual()} disabled={ocupado} onChange={e=>setMes(e.target.value)}/></label><p className="mt-3 text-xs text-stone-500">Las tasas sugeridas deben verificarse para el periodo. La base EsSalud puede requerir un mínimo; el seguro AFP puede estar sujeto a tope. Los importes de renta y demás conceptos se revisan por separado.</p></section>
    {error&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}{mensaje&&<div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{mensaje}</div>}
    <section className={panel}><h3 className="mb-3 font-semibold">Borradores del periodo</h3>{cargando?<p>Cargando...</p>:<><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Colaborador','Subtotal','Estado','Neto provisional','Acción'].map(x=><th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{borradores.map(d=>{const l=guardada(d);const ok=actualizada(d,l);return <tr key={d.id} className="border-b border-stone-100"><td className="p-3">{fuentes.find(x=>x.contrato_id===d.contrato_id)?.nombre||'Contrato histórico'}</td><td className="p-3">{soles(d.subtotal_antes_descuentos_legales)}</td><td className="p-3">{!vigente(d)?'Borrador desactualizado':ok?'Calculado provisional':l?'Recalcular':'Sin cálculo'}</td><td className="p-3">{ok&&l?soles(l.resultado.neto):'—'}</td><td className="p-3"><button className={secundario} disabled={ocupado||!vigente(d)} onClick={()=>abrir(d)}>Revisar y calcular</button></td></tr>;})}</tbody></table></div>{!borradores.length&&<p className="py-4 text-sm text-stone-500">Guarda primero un borrador en Planillas mensuales.</p>}</>}</section>
    {form&&f&&b&&<section className={panel}><h3 className="font-semibold">Liquidación: {f.nombre}</h3><p className="mb-3 text-xs text-stone-500">{f.fuente.regimen_pensionario} {f.fuente.afp||''} · Subtotal revisado: {soles(b.subtotal_antes_descuentos_legales)}</p><p className="mb-4 text-sm text-amber-800">Completa todas las bases e importes; escribe 0 únicamente cuando se haya verificado que no aplica. Si existen jornadas extensas o incidencias pendientes, el servidor bloqueará el cálculo.</p>
      <form className="space-y-4" onSubmit={e=>{e.preventDefault();void procesar(false);}}>{afp&&<label className="block text-sm">Modalidad de comisión AFP<select className={campo} disabled={ocupado} value={form.modalidad} onChange={e=>cambiar('modalidad',e.target.value as Form['modalidad'])}><option value="FLUJO">Sobre flujo</option><option value="SALDO">Sobre saldo</option></select></label>}
      <div className="grid gap-3 sm:grid-cols-2">{campos.filter(([k])=>afp||!['base_seguro','tasa_seguro','tasa_comision'].includes(k)).map(([k,label])=><label className="text-sm" key={k}>{label}<input className={campo} type="number" min="0" step="0.0001" max={k.startsWith('tasa_')?100:9999999999.99} required disabled={ocupado||(k==='tasa_comision'&&form.modalidad==='SALDO')} value={form[k]} onChange={e=>cambiar(k,e.target.value)}/></label>)}</div>
      <label className="block text-sm">Sustento y fuente de tasas, bases, topes y retenciones del mes<textarea className={campo} rows={3} required maxLength={500} disabled={ocupado} value={form.sustento} onChange={e=>cambiar('sustento',e.target.value)}/></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={form.verificado} disabled={ocupado} onChange={e=>cambiar('verificado',e.target.checked)}/>Confirmo que Finanzas verificó el mes, las jornadas, los conceptos afectos, las bases y las tasas aplicables.</label>
      <div className="flex justify-end gap-2"><button type="button" className={secundario} disabled={ocupado} onClick={()=>{setSeleccion('');setForm(null);setResultado(null);}}>Cancelar</button><button className={boton} disabled={!valido||ocupado}>{ocupado?'Procesando...':'Calcular'}</button></div></form>
      {resultado&&<div className="mt-5 space-y-3 border-t border-stone-200 pt-4"><div className="grid gap-3 sm:grid-cols-3">{([['Ingresos',resultado.ingresos],['Descuento asistencia',resultado.descuento_asistencia],['Subtotal',resultado.subtotal],['ONP / fondo AFP',resultado.pension],['Seguro AFP',resultado.seguro],['Comisión AFP',resultado.comision],['Quinta categoría',resultado.quinta_categoria],['Otros descuentos',resultado.otros_descuentos],['EsSalud (empleador)',resultado.essalud],['Otros aportes',resultado.otros_aportes],['Neto provisional',resultado.neto],['Costo laboral parcial',resultado.costo]] as [string,number][]).map(([k,v])=><div key={k} className="rounded-xl border border-stone-200 p-3"><p className="text-xs text-stone-500">{k}</p><p className="font-bold">{soles(v)}</p></div>)}</div><p className="text-xs text-stone-500">El costo mostrado no incluye provisiones de beneficios sociales aún no implementadas.</p><div className="flex justify-end"><button className={boton} type="button" disabled={ocupado||!valido} onClick={()=>void procesar(true)}>Guardar liquidación provisional</button></div></div>}
    </section>}
  </div>;
}
