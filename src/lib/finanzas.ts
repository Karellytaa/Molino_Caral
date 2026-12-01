import { supabase } from './supabase';

export interface CarteraCliente {
  cliente_id: string;
  cliente_nombre: string;
  documento: string;
  destino: string;
  limite_credito: number;
  plazo_max_cuotas: number;
  saldo_pendiente_soles: number;
  cuotas_vencidas: number;
  estado_pago_calculado: 'AL_DIA' | 'EN_ATRASO';
}

export interface CuotaFinanciera {
  id: string;
  pedido_id: string;
  numero_pedido: string;
  cliente_id: string;
  cliente_nombre: string;
  numero: number;
  monto: number;
  monto_pagado: number;
  saldo: number;
  vencimiento: string;
  pagada: boolean;
}

export interface CobroFinanciero {
  id: string;
  cuota_id: string;
  numero_pedido: string;
  cliente_nombre: string;
  monto: number;
  recibo_numero: string;
  cajero_nombre: string;
  fecha: string;
}

function exigirSupabase(): NonNullable<typeof supabase> {
  if (!supabase) throw new Error('Supabase no está configurado.');
  return supabase;
}

function numero(value: unknown): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function listarFinanzas(): Promise<{
  cartera: CarteraCliente[];
  cuotas: CuotaFinanciera[];
  cobros: CobroFinanciero[];
}> {
  const cliente = exigirSupabase();
  const [carteraResult, cuotasResult, cobrosResult] = await Promise.all([
    cliente
      .from('cartera_clientes')
      .select(
        'cliente_id, cliente_nombre, documento, destino, limite_credito, plazo_max_cuotas, saldo_pendiente_soles, cuotas_vencidas, estado_pago_calculado'
      )
      .order('cliente_nombre'),
    cliente
      .from('cuotas')
      .select(
        'id, pedido_id, numero, monto, monto_pagado, vencimiento, pagada, pedidos!inner(numero_pedido, cliente_id, clientes(nombre))'
      )
      .neq('pedidos.estado', 'ANULADO')
      .order('vencimiento'),
    cliente
      .from('cobros')
      .select(
        'id, cuota_id, monto, recibo_numero, fecha, perfiles(nombre_completo), cuotas(numero, pedidos(numero_pedido, clientes(nombre)))'
      )
      .order('fecha', { ascending: false })
      .limit(300),
  ]);

  const error = [carteraResult, cuotasResult, cobrosResult].find((result) => result.error)?.error;
  if (error) throw new Error(`No se pudo cargar Finanzas y Cobranza: ${error.message}`);

  const cuotas = (cuotasResult.data || []).map((item) => {
    const pedido = item.pedidos as { numero_pedido?: string; cliente_id?: string; clientes?: { nombre?: string } | null } | null;
    return {
      id: item.id,
      pedido_id: item.pedido_id,
      numero_pedido: pedido?.numero_pedido || 'Pedido',
      cliente_id: pedido?.cliente_id || '',
      cliente_nombre: pedido?.clientes?.nombre || 'Cliente',
      numero: Number(item.numero),
      monto: numero(item.monto),
      monto_pagado: numero(item.monto_pagado),
      saldo: Math.max(numero(item.monto) - numero(item.monto_pagado), 0),
      vencimiento: item.vencimiento,
      pagada: Boolean(item.pagada),
    };
  });

  const cobros = (cobrosResult.data || []).map((item) => {
    const cuota = item.cuotas as { numero?: number; pedidos?: { numero_pedido?: string; clientes?: { nombre?: string } | null } | null } | null;
    return {
      id: item.id,
      cuota_id: item.cuota_id,
      numero_pedido: cuota?.pedidos?.numero_pedido || 'Pedido',
      cliente_nombre: cuota?.pedidos?.clientes?.nombre || 'Cliente',
      monto: numero(item.monto),
      recibo_numero: item.recibo_numero,
      cajero_nombre: (item.perfiles as { nombre_completo?: string } | null)?.nombre_completo || 'Responsable',
      fecha: item.fecha,
    };
  });

  return {
    cartera: (carteraResult.data || []).map((item) => ({
      ...item,
      limite_credito: numero(item.limite_credito),
      plazo_max_cuotas: Number(item.plazo_max_cuotas),
      saldo_pendiente_soles: numero(item.saldo_pendiente_soles),
      cuotas_vencidas: Number(item.cuotas_vencidas || 0),
    })) as CarteraCliente[],
    cuotas,
    cobros,
  };
}

export async function registrarCobro(
  cuotaId: string,
  monto: number,
  reciboNumero: string
): Promise<void> {
  const cliente = exigirSupabase();
  const { error } = await cliente.rpc('rpc_registrar_cobro_cuota', {
    p_cuota_id: cuotaId,
    p_monto: monto,
    p_recibo_numero: reciboNumero.trim(),
  });
  if (error) throw new Error(`No se pudo registrar el cobro: ${error.message}`);
}
