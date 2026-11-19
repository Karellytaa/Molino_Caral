import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Building2, CheckCircle2, Edit3, MapPin, Plus, RefreshCw, X } from 'lucide-react';
import { formatearFechaPeru } from '../utils/erpRules';
import {
  EmpresaSedeIncidentApp,
  GuardarSedeIncidentAppInput,
  PerfilUsuario,
  SedeIncidentApp,
} from '../types/erp';
import { guardarSedeIncidentApp, obtenerGestionSedesIncidentApp } from '../lib/supabase';
import { TablePagination, useTablePagination } from './useTablePagination';

interface GestionSedesProps {
  usuarioActual: PerfilUsuario;
}

interface FormularioSede {
  empresa_id: string;
  nombre: string;
  direccion: string;
  latitud: string;
  longitud: string;
  activa: boolean;
}

const formularioVacio: FormularioSede = {
  empresa_id: '',
  nombre: '',
  direccion: '',
  latitud: '',
  longitud: '',
  activa: true,
};

function convertirCoordenada(valor: string, minimo: number, maximo: number, etiqueta: string): number | null {
  if (!valor.trim()) return null;
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero < minimo || numero > maximo) {
    throw new Error(`${etiqueta} debe estar entre ${minimo} y ${maximo}.`);
  }
  return numero;
}

function nombreEmpresa(empresaId: string, empresas: EmpresaSedeIncidentApp[]): string {
  return empresas.find((empresa) => empresa.id === empresaId)?.nombre || 'Empresa no disponible';
}

