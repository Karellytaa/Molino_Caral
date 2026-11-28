import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Bell, Check, MailOpen, RefreshCw, Search } from 'lucide-react';
import {
  actualizarEstadoNotificacionERP,
  listarHistorialNotificacionesERP,
} from '../lib/supabase';
import { NotificacionHistorial, PerfilUsuario } from '../types/erp';
import { formatearFechaPeru } from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';

interface NotificacionesProps {
  usuarioActual: PerfilUsuario;
  onEstadoAvisoERPActualizado: (avisoId: string, leido: boolean) => void;
}

type FiltroEstado = 'TODAS' | 'NO_LEIDAS' | 'LEIDAS';
type FiltroOrigen = 'TODAS' | NotificacionHistorial['origen'];

const etiquetasTipo: Record<NotificacionHistorial['tipo'], string> = {
  venta_generada: 'Comercial',
  cuota_atrasada: 'Financiera',
  fecha_anejado: 'Operativa',
  nuevo_incidente: 'Nuevo incidente',
  asignacion: 'Asignación',
  cambio_estado: 'Cambio de estado',
};

export const Notificaciones: React.FC<NotificacionesProps> = ({
  usuarioActual,
  onEstadoAvisoERPActualizado,
}) => {
  const [avisos, setAvisos] = useState<NotificacionHistorial[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>('TODAS');
  const [filtroOrigen, setFiltroOrigen] = useState<FiltroOrigen>('TODAS');
  const [cargando, setCargando] = useState(true);
  const [actualizandoId, setActualizandoId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      setAvisos(await listarHistorialNotificacionesERP(usuarioActual.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el historial de notificaciones.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => { void cargar(); }, [usuarioActual.id]);

  const filtrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return avisos.filter((aviso) => {
      const coincideEstado =
        filtroEstado === 'TODAS' ||
        (filtroEstado === 'LEIDAS' ? aviso.leido : !aviso.leido);
      const coincideOrigen = filtroOrigen === 'TODAS' || aviso.origen === filtroOrigen;
      const origen = aviso.origen === 'ERP' ? 'ERP' : 'Aplicación móvil';
      const coincideTexto =
        !texto ||
        `${aviso.titulo} ${aviso.mensaje} ${etiquetasTipo[aviso.tipo]} ${origen}`
          .toLowerCase()
          .includes(texto);
      return coincideEstado && coincideOrigen && coincideTexto;
    });
  }, [avisos, busqueda, filtroEstado, filtroOrigen]);
  const paginaFiltrados = useTablePagination(filtrados);

  const cambiarEstado = async (aviso: NotificacionHistorial) => {
    const key = `${aviso.origen}:${aviso.id}`;
    setActualizandoId(key);
    setError(null);
    try {
      const leido = !aviso.leido;
      setAvisos(
        await actualizarEstadoNotificacionERP(aviso.origen, aviso.id, usuarioActual.id, leido)
      );
      if (aviso.origen === 'ERP') onEstadoAvisoERPActualizado(aviso.id, leido);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la notificación.');
    } finally {
      setActualizandoId(null);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]">
            <Bell className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-stone-900">Historial de notificaciones</h2>
            <p className="mt-1 text-sm text-stone-600">
              Consulta y actualiza las notificaciones del ERP y de la aplicación móvil. El historial se conserva.
            </p>
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              value={busqueda}
              onChange={(event) => setBusqueda(event.target.value)}
              placeholder="Buscar notificación..."
              className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 pl-10 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:bg-white focus:outline-none"
            />
          </div>
          <select
            value={filtroOrigen}
            onChange={(event) => setFiltroOrigen(event.target.value as FiltroOrigen)}
            aria-label="Filtrar por sistema"
            className="min-h-11 rounded-xl border border-stone-300 px-3 text-sm text-stone-900"
          >
            <option value="TODAS">Todos los sistemas</option>
            <option value="ERP">ERP</option>
            <option value="INCIDENTAPP">Aplicación móvil</option>
          </select>
          <select
            value={filtroEstado}
            onChange={(event) => setFiltroEstado(event.target.value as FiltroEstado)}
            aria-label="Filtrar por estado de lectura"
            className="min-h-11 rounded-xl border border-stone-300 px-3 text-sm text-stone-900"
          >
            <option value="TODAS">Todas</option>
            <option value="NO_LEIDAS">No leídas</option>
            <option value="LEIDAS">Leídas</option>
          </select>
        </div>
      </section>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>{error}</span>
          <button type="button" onClick={() => void cargar()} className="ml-auto font-semibold underline">
            Reintentar
          </button>
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-stone-200 p-4">
          <div>
            <h2 className="font-bold text-stone-900">Notificaciones históricas</h2>
            <p className="mt-1 text-xs text-stone-500">{filtrados.length} notificaciones visibles</p>
          </div>
          <button
            type="button"
            onClick={() => void cargar()}
            disabled={cargando}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
        {cargando ? (
          <p className="p-10 text-center text-sm text-stone-500">Cargando historial...</p>
        ) : filtrados.length === 0 ? (
          <p className="p-10 text-center text-sm text-stone-500">
            No hay notificaciones para los filtros seleccionados.
          </p>
        ) : (
          <div className="divide-y divide-stone-200">
            {paginaFiltrados.pageRows.map((aviso) => {
              const key = `${aviso.origen}:${aviso.id}`;
              return (
                <article key={key} className={`p-5 ${aviso.leido ? '' : 'bg-amber-50/40'}`}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-700">
                          {aviso.origen === 'ERP' ? 'ERP' : 'Aplicación móvil'}
                        </span>
                        <span className="rounded-full bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-700">
                          {etiquetasTipo[aviso.tipo]}
                        </span>
                        <span
                          className={`rounded-full px-2 py-1 text-xs font-semibold ${
                            aviso.leido
                              ? 'bg-stone-100 text-stone-600'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {aviso.leido ? 'Leída' : 'No leída'}
                        </span>
                      </div>
                      <h3 className="mt-2 font-semibold text-stone-900">{aviso.titulo}</h3>
                      <p className="mt-1 text-sm leading-6 text-stone-600">{aviso.mensaje}</p>
                      <p className="mt-2 text-xs text-stone-500">{formatearFechaPeru(aviso.fecha)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void cambiarEstado(aviso)}
                      disabled={actualizandoId !== null}
                      className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold disabled:opacity-50 ${
                        aviso.leido
                          ? 'border border-stone-300 text-stone-700'
                          : 'bg-emerald-700 text-white'
                      }`}
                    >
                      {aviso.leido ? <MailOpen className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                      {aviso.leido ? 'Marcar como no leída' : 'Marcar como leída'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
      {!cargando && filtrados.length > 0 && (
        <TablePagination
          page={paginaFiltrados.page}
          totalPages={paginaFiltrados.totalPages}
          totalRows={paginaFiltrados.totalRows}
          onPageChange={paginaFiltrados.setPage}
        />
      )}
    </div>
  );
};
