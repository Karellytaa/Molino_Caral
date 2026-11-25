// Bloques numerados de migraciones SQL para el editor SQL de Supabase
import sql01 from '../../supabase/migrations/01_identidad_y_catalogos.sql?raw';
import sql02 from '../../supabase/migrations/02_acopio_produccion_inventario.sql?raw';
import sql03 from '../../supabase/migrations/03_comercial_finanzas_garita.sql?raw';
import sql04 from '../../supabase/migrations/04_vistas_y_funciones_rpc.sql?raw';
import sql05 from '../../supabase/migrations/05_bitacora_triggers_y_rls.sql?raw';
import sql06 from '../../supabase/migrations/06_datos_semilla.sql?raw';
import sql09 from '../../supabase/migrations/09_integracion_produccion_tickets.sql?raw';
import sql10 from '../../supabase/migrations/10_bloqueos_integridad_tickets.sql?raw';
import sql11 from '../../supabase/migrations/11_cierre_concurrencia_cobros_stock.sql?raw';
import sql12 from '../../supabase/migrations/12_integracion_pedidos_vistas.sql?raw';
import readmeMd from '../../README.md?raw';

export interface BloqueMigracionSQL {
  numero: string;
  archivo: string;
  titulo: string;
  resumen: string;
  sql: string;
}

export const BLOQUES_MIGRACIONES_SQL: BloqueMigracionSQL[] = [
  {
    numero: '01',
    archivo: '01_identidad_y_catalogos.sql',
    titulo: 'Identidad, Roles, Clientes, Agricultores y Catálogos',
    resumen:
      'Crea tablas roles, perfiles, usuario_roles (N:M), clientes (estado_pago AL_DIA | EN_ATRASO), agricultores, variedades, productos, presentaciones, equipos y estibas.',
    sql: sql01,
  },
  {
    numero: '02',
    archivo: '02_acopio_produccion_inventario.sql',
    titulo: 'Acopio, Cotizaciones, Producción, Inventario y Añejamiento',
    resumen:
      'Crea lotes_cascara (73 kg/saco, 146 kg/fanega), cotizaciones_compra en tabla separada, lotes_produccion (1 sola variedad por trigger), salidas_produccion, movimientos_inventario, anejamientos y paradas_maquina.',
    sql: sql02,
  },
  {
    numero: '03',
    archivo: '03_comercial_finanzas_garita.sql',
    titulo: 'Ventas, Cuotas, Cobros, Tickets de Subproducto, Avisos y Bitácora',
    resumen:
      'Crea pedidos, pedido_items (con calibración y precio en soles), cuotas, cobros con recibo interno, tickets_subproducto (con restricción quien cobra no despacha), avisos y bitacora.',
    sql: sql03,
  },
  {
    numero: '04',
    archivo: '04_vistas_y_funciones_rpc.sql',
    titulo: 'Vistas Calculadas y Funciones Transaccionales (RPC)',
    resumen:
      'Crea vistas stock_por_producto_lote_estiba, cartera_clientes y rendimiento_por_lote, además de RPCs transaccionales para usuarios/roles, aprobación de lotes, cobros, ajustes y garita.',
    sql: sql04,
  },
  {
    numero: '05',
    archivo: '05_bitacora_triggers_y_rls.sql',
    titulo: 'Bitácora Automática Inmutable y Políticas RLS por Rol',
    resumen:
      'Configura el trigger universal de bitácora en todas las tablas, bloquea edición/borrado en bitacora y movimientos_inventario, y aplica RLS por rol (incluyendo RLS exclusiva de gerente_general en cotizaciones_compra y bitacora).',
    sql: sql05,
  },
  {
    numero: '06',
    archivo: '06_datos_semilla.sql',
    titulo: 'Datos Semilla del Molino Caral (Chongoyape)',
    resumen:
      'Inserta los 5 roles, 4 variedades de arroz de Lambayeque, 5 presentaciones configurables (50, 49, 25, 10, 5 kg), 9 equipos de línea, subproductos y estibas iniciales.',
    sql: sql06,
  },
  {
    numero: '09',
    archivo: '09_integracion_produccion_tickets.sql',
    titulo: 'Integración transaccional de Producción y Tickets',
    resumen:
      'Registra producción en una sola transacción y conserva la trazabilidad de tickets de subproductos por lote, cobro y despacho.',
    sql: sql09,
  },
  {
    numero: '10',
    archivo: '10_bloqueos_integridad_tickets.sql',
    titulo: 'Bloqueos, privacidad y validaciones de tickets',
    resumen:
      'Serializa operaciones de stock, protege reservas y limita la consulta operativa de tickets.',
    sql: sql10,
  },
  {
    numero: '11',
    archivo: '11_cierre_concurrencia_cobros_stock.sql',
    titulo: 'Cierre de concurrencia para cobros e inventario',
    resumen:
      'Coordina bloqueos de pedidos y cuotas, cierra escrituras directas de inventario y restringe vistas operativas.',
    sql: sql11,
  },
  {
    numero: '12',
    archivo: '12_integracion_pedidos_vistas.sql',
    titulo: 'Integración transaccional de pedidos y vistas operativas',
    resumen:
      'Registra pedidos y detalles en una sola transacción y filtra las vistas operativas de tickets por rol.',
    sql: sql12,
  },
];

export const CONTENIDO_README = readmeMd;
