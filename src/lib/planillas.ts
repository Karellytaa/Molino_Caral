import { supabase } from './supabase';
import type { ColaboradorPlanilla, ContratoPlanilla, ContratoPlanillaInput } from '../types/planillas';
function exigirSupabase() {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}
export async function listarPlanillas() {
  const cliente = exigirSupabase();
  const [personal, contratos] = await Promise.all([
    cliente.rpc('rpc_planilla_personal'),
    cliente.from('planilla_contratos').select('*').order('fecha_inicio', { ascending: false }),
  ]);
  if (personal.error) throw new Error(personal.error.message);
  if (contratos.error) throw new Error(contratos.error.message);
  return { personal: (personal.data || []) as ColaboradorPlanilla[], contratos: (contratos.data || []) as ContratoPlanilla[] };
}
export async function registrarContrato(c: ContratoPlanillaInput) {
  const { error } = await exigirSupabase().rpc('rpc_planilla_registrar_contrato', {
    p_colaborador_id: c.colaborador_id, p_fecha_inicio: c.fecha_inicio, p_fecha_fin: c.fecha_fin,
    p_tipo_contrato: c.tipo_contrato, p_regimen_laboral: c.regimen_laboral,
    p_sueldo_basico: c.sueldo_basico, p_horas_semanales: c.horas_semanales,
    p_regimen_pensionario: c.regimen_pensionario, p_afp: c.afp, p_asignacion_familiar: c.asignacion_familiar,
  });
  if (error) throw new Error(error.message);
}
export async function cerrarContrato(id: string, fecha: string) {
  const { error } = await exigirSupabase().rpc('rpc_planilla_cerrar_contrato', { p_id: id, p_fecha_fin: fecha });
  if (error) throw new Error(error.message);
}

import type { AsistenciaInput, AsistenciaPlanilla, IncidenciaPlanilla, TipoIncidenciaPlanilla, EstadoIncidenciaPlanilla } from '../types/planillas';

