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
  asignaciones: TicketAsignacion[];
}

export interface TicketAsignacion {
  lote_id: string;
  estiba_id: string;
  kg: number;
}

export interface TicketPendienteCobro {
  id: string;
  numero_ticket: string;
  producto_codigo: string;
  producto_nombre: string;
  comprador_nombre: string;
  kg: number;
  importe: number;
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
  asignaciones: TicketAsignacion[];
}

function exigirSupabase(): NonNullable<typeof supabase> {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}

function numero(value: unknown): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface TicketRow {
  id: string;
  numero_ticket: string;
  producto_id: string;
  estiba_id: string;
  comprador_nombre: string;
  kg: number;
  importe?: number;
  pagado: boolean;
  recibo_numero?: string | null;
  fecha_cobro?: string | null;
  salida_validada: boolean;
  fecha_salida?: string | null;
  operario_id: string | null;
  creado_en: string;
  productos?: { codigo?: string; nombre?: string } | null;
  estibas?: { codigo?: string } | null;
  producto_codigo?: string;
  producto_nombre?: string;
  estiba_codigo?: string;
  operario_nombre?: string;
}

export async function listarSubproductos(usuario?: PerfilUsuario): Promise<{
  produccion: SubproductoProduccion[];
  stock: StockSubproducto[];
  tickets: TicketDespacho[];
  productos: OpcionSubproducto[];
  estibas: OpcionSubproducto[];
}> {
  const cliente = exigirSupabase();
  const [produccionResult, stockResult, ticketsResult, asignacionesResult, productosResult, estibasResult] = await Promise.all([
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
      .order('producto_nombre'),
    cliente
      .from(usuario?.roles.includes('gerente_finanzas') || usuario?.roles.includes('gerente_general')
        ? 'tickets_subproducto'
        : 'tickets_subproductos_operacion')
      .select(
        usuario?.roles.includes('gerente_finanzas') || usuario?.roles.includes('gerente_general')
          ? 'id, numero_ticket, producto_id, estiba_id, comprador_nombre, kg, importe, pagado, recibo_numero, fecha_cobro, salida_validada, fecha_salida, operario_id, creado_en, productos(codigo, nombre), estibas(codigo)'
          : 'id, numero_ticket, producto_id, estiba_id, comprador_nombre, kg, pagado, salida_validada, fecha_salida, operario_id, creado_en, producto_codigo, producto_nombre, estiba_codigo, operario_nombre'
      )
      .order('creado_en', { ascending: false })
      .limit(300),
    cliente
      .from('ticket_subproducto_lotes_operacion')
      .select('ticket_id, lote_id, estiba_id, kg'),
    cliente.from('productos').select('id, codigo, nombre, categoria').eq('activo', true).eq('categoria', 'SUBPRODUCTO').order('nombre'),
    cliente.from('estibas').select('id, codigo, ubicacion').eq('activo', true).order('codigo'),
  ]);

  const ticketResultTyped = ticketsResult as unknown as {
    data: TicketRow[] | null;
    error: { message: string } | null;
  };
  const error = [produccionResult, stockResult, asignacionesResult, productosResult, estibasResult]
    .find((result) => result.error)?.error;
  if (error || ticketResultTyped.error) {
    throw new Error(`No se pudo cargar Subproductos y Despachos: ${(error || ticketResultTyped.error)!.message}`);
  }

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

  const asignacionesPorTicket = new Map<string, TicketAsignacion[]>();
  for (const item of asignacionesResult.data || []) {
    const actuales = asignacionesPorTicket.get(item.ticket_id) || [];
    actuales.push({ lote_id: item.lote_id, estiba_id: item.estiba_id, kg: numero(item.kg) });
    asignacionesPorTicket.set(item.ticket_id, actuales);
  }

  const tickets = (ticketResultTyped.data || []).map((item) => {
    const producto = item.productos;
    const estiba = item.estibas;
    return {
      id: item.id,
      numero_ticket: item.numero_ticket,
      producto_id: item.producto_id,
      producto_codigo: producto?.codigo || item.producto_codigo || '',
      producto_nombre: producto?.nombre || item.producto_nombre || 'Producto',
      estiba_id: item.estiba_id,
      estiba_codigo: estiba?.codigo || item.estiba_codigo || 'Estiba',
      comprador_nombre: item.comprador_nombre,
      kg: numero(item.kg),
      importe: numero(item.importe),
      pagado: Boolean(item.pagado),
      recibo_numero: item.recibo_numero || null,
      fecha_cobro: item.fecha_cobro ?? null,
      salida_validada: Boolean(item.salida_validada),
      fecha_salida: item.fecha_salida ?? null,
      operario_nombre: item.operario_nombre || 'Operario',
      creado_en: item.creado_en,
      asignaciones: asignacionesPorTicket.get(item.id) || [],
    };
  });

  const stockPorLote = new Map<string, StockSubproducto>();
  for (const item of stockResult.data ?? []) {
    const clave = JSON.stringify([item.producto_id, item.estiba_id, item.lote_id]);
    const previo = stockPorLote.get(clave);
    stockPorLote.set(clave, {
      ...item,
      kg_disponible: numero(item.kg_disponible) + (previo?.kg_disponible ?? 0),
      sacos_disponible: numero(item.sacos_disponible) + (previo?.sacos_disponible ?? 0),
    });
  }

  return {
    produccion,
    stock: [...stockPorLote.values()],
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

export async function listarTicketsPendientesCobro(): Promise<TicketPendienteCobro[]> {
  const cliente = exigirSupabase();
  const result = await cliente
    .from('tickets_subproducto')
    .select('id, numero_ticket, producto_id, estiba_id, comprador_nombre, kg, importe, pagado, recibo_numero, fecha_cobro, salida_validada, fecha_salida, operario_id, creado_en, productos(codigo, nombre), estibas(codigo)')
    .eq('pagado', false)
    .eq('salida_validada', false)
    .order('creado_en', { ascending: false })
    .limit(300);
  const typedResult = result as unknown as {
    data: TicketRow[] | null;
    error: { message: string } | null;
  };
  if (typedResult.error) {
    throw new Error(`No se pudieron cargar tickets pendientes de cobro: ${typedResult.error.message}`);
  }

  return (typedResult.data || []).map((item) => ({
    id: item.id,
    numero_ticket: item.numero_ticket,
    producto_codigo: item.productos?.codigo || '',
    producto_nombre: item.productos?.nombre || 'Subproducto',
    comprador_nombre: item.comprador_nombre,
    kg: numero(item.kg),
    importe: numero(item.importe),
    creado_en: item.creado_en,
  }));
}

export async function registrarTicket(
  input: TicketInput,
  usuario: PerfilUsuario
): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.rpc('rpc_registrar_ticket_subproducto', {
    p_ticket: {
      numero_ticket: input.numero_ticket.trim().toUpperCase(),
      producto_id: input.producto_id,
      estiba_id: input.estiba_id,
      comprador_nombre: input.comprador_nombre.trim(),
      kg: input.kg,
      importe: input.importe,
    },
    p_asignaciones: input.asignaciones,
  });
  if (error) throw new Error(`No se pudo registrar el ticket: ${error.message}`);
}

export async function registrarCobroTicket(ticketId: string, reciboNumero: string): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.rpc('rpc_registrar_cobro_ticket', {
    p_ticket_id: ticketId,
    p_recibo_numero: reciboNumero.trim(),
  });
  if (error) throw new Error(`No se pudo cobrar el ticket: ${error.message}`);
}

export async function validarTicket(ticketId: string): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.rpc('rpc_validar_salida_ticket', {
    p_ticket_id: ticketId,
  });
  if (error) throw new Error(`No se pudo validar la salida: ${error.message}`);
}
