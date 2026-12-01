import { supabase } from './supabase';
import { PerfilUsuario } from '../types/erp';

export type EstadoPedido = 'REGISTRADO' | 'ORDEN_DESPACHO' | 'DESPACHADO' | 'ANULADO';

export interface ClienteComercial {
  id: string;
  nombre: string;
  documento: string;
  destino: string;
  telefono: string | null;
  estado_pago: 'AL_DIA' | 'EN_ATRASO';
  activo: boolean;
}

export interface ProductoComercial {
  id: string;
  codigo: string;
  nombre: string;
  categoria: string;
}

export interface OpcionComercial {
  id: string;
  codigo: string;
  nombre: string;
}

export interface StockComercial {
  producto_id: string;
  producto_codigo: string;
  producto_nombre: string;
  presentacion_id: string | null;
  presentacion_nombre: string;
  lote_id: string | null;
  estiba_id: string;
  estiba_codigo: string;
  kg_disponible: number;
  sacos_disponible: number;
}

export interface PedidoComercial {
  id: string;
  numero_pedido: string;
  cliente_id: string;
  cliente_nombre: string;
  fecha: string;
  total_soles: number;
  estado: EstadoPedido;
  salida_validada_garita: boolean;
  vendedor_id: string | null;
  observaciones: string | null;
  tiene_cuotas: boolean;
  plazo_max_cuotas: number | null;
  items: ItemPedidoComercial[];
}

export interface ItemPedidoComercial {
  id: string;
  producto_id: string;
  producto_nombre: string;
  presentacion_id: string;
  presentacion_nombre: string;
  lote_produccion_id: string | null;
  estiba_id: string | null;
  calibracion: string;
  sacos: number;
  kg: number;
  precio_venta: number;
  subtotal: number;
}

export interface PedidoInput {
  numero_pedido: string;
  cliente_id: string;
  observaciones: string | null;
  vendedor_id: string;
  item: {
    producto_id: string;
    presentacion_id: string;
    lote_produccion_id: string | null;
    estiba_id: string | null;
    calibracion: string;
    sacos: number;
    kg: number;
    precio_venta: number;
  };
}

function exigirSupabase(): NonNullable<typeof supabase> {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}

function numero(value: unknown): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function listarComercializacion(): Promise<{
  pedidos: PedidoComercial[];
  clientes: ClienteComercial[];
  productos: ProductoComercial[];
  presentaciones: OpcionComercial[];
  stock: StockComercial[];
}> {
  const cliente = exigirSupabase();
  const [pedidosResult, itemsResult, clientesResult, productosResult, presentacionesResult, stockResult] =
    await Promise.all([
      cliente
        .from('pedidos')
        .select('id, numero_pedido, cliente_id, fecha, total_soles, estado, salida_validada_garita, vendedor_id, observaciones, clientes(nombre, plazo_max_cuotas), cuotas(id)')
        .order('fecha', { ascending: false })
        .limit(300)
        .limit(1, { referencedTable: 'cuotas' }),
      cliente
        .from('pedido_items')
        .select('id, pedido_id, producto_id, presentacion_id, lote_produccion_id, estiba_id, calibracion, sacos, kg, precio_venta, subtotal, productos(nombre), presentaciones(nombre)'),
      cliente.from('clientes').select('id, nombre, documento, destino, telefono, estado_pago, activo').eq('activo', true).order('nombre'),
      cliente.from('productos').select('id, codigo, nombre, categoria').eq('activo', true).order('nombre'),
      cliente.from('presentaciones').select('id, codigo, nombre').eq('activo', true).order('kg'),
      cliente
        .from('stock_por_producto_lote_estiba')
        .select('producto_id, producto_codigo, producto_nombre, presentacion_id, presentacion_nombre, lote_id, estiba_id, estiba_codigo, kg_disponible, sacos_disponible')
        .gt('kg_disponible', 0)
        .order('producto_nombre'),
    ]);

  const error = [
    pedidosResult,
    itemsResult,
    clientesResult,
    productosResult,
    presentacionesResult,
    stockResult,
  ].find((result) => result.error)?.error;
  if (error) throw new Error(`No se pudo cargar Comercialización: ${error.message}`);

  const items = (itemsResult.data || []) as Array<Record<string, unknown> & {
    pedido_id: string;
    productos?: { nombre?: string } | null;
    presentaciones?: { nombre?: string } | null;
  }>;
  const itemsPorPedido = new Map<string, ItemPedidoComercial[]>();
  for (const item of items) {
    const lista = itemsPorPedido.get(item.pedido_id) || [];
    lista.push({
      id: String(item.id),
      producto_id: String(item.producto_id),
      producto_nombre: item.productos?.nombre || 'Producto',
      presentacion_id: String(item.presentacion_id),
      presentacion_nombre: item.presentaciones?.nombre || 'Presentación',
      lote_produccion_id: item.lote_produccion_id ? String(item.lote_produccion_id) : null,
      estiba_id: item.estiba_id ? String(item.estiba_id) : null,
      calibracion: String(item.calibracion),
      sacos: numero(item.sacos),
      kg: numero(item.kg),
      precio_venta: numero(item.precio_venta),
      subtotal: numero(item.subtotal),
    });
    itemsPorPedido.set(item.pedido_id, lista);
  }

  return {
    pedidos: (pedidosResult.data || []).map((item) => {
      const clienteRelacionado = item.clientes as { nombre?: string; plazo_max_cuotas?: number } | null;
      return {
        id: item.id,
        numero_pedido: item.numero_pedido,
        cliente_id: item.cliente_id,
        cliente_nombre: clienteRelacionado?.nombre || 'Cliente',
        fecha: item.fecha,
        total_soles: numero(item.total_soles),
        estado: item.estado as EstadoPedido,
        salida_validada_garita: Boolean(item.salida_validada_garita),
        vendedor_id: item.vendedor_id,
        observaciones: item.observaciones,
        tiene_cuotas: Boolean(item.cuotas?.length),
        plazo_max_cuotas: clienteRelacionado?.plazo_max_cuotas ?? null,
        items: itemsPorPedido.get(item.id) || [],
      };
    }),
    clientes: (clientesResult.data || []) as ClienteComercial[],
    productos: (productosResult.data || []) as ProductoComercial[],
    presentaciones: (presentacionesResult.data || []) as OpcionComercial[],
    stock: (stockResult.data || []).map((item) => ({
      ...item,
      kg_disponible: numero(item.kg_disponible),
      sacos_disponible: numero(item.sacos_disponible),
    })) as StockComercial[],
  };
}