export async function listarAsistenciaMensual(mes: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new Error('Mes no válido.');
  const cliente = exigirSupabase();
  const [y, m] = mes.split('-').map(Number);
  const siguiente = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`;
  const inicio = `${mes}-01`;
  const asistencias: AsistenciaPlanilla[] = [];
  const incidencias: IncidenciaPlanilla[] = [];
  const pagina = 200;
  for (let desde = 0; ; desde += pagina) {
    const { data, error } = await cliente.from('planilla_asistencias').select('*')
      .gte('fecha', inicio).lt('fecha', siguiente).order('id').range(desde, desde + pagina - 1);
    if (error) throw new Error(error.message);
    asistencias.push(...(data || []) as AsistenciaPlanilla[]);
    if ((data || []).length < pagina) break;
  }
  for (let desde = 0; ; desde += pagina) {
    const { data, error } = await cliente.from('planilla_incidencias').select('*,planilla_asistencias!inner(fecha)')
      .gte('planilla_asistencias.fecha', inicio).lt('planilla_asistencias.fecha', siguiente).order('id').range(desde, desde + pagina - 1);
    if (error) throw new Error(error.message);
    incidencias.push(...(data || []) as IncidenciaPlanilla[]);
    if ((data || []).length < pagina) break;
  }
  return { asistencias, incidencias };
}
export async function guardarAsistencia(a: AsistenciaInput) {
  const { error } = await exigirSupabase().rpc('rpc_planilla_guardar_asistencia', {
    p_contrato_id: a.contrato_id, p_fecha: a.fecha, p_tipo_dia: a.tipo_dia, p_estado: a.estado,
    p_minutos_programados: a.minutos_programados, p_entrada: a.entrada, p_salida: a.salida,
    p_salida_dia_siguiente: a.salida_dia_siguiente, p_minutos_refrigerio: a.minutos_refrigerio,
    p_minutos_tardanza: a.minutos_tardanza,
  });
  if (error) throw new Error(error.message);
}
export async function registrarIncidencia(asistenciaId: string, tipo: TipoIncidenciaPlanilla, minutos: number) {
  const { error } = await exigirSupabase().rpc('rpc_planilla_registrar_incidencia', {
    p_asistencia_id: asistenciaId, p_tipo: tipo, p_minutos: minutos,
  });
  if (error) throw new Error(error.message);
}
export async function resolverIncidencia(id: string, estado: Exclude<EstadoIncidenciaPlanilla, 'PENDIENTE'>) {
  const { error } = await exigirSupabase().rpc('rpc_planilla_resolver_incidencia', { p_id: id, p_estado: estado });
  if (error) throw new Error(error.message);
}

import type { PrevisualizacionPlanilla, DetalleBorradorPlanilla, ImportesBorradorPlanilla } from '../types/planillas';
function inicioMes(mes: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new Error('Mes no válido.');
  return `${mes}-01`;
}
export async function listarBorradoresMensuales(mes: string) {
  const cliente = exigirSupabase();
  const inicio = inicioMes(mes);
  const { data: periodo, error: errorPeriodo } = await cliente.from('planilla_periodos').select('id').eq('mes',inicio).maybeSingle();
  if (errorPeriodo) throw new Error(errorPeriodo.message);
  const fuentes: PrevisualizacionPlanilla[] = [];
  const borradores: DetalleBorradorPlanilla[] = [];
  const pagina = 200;
  for (let i=0;;i+=pagina) {
    const {data,error} = await cliente.rpc('rpc_planilla_previsualizar_mes',{p_mes:inicio}).order('contrato_id').range(i,i+pagina-1);
    if (error) throw new Error(error.message);
    fuentes.push(...(data || []) as PrevisualizacionPlanilla[]);
    if ((data || []).length<pagina) break;
  }
  if (periodo) for (let i=0;;i+=pagina) {
    const {data,error} = await cliente.from('planilla_detalle').select('*').eq('periodo_id',periodo.id).order('id').range(i,i+pagina-1);
    if (error) throw new Error(error.message);
    borradores.push(...(data || []) as DetalleBorradorPlanilla[]);
    if ((data || []).length<pagina) break;
  }
  return {fuentes,borradores,periodoExiste:!!periodo};
}
export async function guardarBorradorMensual(mes: string, fila: PrevisualizacionPlanilla, importe: ImportesBorradorPlanilla) {
  const {error} = await exigirSupabase().rpc('rpc_planilla_guardar_borrador',{
    p_mes:inicioMes(mes),p_contrato_id:fila.contrato_id,p_fuente:fila.fuente,
    p_ingreso_basico:importe.ingreso_basico,p_ingreso_extra:importe.ingreso_extra,
    p_bonificaciones:importe.bonificaciones,p_descuento_asistencia:importe.descuento_asistencia,p_sustento:importe.sustento,
  });
  if (error) throw new Error(error.message);
}

import type { ParametrosLiquidacion, ResultadoLiquidacion, LiquidacionPlanilla } from '../types/planillas';
export async function corregirAFP(id:string,afp:string) {
  const {error}=await exigirSupabase().rpc('rpc_planilla_corregir_afp',{p_id:id,p_afp:afp});
  if(error)throw new Error(error.message);
}
export async function calcularLiquidacion(id:string,parametros:ParametrosLiquidacion,guardar=false,huella:string|null=null) {
  const {data,error}=await exigirSupabase().rpc('rpc_planilla_liquidar',{p_detalle_id:id,p_parametros:parametros,p_guardar:guardar,p_huella:huella});
  if(error)throw new Error(error.message);
  return data as ResultadoLiquidacion;
}
export async function listarLiquidaciones(ids:string[]) {
  const filas:LiquidacionPlanilla[]=[];
  for(let i=0;i<ids.length;i+=100){
    const {data,error}=await exigirSupabase().from('planilla_liquidaciones').select('*').in('detalle_id',ids.slice(i,i+100));
    if(error)throw new Error(error.message);
    filas.push(...(data||[]) as LiquidacionPlanilla[]);
  }
  return filas;
}

export async function sugerirImportes(mes:string,fila:PrevisualizacionPlanilla,dias:number,valorDia:number,valorHora:number,recargo1:number,recargo2:number) {
  const {data,error}=await exigirSupabase().rpc('rpc_planilla_sugerir_importes',{p_mes:inicioMes(mes),p_contrato_id:fila.contrato_id,p_fuente:fila.fuente,p_dias:dias,p_valor_dia:valorDia,p_valor_hora:valorHora,p_recargo1:recargo1,p_recargo2:recargo2});
  if(error)throw new Error(error.message);
  return data as {ingreso_basico:number;ingreso_extra:number;descuento_asistencia:number;horas_primer_tramo:number;horas_segundo_tramo:number};
}

import type { MarcacionPlanilla, HorarioPlanilla, TipoDiaPlanilla } from '../types/planillas';
export async function listarMarcacionesAbiertas() {
  const filas: MarcacionPlanilla[] = [];
  for (let i=0;;i+=200) {
    const {data,error}=await exigirSupabase().from('planilla_marcaciones').select('*').is('salida_real',null).order('id').range(i,i+199);
    if(error) throw new Error(error.message);
    filas.push(...(data||[]) as MarcacionPlanilla[]);
    if((data||[]).length<200) return filas;
  }
}
export async function configurarHorario(id:string,h:HorarioPlanilla) {
  const {error}=await exigirSupabase().rpc('rpc_planilla_configurar_horario',{p_contrato:id,p_entrada:h.entrada,p_minutos:h.minutos,p_refrigerio:h.refrigerio,p_dias:h.dias,p_modalidad:h.modalidad||null});
  if(error) throw new Error(error.message);
}
export async function marcarEntrada(id:string,tipo:TipoDiaPlanilla|null=null) {
  const {error}=await exigirSupabase().rpc('rpc_planilla_marcar_entrada',{p_contrato:id,p_tipo:tipo});
  if(error) throw new Error(error.message);
}
export async function marcarSalida(id:string,refrigerio:number|null=null,salidaCorregida:string|null=null,motivo:string|null=null) {
  const {error}=await exigirSupabase().rpc('rpc_planilla_marcar_salida',{p_contrato:id,p_refrigerio:refrigerio,p_salida_corregida:salidaCorregida,p_motivo:motivo});
  if(error) throw new Error(error.message);
}

export async function registrarAusenciaRapida(id:string,fecha:string,tipo:TipoIncidenciaPlanilla) {
  const {error}=await exigirSupabase().rpc('rpc_planilla_registrar_ausencia',{p_contrato:id,p_fecha:fecha,p_tipo:tipo});
  if(error) throw new Error(error.message);
}
