// Operaciones de planta (migraciones 47 y 48): mantenimiento preventivo, repuestos críticos,
// plan de producción y capacidad, control de calidad por lote y trazabilidad.
import { supabase } from './supabase';

function cliente() {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}
function revisar<T>(r: { data: unknown; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

// ---------- Tipos ----------
export interface EquipoLinea { id: string; codigo: string; nombre: string; orden_linea: number; activo: boolean }
export interface PlanMantenimiento {
  id: string; equipo_id: string; tarea: string; frecuencia_dias: number; duracion_horas: number;
  responsable_id: string | null; proxima_fecha: string; activo: boolean;
}
export interface PlanMantenimientoInput {
  equipo_id: string; tarea: string; frecuencia_dias: number; duracion_horas: number;
  responsable_id: string | null; proxima_fecha: string; activo: boolean;
}
export interface EjecucionMantenimiento {
  id: string; plan_id: string; fecha_programada: string; fecha_ejecucion: string; horas: number;
  observacion: string | null; a_tiempo: boolean;
}
export interface Responsable { id: string; nombre: string }
export interface InsumoBasico { id: string; codigo: string; nombre: string; categoria: string; unidad: string; activo: boolean }
export interface RepuestoEquipo { insumo_id: string; equipo_id: string; critico: boolean }
export interface RepuestoUsado { insumo_id: string; cantidad: number }
export interface PlanProduccionMes { mes: string; toneladas_programadas: number; capacidad_t: number; observacion: string | null }
export interface ResumenProduccionMes {
  mes: string; programado_t: number | null; producido_t: number; capacidad_t: number | null;
  cumplimiento: number | null; horas_parada: number; lotes: number;
}
export interface ParadasEquipo { equipo_id: string; equipo: string; orden_linea: number; horas: number; paradas: number }
export interface ParametrosCalidad { humedad_max: number; quebrado_max: number; blancura_min: number; impurezas_max: number }
export type ResultadoCalidad = 'APROBADO' | 'OBSERVADO' | 'RECHAZADO';
export interface AnalisisCalidad {
  id: string; lote_produccion_id: string; fecha: string; humedad_pct: number; quebrado_pct: number; blancura: number;
  impurezas_pct: number; coccion: 'BUENA' | 'REGULAR' | 'DEFICIENTE'; calibracion_obtenida: string | null;
  resultado: ResultadoCalidad; motivo: string | null; observacion: string | null;
}
export interface AnalisisCalidadInput {
  lote_produccion_id: string; humedad_pct: number; quebrado_pct: number; blancura: number; impurezas_pct: number;
  coccion: AnalisisCalidad['coccion']; calibracion_obtenida: string; observacion: string;
}
export interface LoteBasico { id: string; codigo_lote: string; fecha: string; turno: string; estado: string }
export interface ResultadoBusquedaTraza { lote_id: string; codigo: string; fecha: string; estado: string; calidad: string; coincidencia: string }
export interface Trazabilidad {
  lote: { id: string; codigo: string; fecha: string; turno: string; estado: string; merma_kg: number; horas_operacion: number; variedad: string; calidad: string };
  origen: { lote_cascara: string; fecha: string; kg_consumidos: number; humedad: number; impurezas: number; agricultor: string; documento: string; zona: string; precio_fanega: number | null }[];
  salidas: { producto: string; categoria: string; sacos: number; kg: number; estiba: string }[];
  calidad: AnalisisCalidad[];
  destinos: { pedido: string; fecha: string; estado: string; cliente: string; documento: string; destino: string; calibracion: string; sacos: number; kg: number; salida_garita: string | null }[];
}

// ---------- Catálogos de apoyo ----------
export async function listarEquipos(): Promise<EquipoLinea[]> {
  return revisar<EquipoLinea[]>(await cliente().from('equipos').select('id,codigo,nombre,orden_linea,activo').order('orden_linea')) || [];
}
export async function listarInsumos(): Promise<InsumoBasico[]> {
  return revisar<InsumoBasico[]>(await cliente().from('insumos_inventario').select('id,codigo,nombre,categoria,unidad,activo').order('nombre')) || [];
}
export async function listarResponsables(): Promise<Responsable[]> {
  return revisar<Responsable[]>(await cliente().rpc('rpc_responsables_mantenimiento')) || [];
}
// ---------- Mantenimiento preventivo ----------
export async function listarMantenimientoPreventivo() {
  const [planes, ejecuciones] = await Promise.all([
    cliente().from('mant_planes').select('*').order('proxima_fecha'),
    cliente().from('mant_ejecuciones').select('id,plan_id,fecha_programada,fecha_ejecucion,horas,observacion,a_tiempo').order('fecha_ejecucion', { ascending: false }).limit(300),
  ]);
  return { planes: revisar<PlanMantenimiento[]>(planes) || [], ejecuciones: revisar<EjecucionMantenimiento[]>(ejecuciones) || [] };
}
export async function guardarPlanMantenimiento(id: string | null, p: PlanMantenimientoInput) {
  return revisar<string>(await cliente().rpc('rpc_mant_guardar_plan', { p_id: id, p }));
}
export async function registrarEjecucion(planId: string, fecha: string, horas: number, observacion: string, repuestos: RepuestoUsado[]) {
  return revisar<string>(await cliente().rpc('rpc_mant_registrar_ejecucion', { p_plan: planId, p_fecha: fecha, p_horas: horas, p_observacion: observacion, p_repuestos: repuestos }));
}

// ---------- Repuestos ----------
export async function listarRepuestosEquipo(): Promise<RepuestoEquipo[]> {
  return revisar<RepuestoEquipo[]>(await cliente().from('repuestos_equipo').select('*')) || [];
}
export async function vincularRepuesto(insumoId: string, equipoId: string, vincular: boolean) {
  revisar(await cliente().rpc('rpc_repuesto_vincular', { p_insumo: insumoId, p_equipo: equipoId, p_vincular: vincular }));
}
export async function crearRepuesto(codigo: string, nombre: string, unidad: string, minimo: number, equipoId: string | null) {
  return revisar<string>(await cliente().rpc('rpc_repuesto_crear', { p_codigo: codigo, p_nombre: nombre, p_unidad: unidad, p_minimo: minimo, p_equipo: equipoId }));
}

// ---------- Plan de producción ----------
export async function listarPlanProduccion(): Promise<PlanProduccionMes[]> {
  return revisar<PlanProduccionMes[]>(await cliente().from('plan_produccion').select('mes,toneladas_programadas,capacidad_t,observacion').order('mes', { ascending: false })) || [];
}
export async function guardarPlanProduccion(mes: string, toneladas: number, capacidad: number, observacion: string) {
  revisar(await cliente().rpc('rpc_guardar_plan_produccion', { p_mes: `${mes}-01`, p_toneladas: toneladas, p_capacidad: capacidad, p_observacion: observacion }));
}
export async function resumenProduccion(desde: string, hasta: string): Promise<ResumenProduccionMes[]> {
  return revisar<ResumenProduccionMes[]>(await cliente().rpc('rpc_resumen_produccion', { p_desde: desde, p_hasta: hasta })) || [];
}
export async function paradasPorEquipo(desde: string, hasta: string): Promise<ParadasEquipo[]> {
  return revisar<ParadasEquipo[]>(await cliente().rpc('rpc_paradas_por_equipo', { p_desde: desde, p_hasta: hasta })) || [];
}

// ---------- Calidad ----------
export async function obtenerParametrosCalidad(): Promise<ParametrosCalidad> {
  return revisar<ParametrosCalidad>(await cliente().from('parametros_calidad').select('humedad_max,quebrado_max,blancura_min,impurezas_max').single());
}
export async function guardarParametrosCalidad(p: ParametrosCalidad) {
  revisar(await cliente().rpc('rpc_guardar_parametros_calidad', { p_humedad: p.humedad_max, p_quebrado: p.quebrado_max, p_blancura: p.blancura_min, p_impurezas: p.impurezas_max }));
}
export async function listarLotesRecientes(): Promise<LoteBasico[]> {
  return revisar<LoteBasico[]>(await cliente().from('lotes_produccion').select('id,codigo_lote,fecha,turno,estado').order('fecha', { ascending: false }).limit(200)) || [];
}
export async function listarAnalisisCalidad(): Promise<AnalisisCalidad[]> {
  return revisar<AnalisisCalidad[]>(await cliente().from('analisis_calidad').select('*').order('fecha', { ascending: false }).limit(500)) || [];
}
export async function registrarAnalisisCalidad(a: AnalisisCalidadInput) {
  return revisar<{ id: string; resultado: ResultadoCalidad; motivo: string | null }>(await cliente().rpc('rpc_registrar_analisis_calidad', { p: a }));
}

// ---------- Trazabilidad ----------
export async function buscarTrazabilidad(texto: string): Promise<ResultadoBusquedaTraza[]> {
  return revisar<ResultadoBusquedaTraza[]>(await cliente().rpc('rpc_buscar_trazabilidad', { p_texto: texto })) || [];
}
export async function obtenerTrazabilidad(loteId: string): Promise<Trazabilidad> {
  return revisar<Trazabilidad>(await cliente().rpc('rpc_trazabilidad_lote', { p_lote: loteId }));
}