export async function registrarPedido(input: PedidoInput): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.rpc('rpc_registrar_pedido', {
    p_pedido: {
      numero_pedido: input.numero_pedido.trim().toUpperCase(),
      cliente_id: input.cliente_id,
      vendedor_id: input.vendedor_id,
      observaciones: input.observaciones,
    },
    p_items: [{
      producto_id: input.item.producto_id,
      presentacion_id: input.item.presentacion_id,
      lote_produccion_id: input.item.lote_produccion_id,
      estiba_id: input.item.estiba_id,
      calibracion: input.item.calibracion.trim(),
      sacos: input.item.sacos,
      kg: input.item.kg,
      precio_venta: input.item.precio_venta,
    }],
  });
  if (error) throw new Error(`No se pudo registrar el pedido: ${error.message}`);
}

export async function actualizarEstadoPedido(
  pedidoId: string,
  estado: EstadoPedido
): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.rpc('rpc_actualizar_estado_pedido', {
    p_pedido_id: pedidoId,
    p_estado: estado,
  });
  if (error) throw new Error(`No se pudo actualizar el estado del pedido: ${error.message}`);
}

export function validarTransicionPedido(actual: EstadoPedido, siguiente: EstadoPedido): string | null {
  if (actual === siguiente) return 'El pedido ya tiene ese estado.';
  if (actual === 'ANULADO' || actual === 'DESPACHADO') {
    return 'Un pedido anulado o despachado no puede cambiar de estado.';
  }
  if (siguiente === 'REGISTRADO' && actual !== 'REGISTRADO') {
    return 'El pedido no puede regresar a Registrado.';
  }
  if (siguiente === 'ANULADO') return null;
  const orden: EstadoPedido[] = ['REGISTRADO', 'ORDEN_DESPACHO', 'DESPACHADO'];
  if (orden.indexOf(siguiente) !== orden.indexOf(actual) + 1) {
    return 'El pedido debe avanzar por los estados en orden.';
  }
  return null;
}

export async function programarCuotasPedido(pedidoId: string, cantidad: number, primerVencimiento: string): Promise<void> {
  const { error } = await exigirSupabase().rpc('rpc_programar_cuotas_pedido', {
    p_pedido_id: pedidoId,
    p_cantidad: cantidad,
    p_primer_vencimiento: primerVencimiento,
  });
  if (error) throw new Error(error.message);
}
