// Reglas de negocio puras y utilitarios de formato (Perú: PEN, dd/mm/aaaa, America/Lima)
import {
  DefinicionInterfaz,
  EntradaBitacora,
  FormularioUsuarioInput,
  RolCodigo,
  AvisoSistema,
} from '../types/erp';

export const PESO_SACO_CASCARA_KG = 73;
export const KG_POR_FANEGA = 146; // Regla 5: 1 fanega = 2 sacos = 146 kg
export const ROLES_CON_NOTIFICACIONES: RolCodigo[] = [
  'operario',
  'gerente_operaciones',
  'gerente_comercial',
  'gerente_finanzas',
  'gerente_general',
  'gerente_acopio',
  'gerente_ti',
];

export function fechaCalendarioPeru(fecha: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(fecha);
}

export function desplazarFecha(fecha: string, dias: number): string {
  const dia = new Date(`${fecha}T00:00:00Z`);
  dia.setUTCDate(dia.getUTCDate() + dias);
  return dia.toISOString().slice(0, 10);
}

/**
 * Formatea una fecha ISO al formato peruano dd/mm/aaaa o dd/mm/aaaa HH:mm
 * en zona horaria America/Lima.
 */
export function formatearFechaPeru(isoString: string, incluirHora = true): string {
  if (!isoString) return '—';
  const fecha = new Date(isoString);
  if (Number.isNaN(fecha.getTime())) return '—';

  const opcionesFecha: Intl.DateTimeFormatOptions = {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  };

  if (!incluirHora) {
    return new Intl.DateTimeFormat('es-PE', opcionesFecha).format(fecha);
  }

  const fechaTexto = new Intl.DateTimeFormat('es-PE', opcionesFecha).format(fecha);
  const horaTexto = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(fecha);

  return `${fechaTexto} ${horaTexto}`;
}

/**
 * Formatea montos en Soles (PEN): S/ 1,250.00
 */
export function formatearSoles(monto: number): string {
  return new Intl.NumberFormat('es-PE', {
    style: 'currency',
    currency: 'PEN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(monto);
}

/**
 * Regla 5: Calcula los fanegas y el costo total de un lote de cáscara.
 * 1 saco = 73 kg | 1 fanega = 2 sacos = 146 kg | Costo = (kg / 146) * precio_fanega
 */
export function calcularCostoLoteCascara(kg: number, precioPorFanega: number): {
  sacosEquivalentes: number;
  fanegas: number;
  costoTotalSoles: number;
} {
  if (kg <= 0 || precioPorFanega < 0) {
    return { sacosEquivalentes: 0, fanegas: 0, costoTotalSoles: 0 };
  }
  const sacosEquivalentes = Number((kg / PESO_SACO_CASCARA_KG).toFixed(2));
  const fanegas = Number((kg / KG_POR_FANEGA).toFixed(4));
  const costoTotalSoles = Number(((kg / KG_POR_FANEGA) * precioPorFanega).toFixed(2));
  return { sacosEquivalentes, fanegas, costoTotalSoles };
}

/**
 * Regla 1 y 2: Verifica si la lista de roles de un usuario (que se suman)
 * intersecta con los roles requeridos por una acción o interfaz.
 */
export function tienePermisoPorRoles(
  rolesUsuario: RolCodigo[],
  rolesRequeridos: RolCodigo[]
): boolean {
  if (!rolesUsuario || rolesUsuario.length === 0) return false;
  return rolesRequeridos.some((rolReq) => rolesUsuario.includes(rolReq));
}

/**
 * Filtra las interfaces del menú que un usuario puede visualizar según la suma de sus roles.
 */
export function filtrarInterfacesPorRoles(
  todasLasInterfaces: DefinicionInterfaz[],
  rolesUsuario: RolCodigo[]
): DefinicionInterfaz[] {
  return todasLasInterfaces.filter((item) =>
    tienePermisoPorRoles(rolesUsuario, item.rolesPermitidos)
  );
}

/**
 * Regla 9: Filtra los avisos del sistema que corresponden a los roles sumados del usuario actual.
 */
export function filtrarAvisosParaUsuario(
  avisos: AvisoSistema[],
  rolesUsuario: RolCodigo[],
  usuarioId?: string
): AvisoSistema[] {
  return avisos.filter(
    (aviso) =>
      rolesUsuario.includes(aviso.destinatario_rol) ||
      (usuarioId && aviso.destinatario_usuario_id === usuarioId)
  );
}

/**
 * Validación de formulario IF-01 (Ingreso)
 */
export function validarFormularioIngreso(email: string, password: string): string | null {
  const correoLimpio = email.trim();
  if (!correoLimpio) {
    return 'Ingresa tu correo electrónico institucional.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoLimpio)) {
    return 'El formato del correo electrónico no es válido.';
  }
  if (!password || password.trim().length < 4) {
    return 'Ingresa tu contraseña (mínimo 4 caracteres).';
  }
  return null;
}

/**
 * Validación de formulario IF-02 (Usuarios y Roles - Gerente General)
 */
export function validarFormularioUsuario(input: FormularioUsuarioInput): string | null {
  if (!input.nombre_completo || input.nombre_completo.trim().length < 3) {
    return 'El nombre completo del colaborador es obligatorio (mínimo 3 caracteres).';
  }
  const dniLimpio = input.dni.trim();
  if (!/^\d{8}$/.test(dniLimpio)) {
    return 'El DNI debe contener exactamente 8 dígitos numéricos.';
  }
  const correoLimpio = input.email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoLimpio)) {
    return 'Ingresa un correo electrónico válido (ejemplo: usuario@molinocaral.pe).';
  }
  if (!input.id && (!input.password || input.password.length < 8)) {
    return 'Define una contraseña inicial de al menos 8 caracteres.';
  }
  const areas = [...new Set(input.areas_codigos || [])];
  if (areas.length === 0) {
    return 'Asigna al colaborador al menos un área del molino.';
  }
  if (input.tipo_colaborador === 'GERENTE' && (!input.roles || input.roles.length === 0)) {
    return 'Asigna al menos un rol ERP al gerente.';
  }
  if (input.tipo_colaborador === 'GERENTE' && !input.puede_gestionar_incidentes) {
    return 'Un gerente de área debe tener habilitada la gestión de incidentes.';
  }
  if (input.tipo_colaborador === 'EMPLEADO' && input.puede_gestionar_incidentes) {
    return 'Un empleado normal no puede tener habilitada la gestión de incidentes.';
  }
  if (input.tipo_colaborador === 'EMPLEADO' && areas.length !== 1) {
    return 'Un empleado normal debe estar asignado a una sola área.';
  }
  return null;
}

