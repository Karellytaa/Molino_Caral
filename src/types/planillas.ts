export interface ColaboradorPlanilla {
  id: string;
  nombre_completo: string;
  cargo: string;
  activo: boolean;
}
export interface ContratoPlanillaInput {
  colaborador_id: string;
  fecha_inicio: string;
  fecha_fin: string | null;
  tipo_contrato: 'INDETERMINADO' | 'PLAZO_FIJO' | 'OTRO';
  regimen_laboral: 'GENERAL' | 'MICROEMPRESA' | 'PEQUENA_EMPRESA' | 'OTRO';
  sueldo_basico: number;
  horas_semanales: number;
  regimen_pensionario: 'ONP' | 'AFP' | 'OTRO';
  afp: string | null;
  asignacion_familiar: boolean;
}
export interface ContratoPlanilla extends ContratoPlanillaInput {
  id: string;
  creado_en: string;
  horario_entrada?: string | null;
  horario_minutos?: number | null;
  horario_refrigerio?: number | null;
  horario_dias?: number[] | null;
  modalidad_afp?: 'FLUJO' | 'SALDO' | null;
}

export type TipoDiaPlanilla = 'LABORABLE' | 'DESCANSO' | 'FERIADO';
export type EstadoAsistencia = 'PRESENTE' | 'AUSENTE' | 'NO_PROGRAMADO';
export interface AsistenciaInput {
  contrato_id: string;
  fecha: string;
  tipo_dia: TipoDiaPlanilla;
  estado: EstadoAsistencia;
  minutos_programados: number;
  entrada: string | null;
  salida: string | null;
  salida_dia_siguiente: boolean;
  minutos_refrigerio: number;
  minutos_tardanza: number;
}
export interface AsistenciaPlanilla extends AsistenciaInput {
  id: string;
  minutos_trabajados: number;
  actualizado_en: string;
}
export type TipoIncidenciaPlanilla = 'HORAS_EXTRA' | 'FALTA_INJUSTIFICADA' | 'PERMISO_CON_GOCE' | 'PERMISO_SIN_GOCE' | 'DESCANSO_MEDICO' | 'VACACIONES';
export type EstadoIncidenciaPlanilla = 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';
export interface IncidenciaPlanilla {
  id: string;
  asistencia_id: string;
  tipo: TipoIncidenciaPlanilla;
  minutos: number;
  estado: EstadoIncidenciaPlanilla;
  creado_en: string;
  resuelto_en: string | null;
}

export interface FuenteBorradorPlanilla {
  sueldo_basico: number;
  regimen_laboral: ContratoPlanilla['regimen_laboral'];
  regimen_pensionario: ContratoPlanilla['regimen_pensionario'];
  afp: string | null;
  asignacion_familiar: boolean;
  inicio: string;
  fin: string;
  dias_calendario: number;
  jornadas: number;
  presentes: number;
  ausentes: number;
  minutos_trabajados: number;
  minutos_tardanza: number;
  minutos_extra_aprobados: number;
  minutos_ausencia_sin_goce: number;
  pendientes: number;
  ausencias_sin_clasificar: number;
  descansos_feriados_trabajados: number;
  jornadas_extensas: number;
  huella: string;
}
export interface PrevisualizacionPlanilla {
  contrato_id: string;
  colaborador_id: string;
  nombre: string;
  fuente: FuenteBorradorPlanilla;
}
export interface ImportesBorradorPlanilla {
  ingreso_basico: number;
  ingreso_extra: number;
  bonificaciones: number;
  descuento_asistencia: number;
  sustento: string;
}
export interface DetalleBorradorPlanilla extends ImportesBorradorPlanilla {
  id: string;
  periodo_id: string;
  contrato_id: string;
  fuente: FuenteBorradorPlanilla;
  subtotal_ingresos: number;
  subtotal_antes_descuentos_legales: number;
  actualizado_en: string;
}

export const AFP_PLANILLA = ['Habitat','Integra','Prima','Profuturo'] as const;
export interface ParametrosLiquidacion {
  base_pension:number; base_seguro:number; base_essalud:number;
  tasa_pension:number; tasa_seguro:number; tasa_comision:number; tasa_essalud:number;
  quinta_categoria:number; otros_descuentos:number; otros_aportes:number;
  modalidad:'FLUJO'|'SALDO'|'NO_APLICA'; verificado:boolean; sustento:string;
}
export interface ResultadoLiquidacion {
  huella:string; ingresos:number; descuento_asistencia:number; subtotal:number;
  pension:number; seguro:number; comision:number; quinta_categoria:number;
  otros_descuentos:number; descuentos_legales:number; neto:number;
  essalud:number; otros_aportes:number; costo:number;
}
export interface LiquidacionPlanilla {
  id:string; detalle_id:string; huella_borrador:string; borrador_actualizado_en:string;
  parametros:ParametrosLiquidacion; resultado:ResultadoLiquidacion; actualizado_en:string;
}

export interface MarcacionPlanilla {
  id: string;
  contrato_id: string;
  fecha: string;
  entrada_real: string;
  salida_real: string | null;
  entrada_programada: string;
  minutos_programados: number;
  minutos_refrigerio: number;
  tipo_dia: TipoDiaPlanilla;
  asistencia_id: string | null;
}
export interface HorarioPlanilla {
  entrada: string;
  minutos: number;
  refrigerio: number;
  dias: number[];
  modalidad: 'FLUJO' | 'SALDO' | '';
}
