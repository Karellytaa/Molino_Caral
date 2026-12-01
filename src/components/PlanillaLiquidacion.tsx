import React, { useEffect, useRef, useState } from 'react';
import { EMPRESA, NOMBRE_REGIMEN } from '../config/empresa';
import { Alerta, AvisoFlotante, Encabezado, Modal, useDialogos } from './planillaComponentes';
import { boton as btnP, campo as campoN, panel as panelN, secundario as secN } from './planillaUi';
import { listarConceptos, listarEntregas, listarFichas, listarVacaciones, obtenerPeriodo, registrarEntrega, conceptosDelMes } from '../lib/planillasExtra';
import type { ConceptoMes, EntregaBoleta, FilaFicha, GoceVacaciones, PeriodoPlanilla } from '../types/planillasExtra';
import type { BeneficioGuardado } from '../types/planillaAutomatica';
import { RefreshCw } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import type { ContratoPlanilla, DetalleBorradorPlanilla, PrevisualizacionPlanilla, ParametrosLiquidacion, ResultadoLiquidacion, LiquidacionPlanilla } from '../types/planillas';
import { AFP_PLANILLA } from '../types/planillas';
import type { ConfiguracionMes } from '../types/planillaAutomatica';
import { calcularLiquidacion, listarBorradoresMensuales, listarLiquidaciones, listarPlanillas } from '../lib/planillas';
import { listarBeneficios, obtenerParametrosMes } from '../lib/planillaAutomatica';
import { formatearSoles } from '../utils/erpRules';

