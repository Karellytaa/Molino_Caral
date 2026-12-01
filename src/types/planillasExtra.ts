// Tipos de las ampliaciones de planillas (migraciones 41 a 46).

export interface EmpresaConfiguracion {
  ruc: string;
  razon_social: string;
  nombre_comercial: string | null;
  domicilio_fiscal: string;
  actividad_economica: string | null;
  regimen_laboral: 'GENERAL' | 'MICROEMPRESA' | 'PEQUENA_EMPRESA';
  remype_numero: string | null;
  remype_fecha: string | null;
  actividad_riesgo_sctr: boolean;
  tasa_vida_ley: number;
  tasa_sctr_salud: number;
  tasa_sctr_pension: number;
  tasa_retencion_4ta: number;
  monto_minimo_retencion_4ta: number;
}

// ---------- C. Ficha del trabajador ----------
export interface FichaTrabajador {
  fecha_ingreso: string;
  area: string | null;
  fecha_nacimiento: string | null;
  direccion: string | null;
  cuspp: string | null;
  fecha_afiliacion_afp: string | null;
  condicion_pension: 'APORTANTE' | 'PENSIONISTA' | 'EXONERADO';
  seguro_salud: 'ESSALUD' | 'EPS' | 'SIS';
  eps_entidad: string | null;
  banco_sueldo: string | null;
  cuenta_sueldo: string | null;
  banco_cts: string | null;
  cuenta_cts: string | null;
  vida_ley: boolean;
  vida_ley_aseguradora: string | null;
  vida_ley_poliza: string | null;
  sctr: boolean;
  sctr_aseguradora: string | null;
  sctr_poliza: string | null;
  actualizado_en?: string;
}
export interface FilaFicha {
  colaborador_id: string;
  nombre_completo: string;
  dni: string;
  cargo: string;
  email: string;
  activo: boolean;
  ficha: FichaTrabajador | null;
}

// ---------- D/E. Conceptos del mes ----------
export type TipoConcepto =
  | 'FERIADO_TRABAJADO' | 'DESCANSO_TRABAJADO' | 'NOCTURNO' | 'SUBSIDIO_INCAPACIDAD' | 'SUBSIDIO_MATERNIDAD' | 'BONO_OTRO'
  | 'ADELANTO' | 'PRESTAMO_CUOTA' | 'DESCUENTO_OTRO';
export interface ConceptoMes {
  id: string;
  contrato_id: string;
  mes: string;
  tipo: TipoConcepto;
  naturaleza: 'INGRESO' | 'DESCUENTO' | 'INFORMATIVO';
  monto: number;
  detalle: string;
  prestamo_id: string | null;
  anulado: boolean;
  creado_en: string;
}
export interface Prestamo {
  id: string;
  contrato_id: string;
  fecha: string;
  monto_total: number;
  cuotas: number;
  mes_inicio: string;
  motivo: string;
  estado: 'ACTIVO' | 'ANULADO';
  creado_en: string;
}
export interface RetencionJudicial {
  id: string;
  contrato_id: string;
  beneficiario: string;
  expediente: string;
  tipo: 'PORCENTAJE' | 'MONTO';
  valor: number;
  desde: string;
  hasta: string | null;
  activo: boolean;
}
export interface ResumenConceptosMes {
  ingresos: number;
  subsidios: number;
  descuentos: number;
  adelantos: number;
  prestamos: number;
  retencion_judicial: number;
  otros_descuentos: number;
  quinta: number;
  quinta_detalle: Record<string, number | string>;
  aportes_empleador: number;
  aportes_detalle: Record<string, number>;
  sustento: string;
}

// ---------- F. Beneficios, vacaciones y cese ----------
export interface GoceVacaciones {
  id: string;
  contrato_id: string;
  desde: string;
  hasta: string;
  dias: number;
  observacion: string | null;
  anulado: boolean;
}
export type MotivoCese = 'RENUNCIA' | 'DESPIDO_ARBITRARIO' | 'TERMINO_CONTRATO' | 'MUTUO_DISENSO' | 'FALTA_GRAVE' | 'OTRO';
export interface EntradaCese {
  base: number;
  ultima_grati: number;
  meses_cts: number;
  dias_cts: number;
  meses_grati: number;
  tasa_bono: number;
  dias_vac_pendientes: number;
  meses_vac_truncos: number;
  dias_vac_truncos: number;
  anos_servicio: number;
  meses_servicio: number;
  otros_ingresos: number;
  otros_descuentos: number;
  sustento: string;
  verificado: boolean;
}
export interface ResultadoCese {
  regimen: string;
  cts: number;
  gratificacion: number;
  bonificacion: number;
  vacaciones_pendientes: number;
  vacaciones_truncas: number;
  indemnizacion: number;
  otros_ingresos: number;
  otros_descuentos: number;
  total: number;
  huella: string;
}
export interface CeseGuardado {
  id: string;
  contrato_id: string;
  fecha_cese: string;
  motivo: MotivoCese;
  entradas: EntradaCese;
  resultado: ResultadoCese;
  actualizado_en: string;
}

// ---------- H. Prestadores por honorarios ----------
export interface Prestador {
  id: string;
  tipo_doc: 'DNI' | 'RUC';
  numero_doc: string;
  nombre: string;
  servicio: string;
  area: string | null;
  banco: string | null;
  cuenta: string | null;
  suspension_numero: string | null;
  suspension_anio: number | null;
  activo: boolean;
  colaborador_id: string | null;
  creado_en: string;
}
export interface ReciboHonorarios {
  id: string;
  prestador_id: string;
  serie: string;
  numero: string;
  fecha_emision: string;
  concepto: string;
  monto: number;
  retencion: number;
  neto: number;
  archivo_path: string | null;
  estado: 'PENDIENTE' | 'PAGADO' | 'ANULADO';
  fecha_pago: string | null;
  medio_pago: string | null;
  motivo_anulacion: string | null;
  creado_en: string;
}

// ---------- I. Cierre ----------
export interface PeriodoPlanilla {
  id: string;
  mes: string;
  estado: 'BORRADOR' | 'CERRADO' | 'PAGADO';
  cerrado_en: string | null;
  pagado_en: string | null;
  fecha_pago: string | null;
}
export interface EntregaBoleta {
  detalle_id: string;
  entregado_en: string;
  medio: 'FISICA_FIRMADA' | 'CORREO' | 'OTRO';
  observacion: string | null;
}