/**
 * Filtra los registros de la bitácora (IF-03) por tabla, acción y término de búsqueda.
 */
export function filtrarBitacora(
  registros: EntradaBitacora[],
  filtros: {
    tabla: string;
    accion: string;
    busqueda: string;
  }
): EntradaBitacora[] {
  const termino = filtros.busqueda.trim().toLowerCase();
  return registros.filter((reg) => {
    if (filtros.tabla !== 'TODAS' && reg.tabla !== filtros.tabla) {
      return false;
    }
    if (filtros.accion !== 'TODAS' && reg.accion !== filtros.accion) {
      return false;
    }
    if (!termino) return true;

    const enUsuario = reg.usuario_nombre.toLowerCase().includes(termino);
    const enTabla = reg.tabla.toLowerCase().includes(termino);
    const enRegistro = reg.registro_id.toLowerCase().includes(termino);
    const enNuevo = reg.valor_nuevo
      ? JSON.stringify(reg.valor_nuevo).toLowerCase().includes(termino)
      : false;
    const enAnterior = reg.valor_anterior
      ? JSON.stringify(reg.valor_anterior).toLowerCase().includes(termino)
      : false;

    return enUsuario || enTabla || enRegistro || enNuevo || enAnterior;
  });
}

/**
 * Obtiene la lista de campos que cambiaron entre valor_anterior y valor_nuevo en la bitácora.
 */
export function obtenerCamposModificadosBitacora(
  valorAnterior: Record<string, unknown> | null,
  valorNuevo: Record<string, unknown> | null
): Array<{ campo: string; antes: string; despues: string; cambio: boolean }> {
  const claves = new Set<string>([
    ...Object.keys(valorAnterior || {}),
    ...Object.keys(valorNuevo || {}),
  ]);

  return Array.from(claves).map((campo) => {
    const valAntes = valorAnterior ? valorAnterior[campo] : undefined;
    const valDespues = valorNuevo ? valorNuevo[campo] : undefined;
    const strAntes = valAntes === undefined ? '—' : JSON.stringify(valAntes);
    const strDespues = valDespues === undefined ? '—' : JSON.stringify(valDespues);
    return {
      campo,
      antes: strAntes,
      despues: strDespues,
      cambio: strAntes !== strDespues,
    };
  });
}
