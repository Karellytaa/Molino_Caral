export const CAMPOS_PARAMETROS = [
  ['onp','ONP (%)'],['afp','AFP fondo (%)'],['seguro','Prima AFP (%)'],['essalud','EsSalud (%)'],
  ['Habitat','Habitat flujo (%)'],['Integra','Integra flujo (%)'],['Prima','Prima flujo (%)'],['Profuturo','Profuturo flujo (%)'],
  ['tope_seguro','Tope asegurable AFP (S/)'],['minimo_essalud','Base mínima EsSalud (S/)'],['asignacion','Asignación familiar mensual (S/) — 10 % de la RMV'],
  ['rmv','Remuneración mínima vital del mes (S/)'],['uit','UIT del año (S/)']
] as const;
export type ClaveParametro = typeof CAMPOS_PARAMETROS[number][0];
export type ParametrosMes = Record<ClaveParametro,number>;
export interface ConfiguracionMes {id:string; mes:string; parametros:ParametrosMes; fuente:string; actualizado_en:string}
export interface EntradaAuto {dias:number; horas:number; bonos:number; familiar:number; adicional_ordinario:number; renta:number; otros:number; aportes:number; modalidad:'FLUJO'|'SALDO'|'NO_APLICA'; verificado:boolean}
export interface ResultadoAuto {huella:string; existente:boolean; basico:number; extra:number; bonificaciones:number; descuento_asistencia:number; subtotal:number; pension:number; seguro:number; comision:number; quinta:number; otros:number; essalud:number; otros_aportes:number; neto:number; costo:number; base_pension:number; base_essalud:number}
export type TipoBeneficio='CTS'|'GRATIFICACION'|'VACACIONES';
export interface EntradaBeneficio {base:number; meses:number; dias:number; grati:number; tasa:number; derecho:number; tomado:number; verificado:boolean; sustento:string}
export interface ResultadoBeneficio {huella:string; monto:number; bonificacion:number; total:number; saldo_dias:number}
export interface BeneficioGuardado {id:string; contrato_id:string; tipo:TipoBeneficio; corte:string; entradas:EntradaBeneficio; resultado:ResultadoBeneficio; actualizado_en:string}
