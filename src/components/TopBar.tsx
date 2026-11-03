// Barra superior mobile-first con contador de avisos (Regla 9) y navegación principal
import React, { useState } from 'react';
import { Bell, Database, LogOut, ShieldCheck, Check, WifiOff } from 'lucide-react';
import { AvisoSistema, PerfilUsuario } from '../types/erp';
import { formatearFechaPeru } from '../utils/erpRules';

interface TopBarProps {
  usuarioActual: PerfilUsuario;
  interfazActiva: string;
  onCambiarInterfaz: (codigo: string) => void;
  avisosUsuario: AvisoSistema[];
  onMarcarAvisoLeido: (id: string) => void;
  onAbrirModalSQL: () => void;
  simularFalloRed: boolean;
  onToggleSimularFalloRed: () => void;
}

const ETIQUETAS_ROL: Record<string, string> = {
  operario: 'Operario',
  gerente_operaciones: 'G. Operaciones',
  gerente_general: 'G. General',
  gerente_comercial: 'G. Comercial',
  gerente_finanzas: 'G. Finanzas',
};

export const TopBar: React.FC<TopBarProps> = ({
  usuarioActual,
  interfazActiva,
  onCambiarInterfaz,
  avisosUsuario,
  onMarcarAvisoLeido,
  onAbrirModalSQL,
  simularFalloRed,
  onToggleSimularFalloRed,
}) => {
  const [avisosAbierto, setAvisosAbierto] = useState(false);
  const noLeidos = avisosUsuario.filter((a) => !a.leido);

  return (
    <>
      <header className="sticky top-0 z-30 bg-stone-900 text-stone-100 border-b border-stone-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-13 flex items-center justify-between gap-4">
          {/* Zona 1: Marca en una línea */}
          <button
            type="button"
            onClick={() => onCambiarInterfaz('IF-01')}
            className="text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 min-h-[44px] flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-amber-500 cursor-pointer"
          >
            <span>Molino Caral ERP</span>
          </button>

          {/* Zona 2: Enlaces de navegación de Etapa 1 en escritorio */}
          <nav
            aria-label="Navegación principal Etapa 1"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-300"
          >
            <button
              type="button"
              onClick={() => onCambiarInterfaz('IF-01')}
              className={`min-h-[44px] px-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                interfazActiva === 'IF-01'
                  ? 'border-amber-500 text-white font-semibold'
                  : 'border-transparent hover:text-white'
              }`}
            >
              IF-01 Ingreso y Rol
            </button>

            <button
              type="button"
              onClick={() => onCambiarInterfaz('IF-02')}
              className={`min-h-[44px] px-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                interfazActiva === 'IF-02'
                  ? 'border-amber-500 text-white font-semibold'
                  : 'border-transparent hover:text-white'
              }`}
            >
              IF-02 Usuarios y Roles
            </button>

            <button
              type="button"
              onClick={() => onCambiarInterfaz('IF-03')}
              className={`min-h-[44px] px-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                interfazActiva === 'IF-03'
                  ? 'border-amber-500 text-white font-semibold'
                  : 'border-transparent hover:text-white'
              }`}
            >
              IF-03 Bitácora
            </button>

            <button
              type="button"
              onClick={() => onCambiarInterfaz('MAPA-ROLES')}
              className={`min-h-[44px] px-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                interfazActiva === 'MAPA-ROLES'
                  ? 'border-amber-500 text-white font-semibold'
                  : 'border-transparent hover:text-white'
              }`}
            >
              Menú por Rol (34 IF)
            </button>
          </nav>

          {/* Zona 3: Contador de Avisos en la barra superior (Regla 9) y SQL Supabase */}
          <div className="flex items-center gap-2 shrink-0 relative">
            <button
              type="button"
              aria-label={`Avisos del sistema (${noLeidos.length} sin leer)`}
              onClick={() => setAvisosAbierto((prev) => !prev)}
              className="min-h-[44px] min-w-[44px] px-3 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-100 flex items-center justify-center gap-1.5 transition-colors relative whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Bell className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-mono text-xs font-semibold tabular-nums">
                {noLeidos.length}
              </span>
            </button>

            <button
              type="button"
              onClick={onAbrirModalSQL}
              className="min-h-[44px] px-3.5 py-2 text-xs font-semibold text-stone-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="w-4 h-4 shrink-0" />
              <span>SQL Supabase</span>
            </button>

            {/* Panel desplegable de Avisos (Regla 9) */}
            {avisosAbierto && (
              <div
                role="dialog"
                aria-label="Bandeja de avisos del sistema"
                className="absolute right-0 top-13 w-80 sm:w-96 bg-white text-stone-900 rounded-xl shadow-xl border border-stone-200 z-50 overflow-hidden"
              >
                <div className="px-4 py-3 bg-stone-50 border-b border-stone-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-stone-900">
                      Avisos Internos (Canal: app)
                    </h3>
                    <p className="text-xs text-stone-500">
                      Filtrados para: {usuarioActual.roles.map((r) => ETIQUETAS_ROL[r]).join(' + ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAvisosAbierto(false)}
                    className="min-h-[36px] px-2 text-xs font-semibold text-stone-600 hover:text-stone-900"
                  >
                    Cerrar
                  </button>
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-stone-100">
                  {avisosUsuario.length === 0 ? (
                    <div className="p-6 text-center text-sm text-stone-500">
                      No tienes avisos registrados para tus roles actuales.
                    </div>
                  ) : (
                    avisosUsuario.map((aviso) => (
                      <div
                        key={aviso.id}
                        className={`p-3.5 text-left transition-colors ${
                          aviso.leido ? 'bg-white text-stone-500' : 'bg-amber-50/40 text-stone-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-stone-500 mb-1">
                          <span className="font-mono font-medium text-amber-800">
                            {aviso.tipo}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatearFechaPeru(aviso.fecha)}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-stone-900 mb-1">
                          {aviso.titulo}
                        </p>
                        <p className="text-xs text-stone-600 leading-relaxed mb-2">
                          {aviso.mensaje}
                        </p>
                        {!aviso.leido ? (
                          <button
                            type="button"
                            onClick={() => onMarcarAvisoLeido(aviso.id)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 inline-flex items-center gap-1.5"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Marcar como leído</span>
                          </button>
                        ) : (
                          <span className="text-xs text-stone-400">Leído</span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Sub-barra contextual de sesión (no fija en móvil para respetar el límite de 15% de altura sticky) */}
      <div className="bg-stone-950 text-stone-300 border-b border-stone-800 px-4 sm:px-6 py-2 text-xs">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-medium text-white">
              {usuarioActual.nombre_completo}
            </span>
            <span aria-hidden="true" className="text-stone-600">·</span>
            <span className="text-stone-400">
              Roles: {usuarioActual.roles.map((r) => ETIQUETAS_ROL[r] || r).join(' + ')}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-stone-400 font-mono text-[11px]">
            <span className="hidden sm:inline">Chongoyape, Lambayeque · PEN (S/)</span>
            <button
              type="button"
              onClick={onToggleSimularFalloRed}
              className={`px-2 py-0.5 rounded font-sans text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                simularFalloRed
                  ? 'bg-red-700 text-white'
                  : 'bg-stone-800 text-stone-300 hover:text-white'
              }`}
            >
              <WifiOff className="w-3 h-3" />
              <span>{simularFalloRed ? 'Simulando corte de red (Regla 17)' : 'Simular corte red (Regla 17)'}</span>
            </button>
            <button
              type="button"
              onClick={() => onCambiarInterfaz('IF-01')}
              className="text-amber-400 hover:underline inline-flex items-center gap-1 font-sans cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
              <span>Cambiar rol</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
