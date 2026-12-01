// Gobierno de TI con COBIT 2019 (migración 50): tablero de KPI/KGI, inversiones, actas,
// respaldos, calidad de datos y niveles de capacidad.
import { supabase } from './supabase';

function cliente() {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}
function revisar<T>(r: { data: unknown; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export type ProcesoCobit = 'EDM02' | 'APO14' | 'BAI04' | 'BAI02';
export const NOMBRE_PROCESO: Record<ProcesoCobit | 'OTRO', string> = {
  EDM02: 'EDM02 · Entrega de beneficios',
  APO14: 'APO14 · Gestión de datos',
  BAI04: 'BAI04 · Disponibilidad y capacidad',
  BAI02: 'BAI02 · Definición de requisitos',
  OTRO: 'Otro',
};
export type Semaforo = 'VERDE' | 'AMARILLO' | 'ROJO' | 'SIN_DATO';
export interface KpiCobit {
  proceso: ProcesoCobit; codigo: string; nombre: string; valor: number | null; valor_anterior: number | null;
  meta: number | null; sentido: 'MAYOR' | 'MENOR'; unidad: string; desviacion: number | null; semaforo: Semaforo; escalar: boolean;
}
export interface CapacidadProceso { proceso: ProcesoCobit; nivel_actual: number; nivel_meta: number; evaluador: string | null; revisor: string | null; evidencia: string | null; evaluado_en: string }
export interface TableroCobit { mes: string; kpis: KpiCobit[]; capacidad: CapacidadProceso[]; acuerdos: { pendientes: number; vencidos: number } }

export type EstadoInversion = 'PROPUESTA' | 'APROBADA' | 'EN_EJECUCION' | 'CERRADA' | 'DESCARTADA';
export interface InversionTI {
  id: string; nombre: string; proceso: ProcesoCobit | 'OTRO'; caso_negocio: string | null;
  costo_estimado: number; beneficio_estimado: number; costo_real: number | null; beneficio_real: number | null;
  estado: EstadoInversion; responsable_id: string | null; caso_aprobado_en: string | null; ejecucion_iniciada_en: string | null;
  cerrada_en: string | null; ultima_revision: string | null; nota_revision: string | null;
}
export interface InversionInput {
  nombre: string; proceso: InversionTI['proceso']; caso_negocio: string; costo_estimado: number; beneficio_estimado: number;
  costo_real: number | null; beneficio_real: number | null; estado: EstadoInversion;
}
export interface ActaReunion { id: string; fecha: string; asistentes: string; temas: string }
export interface AcuerdoActa { id: string; acta_id: string; acuerdo: string; responsable: string; plazo: string; kpi_codigo: string | null; estado: 'PENDIENTE' | 'CUMPLIDO' | 'VENCIDO_REPROGRAMADO'; cerrado_en: string | null }
export interface AcuerdoInput { acuerdo: string; responsable: string; plazo: string; kpi_codigo: string }
export type TipoRespaldo = 'EXPORTACION_SISTEMA' | 'RESPALDO_SUPABASE' | 'PRUEBA_RESTAURACION';
export interface Respaldo { id: string; fecha: string; tipo: TipoRespaldo; alcance: string; exitoso: boolean; restauracion_verificada: boolean; observacion: string | null }
export interface DatoCritico { id: string; dato: string; area: string; tabla_origen: string | null; responsable: string; clasificacion: 'PUBLICO' | 'INTERNO' | 'CONFIDENCIAL'; frecuencia_respaldo: string; activo: boolean }
export interface Duplicado { maestro: string; criterio: string; valor: string; cantidad: number; nombres: string }
export interface Incompleto { maestro: string; id: string; nombre: string; faltantes: string }
export type CodigoKpiManual = 'LB_HORAS_PARADA' | 'HORAS_MANUALES' | 'LB_HORAS_MANUALES' | 'REQ_TOTAL' | 'REQ_CUBIERTOS';
export interface KpiManual { mes: string; codigo: CodigoKpiManual; valor: number; nota: string | null }

export async function tableroCobit(mes: string): Promise<TableroCobit> {
  return revisar<TableroCobit>(await cliente().rpc('rpc_tablero_cobit', { p_mes: `${mes}-01` }));
}
export async function listarKpiManual(): Promise<KpiManual[]> {
  return revisar<KpiManual[]>(await cliente().from('cobit_kpi_manual').select('mes,codigo,valor,nota').order('mes', { ascending: false })) || [];
}
export async function guardarKpiManual(mes: string, codigo: CodigoKpiManual, valor: number, nota: string) {
  revisar(await cliente().rpc('rpc_kpi_manual_guardar', { p_mes: `${mes}-01`, p_codigo: codigo, p_valor: valor, p_nota: nota }));
}
export async function guardarCapacidad(c: { proceso: ProcesoCobit; nivel_actual: number; nivel_meta: number; evaluador: string; revisor: string; evidencia: string }) {
  revisar(await cliente().rpc('rpc_capacidad_guardar', { p_proceso: c.proceso, p_actual: c.nivel_actual, p_meta: c.nivel_meta, p_evaluador: c.evaluador, p_revisor: c.revisor, p_evidencia: c.evidencia }));
}

export async function listarInversiones(): Promise<InversionTI[]> {
  return revisar<InversionTI[]>(await cliente().from('inversiones_ti').select('*').order('creado_en', { ascending: false })) || [];
}
export async function guardarInversion(id: string | null, p: InversionInput) {
  return revisar<string>(await cliente().rpc('rpc_inversion_guardar', { p_id: id, p }));
}
export async function revisarInversion(id: string, nota: string) {
  revisar(await cliente().rpc('rpc_inversion_revisar', { p_id: id, p_nota: nota }));
}

export async function listarActas() {
  const [a, b] = await Promise.all([
    cliente().from('actas_reunion').select('id,fecha,asistentes,temas').order('fecha', { ascending: false }),
    cliente().from('acta_acuerdos').select('*').order('plazo'),
  ]);
  return { actas: revisar<ActaReunion[]>(a) || [], acuerdos: revisar<AcuerdoActa[]>(b) || [] };
}
export async function crearActa(fecha: string, asistentes: string, temas: string, acuerdos: AcuerdoInput[]) {
  return revisar<string>(await cliente().rpc('rpc_acta_crear', { p_fecha: fecha, p_asistentes: asistentes, p_temas: temas, p_acuerdos: acuerdos }));
}
export async function cambiarEstadoAcuerdo(id: string, estado: AcuerdoActa['estado'], plazo?: string) {
  revisar(await cliente().rpc('rpc_acuerdo_estado', { p_id: id, p_estado: estado, p_plazo: plazo || null }));
}

export async function listarRespaldos(): Promise<Respaldo[]> {
  return revisar<Respaldo[]>(await cliente().from('respaldos').select('id,fecha,tipo,alcance,exitoso,restauracion_verificada,observacion').order('fecha', { ascending: false })) || [];
}
export async function registrarRespaldo(r: { fecha: string; tipo: TipoRespaldo; alcance: string; exitoso: boolean; verificada: boolean; observacion: string }) {
  return revisar<string>(await cliente().rpc('rpc_respaldo_registrar', { p_fecha: r.fecha, p_tipo: r.tipo, p_alcance: r.alcance, p_exitoso: r.exitoso, p_verificada: r.verificada, p_observacion: r.observacion }));
}
/** Descarga los datos maestros y operativos críticos que el usuario puede leer. */
export const TABLAS_EXPORTABLES = ['clientes', 'agricultores', 'proveedores', 'lotes_cascara', 'lotes_produccion', 'analisis_calidad', 'pedidos', 'cuotas', 'insumos_inventario', 'mant_planes', 'mant_ejecuciones', 'plan_produccion', 'ordenes_compra', 'datos_criticos'] as const;
export async function exportarTabla(tabla: string): Promise<Record<string, unknown>[]> {
  const filas: Record<string, unknown>[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await cliente().from(tabla).select('*').range(i, i + 999);
    if (error) throw new Error(`${tabla}: ${error.message}`);
    filas.push(...((data || []) as Record<string, unknown>[]));
    if ((data || []).length < 1000) return filas;
  }
}

export async function listarDatosCriticos(): Promise<DatoCritico[]> {
  return revisar<DatoCritico[]>(await cliente().from('datos_criticos').select('*').order('area')) || [];
}
export async function guardarDatoCritico(id: string | null, p: Omit<DatoCritico, 'id'>) {
  return revisar<string>(await cliente().rpc('rpc_dato_critico_guardar', { p_id: id, p }));
}
export async function listarDuplicados(): Promise<Duplicado[]> {
  return revisar<Duplicado[]>(await cliente().rpc('rpc_duplicados')) || [];
}
export async function listarIncompletos(): Promise<Incompleto[]> {
  return revisar<Incompleto[]>(await cliente().rpc('rpc_incompletos')) || [];
}
