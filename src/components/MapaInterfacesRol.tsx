// Mapa y menú dinámico de las interfaces según los roles sumados del usuario (Etapa 1a)
import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, Shield } from 'lucide-react';
import { CATALOGO_INTERFACES } from '../data/seedData';
import { PerfilUsuario } from '../types/erp';
import { filtrarInterfacesPorRoles } from '../utils/erpRules';

interface MapaInterfacesRolProps {
  usuarioActual: PerfilUsuario;
  onIrAInterfaz: (codigo: string) => void;
}

export const MapaInterfacesRol: React.FC<MapaInterfacesRolProps> = ({
  usuarioActual,
  onIrAInterfaz,
}) => {
  const [mostrarSoloMisRoles, setMostrarSoloMisRoles] = useState(true);

  const interfacesDelUsuario = filtrarInterfacesPorRoles(
    CATALOGO_INTERFACES,
    usuarioActual.roles
  );

  const listaAMostrar = mostrarSoloMisRoles
    ? interfacesDelUsuario
    : CATALOGO_INTERFACES;

  const modulos = Array.from(new Set(listaAMostrar.map((i) => i.modulo)));

  return (
    <div className="space-y-6">
      <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-stone-500 mb-1">
              <span className="font-mono font-semibold text-amber-800">ARQUITECTURA</span>
              <span aria-hidden="true">·</span>
              <span>Menú Dinámico Mobile-First según Rol (Regla 1 y 2)</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-stone-900">
              Menú de Interfaces para {usuarioActual.nombre_completo}
            </h1>
            <p className="text-sm text-stone-600 mt-1 max-w-2xl">
              Roles sumados actuales:{' '}
              <strong className="font-mono text-stone-900">
                {usuarioActual.roles.join(' + ')}
              </strong>
              . Este colaborador tiene acceso a{' '}
              <strong className="font-mono text-amber-800">
                {interfacesDelUsuario.length} de las {CATALOGO_INTERFACES.length} interfaces
              </strong>{' '}
              del ERP. Las interfaces IF-01, IF-02, IF-03 y SEDES están habilitadas.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-xl self-start">
            <button
              type="button"
              onClick={() => setMostrarSoloMisRoles(true)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mostrarSoloMisRoles
                  ? 'selected-control bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Menú de mis roles ({interfacesDelUsuario.length})
            </button>
            <button
              type="button"
              onClick={() => setMostrarSoloMisRoles(false)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                !mostrarSoloMisRoles
                  ? 'selected-control bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Ver las {CATALOGO_INTERFACES.length} interfaces
            </button>
          </div>
        </div>
      </div>

      {modulos.map((modulo) => {
        const items = listaAMostrar.filter((i) => i.modulo === modulo);
        return (
          <section
            key={modulo}
            className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h2 className="text-lg font-bold text-stone-900">{modulo}</h2>
              <span className="text-xs font-mono text-stone-500 tabular-nums">
                {items.length} interfaces
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {items.map((item) => {
                const permitida = item.rolesPermitidos.some((r) =>
                  usuarioActual.roles.includes(r)
                );
                return (
                  <div
                    key={item.codigo}
                    className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                      item.habilitadaEtapa1
                        ? 'border-amber-700/40 bg-amber-50/30'
                        : 'border-stone-200 bg-stone-50/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs mb-1">
                        <span className="font-mono font-bold text-amber-900">
                          {item.codigo} · Etapa {item.etapa}
                        </span>
                        <span
                          className={`font-semibold ${
                            item.habilitadaEtapa1 ? 'text-emerald-700' : 'text-stone-500'
                          }`}
                        >
                          {item.habilitadaEtapa1 ? 'Activa Etapa 1' : 'SQL Listo · Próxima Etapa'}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-stone-900">{item.nombre}</h3>
                      <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                        {item.descripcionCorta}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-stone-200/70 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-stone-500 truncate">
                        Roles: {item.rolesPermitidos.join(', ')}
                      </span>
                      {item.habilitadaEtapa1 ? (
                        <button
                          type="button"
                          onClick={() => onIrAInterfaz(item.codigo)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <span>Abrir {item.codigo}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-stone-500 inline-flex items-center gap-1 shrink-0">
                          {permitida ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                              <span>Autorizado</span>
                            </>
                          ) : (
                            <>
                              <Clock className="w-3.5 h-3.5 text-stone-400" />
                              <span>Otro rol</span>
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
};
