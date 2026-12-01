import React, { useEffect, useRef, useState } from 'react';
import { EMPRESA, NOMBRE_REGIMEN } from '../config/empresa';
import { RefreshCw } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import type { ContratoPlanilla, DetalleBorradorPlanilla, PrevisualizacionPlanilla, ParametrosLiquidacion, ResultadoLiquidacion, LiquidacionPlanilla } from '../types/planillas';
import { AFP_PLANILLA } from '../types/planillas';
import type { ConfiguracionMes } from '../types/planillaAutomatica';
import { calcularLiquidacion, listarBorradoresMensuales, listarLiquidaciones, listarPlanillas } from '../lib/planillas';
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
type Form=Record<Numerico,string>&{modalidad:ParametrosLiquidacion['modalidad']|'';sustento:string;verificado:boolean};
const msg=(e:unknown)=>e instanceof Error?e.message:'No se pudo completar la operación.';
// Usa únicamente parámetros registrados para el mes seleccionado.
// Las bases comunes son sugerencias para el régimen general y la pequeña empresa, no para excepciones.
type ContratoConModalidad = ContratoPlanilla & { modalidad_afp?: 'FLUJO'|'SALDO'|null };
const numero=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&n>=0?String(n):'';
function comision(cfg:ConfiguracionMes|null,afp:string|null,modalidad:Form['modalidad']) {
  if(modalidad==='SALDO'||modalidad==='NO_APLICA')return '0';
  const clave=AFP_PLANILLA.find(a=>a===afp);
  return modalidad==='FLUJO'&&cfg&&clave?numero(cfg.parametros[clave]):'';
}
function inicial(f:PrevisualizacionPlanilla,b:DetalleBorradorPlanilla,cfg:ConfiguracionMes|null,c:ContratoConModalidad|undefined,l:LiquidacionPlanilla|undefined,automatico:boolean):Form {
  const afp=f.fuente.regimen_pensionario==='AFP';
  const onp=f.fuente.regimen_pensionario==='ONP';
  const p=l?.parametros;
  const modalidad:Form['modalidad']=onp?'NO_APLICA':afp?(c?.modalidad_afp==='FLUJO'||c?.modalidad_afp==='SALDO'?c.modalidad_afp:p?.modalidad==='FLUJO'||p?.modalidad==='SALDO'?p.modalidad:''):'';
  const base=Number(b.subtotal_antes_descuentos_legales);
  const tasas=cfg?.parametros;
  const tope=tasas?.tope_seguro;
  const minimo=tasas?.minimo_essalud;
  return {
    base_pension:automatico?numero(base):'',
    tasa_pension:numero(onp?tasas?.onp:afp?tasas?.afp:undefined),
    base_seguro:onp?'0':automatico&&afp&&typeof tope==='number'&&tope>0?numero(Math.min(base,tope)):'',
    tasa_seguro:onp?'0':numero(afp?tasas?.seguro:undefined),
    tasa_comision:onp?'0':comision(cfg,f.fuente.afp,modalidad),
    base_essalud:automatico&&typeof minimo==='number'&&minimo>0?numero(Math.max(base,minimo)):'',
    tasa_essalud:numero(tasas?.essalud),
    // Reutiliza los conceptos del mismo borrador/mes; cero es una propuesta por confirmar.
    quinta_categoria:numero(p?.quinta_categoria??0),
    otros_descuentos:numero(p?.otros_descuentos??0),
    otros_aportes:numero(p?.otros_aportes??0),
    modalidad,
    sustento:automatico&&cfg?`Propuesta desde borrador mensual y parámetros de ${cfg.mes.slice(0,7)}. Fuente: ${cfg.fuente}. Bases comunes sujetas a revisión; retenciones y otros conceptos por confirmar.`.slice(0,500):'',
    verificado:false
  };
}
export function PlanillaLiquidacion({usuarioActual}:{usuarioActual:PerfilUsuario}) {
  const permitido=usuarioActual.activo&&usuarioActual.roles.some(r=>r==='gerente_general'||r==='gerente_finanzas');
  const [mes,setMes]=useState(actual);const [cfg,setCfg]=useState<ConfiguracionMes|null>(null);const [contratos,setContratos]=useState<ContratoConModalidad[]>([]);const [manual,setManual]=useState(false);const versionParametros=cfg?.actualizado_en||null;const [fuentes,setFuentes]=useState<PrevisualizacionPlanilla[]>([]);
  const [borradores,setBorradores]=useState<DetalleBorradorPlanilla[]>([]);const [liquidaciones,setLiquidaciones]=useState<LiquidacionPlanilla[]>([]);
  const [seleccion,setSeleccion]=useState('');const [form,setForm]=useState<Form|null>(null);const [resultado,setResultado]=useState<ResultadoLiquidacion|null>(null);
  const [cargando,setCargando]=useState(true);const [ocupado,setOcupado]=useState(false);const [error,setError]=useState('');const [mensaje,setMensaje]=useState('');
  const solicitud=useRef(0);
  async function cargar(){const id=++solicitud.current;setCargando(true);setError('');setSeleccion('');setForm(null);setResultado(null);setFuentes([]);setBorradores([]);setLiquidaciones([]);setCfg(null);setContratos([]);setManual(false);
    try{const [d,config,p]=await Promise.all([listarBorradoresMensuales(mes),obtenerParametrosMes(mes),listarPlanillas()]);const l=await listarLiquidaciones(d.borradores.map(b=>b.id));if(id!==solicitud.current)return;setCfg(config);setContratos(p.contratos);setFuentes(d.fuentes);setBorradores(d.borradores);setLiquidaciones(l);}
    catch(e){if(id===solicitud.current)setError(msg(e));}finally{if(id===solicitud.current)setCargando(false);}}
  useEffect(()=>{setMensaje('');if(permitido&&mes)void cargar();return()=>{solicitud.current++;};},[mes,usuarioActual.id,permitido]);
  const b=borradores.find(x=>x.id===seleccion);const f=fuentes.find(x=>x.contrato_id===b?.contrato_id);
  const vigente=(d:DetalleBorradorPlanilla)=>fuentes.some(x=>x.contrato_id===d.contrato_id&&x.fuente.huella===d.fuente.huella);
  const guardada=(d:DetalleBorradorPlanilla)=>liquidaciones.find(l=>l.detalle_id===d.id);
  const actualizada=(d:DetalleBorradorPlanilla,l:LiquidacionPlanilla|undefined)=>{if(!l||!vigente(d)||l.borrador_actualizado_en!==d.actualizado_en)return false;const version=(l.parametros as unknown as Record<string,unknown>).parametros_mes_actualizado_en;return !version||version===versionParametros;};
  const admiteAutomatico=(x:PrevisualizacionPlanilla)=>['GENERAL','PEQUENA_EMPRESA'].includes(x.fuente.regimen_laboral)&&['AFP','ONP'].includes(x.fuente.regimen_pensionario)&&!x.fuente.descansos_feriados_trabajados&&fuentes.filter(y=>y.colaborador_id===x.colaborador_id).length===1;
  // Imprime exclusivamente una liquidación guardada y vigente.
  function imprimir(d:DetalleBorradorPlanilla){
    const l=guardada(d);
    const trabajador=fuentes.find(x=>x.contrato_id===d.contrato_id);
    if(!l||!trabajador||!actualizada(d,l)||ocupado||cargando)return;
    const ventana=window.open('','_blank','width=850,height=850');
    if(!ventana){setError('Permite las ventanas emergentes para imprimir la boleta.');return;}
    ventana.opener=null;
    const doc=ventana.document;
    doc.title='Boleta de planilla - '+mes;
    doc.documentElement.lang='es';
    const estilo=doc.createElement('style');
    estilo.textContent=`@page{size:A4;margin:17mm} *{box-sizing:border-box} body{font:13px Arial,sans-serif;color:#20332a;margin:0;padding:18px} h1{font-size:23px;margin:0 0 6px} h2{font-size:15px;margin:20px 0 8px} p{margin:5px 0} .cabecera{border-bottom:3px solid #197348;padding-bottom:15px} .aviso{border:1px solid #aaa;padding:9px;margin:12px 0;font-weight:bold} table{width:100%;border-collapse:collapse} td,th{padding:7px;border-bottom:1px solid #ddd;text-align:left} td:last-child,th:last-child{text-align:right} .neto{margin-top:16px;padding:12px;border:2px solid #197348;font-size:19px;font-weight:bold} .pie{font-size:11px;margin-top:20px;color:#555} @media print{body{padding:0} table,tr,.neto{break-inside:avoid}}`;
    doc.head.appendChild(estilo);
    const agregar=(padre:HTMLElement,tag:string,texto:string,clase?:string)=>{const el=doc.createElement(tag);el.textContent=texto;if(clase)el.className=clase;padre.appendChild(el);return el;};
    const cuerpo=doc.body;
    const cabecera=agregar(cuerpo,'header','','cabecera');
    agregar(cabecera,'h1',EMPRESA.razonSocial);
    agregar(cabecera,'p','RUC '+EMPRESA.ruc+' · '+EMPRESA.domicilioFiscal);
    agregar(cabecera,'p','Boleta de remuneraciones — '+mes);
    agregar(cuerpo,'p','Documento provisional: no acredita aprobación ni pago.','aviso');
    agregar(cuerpo,'p','Colaborador: '+trabajador.nombre);
    agregar(cuerpo,'p','Periodo: '+d.fuente.inicio+' al '+d.fuente.fin);
    agregar(cuerpo,'p','Régimen laboral: '+(NOMBRE_REGIMEN[d.fuente.regimen_laboral as keyof typeof NOMBRE_REGIMEN]||d.fuente.regimen_laboral));
    agregar(cuerpo,'p','Régimen pensionario: '+d.fuente.regimen_pensionario+' '+(d.fuente.afp||''));
    agregar(cuerpo,'p','Horas extras aprobadas: '+(d.fuente.minutos_extra_aprobados/60).toFixed(2)+' h');
    const r=l.resultado;
    const tabla=(titulo:string,filas:[string,number][])=>{
      agregar(cuerpo,'h2',titulo);
      const t=doc.createElement('table');cuerpo.appendChild(t);
      const encabezado=doc.createElement('tr');t.appendChild(encabezado);agregar(encabezado,'th','Concepto');agregar(encabezado,'th','Importe (S/)');
      for(const [concepto,valor] of filas){const tr=doc.createElement('tr');t.appendChild(tr);agregar(tr,'td',concepto);agregar(tr,'td',soles(valor));}
    };
    tabla('Ingresos',[['Básico devengado',d.ingreso_basico],['Horas extras',d.ingreso_extra],['Bonificaciones y otros ingresos',d.bonificaciones],['Total ingresos',r.ingresos]]);
    tabla('Descuentos del trabajador',[['Asistencia',r.descuento_asistencia],['Aporte pensionario',r.pension],['Seguro AFP',r.seguro],['Comisión AFP',r.comision],['Quinta categoría',r.quinta_categoria],['Otros descuentos',r.otros_descuentos],['Total descuentos',r.descuento_asistencia+r.descuentos_legales]]);
    agregar(cuerpo,'div','NETO PROVISIONAL A PAGAR: '+soles(r.neto),'neto');
    tabla('Aportes del empleador (no descontados al trabajador)',[['EsSalud',r.essalud],['Otros aportes',r.otros_aportes]]);
    agregar(cuerpo,'p','Referencia de liquidación: '+l.id,'pie');
    agregar(cuerpo,'p','Actualización: '+new Date(l.actualizado_en).toLocaleString('es-PE',{timeZone:'America/Lima'}),'pie');
    ventana.addEventListener('afterprint',()=>ventana.close(),{once:true});
    ventana.focus();
    ventana.setTimeout(()=>ventana.print(),150);
  }
  function abrir(d:DetalleBorradorPlanilla){
    const fuente=fuentes.find(x=>x.contrato_id===d.contrato_id);if(!fuente||!vigente(d))return;
    const l=guardada(d);const auto=admiteAutomatico(fuente)&&!!cfg;
    const version=(l?.parametros as (ParametrosLiquidacion & {parametros_mes_actualizado_en?:string})|undefined)?.parametros_mes_actualizado_en;
    const manualGuardado=!!l&&actualizada(d,l)&&!version;
    setSeleccion(d.id);setManual(!auto||manualGuardado);
    setForm(manualGuardado&&l?{...Object.fromEntries(campos.map(([k])=>[k,numero(l.parametros[k])])) as Record<Numerico,string>,modalidad:l.parametros.modalidad,sustento:l.parametros.sustento,verificado:false}:inicial(fuente,d,cfg,contratos.find(c=>c.id===d.contrato_id),l,auto));
    setResultado(null);setError('');setMensaje('');
  }
  function cambiar<K extends keyof Form>(k:K,v:Form[K]){
    setForm(old=>{
      if(!old)return old;
      const nuevo={...old,[k]:v,...(k==='verificado'?{}:{verificado:false})};
      if(k==='modalidad')nuevo.tasa_comision=comision(cfg,f?.fuente.afp??null,v as Form['modalidad']);
      return nuevo;
    });setResultado(null);setMensaje('');
  }
  const afp=f?.fuente.regimen_pensionario==='AFP';
  const bloqueado=!!f&&(f.fuente.pendientes>0||f.fuente.ausencias_sin_clasificar>0||f.fuente.jornadas_extensas>0);
  const valido=!!form&&!!f&&!bloqueado&&form.verificado&&form.sustento.trim().length>0&&form.sustento.trim().length<=500&&
    (afp?['FLUJO','SALDO'].includes(form.modalidad)&&AFP_PLANILLA.some(x=>x===f.fuente.afp):f.fuente.regimen_pensionario==='ONP'&&form.modalidad==='NO_APLICA')&&
    (manual||!!cfg&&admiteAutomatico(f))&&campos.every(([k])=>form[k].trim()!==''&&/^\d+(\.\d{1,4})?$/.test(form[k])&&Number.isFinite(Number(form[k]))&&Number(form[k])<=(k.startsWith('tasa_')?100:9999999999.99));
  async function procesar(guardar:boolean){if(!b||!form||!valido||ocupado||cargando||!vigente(b)||(guardar&&!resultado))return;setOcupado(true);setError('');setMensaje('');
    try{if(cfg){const vigenteCfg=await obtenerParametrosMes(mes);if(vigenteCfg?.actualizado_en!==cfg.actualizado_en)throw new Error('Los parámetros del mes cambiaron. Actualiza y revisa nuevamente.');}
      const p:ParametrosLiquidacion & {parametros_mes_id?:string;parametros_mes_actualizado_en?:string}={...Object.fromEntries(campos.map(([k])=>[k,Number(form[k])])) as Record<Numerico,number>,modalidad:form.modalidad as ParametrosLiquidacion['modalidad'],verificado:form.verificado,sustento:form.sustento.trim(),...(!manual&&cfg?{parametros_mes_id:cfg.id,parametros_mes_actualizado_en:cfg.actualizado_en}:{})};
      const r=await calcularLiquidacion(b.id,p,guardar,guardar?resultado!.huella:null);setResultado(r);
      if(guardar){setLiquidaciones(await listarLiquidaciones(borradores.map(x=>x.id)));setMensaje('Liquidación provisional guardada. No constituye aprobación ni pago.');}}
    catch(e){setError(msg(e));setResultado(null);}finally{setOcupado(false);}}
  if(!permitido)return <div className={panel}>Acceso no autorizado.</div>;
  return <div className="space-y-5">
    <section className={panel}><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">Descuentos y aportes</h2><p className="text-xs text-stone-500">Cálculo provisional desde el borrador mensual revisado. No es una planilla aprobada.</p></div><button className={secundario} disabled={ocupado||cargando||!mes} onClick={()=>void cargar()}><RefreshCw className="mr-2 inline h-4 w-4"/>Actualizar</button></div><label className="mt-3 block max-w-sm text-sm">Periodo mensual<input type="month" className={campo} value={mes} max={actual()} disabled={ocupado||cargando} onChange={e=>{if(e.target.value)setMes(e.target.value);}}/></label><p className="mt-3 text-xs text-stone-500">{cfg?'Parámetros del mes disponibles. Fuente: '+cfg.fuente:'Configura las tasas del mes en Proceso automático. No se usarán tasas de otro periodo.'}</p></section>
    {error&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}{mensaje&&<div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{mensaje}</div>}
    <section className={panel}><h3 className="mb-3 font-semibold">Borradores del periodo</h3>{cargando?<p>Cargando...</p>:<><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Colaborador','Subtotal','Estado','Neto provisional','Acción'].map(x=><th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{borradores.map(d=>{const l=guardada(d);const ok=actualizada(d,l);return <tr key={d.id} className="border-b border-stone-100"><td className="p-3">{fuentes.find(x=>x.contrato_id===d.contrato_id)?.nombre||'Contrato histórico'}</td><td className="p-3">{soles(d.subtotal_antes_descuentos_legales)}</td><td className="p-3">{!vigente(d)?'Borrador desactualizado':ok?'Calculado provisional':l?'Recalcular':'Sin cálculo'}</td><td className="p-3">{ok&&l?soles(l.resultado.neto):'—'}</td><td className="p-3"><button className={secundario} disabled={ocupado||!vigente(d)} onClick={()=>abrir(d)}>Revisar y calcular</button>{ok&&l&&<button type="button" className={`${boton} ml-2`} disabled={ocupado||cargando} onClick={()=>imprimir(d)}>Imprimir</button>}</td></tr>;})}</tbody></table></div>{!borradores.length&&<p className="py-4 text-sm text-stone-500">Guarda primero un borrador en Planillas mensuales.</p>}</>}</section>
    {form&&f&&b&&<section className={panel}><h3 className="font-semibold">Liquidación: {f.nombre}</h3><p className="mb-3 text-xs text-stone-500">{f.fuente.regimen_pensionario} {f.fuente.afp||''} · Subtotal revisado: {soles(b.subtotal_antes_descuentos_legales)}</p><p className="mb-4 text-sm text-amber-800">{manual?'Revisión manual: verifica las bases aplicables y completa los datos faltantes.':'Bases y tasas precargadas desde el borrador y la configuración del mes. Revisa los importes antes de calcular.'}</p>
      <form className="space-y-4" onSubmit={e=>{e.preventDefault();void procesar(false);}}>{afp&&<label className="block text-sm">Modalidad de comisión AFP<select className={campo} disabled={ocupado} value={form.modalidad} onChange={e=>cambiar('modalidad',e.target.value as Form['modalidad'])}><option value="">Selecciona modalidad real</option><option value="FLUJO">Sobre flujo</option><option value="SALDO">Sobre saldo</option></select></label>}
      {bloqueado&&<p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Resuelve las incidencias pendientes, ausencias sin clasificar o jornadas extensas antes de calcular.</p>}
      {admiteAutomatico(f)&&cfg&&<div className="flex flex-wrap gap-2"><button type="button" className={secundario} disabled={ocupado} onClick={()=>{setManual(false);setForm(inicial(f,b,cfg,contratos.find(c=>c.id===b.contrato_id),guardada(b),true));setResultado(null);}}>Restaurar cálculo automático</button>{!manual&&<button type="button" className={secundario} disabled={ocupado} onClick={()=>{setManual(true);setForm(old=>old?{...old,verificado:false,sustento:''}:old);setResultado(null);}}>Revisión manual de bases</button>}</div>}
      <div className="grid gap-3 sm:grid-cols-2">{campos.filter(([k])=>afp||!['base_seguro','tasa_seguro','tasa_comision'].includes(k)).map(([k,label])=><label className="text-sm" key={k}>{label}<input className={campo} type="number" min="0" step="0.0001" max={k.startsWith('tasa_')?100:9999999999.99} required readOnly={!manual&&!['quinta_categoria','otros_descuentos','otros_aportes'].includes(k)} disabled={ocupado||(k==='tasa_comision'&&form.modalidad==='SALDO')} value={form[k]} onChange={e=>cambiar(k,e.target.value)}/></label>)}</div>
      <p className="text-xs text-stone-500">Quinta categoría y otros conceptos se recuperan del cálculo previo del mismo mes si existe; de lo contrario se propone 0. Confirma o corrige estos importes. Las bases comunes no contemplan EPS ni conceptos con afectación distinta.</p>
      <label className="block text-sm">Sustento y fuente de tasas, bases, topes y retenciones del mes<textarea className={campo} rows={3} required maxLength={500} disabled={ocupado} value={form.sustento} onChange={e=>cambiar('sustento',e.target.value)}/></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={form.verificado} disabled={ocupado} onChange={e=>cambiar('verificado',e.target.checked)}/>Confirmo que Finanzas verificó las jornadas, bases, tasas, quinta categoría y otros conceptos (incluidos los ceros).</label>
      <div className="flex justify-end gap-2"><button type="button" className={secundario} disabled={ocupado} onClick={()=>{setSeleccion('');setForm(null);setResultado(null);}}>Cancelar</button><button className={boton} disabled={!valido||ocupado}>{ocupado?'Procesando...':'Calcular'}</button></div></form>
      {resultado&&<div className="mt-5 space-y-3 border-t border-stone-200 pt-4"><div className="grid gap-3 sm:grid-cols-3">{([['Ingresos',resultado.ingresos],['Descuento asistencia',resultado.descuento_asistencia],['Subtotal',resultado.subtotal],['ONP / fondo AFP',resultado.pension],['Seguro AFP',resultado.seguro],['Comisión AFP',resultado.comision],['Quinta categoría',resultado.quinta_categoria],['Otros descuentos',resultado.otros_descuentos],['EsSalud (empleador)',resultado.essalud],['Otros aportes',resultado.otros_aportes],['Neto provisional',resultado.neto],['Costo laboral parcial',resultado.costo]] as [string,number][]).map(([k,v])=><div key={k} className="rounded-xl border border-stone-200 p-3"><p className="text-xs text-stone-500">{k}</p><p className="font-bold">{soles(v)}</p></div>)}</div><p className="text-xs text-stone-500">El costo mostrado no incluye provisiones de beneficios sociales aún no implementadas.</p><div className="flex justify-end"><button className={boton} type="button" disabled={ocupado||!valido} onClick={()=>void procesar(true)}>Guardar liquidación provisional</button></div></div>}
    </section>}
  </div>;
}
