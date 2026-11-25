import { supabase } from './supabase';
import { PerfilUsuario } from '../types/erp';

export interface StockInventario {
  producto_id: string;
  producto_codigo: string;
  producto_nombre: string;
  producto_categoria: string;
  presentacion_id: string | null;
  presentacion_nombre: string;
  lote_id: string | null;
  estiba_id: string;
  estiba_codigo: string;
  estiba_ubicacion: string;
  sacos_pendiente: number;
  kg_pendiente: number;
  sacos_disponible: number;
  kg_disponible: number;
}

export interface MovimientoInventario {
  id: string;
  tipo: 'acopio' | 'produccion' | 'traslado' | 'despacho' | 'ajuste';
  producto_id: string;
  presentacion_id: string | null;
  lote_id: string | null;
  estiba_id: string;
  sacos: number;
  kg: number;
  estado: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';
  motivo: string | null;
  creado_en: string;
}

export interface OpcionInventario {
  id: string;
  codigo: string;
  nombre: string;
}

export interface LoteInventario {
  id: string;
  codigo_lote: string;
  fecha: string;
}

export interface AjusteInventarioInput {
  producto_id: string;
  presentacion_id: string | null;
  lote_id: string | null;
  estiba_id: string;
  sacos: number;
  kg: number;
  motivo: string;
}

function exigirSupabase(): NonNullable<typeof supabase> {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}

function numero(value: unknown): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function listarInventario(): Promise<{
  stock: StockInventario[];
  movimientos: MovimientoInventario[];
  productos: OpcionInventario[];
  presentaciones: OpcionInventario[];
  estibas: OpcionInventario[];
  lotes: LoteInventario[];
}> {
  const cliente = exigirSupabase();
  const [stockResult, movimientosResult, productosResult, presentacionesResult, estibasResult, lotesResult] =
    await Promise.all([
      cliente
        .from('stock_por_producto_lote_estiba')
        .select(
          'producto_id, producto_codigo, producto_nombre, producto_categoria, presentacion_id, presentacion_nombre, lote_id, estiba_id, estiba_codigo, estiba_ubicacion, sacos_pendiente, kg_pendiente, sacos_disponible, kg_disponible'
        )
        .order('producto_nombre')
        .order('estiba_codigo'),
      cliente
        .from('movimientos_inventario')
        .select('id, tipo, producto_id, presentacion_id, lote_id, estiba_id, sacos, kg, estado, motivo, creado_en')
        .order('creado_en', { ascending: false })
        .limit(200),
      cliente.from('productos').select('id, codigo, nombre').eq('activo', true).order('nombre'),
      cliente.from('presentaciones').select('id, codigo, nombre').eq('activo', true).order('kg'),
      cliente.from('estibas').select('id, codigo, ubicacion').eq('activo', true).order('codigo'),
      cliente.from('lotes_produccion').select('id, codigo_lote, fecha').order('fecha', { ascending: false }).limit(200),
    ]);

  const error = [
    stockResult,
    movimientosResult,
    productosResult,
    presentacionesResult,
    estibasResult,
    lotesResult,
  ].find((result) => result.error)?.error;
  if (error) throw new Error(`No se pudo cargar Inventario: ${error.message}`);

  return {
    stock: (stockResult.data || []).map((item) => ({
      ...item,
      sacos_pendiente: numero(item.sacos_pendiente),
      kg_pendiente: numero(item.kg_pendiente),
      sacos_disponible: numero(item.sacos_disponible),
      kg_disponible: numero(item.kg_disponible),
    })) as StockInventario[],
    movimientos: (movimientosResult.data || []).map((item) => ({
      ...item,
      sacos: numero(item.sacos),
      kg: numero(item.kg),
    })) as MovimientoInventario[],
    productos: (productosResult.data || []).map((item) => ({
      id: item.id,
      codigo: item.codigo,
      nombre: item.nombre,
    })),
    presentaciones: (presentacionesResult.data || []) as OpcionInventario[],
    estibas: (estibasResult.data || []).map((item) => ({
      id: item.id,
      codigo: item.codigo,
      nombre: `${item.codigo} · ${item.ubicacion}`,
    })),
    lotes: (lotesResult.data || []) as LoteInventario[],
  };
}

export async function registrarAjusteInventario(
  input: AjusteInventarioInput,
  usuario: PerfilUsuario
): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.rpc('rpc_ajustar_inventario', {
    p_producto_id: input.producto_id,
    p_presentacion_id: input.presentacion_id,
    p_lote_id: input.lote_id,
    p_estiba_id: input.estiba_id,
    p_sacos: input.sacos,
    p_kg: input.kg,
    p_motivo: input.motivo.trim(),
  });
  if (error) {
    throw new Error(`No se pudo registrar el ajuste: ${error.message}`);
  }
  void usuario;
}
