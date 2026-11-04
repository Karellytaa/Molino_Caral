import { supabase } from './supabase';

export interface DashboardPeriodo {
  inicio: string;
  fin: string;
}

export interface EvolucionProduccion {
  periodo: string;
  kgCascara: number;
  kgPilado: number;
}

export interface RendimientoLote {
  codigoLote: string;
  kgProcesados: number;
  kgPilado: number;
  rendimiento: number;
}

export interface DistribucionInventario {
  producto: string;
  categoria: string;
  kg: number;
  sacos: number;
}

export interface DashboardGerenciaGeneral {
  recibidosKg: number;
  producidoKg: number;
  procesadoKg: number;
  rendimiento: number;
  stockKg: number;
  stockSacos: number;
  ventasSoles: number;
  cuentasPendientesSoles: number;
  cuotasVencidas: number;
  pedidosPendientes: number;
  produccion: EvolucionProduccion[];
  rendimientoLotes: RendimientoLote[];
  comparacion: { recibidosKg: number; producidoKg: number };
  ventas: Array<{ periodo: string; soles: number }>;
  inventario: DistribucionInventario[];
}

type RegistroRendimiento = {
  codigo_lote: string;
  fecha: string;
  estado: string;
  kg_cascara_entrada: number | string;
  kg_arroz_pilado: number | string;
  pct_arroz_pilado: number | string;
};

function exigirSupabase(): NonNullable<typeof supabase> {
  if (!supabase) {
    throw new Error(
      'Supabase no está configurado. No se pueden consultar los indicadores reales.'
    );
  }
  return supabase;
}

function numero(value: number | string | null | undefined): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function siguienteDia(fecha: string): string {
  const siguiente = new Date(`${fecha}T00:00:00`);
  siguiente.setDate(siguiente.getDate() + 1);
  return siguiente.toISOString();
}

function agruparPeriodo(fecha: string, inicio: string, fin: string): string {
  const dias = Math.round(
    (new Date(`${fin}T00:00:00`).getTime() - new Date(`${inicio}T00:00:00`).getTime()) /
      86_400_000
  );
  if (dias > 90) return fecha.slice(0, 7);
  return fecha.slice(0, 10);
}

