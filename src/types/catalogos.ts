export type CatalogoCodigo =
  | 'clientes'
  | 'agricultores'
  | 'proveedores'
  | 'insumos_inventario'
  | 'variedades'
  | 'productos'
  | 'presentaciones'
  | 'equipos'
  | 'estibas'
  | 'roles';

export interface ClienteCatalogo {
  id: string;
  nombre: string;
  documento: string;
  destino: string;
  telefono: string | null;
  limite_credito: number;
  plazo_max_cuotas: number;
  estado_pago: 'AL_DIA' | 'EN_ATRASO';
  activo: boolean;
  creado_en: string;
}

export interface AgricultorCatalogo {
  id: string;
  nombre: string;
  documento: string;
  zona: string;
  telefono: string | null;
  activo: boolean;
  creado_en: string;
}

export interface VariedadCatalogo {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  activo: boolean;
  creado_en: string;
}

export interface ProductoCatalogo {
  id: string;
  codigo: string;
  nombre: string;
  categoria: 'ARROZ_PILADO' | 'SUBPRODUCTO' | 'CASCARA';
  activo: boolean;
  creado_en: string;
}

export interface PresentacionCatalogo {
  id: string;
  codigo: string;
  nombre: string;
  kg: number;
  activo: boolean;
  creado_en: string;
}

export interface EquipoCatalogo {
  id: string;
  codigo: string;
  nombre: string;
  orden_linea: number;
  activo: boolean;
  creado_en: string;
}

export interface EstibaCatalogo {
  id: string;
  codigo: string;
  ubicacion: string;
  capacidad_max_kg: number | null;
  activo: boolean;
  creado_en: string;
}

export interface RolCatalogo {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string;
  creado_en: string;
}

export interface ProveedorCatalogo {
  id: string;
  nombre: string;
  documento: string;
  rubro: string;
  contacto: string | null;
  telefono: string | null;
  correo: string | null;
  activo: boolean;
  creado_en: string;
}

export interface InsumoCatalogo {
  id: string;
  codigo: string;
  nombre: string;
  categoria: string;
  unidad: string;
  activo: boolean;
  creado_en: string;
}
