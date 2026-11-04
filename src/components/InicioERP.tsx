import React from 'react';
import { ArrowRight, BookOpen, ClipboardList, Users } from 'lucide-react';
import { PerfilUsuario } from '../types/erp';

interface InicioERPProps {
  usuarioActual: PerfilUsuario;
  onIrAInterfaz: (codigo: string) => void;
}

const ETIQUETAS_ROL: Record<string, string> = {
  operario: 'Operario',
  gerente_operaciones: 'Gerente de Operaciones',
  gerente_general: 'Gerente General',
  gerente_comercial: 'Gerente Comercial',
  gerente_finanzas: 'Gerente de Finanzas',
};

export const InicioERP: React.FC<InicioERPProps> = ({ usuarioActual, onIrAInterfaz }) => {
  const fechaActual = new Intl.DateTimeFormat('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
  const fechaCapitalizada = fechaActual.charAt(0).toUpperCase() + fechaActual.slice(1);
  const roles = usuarioActual.roles
    .map((rol) => ETIQUETAS_ROL[rol] || rol)
    .join(' · ');

  const accesos = [
    {
      codigo: 'CATALOGOS',
      titulo: 'Catálogos',
      descripcion: 'Consulta la información maestra disponible para tus operaciones.',
      icono: BookOpen,
    },
    ...(usuarioActual.roles.includes('gerente_general')
      ? [
          {
            codigo: 'IF-02',
            titulo: 'Usuarios y roles',
            descripcion: 'Administra colaboradores, estados de cuenta y permisos.',
            icono: Users,
          },
          {
            codigo: 'IF-03',
            titulo: 'Historial de actividades',
            descripcion: 'Consulta las actividades registradas en el sistema.',
            icono: ClipboardList,
          },
        ]
      : []),
  ];

  return (
    <section className="space-y-6">
      <div className="inicio-bienvenida relative overflow-hidden rounded-3xl border border-[#a8dfbd] bg-gradient-to-r from-[#fff0e3] via-[#fffdf7] to-[#c9f8d8] px-6 py-7 shadow-sm sm:px-10 sm:py-9">
        <div className="pointer-events-none absolute inset-0 opacity-30 [background-image:radial-gradient(#197348_0.8px,transparent_0.8px)] [background-size:18px_18px]" />
        <div className="relative">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#197348]">
            {fechaCapitalizada}
          </p>
          <h1 className="mt-3 text-4xl font-extrabold tracking-tight text-stone-900 sm:text-5xl">
            Hola, {usuarioActual.nombre_completo || usuarioActual.email}
          </h1>
          <p className="mt-3 max-w-2xl text-base text-stone-600">
            Este es tu espacio de trabajo en Molino Caral.
          </p>
          <p className="mt-2 text-sm font-medium text-[#197348]">Perfil: {roles}</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {accesos.map(({ codigo, titulo, descripcion, icono: Icono }) => (
          <button
            key={codigo}
            type="button"
            onClick={() => onIrAInterfaz(codigo)}
            className="group rounded-2xl border border-stone-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#197348] hover:shadow-md"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]">
              <Icono className="h-5 w-5" />
            </span>
            <h2 className="mt-4 text-base font-bold text-stone-900">{titulo}</h2>
            <p className="mt-1 text-sm leading-relaxed text-stone-600">{descripcion}</p>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#197348]">
              Abrir
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
};
