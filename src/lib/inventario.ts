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
  lote_id: string;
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

async function listarSaldosInventario(cliente: NonNullable<typeof supabase>): Promise<StockInventario[]> {
  const saldos: StockInventario[] = [];
  const tamano = 500;
  for (let inicio = 0; ; inicio += tamano) {
    const { data, error } = await cliente.from('stock_por_producto_lote_estiba')
      .select('producto_id, producto_codigo, producto_nombre, producto_categoria, presentacion_id, presentacion_nombre, lote_id, estiba_id, estiba_codigo, estiba_ubicacion, sacos_pendiente, kg_pendiente, sacos_disponible, kg_disponible')
      .order('producto_nombre').order('estiba_codigo').order('producto_id').order('estiba_id')
      .order('lote_id').order('presentacion_id').range(inicio, inicio + tamano - 1);
    if (error) throw new Error(`No se pudo cargar el stock: ${error.message}`);
    const filas = (data ?? []) as StockInventario[];
    for (const item of filas) saldos.push({
      ...item,
      sacos_pendiente: numero(item.sacos_pendiente),
      kg_pendiente: numero(item.kg_pendiente),
      sacos_disponible: numero(item.sacos_disponible),
      kg_disponible: numero(item.kg_disponible),
    });
    if (filas.length < tamano) return saldos;
  }
}

async function completarLotes(
  cliente: NonNullable<typeof supabase>, ids: string[], recientes: LoteInventario[]
): Promise<{ lotes: LoteInventario[]; nombresLote: Record<string, string> }> {
  const produccion = new Map(recientes.map((lote) => [lote.id, lote]));
  const nombresLote = Object.fromEntries(recientes.map((lote) => [lote.id, lote.codigo_lote]));
  const pendientes = [...new Set(ids)].filter((id) => !produccion.has(id));
  const tamano = 60;

  for (let inicio = 0; inicio < pendientes.length; inicio += tamano) {
    const loteIds = pendientes.slice(inicio, inicio + tamano);
    const [lotesProduccion, lotesCascara] = await Promise.all([
      cliente.from('lotes_produccion').select('id,codigo_lote,fecha').in('id', loteIds),
      cliente.from('lotes_cascara').select('id,codigo_lote').in('id', loteIds),
    ]);
    const error = lotesProduccion.error ?? lotesCascara.error;
    if (error) throw new Error(`No se pudo identificar el origen de los lotes: ${error.message}`);
    for (const lote of lotesCascara.data ?? []) nombresLote[lote.id] = lote.codigo_lote;
    for (const lote of lotesProduccion.data ?? []) {
      produccion.set(lote.id, lote);
      nombresLote[lote.id] = lote.codigo_lote;
    }
  }

  return { lotes: [...produccion.values()].sort((a, b) => b.fecha.localeCompare(a.fecha)), nombresLote };
}

export async function listarInventario(): Promise<{
  stock: StockInventario[];
  movimientos: MovimientoInventario[];
  productos: OpcionInventario[];
  presentaciones: OpcionInventario[];
  estibas: OpcionInventario[];
  lotes: LoteInventario[];
  nombresLote: Record<string, string>;
}> {
  const cliente = exigirSupabase();
  const [stock, movimientosResult, productosResult, presentacionesResult, estibasResult, lotesResult] =
    await Promise.all([
      listarSaldosInventario(cliente),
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
    movimientosResult,
    productosResult,
    presentacionesResult,
    estibasResult,
    lotesResult,
  ].find((result) => result.error)?.error;
  if (error) throw new Error(`No se pudo cargar Inventario: ${error.message}`);

  const idsLotes = [...stock, ...(movimientosResult.data ?? [])]
    .flatMap((item) => item.lote_id ? [String(item.lote_id)] : []);
  const { lotes, nombresLote } = await completarLotes(cliente, idsLotes, lotesResult.data ?? []);

  return {
    stock,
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
    lotes,
    nombresLote,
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

export interface ControlStockItem {
  id: string;
  origen: 'producto' | 'variedad' | 'insumo';
  codigo: string;
  nombre: string;
  categoria: string;
  unidad: string;
  disponible: number;
  minimo: number | null;
  proveedor_id: string | null;
  proveedor: string | null;
  bajo_minimo: boolean;
}

export async function listarControlStock(): Promise<ControlStockItem[]> {
  const cliente = exigirSupabase();
  const filas: ControlStockItem[] = [];
  const tamano = 500;
  for (let inicio = 0; ; inicio += tamano) {
    const { data, error } = await cliente.rpc('rpc_control_stock')
      .order('nombre').order('origen').order('id').range(inicio, inicio + tamano - 1);
    if (error?.code === 'PGRST202') {
      throw new Error('Pide al administrador que aplique la migración 35 en Supabase y luego pulsa Actualizar.');
    }
    if (error) throw new Error(error.message);
    filas.push(...(data as ControlStockItem[]));
    if (data.length < tamano) return filas;
  }
}

export async function guardarPoliticaStock(
  item: ControlStockItem, minimo: number | null, medirEnSacos: boolean, proveedorId: string | null
): Promise<void> {
  const columna = { producto: 'producto_id', variedad: 'variedad_id', insumo: 'insumo_id' }[item.origen];
  const payload = { [columna]: item.id, minimo, medir_en_sacos: medirEnSacos, proveedor_id: proveedorId };
  const { error } = await exigirSupabase().from('politicas_stock').upsert<typeof payload>(payload, { onConflict: columna });
  if (error) throw new Error(error.message);
}

export async function registrarMovimientoInsumo(id: string, cantidad: number, motivo: string): Promise<void> {
  const { error } = await exigirSupabase().rpc('rpc_registrar_movimiento_insumo', {
    p_insumo_id: id, p_cantidad: cantidad, p_motivo: motivo,
  });
  if (error) throw new Error(error.message);
}

export async function contarAlertasStock(): Promise<number> {
  const { count, error } = await exigirSupabase().rpc('rpc_control_stock', {}, { head: true, count: 'exact' })
    .eq('bajo_minimo', true);
  if (error) throw new Error(error.message);
  return count ?? 0;
}
