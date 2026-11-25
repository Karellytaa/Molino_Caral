import type { RolCodigo } from '../types/erp';

export interface PerfilPrivacidad {
  id: string;
  email: string;
  dni: string;
  telefono: string;
  nombre_completo: string;
  cargo: string;
  activo: boolean;
}

export interface EstadoTicket {
  pagado: boolean;
  salida_validada: boolean;
  cajero_id: string | null;
}

export function puedeVerDatosPrivadosPerfil(
  actorId: string,
  actorRoles: RolCodigo[],
  perfilId: string
): boolean {
  return actorId === perfilId || actorRoles.includes('gerente_general');
}

export function proyectarPerfilPublico(perfil: PerfilPrivacidad) {
  return {
    id: perfil.id,
    nombre_completo: perfil.nombre_completo,
    cargo: perfil.cargo,
    activo: perfil.activo,
  };
}

export function calcularReversionProduccion(
  estado: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO',
  consumos: number[]
): number {
  if (estado !== 'PENDIENTE') return 0;
  return consumos.reduce((total, consumo) => total + consumo, 0);
}

export function validarProteccionGerenteGeneral(input: {
  actorId: string;
  objetivoId: string;
  objetivoEsGerente: boolean;
  objetivoActivo: boolean;
  gerentesActivosRestantes: number;
  nuevoActivo: boolean;
  nuevoEsGerente: boolean;
}): string | null {
  const esPropio = input.actorId === input.objetivoId;
  if (esPropio && (!input.nuevoActivo || !input.nuevoEsGerente)) {
    return 'No puedes desactivarte ni retirar tu propio rol de Gerente General.';
  }
  if (
    input.objetivoEsGerente &&
    input.objetivoActivo &&
    input.gerentesActivosRestantes === 0 &&
    (!input.nuevoActivo || !input.nuevoEsGerente)
  ) {
    return 'No se puede dejar el sistema sin un Gerente General activo.';
  }
  return null;
}

export function validarCobro(
  pedidoEstado: 'REGISTRADO' | 'ORDEN_DESPACHO' | 'DESPACHADO' | 'ANULADO',
  saldoPendiente: number,
  monto: number,
  recibo: string
): string | null {
  if (pedidoEstado === 'ANULADO') return 'No se puede cobrar una cuota de un pedido anulado.';
  if (!recibo.trim()) return 'El recibo interno es obligatorio.';
  if (monto <= 0 || monto > saldoPendiente) {
    return 'Monto inválido: excede el saldo pendiente de la cuota.';
  }
  return null;
}

export function validarSalidaTicket(
  ticket: EstadoTicket,
  usuarioId: string
): string | null {
  if (ticket.salida_validada) return 'La salida de este ticket ya fue validada.';
  if (!ticket.pagado) {
    return 'El ticket de subproducto no puede salir sin pago registrado en caja.';
  }

  if (ticket.cajero_id === usuarioId) {
    return 'Quien cobra en caja no puede validar la salida en garita.';
  }
  return null;
}

export function validarAsignacionesTicket(
  kgTicket: number,
  asignaciones: Array<{ kg: number; kgDisponible: number }>
): string | null {
  if (asignaciones.length === 0) return 'El ticket debe asignar al menos un lote de origen.';
  if (asignaciones.some((item) => item.kg <= 0 || item.kg > item.kgDisponible)) {
    return 'Una asignación supera el stock disponible.';
  }
  const total = asignaciones.reduce((sum, item) => sum + item.kg, 0);
  return Math.abs(total - kgTicket) > 0.001
    ? 'Las asignaciones deben coincidir exactamente con los kg del ticket.'
    : null;
}

export function validarRolGarita(roles: RolCodigo[]): string | null {
  return roles.includes('operario')
    ? null
    : 'Solo un Operario puede validar salidas en garita.';
}
