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
  const { data: lote, error: loteError } = await cliente
    .from('lotes_produccion')
    .insert({
      codigo_lote: input.codigo_lote.trim().toUpperCase(),
      variedad_id: input.variedad_id,
      fecha: input.fecha,
      turno: input.turno,
      horas_operacion: input.horas_operacion,
      merma_kg: input.merma_kg,
      motivo_ajuste_merma: input.motivo_ajuste_merma,
      estado: 'PENDIENTE',
      operario_id: usuario.id,
    })
    .select('id')
    .single();
  if (loteError || !lote) {
    throw new Error(`No se pudo crear el lote de producción: ${loteError?.message || 'respuesta vacía'}`);
  }

  const { error: consumoError } = await cliente.from('consumos_cascara').insert({
    lote_produccion_id: lote.id,
    lote_cascara_id: input.materia_prima_id,
    kg_consumidos: input.kg_consumidos,
  });
  if (consumoError) {
    throw new Error(`El lote se creó, pero no se pudo registrar el consumo: ${consumoError.message}`);
  }

  for (const salida of input.salidas) {
    const { data: salidaCreada, error: salidaError } = await cliente
      .from('salidas_produccion')
      .insert({ ...salida, lote_produccion_id: lote.id })
      .select('id')
      .single();
    if (salidaError || !salidaCreada) {
      throw new Error(`El lote se creó, pero no se pudo registrar una salida: ${salidaError?.message || 'respuesta vacía'}`);
    }

    const { error: movimientoError } = await cliente.from('movimientos_inventario').insert({
      tipo: 'produccion',
      producto_id: salida.producto_id,
      presentacion_id: salida.presentacion_id,
      lote_id: lote.id,
      estiba_id: salida.estiba_id,
      sacos: salida.sacos,
      kg: salida.kg,
      estado: 'PENDIENTE',
      referencia_id: salidaCreada.id,
      registrado_por: usuario.id,
    });
    if (movimientoError) {
      throw new Error(`La salida se creó, pero no se pudo preparar inventario: ${movimientoError.message}`);
    }
  }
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
