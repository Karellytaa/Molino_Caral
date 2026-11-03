// IF-03: Bitácora Automática de Auditoría (Exclusivo gerente_general, Regla 15: inmutable)
import React, { useState } from 'react';
import { Eye, Lock, Search, ShieldCheck, X } from 'lucide-react';
import { EntradaBitacora, PerfilUsuario } from '../types/erp';
import {
  filtrarBitacora,
  formatearFechaPeru,
  obtenerCamposModificadosBitacora,
  tienePermisoPorRoles,
} from '../utils/erpRules';

interface IF03BitacoraProps {
  usuarioActual: PerfilUsuario;
  registrosBitacora: EntradaBitacora[];
  onCambiarAGerenteGeneral: () => void;
}

export const IF03Bitacora: React.FC<IF03BitacoraProps> = ({
  usuarioActual,
  registrosBitacora,
  onCambiarAGerenteGeneral,
}) => {
  const [tablaFiltro, setTablaFiltro] = useState<string>('TODAS');
  const [accionFiltro, setAccionFiltro] = useState<string>('TODAS');
  const [busqueda, setBusqueda] = useState<string>('');
  const [registroSeleccionado, setRegistroSeleccionado] = useState<EntradaBitacora | null>(
    null
  );

  const tieneAccesoRLS = tienePermisoPorRoles(usuarioActual.roles, ['gerente_general']);

  // Regla 2 y Regla 15: Bloqueo RLS para cualquier rol distinto de gerente_general
  if (!tieneAccesoRLS) {
    return (
      <div className="bg-white border border-red-200 rounded-2xl p-6 sm:p-8 max-w-2xl mx-auto my-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-800 flex items-center justify-center shrink-0">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-mono text-red-700 font-semibold">
              IF-03 · POLÍTICA RLS: pol_bitacora_select_gg
            </div>
            <h1 className="text-xl font-bold text-stone-900">
              Bitácora Reservada para Gerencia General
            </h1>
          </div>
        </div>

        <p className="text-sm text-stone-600 leading-relaxed">
          El usuario actual (<strong>{usuarioActual.nombre_completo}</strong>) no posee el rol{' '}
          <span className="font-mono">gerente_general</span>. La tabla{' '}
          <span className="font-mono">public.bitacora</span> tiene Row Level Security activa y solo
          permite lectura a Gerencia General.
        </p>

        <button
          type="button"
          onClick={onCambiarAGerenteGeneral}
          className="min-h-[48px] px-5 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          Cambiar sesión a Carlos Mendoza (Gerente General)
        </button>
      </div>
    );
  }

  const tablasDisponibles = Array.from(
    new Set(registrosBitacora.map((r) => r.tabla))
  ).sort();

  const registrosFiltrados = filtrarBitacora(registrosBitacora, {
    tabla: tablaFiltro,
    accion: accionFiltro,
    busqueda,
  });

  const cambiosSeleccionado = registroSeleccionado
    ? obtenerCamposModificadosBitacora(
        registroSeleccionado.valor_anterior,
        registroSeleccionado.valor_nuevo
      )
    : [];

  return (
    <div className="space-y-6">
      {/* Encabezado de IF-03 */}
      <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500 mb-1">
              <span className="font-mono font-semibold text-amber-800">IF-03</span>
              <span aria-hidden="true">·</span>
              <span>Exclusivo Gerente General</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">Trigger: fn_registrar_bitacora()</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-stone-900">
              Bitácora Automática de Auditoría
            </h1>
            <p className="text-sm text-stone-600 mt-1 max-w-2xl">
              Regla 15: Registro inmutable generado por trigger en base de datos con usuario,
              acción, tabla, registro, fecha (America/Lima) y comparativa de valor anterior y
              nuevo. Nadie puede editar ni eliminar filas de esta tabla.
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-700 shrink-0">
            <div className="flex items-center gap-1.5 font-semibold text-stone-900">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              <span>Protección SQL Activa</span>
            </div>
            <div className="font-mono text-[11px] text-stone-500 mt-0.5">
              trg_proteger_bitacora (BEFORE UPDATE OR DELETE)
            </div>
          </div>
        </div>

        {/* Barra de Filtros */}
        <div className="mt-5 pt-5 border-t border-stone-100 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Buscar en bitácora"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar usuario, ID o contenido JSON..."
              className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-xl border border-stone-300 bg-stone-50/60 text-sm text-stone-900 focus:bg-white focus:border-amber-700 focus:outline-none"
            />
          </div>

          <div>
            <select
              aria-label="Filtrar por tabla"
              value={tablaFiltro}
              onChange={(e) => setTablaFiltro(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-stone-300 bg-stone-50/60 text-sm text-stone-900 focus:bg-white focus:border-amber-700 focus:outline-none"
            >
              <option value="TODAS">Todas las tablas ({tablasDisponibles.length})</option>
              {tablasDisponibles.map((t) => (
                <option key={t} value={t}>
                  Tabla: {t}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-xl">
            {['TODAS', 'INSERT', 'UPDATE', 'DELETE'].map((acc) => (
              <button
                key={acc}
                type="button"
                onClick={() => setAccionFiltro(acc)}
                className={`flex-1 min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  accionFiltro === acc
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {acc === 'TODAS' ? 'Todas' : acc}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tabla en Laptop/Escritorio */}
      <div className="hidden md:block bg-white border border-stone-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200 text-xs font-semibold text-stone-600">
                <th className="py-3.5 px-4">ID / Fecha (Lima)</th>
                <th className="py-3.5 px-4">Usuario</th>
                <th className="py-3.5 px-4">Acción · Tabla</th>
                <th className="py-3.5 px-4">Registro ID</th>
                <th className="py-3.5 px-4">Resumen de Cambio</th>
                <th className="py-3.5 px-4 text-right">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 text-sm">
              {registrosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-stone-500">
                    No se encontraron eventos en la bitácora con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                registrosFiltrados.map((item) => (
                  <tr key={item.id} className="hover:bg-stone-50/80 transition-colors">
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums">
                      <div className="font-bold text-stone-900">#{item.id}</div>
                      <div className="text-stone-500">{formatearFechaPeru(item.fecha)}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-stone-900">{item.usuario_nombre}</div>
                      <div className="text-xs font-mono text-stone-500">
                        {item.usuario_id || 'trigger'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs">
                      <span
                        className={`font-bold ${
                          item.accion === 'INSERT'
                            ? 'text-emerald-700'
                            : item.accion === 'UPDATE'
                            ? 'text-amber-800'
                            : 'text-red-700'
                        }`}
                      >
                        {item.accion}
                      </span>
                      <span aria-hidden="true" className="mx-1.5 text-stone-400">
                        ·
                      </span>
                      <span className="text-stone-800 font-semibold">{item.tabla}</span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-stone-700">
                      {item.registro_id}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-stone-600 max-w-xs truncate font-mono">
                      {JSON.stringify(item.valor_nuevo || item.valor_anterior)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setRegistroSeleccionado(item)}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-stone-300 hover:border-stone-900 bg-white text-stone-900 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Inspeccionar JSON</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tarjetas en Celular (<768px) */}
      <div className="md:hidden space-y-3">
        {registrosFiltrados.map((item) => (
          <div
            key={item.id}
            className="bg-white border border-stone-200 rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between text-xs font-mono text-stone-500 tabular-nums">
              <span>
                #{item.id} · {item.accion} · {item.tabla}
              </span>
              <span>{formatearFechaPeru(item.fecha)}</span>
            </div>

            <div>
              <div className="text-sm font-bold text-stone-900">{item.usuario_nombre}</div>
              <div className="text-xs font-mono text-stone-600">
                Registro: {item.registro_id}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setRegistroSeleccionado(item)}
              className="w-full min-h-[46px] px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-900 text-xs font-semibold flex items-center justify-center gap-2"
            >
              <Eye className="w-4 h-4" />
              <span>Ver Valor Anterior vs Valor Nuevo</span>
            </button>
          </div>
        ))}
      </div>

      {/* Modal Comparador de Valor Anterior y Valor Nuevo */}
      {registroSeleccionado && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-bitacora-titulo"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full max-w-2xl rounded-t-3xl sm:rounded-2xl border border-stone-200 shadow-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-3 border-b border-stone-200 pb-3">
              <div>
                <div className="text-xs font-mono text-amber-800 font-semibold">
                  EVENTO #{registroSeleccionado.id} · {registroSeleccionado.accion} EN{' '}
                  {registroSeleccionado.tabla}
                </div>
                <h2 id="modal-bitacora-titulo" className="text-lg font-bold text-stone-900">
                  Comparativa de Auditoría (Valor Anterior vs. Valor Nuevo)
                </h2>
                <p className="text-xs text-stone-500">
                  Ejecutado por {registroSeleccionado.usuario_nombre} el{' '}
                  {formatearFechaPeru(registroSeleccionado.fecha)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar detalle de bitácora"
                onClick={() => setRegistroSeleccionado(null)}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-stone-100 hover:bg-stone-200 flex items-center justify-center text-stone-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-x-auto border border-stone-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="bg-stone-50 border-b border-stone-200 text-stone-600">
                    <th className="py-2.5 px-3">Campo</th>
                    <th className="py-2.5 px-3">Valor Anterior (OLD)</th>
                    <th className="py-2.5 px-3">Valor Nuevo (NEW)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {cambiosSeleccionado.map((c) => (
                    <tr
                      key={c.campo}
                      className={c.cambio ? 'bg-amber-50/60' : 'bg-white'}
                    >
                      <td className="py-2.5 px-3 font-semibold text-stone-900">{c.campo}</td>
                      <td className="py-2.5 px-3 text-stone-600 break-all">{c.antes}</td>
                      <td className="py-2.5 px-3 font-semibold text-stone-900 break-all">
                        {c.despues}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setRegistroSeleccionado(null)}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-stone-900 text-white text-sm font-semibold"
              >
                Cerrar Inspector
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
