import { supabase } from './supabase';
import {
  AgricultorCatalogo,
  CatalogoCodigo,
  ClienteCatalogo,
  EquipoCatalogo,
  EstibaCatalogo,
  PresentacionCatalogo,
  ProductoCatalogo,
  RolCatalogo,
  VariedadCatalogo,
  VariedadCatalogoInput,
} from '../types/catalogos';
import { PerfilUsuario } from '../types/erp';
import { tienePermisoPorRoles } from '../utils/erpRules';

export interface CatalogosERP {
  clientes: ClienteCatalogo[];
  agricultores: AgricultorCatalogo[];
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

export async function listarCatalogosERP(): Promise<CatalogosERP> {
  const cliente = exigirSupabase();
  const resultados = await Promise.all(
    TABLAS_CATALOGO.map(async (tabla) => {
      const { data, error } = await cliente.from(tabla).select('*').order('creado_en', {
        ascending: false,
      });
      if (error) {
        throw new Error(`No se pudo consultar el catálogo ${tabla}: ${error.message}`);
      }
      return [tabla, data || []] as const;
    })
  );

  return Object.fromEntries(resultados) as unknown as CatalogosERP;
}

export async function guardarVariedadERP(
  input: VariedadCatalogoInput,
  id: string | undefined,
  actor: PerfilUsuario
): Promise<VariedadCatalogo> {
  const cliente = exigirSupabase();
  if (!tienePermisoPorRoles(actor.roles, ['gerente_general', 'gerente_operaciones'])) {
    throw new Error(
      'La política RLS permite modificar variedades únicamente a gerente_general o gerente_operaciones.'
    );
  }

  const payload = {
    codigo: input.codigo.trim().toUpperCase(),
    nombre: input.nombre.trim(),
    descripcion: input.descripcion.trim() || null,
    activo: input.activo,
  };

  const query = id
    ? cliente.from('variedades').update(payload).eq('id', id).select('*').single()
    : cliente.from('variedades').insert(payload).select('*').single();
  const { data, error } = await query;

  if (error) {
    throw new Error(`No se pudo guardar la variedad: ${error.message}`);
  }
  return data as VariedadCatalogo;
}
