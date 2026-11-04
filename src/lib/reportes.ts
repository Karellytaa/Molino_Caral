import { supabase } from './supabase';

export interface ReporteDatos {
  acopio: Array<{ codigo_lote: string; fecha: string; kg: number; agricultor_nombre: string }>;
  produccion: Array<{ codigo_lote: string; fecha: string; estado: string; kg_cascara: number; kg_pilado: number; kg_merma: number; rendimiento: number }>;
  inventario: Array<{ producto: string; categoria: string; presentacion: string; estiba: string; kg: number; kg_pendiente: number }>;
  ventas: Array<{ numero: string; fecha: string; cliente: string; total: number; estado: string }>;
  cobranza: { cartera: Array<{ cliente: string; saldo: number; vencidas: number; estado: string }>; cobros: Array<{ fecha: string; monto: number; recibo: string }> };
  subproductos: Array<{ codigo_lote: string; producto: string; fecha: string; kg: number }>;
}

function numero(value: unknown): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function clienteSupabase(): NonNullable<typeof supabase> {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}

export async function cargarReportes(inicio: string, fin: string): Promise<ReporteDatos> {
  const cliente = clienteSupabase();
  const [acopio, produccion, inventario, ventas, cartera, cobros, subproductos] = await Promise.all([
    cliente.from('lotes_cascara').select('codigo_lote, fecha, kg, agricultores(nombre)').gte('fecha', inicio).lte('fecha', fin).order('fecha'),
    cliente.from('rendimiento_por_lote').select('codigo_lote, fecha, estado, kg_cascara_entrada, kg_arroz_pilado, kg_merma, pct_arroz_pilado').gte('fecha', inicio).lte('fecha', fin).order('fecha'),
    cliente.from('stock_por_producto_lote_estiba').select('producto_nombre, producto_categoria, presentacion_nombre, estiba_codigo, kg_disponible, kg_pendiente'),
    cliente.from('pedidos').select('numero_pedido, fecha, total_soles, estado, clientes(nombre)').gte('fecha', `${inicio}T00:00:00`).lte('fecha', `${fin}T23:59:59`).order('fecha'),
    cliente.from('cartera_clientes').select('cliente_nombre, saldo_pendiente_soles, cuotas_vencidas, estado_pago_calculado'),
    cliente.from('cobros').select('fecha, monto, recibo_numero').gte('fecha', `${inicio}T00:00:00`).lte('fecha', `${fin}T23:59:59`).order('fecha'),
    cliente.from('salidas_produccion').select('kg, productos!inner(nombre, categoria), lotes_produccion!inner(codigo_lote, fecha, estado)').eq('productos.categoria', 'SUBPRODUCTO').eq('lotes_produccion.estado', 'APROBADO').gte('lotes_produccion.fecha', inicio).lte('lotes_produccion.fecha', fin),
  ]);
  const error = [acopio, produccion, inventario, ventas, cartera, cobros, subproductos].find((item) => item.error)?.error;
  if (error) throw new Error(`No se pudieron cargar los reportes: ${error.message}`);
  return {
    acopio: (acopio.data || []).map((item) => ({ codigo_lote: item.codigo_lote, fecha: item.fecha, kg: numero(item.kg), agricultor_nombre: (item.agricultores as { nombre?: string } | null)?.nombre || 'Agricultor' })),
    produccion: (produccion.data || []).map((item) => ({ codigo_lote: item.codigo_lote, fecha: item.fecha, estado: item.estado, kg_cascara: numero(item.kg_cascara_entrada), kg_pilado: numero(item.kg_arroz_pilado), kg_merma: numero(item.kg_merma), rendimiento: numero(item.pct_arroz_pilado) })),
    inventario: (inventario.data || []).map((item) => ({ producto: item.producto_nombre, categoria: item.producto_categoria, presentacion: item.presentacion_nombre, estiba: item.estiba_codigo, kg: numero(item.kg_disponible), kg_pendiente: numero(item.kg_pendiente) })),
    ventas: (ventas.data || []).map((item) => ({ numero: item.numero_pedido, fecha: item.fecha, cliente: (item.clientes as { nombre?: string } | null)?.nombre || 'Cliente', total: numero(item.total_soles), estado: item.estado })),
    cobranza: {
      cartera: (cartera.data || []).map((item) => ({ cliente: item.cliente_nombre, saldo: numero(item.saldo_pendiente_soles), vencidas: Number(item.cuotas_vencidas || 0), estado: item.estado_pago_calculado })),
      cobros: (cobros.data || []).map((item) => ({ fecha: item.fecha, monto: numero(item.monto), recibo: item.recibo_numero })),
    },
    subproductos: (subproductos.data || []).map((item) => ({ codigo_lote: (item.lotes_produccion as { codigo_lote?: string } | null)?.codigo_lote || 'Lote', producto: (item.productos as { nombre?: string } | null)?.nombre || 'Subproducto', fecha: (item.lotes_produccion as { fecha?: string } | null)?.fecha || '', kg: numero(item.kg) })),
  };
}
