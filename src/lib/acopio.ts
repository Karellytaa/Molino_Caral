import { supabase } from './supabase';
import { AgricultorCatalogo, VariedadCatalogo } from '../types/catalogos';
import { PerfilUsuario } from '../types/erp';

export interface LoteCascara {
  id: string;
  codigo_lote: string;
  agricultor_id: string;
  variedad_id: string;
  sacos: number;
  kg: number;
  kg_disponibles: number;
  humedad_pct: number;
  rend_integral_pct: number;
  rend_blanco_pct: number;
  fecha: string;
  registrado_por: string | null;
  creado_en: string;
  agricultor?: { nombre: string; documento: string } | null;
  variedad?: { nombre: string; codigo: string } | null;
  responsable?: { nombre_completo: string } | null;
}

export interface AcopioCatalogos {
  agricultores: AgricultorCatalogo[];
  variedades: VariedadCatalogo[];
}

export interface LoteCascaraInput {
  codigo_lote: string;
  agricultor_id: string;
  variedad_id: string;
  sacos: number;
  kg: number;
  humedad_pct: number;
  rend_integral_pct: number;
  rend_blanco_pct: number;
  fecha: string;
}

export interface CotizacionCompra {
  id: string;
  lote_cascara_id: string;
  precio_fanega: number;
  costo_total: number;
  fecha: string;
  lote?: { codigo_lote: string; agricultor_id: string } | null;
}

function exigirSupabase(): NonNullable<typeof supabase> {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}

export async function listarAcopio(): Promise<{
  lotes: LoteCascara[];
  catalogos: AcopioCatalogos;
  cotizaciones: CotizacionCompra[];
}> {
  const cliente = exigirSupabase();
  const [lotesResult, agricultoresResult, variedadesResult, cotizacionesResult] = await Promise.all([
    cliente
      .from('lotes_cascara')
      .select(
        'id, codigo_lote, agricultor_id, variedad_id, sacos, kg, kg_disponibles, humedad_pct, rend_integral_pct, rend_blanco_pct, fecha, registrado_por, creado_en, agricultores(nombre, documento), variedades(nombre, codigo), perfiles!lotes_cascara_registrado_por_fkey(nombre_completo)'
      )
      .order('fecha', { ascending: false }),
    cliente
      .from('agricultores')
      .select('*')
      .eq('activo', true)
      .order('nombre'),
    cliente
      .from('variedades')
      .select('*')
      .eq('activo', true)
      .order('nombre'),
    cliente
      .from('cotizaciones_compra')
      .select('id, lote_cascara_id, precio_fanega, costo_total, fecha, lotes_cascara(codigo_lote, agricultor_id)')
      .order('fecha', { ascending: false }),
  ]);
  const error = [lotesResult, agricultoresResult, variedadesResult, cotizacionesResult]
    .find((result) => result.error)?.error;
  if (error) throw new Error(`No se pudo cargar Acopio: ${error.message}`);

  const lotes = (lotesResult.data || []).map((lote) => {
    const registro = lote as typeof lote & {
      agricultores?: LoteCascara['agricultor'];
      variedades?: LoteCascara['variedad'];
      perfiles?: LoteCascara['responsable'];
    };
    return {
      ...lote,
      agricultor: registro.agricultores,
      variedad: registro.variedades,
      responsable: registro.perfiles,
    } as LoteCascara;
  });
  return {
    lotes,
    catalogos: {
      agricultores: (agricultoresResult.data || []) as AgricultorCatalogo[],
      variedades: (variedadesResult.data || []) as VariedadCatalogo[],
    },
    cotizaciones: (cotizacionesResult.data || []).map((cotizacion) => {
      const registro = cotizacion as typeof cotizacion & {
        lotes_cascara?: CotizacionCompra['lote'];
      };
      return { ...cotizacion, lote: registro.lotes_cascara } as CotizacionCompra;
    }),
  };
}

export async function registrarLoteCascara(
  input: LoteCascaraInput,
  usuario: PerfilUsuario
): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.from('lotes_cascara').insert({
    ...input,
    codigo_lote: input.codigo_lote.trim().toUpperCase(),
    kg_disponibles: input.kg,
    registrado_por: usuario.id,
  });
  if (error) throw new Error(`No se pudo registrar la recepción: ${error.message}`);
}

export async function registrarCotizacionCompra(
  loteCascaraId: string,
  precioFanega: number
): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.from('cotizaciones_compra').insert({
    lote_cascara_id: loteCascaraId,
    precio_fanega: precioFanega,
    costo_total: 0,
  });
  if (error) throw new Error(`No se pudo registrar la cotización: ${error.message}`);
}