export const GestionSedes: React.FC<GestionSedesProps> = ({ usuarioActual }) => {
  const [empresas, setEmpresas] = useState<EmpresaSedeIncidentApp[]>([]);
  const [sedes, setSedes] = useState<SedeIncidentApp[]>([]);
  const [rolIncidentApp, setRolIncidentApp] = useState<'ADMIN_GLOBAL' | 'ADMIN_EMPRESA' | null>(null);
  const [filtroEmpresa, setFiltroEmpresa] = useState('TODAS');
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [sedeEditando, setSedeEditando] = useState<SedeIncidentApp | null>(null);
  const [formulario, setFormulario] = useState<FormularioSede>(formularioVacio);
  const [guardando, setGuardando] = useState(false);
  const [errorFormulario, setErrorFormulario] = useState<string | null>(null);

  const cargarDatos = async () => {
    setCargando(true);
    setErrorCarga(null);
    try {
      const resultado = await obtenerGestionSedesIncidentApp(usuarioActual.id);
      setEmpresas(resultado.empresas);
      setSedes(resultado.sedes);
      setRolIncidentApp(resultado.rol);
    } catch (error) {
      setErrorCarga(error instanceof Error ? error.message : 'No se pudieron cargar las sedes.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargarDatos();
  }, [usuarioActual.id]);

  const abrirNuevaSede = () => {
    setErrorFormulario(null);
    setSedeEditando(null);
    setFormulario({
      ...formularioVacio,
      empresa_id: empresas.find((empresa) => empresa.estado === 'Activa')?.id || '',
    });
    setModalAbierto(true);
  };

  const abrirEdicion = (sede: SedeIncidentApp) => {
    setErrorFormulario(null);
    setSedeEditando(sede);
    setFormulario({
      empresa_id: sede.empresa_id,
      nombre: sede.nombre,
      direccion: sede.direccion || '',
      latitud: sede.latitud === null ? '' : String(sede.latitud),
      longitud: sede.longitud === null ? '' : String(sede.longitud),
      activa: sede.activa,
    });
    setModalAbierto(true);
  };

  const manejarGuardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    const nombre = formulario.nombre.trim();
    const direccion = formulario.direccion.trim();
    if (nombre.length < 2 || nombre.length > 150) {
      setErrorFormulario('El nombre de la sede debe tener entre 2 y 150 caracteres.');
      return;
    }
    if (direccion.length > 255) {
      setErrorFormulario('La dirección no puede superar 255 caracteres.');
      return;
    }
    if (!sedeEditando && (!formulario.empresa_id || empresas.find((empresa) => empresa.id === formulario.empresa_id)?.estado !== 'Activa')) {
      setErrorFormulario('Selecciona una empresa activa para la nueva sede.');
      return;
    }
    if (Boolean(formulario.latitud.trim()) !== Boolean(formulario.longitud.trim())) {
      setErrorFormulario('Ingresa ambas coordenadas o deja las dos vacías.');
      return;
    }

    let entrada: GuardarSedeIncidentAppInput;
    try {
      entrada = {
        empresa_id: formulario.empresa_id,
        nombre,
        direccion: direccion || null,
        latitud: convertirCoordenada(formulario.latitud, -90, 90, 'La latitud'),
        longitud: convertirCoordenada(formulario.longitud, -180, 180, 'La longitud'),
        activa: formulario.activa,
      };
    } catch (error) {
      setErrorFormulario(error instanceof Error ? error.message : 'Las coordenadas no son válidas.');
      return;
    }

    setGuardando(true);
    setErrorFormulario(null);
    setMensaje(null);
    try {
      await guardarSedeIncidentApp(entrada, sedeEditando?.id);
      setModalAbierto(false);
      setMensaje(`La sede ${nombre} se ${sedeEditando ? 'actualizó' : 'creó'} correctamente.`);
      await cargarDatos();
    } catch (error) {
      setErrorFormulario(error instanceof Error ? error.message : 'No se pudo guardar la sede.');
    } finally {
      setGuardando(false);
    }
  };

  const sedesFiltradas = useMemo(() => sedes.filter(
    (sede) => filtroEmpresa === 'TODAS' || sede.empresa_id === filtroEmpresa
  ), [filtroEmpresa, sedes]);
  const paginaSedes = useTablePagination(sedesFiltradas);
  const sedesActivas = sedes.filter((sede) => sede.activa).length;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-stone-900">Sedes de IncidentApp</h2>
            <p className="mt-1 text-sm text-stone-600">
              Administra las sucursales donde se reportan y atienden incidentes.
            </p>
          </div>
          {rolIncidentApp === 'ADMIN_GLOBAL' && (
            <button
              type="button"
              onClick={abrirNuevaSede}
              disabled={empresas.every((empresa) => empresa.estado !== 'Activa')}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#197348] px-4 py-2 text-sm font-semibold text-white hover:bg-[#145A38] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Nueva sede
            </button>
          )}
        </div>

        {rolIncidentApp === 'ADMIN_EMPRESA' && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            Puedes editar las sedes que administras. La creación de nuevas sedes está reservada al administrador global.
          </p>
        )}

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
            <p className="text-xs font-medium text-stone-500">Sedes visibles</p>
            <p className="mt-1 text-2xl font-bold text-stone-900">{sedes.length}</p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-xs font-medium text-emerald-800">Activas</p>
            <p className="mt-1 text-2xl font-bold text-emerald-950">{sedesActivas}</p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
            <label htmlFor="filtro-empresa-sedes" className="text-xs font-medium text-stone-600">
              Filtrar por empresa
            </label>
            <select
              id="filtro-empresa-sedes"
              value={filtroEmpresa}
              onChange={(evento) => setFiltroEmpresa(evento.target.value)}
              className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 bg-white px-2.5 text-sm text-stone-900"
            >
              <option value="TODAS">Todas las empresas visibles</option>
              {empresas.map((empresa) => (
                <option key={empresa.id} value={empresa.id}>{empresa.nombre}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {mensaje && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
          {mensaje}
        </div>
      )}

      {errorCarga && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-900">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <p>{errorCarga}</p>
          </div>
          <button
            type="button"
            onClick={() => void cargarDatos()}
            className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-800 px-3 text-xs font-semibold text-white hover:bg-red-900"
          >
            <RefreshCw className="h-4 w-4" />
            Reintentar
          </button>
        </div>
      )}

      {cargando ? (
        <div role="status" className="flex min-h-40 items-center justify-center gap-2 rounded-2xl border border-stone-200 bg-white text-sm text-stone-600">
          <RefreshCw className="h-4 w-4 animate-spin" />
          Cargando sedes...
        </div>
      ) : !errorCarga && (
        <>
          <div className="hidden overflow-hidden rounded-2xl border border-stone-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
                  <tr>
                    <th className="px-4 py-3">Sede</th>
                    <th className="px-4 py-3">Empresa</th>
                    <th className="px-4 py-3">Dirección</th>
                    <th className="px-4 py-3">Coordenadas</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {paginaSedes.pageRows.map((sede) => (
                    <tr key={sede.id} className="hover:bg-stone-50">
                      <td className="px-4 py-3 font-semibold text-stone-900">{sede.nombre}</td>
                      <td className="px-4 py-3 text-stone-700">{nombreEmpresa(sede.empresa_id, empresas)}</td>
                      <td className="px-4 py-3 text-stone-700">{sede.direccion || '—'}</td>
                      <td className="px-4 py-3 font-mono text-xs text-stone-600">
                        {sede.latitud === null || sede.longitud === null
                          ? '—'
                          : `${sede.latitud}, ${sede.longitud}`}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-semibold ${sede.activa ? 'text-emerald-700' : 'text-stone-500'}`}>
                          {sede.activa ? 'Activa' : 'Inactiva'}
                        </span>
                        <p className="mt-0.5 text-[11px] text-stone-400">
                          Act.: {formatearFechaPeru(sede.actualizado_en, false)}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => abrirEdicion(sede)}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-800 hover:bg-stone-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Editar
                        </button>
                      </td>
                    </tr>
                  ))}
                  {sedesFiltradas.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-sm text-stone-500">
                        No hay sedes para esta empresa.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination page={paginaSedes.page} totalPages={paginaSedes.totalPages} totalRows={paginaSedes.totalRows} onPageChange={paginaSedes.setPage} />
          </div>

          <div className="space-y-3 md:hidden">
            {paginaSedes.pageRows.map((sede) => (
              <article key={sede.id} className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-stone-900">{sede.nombre}</h3>
                    <p className="mt-0.5 text-xs text-stone-600">{nombreEmpresa(sede.empresa_id, empresas)}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${sede.activa ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-600'}`}>
                    {sede.activa ? 'Activa' : 'Inactiva'}
                  </span>
                </div>
                <p className="text-sm text-stone-700">{sede.direccion || 'Sin dirección registrada'}</p>
                {sede.latitud !== null && sede.longitud !== null && (
                  <p className="inline-flex items-center gap-1.5 font-mono text-xs text-stone-500">
                    <MapPin className="h-3.5 w-3.5" />
                    {sede.latitud}, {sede.longitud}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => abrirEdicion(sede)}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 text-sm font-semibold text-white"
                >
                  <Edit3 className="h-4 w-4" />
                  Editar sede
                </button>
              </article>
            ))}
            <TablePagination page={paginaSedes.page} totalPages={paginaSedes.totalPages} totalRows={paginaSedes.totalRows} onPageChange={paginaSedes.setPage} />
            {sedesFiltradas.length === 0 && (
              <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                No hay sedes para esta empresa.
              </div>
            )}
          </div>
        </>
      )}

      {modalAbierto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-sede-titulo"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="max-h-[92vh] w-full max-w-3xl space-y-5 overflow-y-auto rounded-t-3xl border border-stone-200 bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between gap-3 border-b border-stone-200 pb-3">
              <div>
                <span className="text-xs font-mono font-semibold text-emerald-800">Gestión de sedes</span>
                <h2 id="modal-sede-titulo" className="text-lg font-bold text-stone-900">
                  {sedeEditando ? 'Modificar sede' : 'Registrar nueva sede'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar formulario"
                onClick={() => setModalAbierto(false)}
                className="flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-stone-100 text-stone-700 hover:bg-stone-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {errorFormulario && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                {errorFormulario}
              </div>
            )}

            <form onSubmit={manejarGuardar} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="sede-empresa" className="mb-1 block text-xs font-semibold text-stone-700">
                    Empresa *
                  </label>
                  {sedeEditando ? (
                    <p className="flex min-h-11 items-center rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm text-stone-700">
                      <Building2 className="mr-2 h-4 w-4 text-stone-500" />
                      {nombreEmpresa(sedeEditando.empresa_id, empresas)}
                    </p>
                  ) : (
                    <select
                      id="sede-empresa"
                      required
                      value={formulario.empresa_id}
                      onChange={(evento) => setFormulario({ ...formulario, empresa_id: evento.target.value })}
                      className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
                    >
                      {empresas.filter((empresa) => empresa.estado === 'Activa').map((empresa) => (
                        <option key={empresa.id} value={empresa.id}>{empresa.nombre}</option>
                      ))}
                    </select>
                  )}
                </div>
                <div>
                  <label htmlFor="sede-nombre" className="mb-1 block text-xs font-semibold text-stone-700">
                    Nombre de sede *
                  </label>
                  <input
                    id="sede-nombre"
                    required
                    minLength={2}
                    maxLength={150}
                    value={formulario.nombre}
                    onChange={(evento) => setFormulario({ ...formulario, nombre: evento.target.value })}
                    className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="sede-direccion" className="mb-1 block text-xs font-semibold text-stone-700">
                    Dirección
                  </label>
                  <input
                    id="sede-direccion"
                    maxLength={255}
                    value={formulario.direccion}
                    onChange={(evento) => setFormulario({ ...formulario, direccion: evento.target.value })}
                    placeholder="Dirección o referencia de la sede"
                    className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sede-latitud" className="mb-1 block text-xs font-semibold text-stone-700">
                    Latitud
                  </label>
                  <input
                    id="sede-latitud"
                    type="number"
                    min={-90}
                    max={90}
                    step="any"
                    value={formulario.latitud}
                    onChange={(evento) => setFormulario({ ...formulario, latitud: evento.target.value })}
                    placeholder="-6.643"
                    className="min-h-11 w-full rounded-xl border border-stone-300 px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sede-longitud" className="mb-1 block text-xs font-semibold text-stone-700">
                    Longitud
                  </label>
                  <input
                    id="sede-longitud"
                    type="number"
                    min={-180}
                    max={180}
                    step="any"
                    value={formulario.longitud}
                    onChange={(evento) => setFormulario({ ...formulario, longitud: evento.target.value })}
                    placeholder="-79.388"
                    className="min-h-11 w-full rounded-xl border border-stone-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>

              <label className="flex min-h-12 cursor-pointer items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2">
                <span>
                  <span className="block text-sm font-semibold text-stone-800">Sede activa</span>
                  <span className="block text-[11px] text-stone-500">Desactívala para conservar sus datos sin asignarla en nuevas operaciones.</span>
                </span>
                <input
                  type="checkbox"
                  checked={formulario.activa}
                  onChange={(evento) => setFormulario({ ...formulario, activa: evento.target.checked })}
                  className="h-5 w-5 accent-emerald-700"
                />
              </label>

              <div className="flex flex-col-reverse justify-end gap-2.5 border-t border-stone-200 pt-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setModalAbierto(false)}
                  className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#197348] px-5 text-sm font-semibold text-white hover:bg-[#145A38] disabled:opacity-60"
                >
                  {guardando && <RefreshCw className="h-4 w-4 animate-spin" />}
                  {guardando ? 'Guardando...' : sedeEditando ? 'Guardar cambios' : 'Crear sede'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
