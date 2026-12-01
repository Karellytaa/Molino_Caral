import { supabase } from './supabase';
import { PerfilUsuario } from '../types/erp';

export interface MateriaPrimaProduccion {
  id: string;
  codigo_lote: string;
  variedad_id: string;
  variedad_nombre: string;
  kg_disponibles: number;
}

export interface ProductoProduccion {
  id: string;
  codigo: string;
  nombre: string;
  categoria: string;
}

export interface OpcionProduccion {
  id: string;
  codigo: string;
  nombre: string;
}

export interface LoteProduccion {
  id: string;
  codigo_lote: string;
  fecha: string;
  turno: 'MANANA' | 'TARDE' | 'NOCHE';
  horas_operacion: number;
  estado: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';
  merma_kg: number;
  motivo_ajuste_merma: string | null;
  rendimiento: {
    kg_cascara_entrada: number;
    kg_arroz_pilado: number;
    pct_arroz_pilado: number;
    kg_descarte: number;
    kg_polvillo: number;
    kg_arrocillo: number;
    kg_granza: number;
    kg_pajilla: number;
    kg_merma: number;
  } | null;
}

export interface SalidaProduccionInput {
  producto_id: string;
  presentacion_id: string | null;
  estiba_id: string;
  sacos: number;
  kg: number;
}

export interface LoteProduccionInput {
  codigo_lote: string;
  variedad_id: string;
  fecha: string;
  turno: 'MANANA' | 'TARDE' | 'NOCHE';
  horas_operacion: number;
  merma_kg: number;
  motivo_ajuste_merma: string | null;
  materia_prima_id: string;
  kg_consumidos: number;
  consumos?: Array<{ lote_cascara_id: string; kg_consumidos: number }>;
  salidas: SalidaProduccionInput[];
}

function exigirSupabase(): NonNullable<typeof supabase> {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}

function numero(value: unknown): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function listarProduccion(): Promise<{
  lotes: LoteProduccion[];
  materiasPrimas: MateriaPrimaProduccion[];
  productos: ProductoProduccion[];
  presentaciones: OpcionProduccion[];
  estibas: OpcionProduccion[];
}> {
  const cliente = exigirSupabase();
  const [lotesResult, rendimientoResult, materiaResult, productosResult, presentacionesResult, estibasResult] =
    await Promise.all([
      cliente
        .from('lotes_produccion')
        .select('id, codigo_lote, fecha, turno, horas_operacion, estado, merma_kg, motivo_ajuste_merma')
        .order('fecha', { ascending: false }),
      cliente
        .from('rendimiento_por_lote')
        .select(
          'lote_produccion_id, kg_cascara_entrada, kg_arroz_pilado, pct_arroz_pilado, kg_descarte, kg_polvillo, kg_arrocillo, kg_granza, kg_pajilla, kg_merma'
        ),
      cliente
        .from('lotes_cascara')
        .select('id, codigo_lote, variedad_id, kg_disponibles, variedades(nombre)')
        .gt('kg_disponibles', 0)
        .order('fecha', { ascending: false }),
      cliente.from('productos').select('id, codigo, nombre, categoria').eq('activo', true).order('nombre'),
      cliente.from('presentaciones').select('id, codigo, nombre').eq('activo', true).order('kg'),
      cliente.from('estibas').select('id, codigo, ubicacion').eq('activo', true).order('codigo'),
    ]);

  const error = [
    lotesResult,
    rendimientoResult,
    materiaResult,
    productosResult,
    presentacionesResult,
    estibasResult,
  ].find((result) => result.error)?.error;
  if (error) throw new Error(`No se pudo cargar Producción: ${error.message}`);

  const rendimiento = new Map(
    (rendimientoResult.data || []).map((item) => [
      String(item.lote_produccion_id),
      {
        kg_cascara_entrada: numero(item.kg_cascara_entrada),
        kg_arroz_pilado: numero(item.kg_arroz_pilado),
        pct_arroz_pilado: numero(item.pct_arroz_pilado),
        kg_descarte: numero(item.kg_descarte),
        kg_polvillo: numero(item.kg_polvillo),
        kg_arrocillo: numero(item.kg_arrocillo),
        kg_granza: numero(item.kg_granza),
        kg_pajilla: numero(item.kg_pajilla),
        kg_merma: numero(item.kg_merma),
      },
    ])
  );

  return {
    lotes: (lotesResult.data || []).map((item) => ({
      ...item,
      horas_operacion: numero(item.horas_operacion),
      merma_kg: numero(item.merma_kg),
      rendimiento: rendimiento.get(String(item.id)) || null,
    })) as LoteProduccion[],
    materiasPrimas: (materiaResult.data || []).map((item) => {
      const variedad = item.variedades as { nombre?: string } | null;
      return {
        id: item.id,
        codigo_lote: item.codigo_lote,
        variedad_id: item.variedad_id,
        variedad_nombre: variedad?.nombre || 'Sin variedad',
        kg_disponibles: numero(item.kg_disponibles),
      };
    }),
    productos: (productosResult.data || []) as ProductoProduccion[],
    presentaciones: (presentacionesResult.data || []) as OpcionProduccion[],
    estibas: (estibasResult.data || []).map((item) => ({
      id: item.id,
      codigo: item.codigo,
      nombre: `${item.codigo} · ${item.ubicacion}`,
    })),
  };
}

