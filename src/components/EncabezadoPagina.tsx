import React from 'react';

interface EncabezadoPaginaProps {
  interfazActiva: string;
}

const paginas: Record<string, { titulo: string; descripcion: string }> = {
  SEDES: {
    titulo: 'Gestión de sedes',
    descripcion: 'Administra las sucursales y ubicaciones utilizadas por IncidentApp.',
  },
  'IF-02': {
    titulo: 'Usuarios y roles',
    descripcion: 'Administra colaboradores, estados de cuenta y permisos del sistema.',
  },
  'IF-03': {
    titulo: 'Historial de actividades',
    descripcion: 'Consulta las actividades registradas en el sistema.',
  },
  CATALOGOS: {
    titulo: 'Gestión de catálogos',
    descripcion:
      'Administra la información base de agricultores, clientes, productos y otros registros del molino.',
  },
  ACOPIO: { titulo: 'Acopio', descripcion: 'Gestiona la recepción y los lotes de arroz cáscara y los comprobantes a agricultores.' },
  PRODUCCION: { titulo: 'Gestión de producción', descripcion: 'Lotes, plan de capacidad, calidad, trazabilidad, mantenimiento preventivo y costos.' },
  INVENTARIO: { titulo: 'Inventario', descripcion: 'Controla existencias, movimientos y ubicaciones.' },
  ACTIVOS_TI: {
    titulo: 'Registro de activos',
    descripcion: 'Administra equipos, consulta sus códigos QR e imprime etiquetas por sucursal.',
  },
  MANTENIMIENTOS: { titulo: 'Gestión de mantenimientos', descripcion: 'Programa trabajos, asigna técnicos y consulta fechas, duración y SLA.' },
  COMERCIALIZACION: { titulo: 'Comercialización', descripcion: 'Gestiona pedidos, ventas y atención comercial.' },
  COMPROBANTES_VENTA: { titulo: 'Comprobantes de venta', descripcion: 'Consulta y reimprime el historial de comprobantes internos.' },
  FINANZAS_COBRANZA: { titulo: 'Finanzas y Cobranza', descripcion: 'Cartera y antigüedad de cobranza, compras, cuentas por pagar y rentabilidad.' },
  GOBIERNO_TI: { titulo: 'Gobierno de TI', descripcion: 'Tablero COBIT 2019, actas, inversiones, respaldos y calidad de datos.' },
  PLANILLAS: { titulo: 'Gestión de planillas', descripcion: 'Administra la información laboral y salarial del personal del molino.' },
  SUBPRODUCTOS_DESPACHOS: {
    titulo: 'Subproductos y Despachos',
    descripcion: 'Consulta subproductos y seguimiento de despachos.',
  },
  NOTIFICACIONES: { titulo: 'Notificaciones', descripcion: 'Consulta avisos operativos, comerciales y financieros.' },
  REPORTES: { titulo: 'Reportes', descripcion: 'Consulta informes de las operaciones del molino.' },
};

export const EncabezadoPagina: React.FC<EncabezadoPaginaProps> = ({ interfazActiva }) => {
  const pagina = paginas[interfazActiva];
  if (!pagina) return null;

  return (
    <div className="mb-6">
      <h1 className="text-2xl font-bold text-stone-900">{pagina.titulo}</h1>
      <p className="mt-1 text-sm text-stone-600">{pagina.descripcion}</p>
    </div>
  );
};
