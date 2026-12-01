import { supabase } from './supabase';
import {
  AgricultorCatalogo,
  CatalogoCodigo,
  ClienteCatalogo,
  EquipoCatalogo,
  InsumoCatalogo,
  ProveedorCatalogo,
  EstibaCatalogo,
  PresentacionCatalogo,
  ProductoCatalogo,
  RolCatalogo,
  VariedadCatalogo,
} from '../types/catalogos';
import { PerfilUsuario, RolCodigo } from '../types/erp';
import { tienePermisoPorRoles } from '../utils/erpRules';

export interface CatalogosERP {
  clientes: ClienteCatalogo[];
  agricultores: AgricultorCatalogo[];
  proveedores: ProveedorCatalogo[];
  insumos_inventario: InsumoCatalogo[];
  variedades: VariedadCatalogo[];
  productos: ProductoCatalogo[];
  presentaciones: PresentacionCatalogo[];
  equipos: EquipoCatalogo[];
  estibas: EstibaCatalogo[];
  roles: RolCatalogo[];
}

const TABLAS_CATALOGO: CatalogoCodigo[] = [
  'clientes',
  'agricultores',
  'variedades',
  'productos',
  'presentaciones',
  'equipos',
  'estibas',
  'roles',
];

function exigirSupabase(): NonNullable<typeof supabase> {
  if (!supabase) {
    throw new Error(
      'Supabase no está configurado. Define VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para consultar los catálogos reales.'
    );
  }
  return supabase;
}

export async function listarCatalogosERP(tablas = TABLAS_CATALOGO): Promise<Partial<CatalogosERP>> {
  const cliente = exigirSupabase();
  const resultados = await Promise.all(
    tablas.map(async (tabla) => {
      const { data, error } = await cliente.from(tabla).select('*').order('creado_en', {
        ascending: false,
      });
      if (error) {
        if (error.code === 'PGRST205' && (tabla === 'proveedores' || tabla === 'insumos_inventario')) {
          throw new Error('Este catálogo aún no está disponible en Supabase. Pide al administrador que aplique la migración 35 y luego pulsa Actualizar.');
        }
        throw new Error(`No se pudo consultar el catálogo ${tabla}: ${error.message}`);
      }
      return [tabla, data || []] as const;
    })
  );

  return Object.fromEntries(resultados) as Partial<CatalogosERP>;
}

const gerenciaOperativa: RolCodigo[] = ['gerente_general', 'gerente_operaciones'];
const rolesEdicion: Record<CatalogoCodigo, RolCodigo[]> = {
  clientes: ['gerente_general', 'gerente_comercial'],
  proveedores: [...gerenciaOperativa, 'gerente_acopio'],
  insumos_inventario: gerenciaOperativa,
  agricultores: [...gerenciaOperativa, 'gerente_acopio', 'operario'],
  variedades: gerenciaOperativa,
  productos: gerenciaOperativa,
  presentaciones: gerenciaOperativa,
  equipos: gerenciaOperativa,
  estibas: gerenciaOperativa,
  roles: [],
};

export function puedeGestionarCatalogo(tabla: CatalogoCodigo, roles: RolCodigo[]): boolean {
  return tienePermisoPorRoles(roles, rolesEdicion[tabla]);
}

export async function guardarRegistroCatalogo(
  tabla: CatalogoCodigo,
  payload: Record<string, string | number | boolean | null>,
  id: string | undefined,
  actor: PerfilUsuario
): Promise<void> {
  const cliente = exigirSupabase();
  if (!puedeGestionarCatalogo(tabla, actor.roles)) {
    throw new Error('Tu rol no tiene permiso para modificar este catálogo.');
  }

  const registros = cliente.from(tabla);
  const query = id
    ? registros.update(payload).eq('id', id)
    : registros.insert<typeof payload>(payload);
  const { error } = await query.select('id').single();

  if (error) {
    throw new Error(error.code === '23505'
      ? 'Ya existe un registro con ese código, documento o nombre.'
      : `No se pudo guardar el registro: ${error.message}`);
  }
}


export async function importarCatalogoERP(
  catalogo: import('../utils/importacionCatalogos').CatalogoImportable,
  filas: import('../utils/importacionCatalogos').FilaImportacionCatalogo['datos'][]
): Promise<{ insertados: number; omitidos: number }> {
  const { data, error } = await exigirSupabase().rpc('rpc_importar_catalogo_erp', {
    p_catalogo: catalogo, p_filas: filas,
  });
  if (error?.code === 'PGRST202') throw new Error('La carga CSV requiere aplicar la migración 38 en Supabase.');
  if (error) throw new Error(error.message);
  return data as { insertados: number; omitidos: number };
}