const panel=panelN;
const campo=campoN;
const boton=btnP;
const secundario=secN;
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
  const { dialogos, solicitar } = useDialogos();
  async function cargar(){const id=++solicitud.current;setCargando(true);setError('');setSeleccion('');setForm(null);setResultado(null);setFuentes([]);setBorradores([]);setLiquidaciones([]);setCfg(null);setContratos([]);setManual(false);
    try{const [d,config,p]=await Promise.all([listarBorradoresMensuales(mes),obtenerParametrosMes(mes),listarPlanillas()]);const l=await listarLiquidaciones(d.borradores.map(b=>b.id));if(id!==solicitud.current)return;setCfg(config);setContratos(p.contratos);setFuentes(d.fuentes);setBorradores(d.borradores);setLiquidaciones(l);}
    catch(e){if(id===solicitud.current)setError(msg(e));}finally{if(id===solicitud.current)setCargando(false);}}
  useEffect(()=>{setMensaje('');if(permitido&&mes)void cargar();return()=>{solicitud.current++;};},[mes,usuarioActual.id,permitido]);
  const b=borradores.find(x=>x.id===seleccion);const f=fuentes.find(x=>x.contrato_id===b?.contrato_id);
  const vigente=(d:DetalleBorradorPlanilla)=>fuentes.some(x=>x.contrato_id===d.contrato_id&&x.fuente.huella===d.fuente.huella);
  const guardada=(d:DetalleBorradorPlanilla)=>liquidaciones.find(l=>l.detalle_id===d.id);
  const actualizada=(d:DetalleBorradorPlanilla,l:LiquidacionPlanilla|undefined)=>{if(!l||!vigente(d)||l.borrador_actualizado_en!==d.actualizado_en)return false;const version=(l.parametros as unknown as Record<string,unknown>).parametros_mes_actualizado_en;return !version||version===versionParametros;};
  const admiteAutomatico=(x:PrevisualizacionPlanilla)=>['GENERAL','PEQUENA_EMPRESA'].includes(x.fuente.regimen_laboral)&&['AFP','ONP'].includes(x.fuente.regimen_pensionario)&&!x.fuente.descansos_feriados_trabajados&&fuentes.filter(y=>y.colaborador_id===x.colaborador_id).length===1;
  // Imprime la boleta de pago (D.S. 001-98-TR) con los datos de la ficha, conceptos del mes y beneficios pagados.
  async function imprimir(d:DetalleBorradorPlanilla){
    const l=guardada(d);
    const trabajador=fuentes.find(x=>x.contrato_id===d.contrato_id);
    if(!l||!trabajador||!actualizada(d,l)||ocupado||cargando)return;
    const ventana=window.open('','_blank','width=900,height=900');
    if(!ventana){setError('Permite las ventanas emergentes para imprimir la boleta.');return;}
    ventana.opener=null;
    let fila:FilaFicha|undefined; let conceptos:ConceptoMes[]=[]; let pagados:BeneficioGuardado[]=[]; let goces:GoceVacaciones[]=[]; let periodo:PeriodoPlanilla|null=null; let entrega:EntregaBoleta|undefined;
    try{
      const [fi,co,be,va,pe,en]=await Promise.all([listarFichas(),listarConceptos(mes),listarBeneficios(),listarVacaciones(),obtenerPeriodo(mes),listarEntregas()]);
      fila=fi.find(x=>x.colaborador_id===trabajador.colaborador_id); conceptos=co.filter(x=>x.contrato_id===d.contrato_id&&!x.anulado);
      pagados=be.filter(x=>x.contrato_id===d.contrato_id&&(x as BeneficioGuardado&{estado?:string;mes_boleta?:string}).estado==='PAGADO'&&String((x as BeneficioGuardado&{mes_boleta?:string}).mes_boleta||'').slice(0,7)===mes&&x.tipo!=='VACACIONES');
      goces=va.filter(x=>x.contrato_id===d.contrato_id&&!x.anulado&&x.desde<=d.fuente.fin&&x.hasta>=d.fuente.inicio); periodo=pe; entrega=en.find(x=>x.detalle_id===d.id);
    }catch{/* La boleta se imprime con los datos disponibles. */}
    const ficha=fila?.ficha; const r=l.resultado;
    const entrada=(l.parametros as unknown as {entrada_auto?:{dias?:number;familiar?:number}}).entrada_auto;
    const dias=entrada?.dias??d.fuente.dias_calendario;
    const diasVacaciones=goces.reduce((s,g)=>{const a=g.desde>d.fuente.inicio?g.desde:d.fuente.inicio;const z=g.hasta<d.fuente.fin?g.hasta:d.fuente.fin;return s+Math.max(0,(Date.parse(z)-Date.parse(a))/86400000+1);},0);
    const doc=ventana.document;
    doc.title='Boleta de pago - '+(fila?.nombre_completo||trabajador.nombre)+' - '+mes;
    doc.documentElement.lang='es';
    const estilo=doc.createElement('style');
    estilo.textContent=`@page{size:A4;margin:14mm} *{box-sizing:border-box} body{font:12px Arial,sans-serif;color:#20332a;margin:0;padding:16px} h1{font-size:18px;margin:0 0 4px} h2{font-size:13px;margin:14px 0 6px;color:#197348} p{margin:3px 0} .cabecera{border-bottom:3px solid #197348;padding-bottom:10px} .aviso{border:1px solid #aaa;padding:7px;margin:10px 0;font-weight:bold} .datos{display:grid;grid-template-columns:1fr 1fr 1fr;gap:3px 18px} table{width:100%;border-collapse:collapse} td,th{padding:5px;border-bottom:1px solid #ddd;text-align:left} td:last-child,th:last-child{text-align:right} .neto{margin-top:12px;padding:10px;border:2px solid #197348;font-size:17px;font-weight:bold} .firmas{display:flex;gap:40px;margin-top:46px} .firmas div{flex:1;border-top:1px solid #20332a;text-align:center;padding-top:4px} .pie{font-size:10px;margin-top:14px;color:#555} @media print{body{padding:0}}`;
    doc.head.appendChild(estilo);
    const agregar=(padre:HTMLElement,tag:string,texto:string,clase?:string)=>{const el=doc.createElement(tag);el.textContent=texto;if(clase)el.className=clase;padre.appendChild(el);return el;};
    const cuerpo=doc.body;
    const cabecera=agregar(cuerpo,'header','','cabecera');
    agregar(cabecera,'h1',EMPRESA.razonSocial);
    agregar(cabecera,'p','RUC '+EMPRESA.ruc+' · '+EMPRESA.domicilioFiscal);
    agregar(cabecera,'p','BOLETA DE PAGO DE REMUNERACIONES — '+new Date(mes+'-01T12:00:00').toLocaleDateString('es-PE',{month:'long',year:'numeric'}).toUpperCase());
    if(!periodo||periodo.estado==='BORRADOR')agregar(cuerpo,'p','Planilla del mes aún no cerrada: boleta provisional.','aviso');
    agregar(cuerpo,'h2','Datos del trabajador');
    const datos=agregar(cuerpo,'div','','datos');
    const dato=(k:string,v:string)=>agregar(datos,'p',k+': '+(v||'—'));
    dato('Apellidos y nombres',fila?.nombre_completo||trabajador.nombre); dato('DNI',fila?.dni||''); dato('Cargo',fila?.cargo||'');
    dato('Área',ficha?.area||''); dato('Fecha de ingreso',(ficha?.fecha_ingreso||'').split('-').reverse().join('/')); dato('Régimen laboral',NOMBRE_REGIMEN[d.fuente.regimen_laboral as keyof typeof NOMBRE_REGIMEN]||d.fuente.regimen_laboral);
    dato('Régimen pensionario',d.fuente.regimen_pensionario+' '+(d.fuente.afp||'')); dato('CUSPP',ficha?.cuspp||(d.fuente.regimen_pensionario==='AFP'?'Pendiente':'No aplica')); dato('Seguro de salud',ficha?.seguro_salud||'ESSALUD');
    dato('Periodo',d.fuente.inicio.split('-').reverse().join('/')+' al '+d.fuente.fin.split('-').reverse().join('/')); dato('Días laborados',String(dias)); dato('Días no laborados',String(d.fuente.ausentes));
    dato('Horas extra',(d.fuente.minutos_extra_aprobados/60).toFixed(2)+' h'); dato('Días de vacaciones',String(diasVacaciones)); dato('Cuenta de abono',ficha?.cuenta_sueldo?(ficha.banco_sueldo||'')+' '+ficha.cuenta_sueldo:'');
    const tabla=(titulo:string,filas:[string,number][])=>{
      agregar(cuerpo,'h2',titulo);
      const t=doc.createElement('table');cuerpo.appendChild(t);
      const encabezado=doc.createElement('tr');t.appendChild(encabezado);agregar(encabezado,'th','Concepto');agregar(encabezado,'th','Importe (S/)');
      for(const [concepto,valor] of filas){const tr=doc.createElement('tr');t.appendChild(tr);agregar(tr,'td',concepto);agregar(tr,'td',soles(valor));}
    };
    const nombreConcepto:Record<string,string>={FERIADO_TRABAJADO:'Feriado trabajado (sobretasa 100 %)',DESCANSO_TRABAJADO:'Descanso trabajado (sobretasa 100 %)',NOCTURNO:'Trabajo nocturno',BONO_OTRO:'Bonificación',ADELANTO:'Adelanto de sueldo',PRESTAMO_CUOTA:'Cuota de préstamo',DESCUENTO_OTRO:'Otro descuento',SUBSIDIO_INCAPACIDAD:'Subsidio por incapacidad',SUBSIDIO_MATERNIDAD:'Subsidio por maternidad'};
    const ingresosConceptos=conceptos.filter(x=>x.naturaleza==='INGRESO');
    const familiar=Number(entrada?.familiar||0);
    const bonosResto=Math.round((d.bonificaciones-familiar-ingresosConceptos.reduce((s,x)=>s+Number(x.monto),0))*100)/100;
    const filasIngresos:[string,number][]=[['Remuneración básica',d.ingreso_basico],['Horas extra (25 % / 35 %)',d.ingreso_extra]];
    if(familiar)filasIngresos.push(['Asignación familiar',familiar]);
    ingresosConceptos.forEach(x=>filasIngresos.push([nombreConcepto[x.tipo]||x.tipo,Number(x.monto)]));
    if(bonosResto>0.009)filasIngresos.push(['Otras bonificaciones',bonosResto]);
    filasIngresos.push(['Total remuneración afecta',r.ingresos]);
    tabla('Ingresos',filasIngresos);
    const gratiPagada=pagados.filter(x=>x.tipo==='GRATIFICACION');
    if(gratiPagada.length)tabla('Gratificación (inafecta a aportes, Ley 30334)',[['Gratificación',gratiPagada.reduce((s,x)=>s+Number(x.resultado.monto),0)],['Bonificación extraordinaria',gratiPagada.reduce((s,x)=>s+Number(x.resultado.bonificacion),0)]]);
    const descuentosConceptos=conceptos.filter(x=>x.naturaleza==='DESCUENTO');
    const judicial=Math.round((r.otros_descuentos-descuentosConceptos.reduce((s,x)=>s+Number(x.monto),0))*100)/100;
    const filasDesc:[string,number][]=[['Tardanzas y faltas',r.descuento_asistencia],[d.fuente.regimen_pensionario==='ONP'?'ONP (13 %)':'AFP aporte obligatorio',r.pension]];
    if(d.fuente.regimen_pensionario==='AFP'){filasDesc.push(['AFP prima de seguro',r.seguro]);filasDesc.push(['AFP comisión',r.comision]);}
    filasDesc.push(['Renta de quinta categoría',r.quinta_categoria]);
    descuentosConceptos.forEach(x=>filasDesc.push([(nombreConcepto[x.tipo]||x.tipo)+' — '+x.detalle,Number(x.monto)]));
    if(judicial>0.009)filasDesc.push([descuentosConceptos.length?'Retención judicial y otros':'Otros descuentos (incl. retención judicial)',judicial]);
    filasDesc.push(['Total descuentos',r.descuento_asistencia+r.descuentos_legales]);
    tabla('Descuentos del trabajador',filasDesc);
    const ctsDepositada=pagados.filter(x=>x.tipo==='CTS');
    agregar(cuerpo,'div','NETO A PAGAR: '+soles(r.neto+gratiPagada.reduce((s,x)=>s+Number(x.resultado.total),0)),'neto');
    tabla('Aportes del empleador (no se descuentan al trabajador)',[['EsSalud (9 %)',r.essalud],['Vida Ley y SCTR',r.otros_aportes]]);
    if(ctsDepositada.length)agregar(cuerpo,'p','CTS depositada en el mes: '+ctsDepositada.map(x=>soles(x.resultado.total)+' ('+((x as BeneficioGuardado&{banco?:string}).banco||'')+')').join(', ')+' — no forma parte del neto.');
    const subsidios=conceptos.filter(x=>x.naturaleza==='INFORMATIVO');
    if(subsidios.length)agregar(cuerpo,'p','Subsidios EsSalud del mes (informativo): '+subsidios.map(x=>(nombreConcepto[x.tipo]||x.tipo)+' '+soles(x.monto)).join(', '));
    const firmas=agregar(cuerpo,'div','','firmas'); agregar(firmas,'div','Firma del empleador'); agregar(firmas,'div','Firma del trabajador · DNI '+(fila?.dni||''));
    agregar(cuerpo,'p',entrega?'Constancia de entrega: '+entrega.entregado_en.split('-').reverse().join('/')+' · '+(entrega.medio==='FISICA_FIRMADA'?'entregada en físico y firmada':entrega.medio==='CORREO'?'enviada por correo':'otro medio'):'Entrega pendiente de registro (la boleta debe entregarse a más tardar el tercer día hábil siguiente al pago).','pie');
    agregar(cuerpo,'p','Referencia de liquidación: '+l.id+' · Actualización: '+new Date(l.actualizado_en).toLocaleString('es-PE',{timeZone:'America/Lima'}),'pie');
    ventana.addEventListener('afterprint',()=>ventana.close(),{once:true});
    ventana.focus();
    ventana.setTimeout(()=>ventana.print(),200);
  }
  async function entregar(d:DetalleBorradorPlanilla){
    const v=await solicitar({titulo:'Registrar entrega de boleta',descripcion:'La boleta debe entregarse a más tardar el tercer día hábil siguiente al pago (D.S. 001-98-TR).',textoConfirmar:'Registrar entrega',campos:[
      {nombre:'fecha',etiqueta:'Fecha de entrega',tipo:'date',valor:new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima'}).format(new Date()),requerido:true},
      {nombre:'medio',etiqueta:'Medio de entrega',tipo:'select',opciones:[['FISICA_FIRMADA','Entregada en físico y firmada'],['CORREO','Enviada por correo electrónico'],['OTRO','Otro medio']]},
      {nombre:'obs',etiqueta:'Observación (opcional)'}]});
    if(!v)return;
    setOcupado(true);setError('');setMensaje('');
    try{await registrarEntrega(d.id,v.fecha,v.medio as 'FISICA_FIRMADA'|'CORREO'|'OTRO',v.obs||'');setMensaje('Entrega de boleta registrada.');}
    catch(e){setError(msg(e));}finally{setOcupado(false);}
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
    {dialogos}
    <Encabezado titulo="Descuentos y boletas" descripcion={<>Paso 3: calcula aportes y descuentos de cada trabajador, imprime su boleta de pago y registra la entrega.<span className="mt-1 block text-xs">{cfg?'Parámetros del mes disponibles. Fuente: '+cfg.fuente:'Configura las tasas del mes en Generar planilla. No se usarán tasas de otro periodo.'}</span></>}
      acciones={<><label className="text-sm font-medium text-stone-700">Periodo<input type="month" className={campo} value={mes} max={actual()} disabled={ocupado||cargando} onChange={e=>{if(e.target.value)setMes(e.target.value);}}/></label><button className={secundario+' self-end'} disabled={ocupado||cargando||!mes} onClick={()=>void cargar()}><RefreshCw className="h-4 w-4"/>Actualizar</button></>} />
    {error&&<Alerta tono="error" onCerrar={()=>setError('')}>{error}</Alerta>}<AvisoFlotante mensaje={mensaje} onCerrar={()=>setMensaje('')}/>
    <section className={panel}><h3 className="font-bold">Trabajadores del periodo</h3><p className="mb-3 text-sm text-stone-500">Usa “Revisar y calcular” y luego “Imprimir boleta”.</p>{cargando?<p>Cargando...</p>:<><div className="overflow-x-auto rounded-2xl border border-stone-200"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Colaborador','Subtotal','Estado','Neto provisional','Acción'].map(x=><th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{borradores.map(d=>{const l=guardada(d);const ok=actualizada(d,l);return <tr key={d.id} className="border-b border-stone-100"><td className="p-3">{fuentes.find(x=>x.contrato_id===d.contrato_id)?.nombre||'Contrato histórico'}</td><td className="p-3">{soles(d.subtotal_antes_descuentos_legales)}</td><td className="p-3">{!vigente(d)?'Borrador desactualizado':ok?'Calculado provisional':l?'Recalcular':'Sin cálculo'}</td><td className="p-3">{ok&&l?soles(l.resultado.neto):'—'}</td><td className="p-3"><button className={secundario} disabled={ocupado||!vigente(d)} onClick={()=>abrir(d)}>Revisar y calcular</button>{ok&&l&&<button type="button" className={`${boton} ml-2`} disabled={ocupado||cargando} onClick={()=>void imprimir(d)}>Imprimir boleta</button>}{ok&&l&&<button type="button" className={`${secundario} ml-2`} disabled={ocupado||cargando} onClick={()=>void entregar(d)}>Registrar entrega</button>}</td></tr>;})}</tbody></table></div>{!borradores.length&&<p className="py-4 text-sm text-stone-500">Guarda primero un borrador en Planillas mensuales.</p>}</>}</section>
    <Modal abierto={!!(form&&f&&b)} ancho="xl" titulo={f?`Descuentos y aportes · ${f.nombre}`:''} onCerrar={()=>{setSeleccion('');setForm(null);setResultado(null);}}>{form&&f&&b&&<div><p className="mb-3 text-xs text-stone-500">{f.fuente.regimen_pensionario} {f.fuente.afp||''} · Subtotal revisado: {soles(b.subtotal_antes_descuentos_legales)}</p><p className="mb-4 text-sm text-amber-800">{manual?'Revisión manual: verifica las bases aplicables y completa los datos faltantes.':'Bases y tasas precargadas desde el borrador y la configuración del mes. Revisa los importes antes de calcular.'}</p>
      <form className="space-y-4" onSubmit={e=>{e.preventDefault();void procesar(false);}}>{afp&&<label className="block text-sm font-medium text-stone-700">Modalidad de comisión AFP<select className={campo} disabled={ocupado} value={form.modalidad} onChange={e=>cambiar('modalidad',e.target.value as Form['modalidad'])}><option value="">Selecciona modalidad real</option><option value="FLUJO">Sobre flujo</option><option value="SALDO">Sobre saldo</option></select></label>}
      {bloqueado&&<p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Resuelve las incidencias pendientes, ausencias sin clasificar o jornadas extensas antes de calcular.</p>}
      {admiteAutomatico(f)&&cfg&&<div className="flex flex-wrap gap-2"><button type="button" className={secundario} disabled={ocupado} onClick={()=>{setManual(false);setForm(inicial(f,b,cfg,contratos.find(c=>c.id===b.contrato_id),guardada(b),true));setResultado(null);}}>Restaurar cálculo automático</button>{!manual&&<button type="button" className={secundario} disabled={ocupado} onClick={()=>{setManual(true);setForm(old=>old?{...old,verificado:false,sustento:''}:old);setResultado(null);}}>Revisión manual de bases</button>}</div>}
      <div className="grid gap-3 sm:grid-cols-2">{campos.filter(([k])=>afp||!['base_seguro','tasa_seguro','tasa_comision'].includes(k)).map(([k,label])=><label className="text-sm font-medium text-stone-700" key={k}>{label}<input className={campo} type="number" min="0" step="0.0001" max={k.startsWith('tasa_')?100:9999999999.99} required readOnly={!manual&&!['quinta_categoria','otros_descuentos','otros_aportes'].includes(k)} disabled={ocupado||(k==='tasa_comision'&&form.modalidad==='SALDO')} value={form[k]} onChange={e=>cambiar(k,e.target.value)}/></label>)}</div>
      <button type="button" className={secundario} disabled={ocupado||!b} onClick={()=>{if(!b)return;void conceptosDelMes(mes,b.contrato_id).then(c=>setForm(x=>x?{...x,quinta_categoria:String(c.quinta),otros_descuentos:String(c.descuentos),otros_aportes:String(c.aportes_empleador),verificado:false}:x)).catch(e=>setError(msg(e)));}}>Usar conceptos del mes (quinta, descuentos, Vida Ley y SCTR)</button><p className="text-xs text-stone-500">Quinta categoría y otros conceptos se recuperan del cálculo previo del mismo mes si existe; de lo contrario se propone 0. Confirma o corrige estos importes. Las bases comunes no contemplan EPS ni conceptos con afectación distinta.</p>
      <label className="block text-sm font-medium text-stone-700">Sustento y fuente de tasas, bases, topes y retenciones del mes<textarea className={campo} rows={3} required maxLength={500} disabled={ocupado} value={form.sustento} onChange={e=>cambiar('sustento',e.target.value)}/></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={form.verificado} disabled={ocupado} onChange={e=>cambiar('verificado',e.target.checked)}/>Confirmo que Finanzas verificó las jornadas, bases, tasas, quinta categoría y otros conceptos (incluidos los ceros).</label>
      <div className="flex justify-end gap-2"><button type="button" className={secundario} disabled={ocupado} onClick={()=>{setSeleccion('');setForm(null);setResultado(null);}}>Cancelar</button><button className={boton} disabled={!valido||ocupado}>{ocupado?'Procesando...':'Calcular'}</button></div></form>
      {resultado&&<div className="mt-5 space-y-3 border-t border-stone-200 pt-4"><div className="grid gap-3 sm:grid-cols-3">{([['Ingresos',resultado.ingresos],['Descuento asistencia',resultado.descuento_asistencia],['Subtotal',resultado.subtotal],['ONP / fondo AFP',resultado.pension],['Seguro AFP',resultado.seguro],['Comisión AFP',resultado.comision],['Quinta categoría',resultado.quinta_categoria],['Otros descuentos',resultado.otros_descuentos],['EsSalud (empleador)',resultado.essalud],['Otros aportes',resultado.otros_aportes],['Neto provisional',resultado.neto],['Costo laboral parcial',resultado.costo]] as [string,number][]).map(([k,v])=><div key={k} className="rounded-xl border border-stone-200 p-3"><p className="text-xs text-stone-500">{k}</p><p className="font-bold">{soles(v)}</p></div>)}</div><p className="text-xs text-stone-500">El costo mostrado no incluye provisiones de beneficios sociales aún no implementadas.</p><div className="flex justify-end"><button className={boton} type="button" disabled={ocupado||!valido} onClick={()=>void procesar(true)}>Guardar liquidación provisional</button></div></div>}
    </div>}</Modal>
  </div>;
}