export async function registrarLoteProduccion(
  input: LoteProduccionInput,
  usuario: PerfilUsuario
): Promise<void> {
  const cliente = exigirSupabase();
  const consumos = input.consumos || [{
    lote_cascara_id: input.materia_prima_id,
    kg_consumidos: input.kg_consumidos,
  }];
  const { error } = await cliente.rpc('rpc_registrar_lote_produccion', {
    p_lote: {
      codigo_lote: input.codigo_lote.trim().toUpperCase(),
      variedad_id: input.variedad_id,
      fecha: input.fecha,
      turno: input.turno,
      horas_operacion: input.horas_operacion,
      merma_kg: input.merma_kg,
      motivo_ajuste_merma: input.motivo_ajuste_merma,
    },
    p_consumos: consumos,
    p_salidas: input.salidas,
  });
  if (error) throw new Error(`No se pudo registrar el lote de producción: ${error.message}`);
}

export async function decidirLoteProduccion(
  loteId: string,
  decision: 'APROBADO' | 'RECHAZADO'
): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.rpc('rpc_aprobar_lote_produccion', {
    p_lote_id: loteId,
    p_decision: decision,
  });
  if (error) throw new Error(`No se pudo actualizar el lote: ${error.message}`);
}
export interface ParadaMaquina {
  id: string;
  equipo_id: string;
  inicio: string;
  fin: string | null;
  causa: string;
  estado: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';
}

export async function listarParadasMaquina(): Promise<{ equipos: (OpcionProduccion & { activo: boolean })[]; paradas: ParadaMaquina[] }> {
  const cliente = exigirSupabase();
  const [equipos, paradas] = await Promise.all([
    cliente.from('equipos').select('id, codigo, nombre, activo').order('orden_linea'),
    cliente.from('paradas_maquina').select('id, equipo_id, inicio, fin, causa, estado').order('inicio', { ascending: false }),
  ]);
  if (equipos.error || paradas.error) throw new Error((equipos.error ?? paradas.error)!.message);
  return { equipos: equipos.data, paradas: paradas.data as ParadaMaquina[] };
}

export async function registrarParadaMaquina(
  input: Pick<ParadaMaquina, 'equipo_id' | 'inicio' | 'fin' | 'causa'>,
  usuarioId: string
): Promise<void> {
  const { error } = await exigirSupabase().from('paradas_maquina').insert({ ...input, registrado_por: usuarioId });
  if (error) throw new Error(error.message);
}

export async function decidirParadaMaquina(
  id: string, estado: 'APROBADO' | 'RECHAZADO', usuarioId: string
): Promise<void> {
  const { data, error } = await exigirSupabase().from('paradas_maquina')
    .update({ estado, aprobado_por: usuarioId }).eq('id', id).eq('estado', 'PENDIENTE').select('id').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('La parada ya fue revisada o tu rol no puede modificarla.');
}


export interface SalidaLoteProduccion {
  id: string;
  producto: string;
  presentacion: string;
  estiba: string;
  kg: number;
  sacos: number;
}

export async function listarSalidasLoteProduccion(loteId: string): Promise<SalidaLoteProduccion[]> {
  const { data, error } = await exigirSupabase().from('salidas_produccion')
    .select('id, kg, sacos, productos(nombre), presentaciones(nombre), estibas(codigo,ubicacion)')
    .eq('lote_produccion_id', loteId)
    .order('creado_en').order('id');
  if (error) throw new Error(`No se pudieron consultar las salidas del lote: ${error.message}`);
  return (data ?? []).map((item) => {
    const producto = item.productos as unknown as { nombre: string } | null;
    const presentacion = item.presentaciones as unknown as { nombre: string } | null;
    const estiba = item.estibas as unknown as { codigo: string; ubicacion: string } | null;
    return {
      id: item.id, producto: producto?.nombre ?? 'Producto', presentacion: presentacion?.nombre ?? 'Granel',
      estiba: estiba ? `${estiba.codigo} · ${estiba.ubicacion}` : '—', kg: numero(item.kg), sacos: numero(item.sacos),
    };
  });
}