export async function cargarDashboardGerenciaGeneral(
  periodo: DashboardPeriodo
): Promise<DashboardGerenciaGeneral> {
  const cliente = exigirSupabase();
  const finExclusivo = siguienteDia(periodo.fin);

  const [
    recepcionesResult,
    rendimientoResult,
    stockResult,
    pedidosResult,
    carteraResult,
  ] = await Promise.all([
    cliente
      .from('lotes_cascara')
      .select('kg, fecha')
      .gte('fecha', periodo.inicio)
      .lte('fecha', periodo.fin),
    cliente
      .from('rendimiento_por_lote')
      .select(
        'codigo_lote, fecha, estado, kg_cascara_entrada, kg_arroz_pilado, pct_arroz_pilado'
      )
      .eq('estado', 'APROBADO')
      .gte('fecha', periodo.inicio)
      .lte('fecha', periodo.fin)
      .order('fecha', { ascending: true }),
    cliente
      .from('stock_por_producto_lote_estiba')
      .select('producto_nombre, producto_categoria, kg_disponible, sacos_disponible'),
    cliente
      .from('pedidos')
      .select('id, fecha, total_soles, estado')
      .neq('estado', 'ANULADO')
      .gte('fecha', `${periodo.inicio}T00:00:00`)
      .lt('fecha', finExclusivo)
      .order('fecha', { ascending: true }),
    cliente
      .from('cartera_clientes')
      .select('cliente_id, saldo_pendiente_soles, cuotas_vencidas'),
  ]);

  const resultados = [
    recepcionesResult,
    rendimientoResult,
    stockResult,
    pedidosResult,
    carteraResult,
  ];
  const error = resultados.find((resultado) => resultado.error)?.error;
  if (error) {
    throw new Error(`No se pudo cargar el dashboard gerencial: ${error.message}`);
  }

  const recepciones = (recepcionesResult.data || []) as Array<{
    kg: number | string;
    fecha: string;
  }>;
  const lotes = (rendimientoResult.data || []) as RegistroRendimiento[];
  const stock = (stockResult.data || []) as Array<{
    producto_nombre: string;
    producto_categoria: string;
    kg_disponible: number | string;
    sacos_disponible: number | string;
  }>;
  const pedidos = (pedidosResult.data || []) as Array<{
    id: string;
    fecha: string;
    total_soles: number | string;
    estado: string;
  }>;
  const cartera = (carteraResult.data || []) as Array<{
    cliente_id: string;
    saldo_pendiente_soles: number | string;
    cuotas_vencidas: number | string;
  }>;

  const recibidosKg = recepciones.reduce((total, item) => total + numero(item.kg), 0);
  const procesadoKg = lotes.reduce((total, item) => total + numero(item.kg_cascara_entrada), 0);
  const producidoKg = lotes.reduce((total, item) => total + numero(item.kg_arroz_pilado), 0);
  const stockPorProducto = new Map<string, DistribucionInventario>();
  for (const item of stock) {
    const previo = stockPorProducto.get(item.producto_nombre) || {
      producto: item.producto_nombre,
      categoria: item.producto_categoria,
      kg: 0,
      sacos: 0,
    };
    previo.kg += numero(item.kg_disponible);
    previo.sacos += numero(item.sacos_disponible);
    stockPorProducto.set(item.producto_nombre, previo);
  }

  const produccionMap = new Map<string, EvolucionProduccion>();
  for (const lote of lotes) {
    const periodoGrafico = agruparPeriodo(lote.fecha, periodo.inicio, periodo.fin);
    const previo = produccionMap.get(periodoGrafico) || {
      periodo: periodoGrafico,
      kgCascara: 0,
      kgPilado: 0,
    };
    previo.kgCascara += numero(lote.kg_cascara_entrada);
    previo.kgPilado += numero(lote.kg_arroz_pilado);
    produccionMap.set(periodoGrafico, previo);
  }

  const ventasMap = new Map<string, number>();
  for (const pedido of pedidos) {
    const periodoGrafico = agruparPeriodo(pedido.fecha, periodo.inicio, periodo.fin);
    ventasMap.set(
      periodoGrafico,
      (ventasMap.get(periodoGrafico) || 0) + numero(pedido.total_soles)
    );
  }

  return {
    recibidosKg,
    producidoKg,
    procesadoKg,
    rendimiento: procesadoKg > 0 ? (producidoKg / procesadoKg) * 100 : 0,
    stockKg: stock.reduce((total, item) => total + numero(item.kg_disponible), 0),
    stockSacos: stock.reduce((total, item) => total + numero(item.sacos_disponible), 0),
    ventasSoles: pedidos.reduce((total, pedido) => total + numero(pedido.total_soles), 0),
    cuentasPendientesSoles: cartera.reduce(
      (total, item) => total + numero(item.saldo_pendiente_soles),
      0
    ),
    cuotasVencidas: cartera.reduce((total, item) => total + numero(item.cuotas_vencidas), 0),
    pedidosPendientes: pedidos.filter((pedido) =>
      ['REGISTRADO', 'ORDEN_DESPACHO'].includes(pedido.estado)
    ).length,
    produccion: [...produccionMap.values()],
    rendimientoLotes: lotes.map((lote) => ({
      codigoLote: lote.codigo_lote,
      kgProcesados: numero(lote.kg_cascara_entrada),
      kgPilado: numero(lote.kg_arroz_pilado),
      rendimiento: numero(lote.pct_arroz_pilado),
    })),
    comparacion: { recibidosKg, producidoKg },
    ventas: [...ventasMap.entries()].map(([periodoGrafico, soles]) => ({
      periodo: periodoGrafico,
      soles,
    })),
    inventario: [...stockPorProducto.values()].sort((a, b) => b.kg - a.kg),
  };
}
