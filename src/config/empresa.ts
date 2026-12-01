// Datos legales de la empresa (fuente: Consulta RUC SUNAT).
// "Molino Caral" es el nombre comercial / marca; en documentos va siempre la razón social.
export const EMPRESA = {
  ruc: '20600470583',
  razonSocial: 'DISTRIBUIDORA E IMPORTADORA CARAL S.A.C.',
  nombreComercial: 'Molino Caral',
  domicilioFiscal: 'Cal. Chiclayo Nro. 2021, Cercado, Chongoyape - Chiclayo - Lambayeque',
  actividad: 'CIIU 4630 - Venta al por mayor de alimentos, bebidas y tabaco',
  // Propuesta de formalización: inscripción en el REMYPE como pequeña empresa
  // (ventas estimadas mayores a 150 UIT y menores a 1 700 UIT).
  regimenLaboral: 'PEQUENA_EMPRESA' as const,
} as const;

export type RegimenLaboral = 'GENERAL' | 'MICROEMPRESA' | 'PEQUENA_EMPRESA' | 'OTRO';

export const NOMBRE_REGIMEN: Record<RegimenLaboral, string> = {
  GENERAL: 'Régimen general',
  MICROEMPRESA: 'Microempresa (REMYPE)',
  PEQUENA_EMPRESA: 'Pequeña empresa (REMYPE)',
  OTRO: 'Otro',
};

// Reglas laborales por régimen (D.S. 013-2013-PRODUCE, TUO Ley MYPE; D.Leg. 713; D.S. 001-97-TR; Ley 27735).
// factorCts / factorGratificacion: proporción respecto del régimen general.
export const REGLAS_REGIMEN: Record<RegimenLaboral, {
  diasVacaciones: number;
  factorCts: number;
  factorGratificacion: number;
  indemnizacionDiasPorAno: number;
  indemnizacionTopeDias: number;
  essaludObligatorio: boolean;
  asignacionFamiliarObligatoria: boolean;
}> = {
  GENERAL: { diasVacaciones: 30, factorCts: 1, factorGratificacion: 1, indemnizacionDiasPorAno: 45, indemnizacionTopeDias: 360, essaludObligatorio: true, asignacionFamiliarObligatoria: true },
  PEQUENA_EMPRESA: { diasVacaciones: 15, factorCts: 0.5, factorGratificacion: 0.5, indemnizacionDiasPorAno: 20, indemnizacionTopeDias: 120, essaludObligatorio: true, asignacionFamiliarObligatoria: false },
  MICROEMPRESA: { diasVacaciones: 15, factorCts: 0, factorGratificacion: 0, indemnizacionDiasPorAno: 10, indemnizacionTopeDias: 90, essaludObligatorio: false, asignacionFamiliarObligatoria: false },
  OTRO: { diasVacaciones: 30, factorCts: 1, factorGratificacion: 1, indemnizacionDiasPorAno: 45, indemnizacionTopeDias: 360, essaludObligatorio: true, asignacionFamiliarObligatoria: true },
};
