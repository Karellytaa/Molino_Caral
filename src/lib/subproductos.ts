import { supabase } from './supabase';
import { PerfilUsuario } from '../types/erp';

export interface SubproductoProduccion {
  id: string;
  lote_produccion_id: string;
  codigo_lote: string;
  fecha: string;
  producto_id: string;
  producto_codigo: string;
  producto_nombre: string;
  kg: number;
  sacos: number;
  estiba_id: string;
  estiba_codigo: string;
  estado_lote: string;
}

export interface StockSubproducto {
  producto_id: string;
  producto_codigo: string;
  producto_nombre: string;
  lote_id: string | null;
  estiba_id: string;
  estiba_codigo: string;
  estiba_ubicacion: string;
  kg_disponible: number;
  sacos_disponible: number;
}

export interface TicketDespacho {
  id: string;
  numero_ticket: string;
  producto_id: string;
  producto_codigo: string;
  producto_nombre: string;
  estiba_id: string;
  estiba_codigo: string;
  comprador_nombre: string;
  kg: number;
  importe: number;
  pagado: boolean;
  recibo_numero: string | null;
  fecha_cobro: string | null;
  salida_validada: boolean;
  fecha_salida: string | null;
  operario_nombre: string;
  creado_en: string;
}

export interface OpcionSubproducto {
  id: string;
  codigo: string;
  nombre: string;
}

export interface TicketInput {
  numero_ticket: string;
  producto_id: string;
  estiba_id: string;
  comprador_nombre: string;
  kg: number;
  importe: number;
  operario_id: string;
}

function exigirSupabase(): NonNullable<typeof supabase> {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}

function numero(value: unknown): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function listarSubproductos(): Promise<{
  produccion: SubproductoProduccion[];
  stock: StockSubproducto[];
  tickets: TicketDespacho[];
  productos: OpcionSubproducto[];
  estibas: OpcionSubproducto[];
}> {
  const cliente = exigirSupabase();
  const [produccionResult, stockResult, ticketsResult, productosResult, estibasResult] = await Promise.all([
    cliente
      .from('salidas_produccion')
      .select(
        'id, lote_produccion_id, producto_id, presentacion_id, sacos, kg, estiba_id, productos!inner(codigo, nombre, categoria), lotes_produccion!inner(codigo_lote, fecha, estado), estibas(codigo)'
      )
      .eq('productos.categoria', 'SUBPRODUCTO')
      .eq('lotes_produccion.estado', 'APROBADO')
      .order('creado_en', { ascending: false }),
    cliente
      .from('stock_por_producto_lote_estiba')
      .select(
        'producto_id, producto_codigo, producto_nombre, producto_categoria, lote_id, estiba_id, estiba_codigo, estiba_ubicacion, kg_disponible, sacos_disponible'
      )
      .eq('producto_categoria', 'SUBPRODUCTO')
      .gt('kg_disponible', 0)
      .order('producto_nombre'),
    cliente
      .from('tickets_subproducto')
      .select(
        'id, numero_ticket, producto_id, estiba_id, comprador_nombre, kg, importe, pagado, recibo_numero, fecha_cobro, salida_validada, fecha_salida, operario_id, creado_en, productos(codigo, nombre), estibas(codigo), perfiles!tickets_subproducto_operario_id_fkey(nombre_completo)'
      )
      .order('creado_en', { ascending: false })
      .limit(300),
    cliente.from('productos').select('id, codigo, nombre, categoria').eq('activo', true).eq('categoria', 'SUBPRODUCTO').order('nombre'),
    cliente.from('estibas').select('id, codigo, ubicacion').eq('activo', true).order('codigo'),
  ]);

  const error = [produccionResult, stockResult, ticketsResult, productosResult, estibasResult]
    .find((result) => result.error)?.error;
  if (error) throw new Error(`No se pudo cargar Subproductos y Despachos: ${error.message}`);

  const produccion = (produccionResult.data || []).map((item) => {
    const producto = item.productos as { codigo?: string; nombre?: string } | null;
    const lote = item.lotes_produccion as { codigo_lote?: string; fecha?: string; estado?: string } | null;
    const estiba = item.estibas as { codigo?: string } | null;
    return {
      id: item.id,
      lote_produccion_id: item.lote_produccion_id,
      codigo_lote: lote?.codigo_lote || 'Lote',
      fecha: lote?.fecha || '',
      producto_id: item.producto_id,
      producto_codigo: producto?.codigo || '',
      producto_nombre: producto?.nombre || 'Subproducto',
      kg: numero(item.kg),
      sacos: numero(item.sacos),
      estiba_id: item.estiba_id,
      estiba_codigo: estiba?.codigo || 'Estiba',
      estado_lote: lote?.estado || '',
    };
  });

  const tickets = (ticketsResult.data || []).map((item) => {
    const producto = item.productos as { codigo?: string; nombre?: string } | null;
    const estiba = item.estibas as { codigo?: string } | null;
    const perfil = item.perfiles as { nombre_completo?: string } | null;
    return {
      id: item.id,
      numero_ticket: item.numero_ticket,
      producto_id: item.producto_id,
      producto_codigo: producto?.codigo || '',
      producto_nombre: producto?.nombre || 'Producto',
      estiba_id: item.estiba_id,
      estiba_codigo: estiba?.codigo || 'Estiba',
      comprador_nombre: item.comprador_nombre,
      kg: numero(item.kg),
      importe: numero(item.importe),
      pagado: Boolean(item.pagado),
      recibo_numero: item.recibo_numero,
      fecha_cobro: item.fecha_cobro,
      salida_validada: Boolean(item.salida_validada),
      fecha_salida: item.fecha_salida,
      operario_nombre: perfil?.nombre_completo || 'Operario',
      creado_en: item.creado_en,
    };
  });

  return {
    produccion,
    stock: (stockResult.data || []).map((item) => ({
      ...item,
      kg_disponible: numero(item.kg_disponible),
      sacos_disponible: numero(item.sacos_disponible),
    })) as StockSubproducto[],
    tickets,
    productos: (productosResult.data || []).map((item) => ({
      id: item.id,
      codigo: item.codigo,
      nombre: item.nombre,
    })),
    estibas: (estibasResult.data || []).map((item) => ({
      id: item.id,
      codigo: item.codigo,
      nombre: `${item.codigo} · ${item.ubicacion}`,
    })),
  };
}

export async function registrarTicket(
  input: TicketInput,
  usuario: PerfilUsuario
): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.from('tickets_subproducto').insert({
    ...input,
    numero_ticket: input.numero_ticket.trim().toUpperCase(),
    comprador_nombre: input.comprador_nombre.trim(),
    operario_id: usuario.id,
    pagado: false,
    salida_validada: false,
  });
  if (error) throw new Error(`No se pudo registrar el ticket: ${error.message}`);
}

export async function validarTicket(ticketId: string): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.rpc('rpc_validar_salida_ticket', {
    p_ticket_id: ticketId,
  });
  if (error) throw new Error(`No se pudo validar la salida: ${error.message}`);
}
