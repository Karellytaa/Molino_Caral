// Tipos principales del ERP Ligero Molino Caral (Chongoyape, Lambayeque)

export type RolCodigo =
  | 'operario'
  | 'gerente_operaciones'
  | 'gerente_general'
  | 'gerente_comercial'
  | 'gerente_finanzas'
  | 'gerente_acopio'
  | 'gerente_ti';

export interface RolDefinicion {
  id: string;
  codigo: RolCodigo;
  nombre: string;
  descripcion: string;
}

export interface PerfilUsuario {
  id: string;
  email: string;
  nombre_completo: string;
  dni: string;
  cargo: string;
  tipo_colaborador?: TipoColaborador;
  areas_codigos?: string[];
  telefono: string;
  activo: boolean;
  roles: RolCodigo[];
  creado_en: string;
  actualizado_en: string;
}

export type TipoColaborador = 'GERENTE' | 'EMPLEADO';

export interface AreaEmpresa {
  id: string;
  codigo: string;
  nombre: string;
  area_padre_id: string | null;
  orden: number;
}

export type AccionBitacora = 'INSERT' | 'UPDATE' | 'DELETE';

export interface EntradaBitacora {
  id: number;
  usuario_id: string | null;
  usuario_nombre: string;
  accion: AccionBitacora;
  tabla: string;
  registro_id: string;
  fecha: string;
  valor_anterior: Record<string, unknown> | null;
  valor_nuevo: Record<string, unknown> | null;
}

export type TipoAviso = 'venta_generada' | 'cuota_atrasada' | 'fecha_anejado';

export interface AvisoSistema {
  id: string;
  tipo: TipoAviso;
  titulo: string;
  mensaje: string;
  destinatario_rol: RolCodigo;
  destinatario_usuario_id?: string | null;
  canal: 'app' | 'whatsapp';
  referencia_id?: string | null;
  leido: boolean;
  fecha: string;
}

export type TipoNotificacionIncidentApp = 'nuevo_incidente' | 'asignacion' | 'cambio_estado';

export interface NotificacionHistorial {
  id: string;
  origen: 'ERP' | 'INCIDENTAPP';
  tipo: TipoAviso | TipoNotificacionIncidentApp;
  titulo: string;
  mensaje: string;
  leido: boolean;
  fecha: string;
}

export interface DefinicionInterfaz {
  codigo: string; // Ej: 'IF-01', 'IF-02', 'IF-03'
  nombre: string;
  modulo: 'Seguridad y Auditoría' | 'Catálogos y Maestros' | 'Acopio y Costos' | 'Producción y Rendimiento' | 'Inventario y Añejado' | 'Comercial, Caja y Garita' | 'Opcionales y Tablero';
  rolesPermitidos: RolCodigo[];
  etapa: 1 | 2 | 3 | 4;
  habilitadaEtapa1: boolean;
  descripcionCorta: string;
}

export interface PresentacionSemilla {
  codigo: string;
  nombre: string;
  kg: number;
}

export interface VariedadSemilla {
  codigo: string;
  nombre: string;
  descripcion: string;
}

export interface EquipoSemilla {
  codigo: string;
  nombre: string;
  orden_linea: number;
}

export interface ProductoSemilla {
  codigo: string;
  nombre: string;
  categoria: 'ARROZ_PILADO' | 'SUBPRODUCTO' | 'CASCARA';
}

export interface FormularioUsuarioInput {
  id?: string;
  email: string;
  password?: string;
  nombre_completo: string;
  dni: string;
  cargo: string;
  tipo_colaborador: TipoColaborador;
  areas_codigos: string[];
  telefono: string;
  activo: boolean;
  roles: RolCodigo[];
  incidentapp_activo?: boolean;
  incidentapp_gestionar?: boolean;
  puede_gestionar_incidentes?: boolean;
  rol_incidentapp?: Exclude<RolIncidentApp, 'TECNICO'>;
  empresa_id?: string;
  sucursal_id?: string;
}

export type RolIncidentApp = 'ADMIN_GLOBAL' | 'ADMIN_EMPRESA' | 'TECNICO' | 'EMPLEADO';

export interface CuentaColaboradorIncidentApp {
  id: string;
  empresa_id: string | null;
  sucursal_id: string | null;
  rol: RolIncidentApp;
  activo: boolean;
  puede_gestionar_incidentes: boolean;
}

export interface TecnicoIncidentApp {
  id: string;
  nombre: string;
  correo: string;
  empresa_id: string;
  sucursal_id: string;
  activo: boolean;
  creado_en: string;
  actualizado_en: string;
}

export interface EmpresaIncidentApp {
  id: string;
  nombre: string;
}

export interface SucursalIncidentApp {
  id: string;
  empresa_id: string;
  nombre: string;
}

export interface FormularioTecnicoIncidentApp {
  id?: string;
  nombre: string;
  correo: string;
  password?: string;
  empresa_id: string;
  sucursal_id: string;
  activo: boolean;
}

export interface EmpresaSedeIncidentApp {
  id: string;
  nombre: string;
  estado: 'Activa' | 'Inactiva';
}

export interface SedeIncidentApp {
  id: string;
  empresa_id: string;
  nombre: string;
  direccion: string | null;
  latitud: number | null;
  longitud: number | null;
  activa: boolean;
  creado_en: string;
  actualizado_en: string;
}

export interface GestionSedesIncidentApp {
  rol: 'ADMIN_GLOBAL' | 'ADMIN_EMPRESA';
  empresas: EmpresaSedeIncidentApp[];
  sedes: SedeIncidentApp[];
}

export interface GuardarSedeIncidentAppInput {
  empresa_id: string;
  nombre: string;
  direccion: string | null;
  latitud: number | null;
  longitud: number | null;
  activa: boolean;
}
