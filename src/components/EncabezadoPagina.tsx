import React from 'react';
import { PerfilUsuario } from '../types/erp';

interface EncabezadoPaginaProps {
  usuarioActual: PerfilUsuario;
  interfazActiva: string;
}

const paginas: Record<string, { titulo: string; descripcion: string }> = {
  'IF-02': {
    titulo: 'Usuarios y roles',
    descripcion: 'Administra colaboradores, estados de cuenta y permisos del sistema.',
  },
  'IF-03': {
    titulo: 'Historial de actividades',
    descripcion: 'Consulta las actividades registradas en el sistema.',
  },
  CATALOGOS: {
    titulo: 'Catálogos',
    descripcion: 'Consulta y administra la información maestra disponible.',
  },
};

export const EncabezadoPagina: React.FC<EncabezadoPaginaProps> = ({
  usuarioActual,
  interfazActiva,
}) => {
  const pagina = paginas[interfazActiva];
  if (!pagina) return null;

  const fecha = new Intl.DateTimeFormat('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
  const fechaCapitalizada = fecha.charAt(0).toUpperCase() + fecha.slice(1);

  return (
    <div className="mb-6">
      <p className="text-sm font-medium text-[#197348]">{fechaCapitalizada}</p>
      <h1 className="mt-2 text-2xl font-bold text-stone-900">
        Hola, {usuarioActual.nombre_completo || usuarioActual.email}
      </h1>
      <div className="mt-3">
        <h2 className="text-xl font-bold text-stone-900">{pagina.titulo}</h2>
        <p className="mt-1 text-sm text-stone-600">{pagina.descripcion}</p>
      </div>
    </div>
  );
};
