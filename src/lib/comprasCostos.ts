// Compras, cuentas por pagar, antigüedad de la cartera y costos por lote (migración 49).
import { supabase } from './supabase';

function cliente() {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}
function revisar<T>(r: { data: unknown; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export interface ProveedorBasico { id: string; nombre: string; documento: string; rubro: string; activo: boolean }
export interface OrdenCompra {
  id: string; numero: string; proveedor_id: string; fecha: string; condicion_pago_dias: number;
  estado: 'EMITIDA' | 'RECIBIDA' | 'ANULADA'; total: number; observacion: string | null;
  recibida_en: string | null; vencimiento: string | null; motivo_anulacion: string | null;
}
export interface ItemOrdenCompra { id?: string; orden_id?: string; insumo_id: string | null; descripcion: string; cantidad: number; precio_unitario: number; subtotal?: number }
export interface PagoProveedor { id: string; orden_id: string; fecha: string; monto: number; medio: string; referencia: string | null }
export interface CuentaPorPagar {
  orden_id: string; numero: string; proveedor: string; recibida_en: string; vencimiento: string;
  total: number; pagado: number; saldo: number; dias_vencido: number;
}
export type TramoCartera = 'POR_VENCER' | '1_30' | '31_60' | '61_90' | 'MAS_90';
export interface CuotaAntiguedad {
  cuota_id: string; cliente_id: string; cliente: string; documento: string; telefono: string | null; pedido: string;
  numero: number; vencimiento: string; monto: number; pagado: number; saldo: number; dias_vencido: number; tramo: TramoCartera;
}
export interface GastoOperativo { id: string; mes: string; categoria: string; monto: number; descripcion: string; anulado: boolean }
export interface CostoLote {
  lote_id: string; codigo: string; fecha: string; kg_cascara: number; kg_pilado: number; rendimiento: number | null;
  materia_prima: number; mano_obra: number; gastos: number; costo_total: number; costo_kg: number | null;
  ventas: number; kg_vendidos: number; precio_kg: number | null; margen_kg: number | null;
}
export interface CostosMes { mes: string; mano_obra: number; gastos: number; repuestos: number; kg_pilado: number; lotes: CostoLote[] }

export const CATEGORIAS_GASTO = ['MANTENIMIENTO', 'ENERGIA', 'COMBUSTIBLE', 'ENVASES', 'TRANSPORTE', 'ALQUILER', 'OTROS'] as const;

export async function listarProveedores(): Promise<ProveedorBasico[]> {
  return revisar<ProveedorBasico[]>(await cliente().from('proveedores').select('id,nombre,documento,rubro,activo').order('nombre')) || [];
}
export async function listarCompras() {
  const [o, i, p] = await Promise.all([
    cliente().from('ordenes_compra').select('*').order('fecha', { ascending: false }).limit(500),
    cliente().from('orden_compra_items').select('*'),
    cliente().from('pagos_proveedor').select('id,orden_id,fecha,monto,medio,referencia').order('fecha', { ascending: false }),
  ]);
  return { ordenes: revisar<OrdenCompra[]>(o) || [], items: revisar<ItemOrdenCompra[]>(i) || [], pagos: revisar<PagoProveedor[]>(p) || [] };
}
export async function crearOrdenCompra(proveedorId: string, fecha: string, condicion: number, observacion: string, items: ItemOrdenCompra[]) {
  return revisar<{ id: string; numero: string; total: number }>(await cliente().rpc('rpc_oc_crear', {
    p_proveedor: proveedorId, p_fecha: fecha, p_condicion: condicion, p_observacion: observacion, p_items: items,
  }));
}
export async function recibirOrdenCompra(id: string, fecha: string) {
  revisar(await cliente().rpc('rpc_oc_recibir', { p_id: id, p_fecha: fecha }));
}
export async function anularOrdenCompra(id: string, motivo: string) {
  revisar(await cliente().rpc('rpc_oc_anular', { p_id: id, p_motivo: motivo }));
}
export async function pagarOrdenCompra(id: string, fecha: string, monto: number, medio: string, referencia: string) {
  return revisar<number>(await cliente().rpc('rpc_oc_pagar', { p_id: id, p_fecha: fecha, p_monto: monto, p_medio: medio, p_referencia: referencia }));
}
export async function listarCuentasPorPagar(): Promise<CuentaPorPagar[]> {
  return revisar<CuentaPorPagar[]>(await cliente().rpc('rpc_cuentas_por_pagar')) || [];
}
export async function listarAntiguedadCartera(): Promise<CuotaAntiguedad[]> {
  return revisar<CuotaAntiguedad[]>(await cliente().rpc('rpc_antiguedad_cartera')) || [];
}
export async function listarGastos(mes: string): Promise<GastoOperativo[]> {
  return revisar<GastoOperativo[]>(await cliente().from('gastos_operativos').select('id,mes,categoria,monto,descripcion,anulado').eq('mes', `${mes}-01`).order('creado_en')) || [];
}
export async function registrarGasto(mes: string, categoria: string, monto: number, descripcion: string) {
  return revisar<string>(await cliente().rpc('rpc_registrar_gasto', { p_mes: `${mes}-01`, p_categoria: categoria, p_monto: monto, p_descripcion: descripcion }));
}
export async function anularGasto(id: string) {
  revisar(await cliente().rpc('rpc_anular_gasto', { p_id: id }));
}
export async function costosLotes(mes: string): Promise<CostosMes> {
  return revisar<CostosMes>(await cliente().rpc('rpc_costos_lotes', { p_mes: `${mes}-01` }));
}
