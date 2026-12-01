import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  HardDrive,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { createPortal } from 'react-dom';
import {
  ActivoTI,
  cambiarEstadoActivoTI,
  EstadoActivoTI,
  GestionActivosTI,
  obtenerGestionActivosTI,
  registrarActivoTI,
} from '../lib/activosTI';
import { EmpresaIncidentApp, PerfilUsuario, SucursalIncidentApp } from '../types/erp';
import { VerificacionEquipos } from './VerificacionEquipos';
import { TablePagination, useTablePagination } from './useTablePagination';

interface ActivosTIProps {
  usuarioActual: PerfilUsuario;
  onProgramarMantenimiento: (activoId: string) => void;
}

interface FormularioActivo {
  empresa_id: string;
  sucursal_id: string;
  nombre: string;
  tipo: string;
  marca: string;
  modelo: string;
  numero_serie: string;
  estado: EstadoActivoTI;
}

const estadosActivo: EstadoActivoTI[] = ['Activo', 'Inactivo', 'En reparación', 'Retirado'];

const formularioVacio: FormularioActivo = {
  empresa_id: '',
  sucursal_id: '',
  nombre: '',
  tipo: '',
  marca: '',
  modelo: '',
  numero_serie: '',
  estado: 'Activo',
};

const etiquetaEstado: Record<EstadoActivoTI, string> = {
  Activo: 'Operativo',
  Inactivo: 'Inactivo',
  'En reparación': 'Mantenimiento',
  Retirado: 'Baja',
};

const claseEstado: Record<EstadoActivoTI, string> = {
  Activo: 'bg-emerald-50 text-emerald-800',
  Inactivo: 'bg-stone-100 text-stone-700',
  'En reparación': 'bg-amber-50 text-amber-800',
  Retirado: 'bg-red-50 text-red-800',
};


function prefijoTipo(tipo: string): string {
  const letras = tipo
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 3);
  return letras || 'ACT';
}

function generarCodigoQR(sucursalId: string, tipo: string, activos: ActivoTI[]): string {
  const prefijo = `E${sucursalId.replace(/-/g, '').toUpperCase()}-${prefijoTipo(tipo)}-`;
  const siguiente = activos.reduce((mayor, activo) => {
    if (activo.sucursal_id !== sucursalId || !activo.codigo_qr.startsWith(prefijo)) return mayor;
    const numero = Number(activo.codigo_qr.slice(prefijo.length));
    return Number.isSafeInteger(numero) ? Math.max(mayor, numero) : mayor;
  }, 0) + 1;
  return `${prefijo}${String(siguiente).padStart(3, '0')}`;
}

function puedeAdministrarSucursal(
  acceso: GestionActivosTI['acceso'],
  sucursalId: string
): boolean {
  if (acceso.rol === 'ADMIN_GLOBAL') return true;
  return (
    acceso.rol === 'ADMIN_EMPRESA' &&
    Boolean(acceso.sucursales_administrables?.includes(sucursalId))
  );
}

function nombreEmpresa(id: string, empresas: EmpresaIncidentApp[]): string {
  return empresas.find((empresa) => empresa.id === id)?.nombre || 'Empresa no disponible';
}

function nombreSucursal(id: string, sucursales: SucursalIncidentApp[]): string {
  return sucursales.find((sucursal) => sucursal.id === id)?.nombre || 'Sede no disponible';
}

export const ActivosTI: React.FC<ActivosTIProps> = ({ usuarioActual, onProgramarMantenimiento }) => {
  const [gestion, setGestion] = useState<GestionActivosTI | null>(null);
  const [activos, setActivos] = useState<ActivoTI[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [empresaFiltro, setEmpresaFiltro] = useState('TODAS');
  const [sucursalFiltro, setSucursalFiltro] = useState('TODAS');
  const [estadoFiltro, setEstadoFiltro] = useState<'TODOS' | EstadoActivoTI>('TODOS');
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set());
  const [activosParaImprimir, setActivosParaImprimir] = useState<ActivoTI[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [activoActualizando, setActivoActualizando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [verEquipos, setVerEquipos] = useState(false);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [formulario, setFormulario] = useState<FormularioActivo>(formularioVacio);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const resultado = await obtenerGestionActivosTI(usuarioActual.id);
      setGestion(resultado);
      setActivos(resultado.activos);
      setSeleccionados(new Set());
    } catch (cargaError) {
      setGestion(null);
      setActivos([]);
      setSeleccionados(new Set());
      setError(cargaError instanceof Error ? cargaError.message : 'No se pudieron cargar los activos TI.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, [usuarioActual.id]);

  useEffect(() => {
    if (activosParaImprimir.length === 0) return undefined;
    const temporizador = window.setTimeout(() => window.print(), 200);
    const limpiarImpresion = () => setActivosParaImprimir([]);
    window.addEventListener('afterprint', limpiarImpresion);
    return () => {
      window.clearTimeout(temporizador);
      window.removeEventListener('afterprint', limpiarImpresion);
    };
  }, [activosParaImprimir]);

  const activosFiltrados = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    return activos.filter((activo) => {
      const coincideEmpresa = empresaFiltro === 'TODAS' || activo.empresa_id === empresaFiltro;
      const coincideSucursal = sucursalFiltro === 'TODAS' || activo.sucursal_id === sucursalFiltro;
      const coincideEstado = estadoFiltro === 'TODOS' || activo.estado === estadoFiltro;
      const texto = [
        activo.codigo_qr,
        activo.nombre,
        activo.tipo,
        activo.marca || '',
        activo.modelo || '',
        activo.numero_serie || '',
        nombreEmpresa(activo.empresa_id, gestion?.empresas || []),
        nombreSucursal(activo.sucursal_id, gestion?.sucursales || []),
      ].join(' ').toLowerCase();
      return coincideEmpresa && coincideSucursal && coincideEstado && (!consulta || texto.includes(consulta));
    });
  }, [activos, busqueda, empresaFiltro, estadoFiltro, gestion, sucursalFiltro]);

  const pagina = useTablePagination(activosFiltrados);
  const activosSeleccionados = activosFiltrados.filter((activo) => seleccionados.has(activo.id));
  const todosFiltradosSeleccionados =
    activosFiltrados.length > 0 && activosFiltrados.every((activo) => seleccionados.has(activo.id));
  const puedeCrear =
    gestion?.acceso.rol === 'ADMIN_GLOBAL' || gestion?.acceso.rol === 'ADMIN_EMPRESA';
  const sucursalesFiltro = (gestion?.sucursales || []).filter(
    (sucursal) => empresaFiltro === 'TODAS' || sucursal.empresa_id === empresaFiltro
  );
  const sucursalesFormulario = (gestion?.sucursales || []).filter(
    (sucursal) =>
      sucursal.empresa_id === formulario.empresa_id &&
      Boolean(gestion && puedeAdministrarSucursal(gestion.acceso, sucursal.id))
  );

  const totalOperativos = activos.filter((activo) => activo.estado === 'Activo').length;
  const totalMantenimiento = activos.filter((activo) => activo.estado === 'En reparación').length;
  const totalRetirados = activos.filter((activo) => activo.estado === 'Retirado').length;

  const actualizarFormulario = (cambio: Partial<FormularioActivo>) =>
    setFormulario((actual) => ({ ...actual, ...cambio }));

  const abrirRegistro = () => {
    if (!gestion) return;
    setError(null);
    setMensaje(null);
    const empresaId =
      gestion.acceso.rol === 'ADMIN_GLOBAL'
        ? gestion.empresas[0]?.id || ''
        : gestion.acceso.empresa_id || '';
    const sucursalId =
      gestion.acceso.sucursal_id &&
      puedeAdministrarSucursal(gestion.acceso, gestion.acceso.sucursal_id)
        ? gestion.acceso.sucursal_id
        : gestion.sucursales.find(
            (sucursal) =>
              sucursal.empresa_id === empresaId &&
              puedeAdministrarSucursal(gestion.acceso, sucursal.id)
          )?.id || '';
    setFormulario({ ...formularioVacio, empresa_id: empresaId, sucursal_id: sucursalId });
    setModalAbierto(true);
  };

  const guardarActivo = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!gestion) return;

    const nombre = formulario.nombre.trim();
    const tipo = formulario.tipo.trim();
    if (!nombre || nombre.length > 150) {
      setError('El nombre es obligatorio y debe tener como máximo 150 caracteres.');
      return;
    }
    if (!tipo || tipo.length > 100) {
      setError('El tipo es obligatorio y debe tener como máximo 100 caracteres.');
      return;
    }
    const sucursal = gestion.sucursales.find(
      (item) => item.id === formulario.sucursal_id && item.empresa_id === formulario.empresa_id
    );
    if (!sucursal || !puedeAdministrarSucursal(gestion.acceso, sucursal.id)) {
      setError('Selecciona una sucursal activa que tengas permiso para administrar.');
      return;
    }
    if (
      formulario.marca.length > 100 ||
      formulario.modelo.length > 100 ||
      formulario.numero_serie.length > 150
    ) {
      setError('La marca y el modelo admiten 100 caracteres; el número de serie, 150.');
      return;
    }

    const codigoQR = generarCodigoQR(sucursal.id, tipo, activos);
    setGuardando(true);
    setError(null);
    setMensaje(null);
    try {
      const nuevo = await registrarActivoTI({
        empresa_id: formulario.empresa_id,
        sucursal_id: sucursal.id,
        codigo_qr: codigoQR,
        nombre,
        tipo,
        marca: formulario.marca.trim() || null,
        modelo: formulario.modelo.trim() || null,
        numero_serie: formulario.numero_serie.trim() || null,
        estado: formulario.estado,
        creado_por: usuarioActual.id,
      });
      setModalAbierto(false);
      setMensaje('Activo registrado correctamente.');
      if (nuevo.estado === 'En reparación') onProgramarMantenimiento(nuevo.id);
      else await cargar();
    } catch (guardadoError) {
      await cargar();
      setError(guardadoError instanceof Error ? guardadoError.message : 'No se pudo registrar el activo.');
    } finally {
      setGuardando(false);
    }
  };

  const cambiarEstado = async (activo: ActivoTI, estado: EstadoActivoTI) => {
    if (estado === activo.estado) return;
    if (!gestion || !puedeAdministrarSucursal(gestion.acceso, activo.sucursal_id)) return;
    setActivoActualizando(activo.id);
    setError(null);
    setMensaje(null);
    try {
      await cambiarEstadoActivoTI(activo.id, estado);
      setActivos((actuales) =>
        actuales.map((item) => (item.id === activo.id ? { ...item, estado } : item))
      );
      setMensaje(`Estado de ${activo.codigo_qr} actualizado.`);
      if (estado === 'En reparación') onProgramarMantenimiento(activo.id);
    } catch (cambioError) {
      setError(cambioError instanceof Error ? cambioError.message : 'No se pudo cambiar el estado.');
    } finally {
      setActivoActualizando(null);
    }
  };

  const alternarSeleccion = (activoId: string) => {
    setSeleccionados((actuales) => {
      const nuevaSeleccion = new Set(actuales);
      if (nuevaSeleccion.has(activoId)) nuevaSeleccion.delete(activoId);
      else nuevaSeleccion.add(activoId);
      return nuevaSeleccion;
    });
  };

  const seleccionarFiltrados = () => {
    if (todosFiltradosSeleccionados) {
      setSeleccionados((actuales) => {
        const nuevos = new Set(actuales);
        activosFiltrados.forEach((activo) => nuevos.delete(activo.id));
        return nuevos;
      });
    } else {
      setSeleccionados((actuales) => {
        const nuevos = new Set(actuales);
        activosFiltrados.forEach((activo) => nuevos.add(activo.id));
        return nuevos;
      });
    }
  };

  const mostrarMensaje = (mensajeImpresion: string, lista: ActivoTI[]) => {
    if (lista.length === 0) {
      setError(mensajeImpresion);
      return;
    }
    setError(null);
    setActivosParaImprimir(lista);
  };

  return (
    <div className="activos-ti-screen space-y-6">
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]">
              <HardDrive className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-xl font-bold text-stone-900">Registro de activos</h2>
              <p className="mt-1 text-sm text-stone-600">
                Registra equipos, consulta sus códigos QR y prepara etiquetas para imprimir.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void cargar()}
              disabled={cargando}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
            {puedeCrear && <button type="button" disabled={cargando} aria-expanded={verEquipos}
              onClick={() => setVerEquipos((actual) => !actual)}
              className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold">
              {verEquipos ? 'Cerrar verificación' : 'Verificar equipos de planta'}
            </button>}
            {puedeCrear && (
              <button
                type="button"
                onClick={abrirRegistro}
                disabled={!gestion || cargando}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-700 px-4 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Registrar activo
              </button>
            )}
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['Activos visibles', activos.length, 'bg-[#eaf3ec] text-[#197348]'],
            ['Operativos', totalOperativos, 'bg-emerald-50 text-emerald-800'],
            ['En mantenimiento', totalMantenimiento, 'bg-amber-50 text-amber-800'],
            ['Dados de baja', totalRetirados, 'bg-red-50 text-red-800'],
          ].map(([titulo, cantidad, color]) => (
            <div key={titulo} className="rounded-xl border border-stone-200 bg-white p-4">
              <span className={`mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg ${color}`}>
                <HardDrive className="h-4 w-4" />
              </span>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{titulo}</p>
              <p className="mt-1 text-2xl font-bold text-stone-900">{cantidad}</p>
            </div>
          ))}
        </div>
      </section>

      {verEquipos && gestion && puedeCrear && <VerificacionEquipos
        activos={activos}
        sucursales={gestion.sucursales.filter((sede) => puedeAdministrarSucursal(gestion.acceso, sede.id))}
        onRegistrar={(equipo, sede) => {
          setError(null);
          setMensaje(null);
          setFormulario({ ...formularioVacio, empresa_id: sede.empresa_id, sucursal_id: sede.id, nombre: equipo.nombre, tipo: 'Maquinaria' });
          setModalAbierto(true);
        }}
      />}

      {mensaje && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          {mensaje}
        </div>
      )}
      {error && !modalAbierto && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>
            {error}
            <button type="button" onClick={() => void cargar()} className="ml-3 font-semibold underline">
              Reintentar
            </button>
          </span>
        </div>
      )}

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="grid gap-3 lg:grid-cols-[minmax(16rem,1fr)_repeat(3,minmax(10rem,0.6fr))]">
          <label className="relative block">
            <span className="sr-only">Buscar activo o consultar un código QR</span>
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              value={busqueda}
              onChange={(evento) => setBusqueda(evento.target.value)}
              placeholder="Buscar o escanear código QR..."
              className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 pl-10 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:bg-white focus:outline-none"
            />
          </label>
          <select
            aria-label="Filtrar por empresa"
            value={empresaFiltro}
            onChange={(evento) => {
              setEmpresaFiltro(evento.target.value);
              setSucursalFiltro('TODAS');
            }}
            className="min-h-11 rounded-xl border border-stone-300 bg-stone-50/60 px-3 text-sm text-stone-900"
          >
            <option value="TODAS">Todas las empresas</option>
            {(gestion?.empresas || []).map((empresa) => (
              <option key={empresa.id} value={empresa.id}>{empresa.nombre}</option>
            ))}
          </select>
          <select
            aria-label="Filtrar por sucursal"
            value={sucursalFiltro}
            onChange={(evento) => setSucursalFiltro(evento.target.value)}
            className="min-h-11 rounded-xl border border-stone-300 bg-stone-50/60 px-3 text-sm text-stone-900"
          >
            <option value="TODAS">Todas las sucursales</option>
            {sucursalesFiltro.map((sucursal) => (
              <option key={sucursal.id} value={sucursal.id}>{sucursal.nombre}</option>
            ))}
          </select>
          <select
            aria-label="Filtrar por estado"
            value={estadoFiltro}
            onChange={(evento) => setEstadoFiltro(evento.target.value as 'TODOS' | EstadoActivoTI)}
            className="min-h-11 rounded-xl border border-stone-300 bg-stone-50/60 px-3 text-sm text-stone-900"
          >
            <option value="TODOS">Todos los estados</option>
            {estadosActivo.map((estado) => (
              <option key={estado} value={estado}>{etiquetaEstado[estado]}</option>
            ))}
          </select>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-4">
          <p className="text-sm text-stone-600">
            {activosFiltrados.length} activos coinciden con los filtros
            {busqueda.trim() ? ' · puedes introducir el código con un lector QR' : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => mostrarMensaje('Selecciona al menos un activo para imprimir.', activosSeleccionados)}
              disabled={activosSeleccionados.length === 0}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              Imprimir seleccionados ({activosSeleccionados.length})
            </button>
            <button
              type="button"
              onClick={() => mostrarMensaje('No hay activos para imprimir con estos filtros.', activosFiltrados)}
              disabled={activosFiltrados.length === 0}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#197348] px-3 text-xs font-semibold text-white hover:bg-[#145a38] disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              Imprimir filtrados
            </button>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 p-4">
          <div>
            <h2 className="font-bold text-stone-900">Registro de activos</h2>
            <p className="mt-1 text-xs text-stone-500">
              La visibilidad y las acciones disponibles respetan las políticas de empresa y sucursal.
            </p>
          </div>
          <button
            type="button"
            onClick={seleccionarFiltrados}
            disabled={activosFiltrados.length === 0}
            className="min-h-9 rounded-lg px-3 text-xs font-semibold text-[#197348] hover:bg-[#eaf3ec] disabled:opacity-50"
          >
            {todosFiltradosSeleccionados ? 'Quitar selección filtrada' : 'Seleccionar filtrados'}
          </button>
        </div>
        {cargando ? (
          <p className="p-10 text-center text-sm text-stone-500">Cargando activos desde Supabase...</p>
        ) : !gestion && error ? (
          <p className="p-10 text-center text-sm text-stone-500">No se pudo cargar el registro de activos.</p>
        ) : activosFiltrados.length === 0 ? (
          <div className="p-10 text-center">
            <QrCode className="mx-auto h-8 w-8 text-stone-400" />
            <p className="mt-3 text-sm font-semibold text-stone-700">No hay activos para mostrar.</p>
            <p className="mt-1 text-xs text-stone-500">Prueba con otros filtros o registra un activo nuevo.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
                <tr>
                  <th className="w-12 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Seleccionar todos los activos filtrados"
                      checked={todosFiltradosSeleccionados}
                      onChange={seleccionarFiltrados}
                    />
                  </th>
                  <th className="px-4 py-3">Código QR</th>
                  <th className="px-4 py-3">Activo</th>
                  <th className="px-4 py-3">Empresa / sucursal</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Registrado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {pagina.pageRows.map((activo) => {
                  const puedeCambiarEstado =
                    Boolean(gestion && puedeAdministrarSucursal(gestion.acceso, activo.sucursal_id));
                  return (
                    <tr key={activo.id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-3.5">
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar ${activo.nombre}`}
                          checked={seleccionados.has(activo.id)}
                          onChange={() => alternarSeleccion(activo.id)}
                        />
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="font-mono text-xs font-semibold text-[#197348]">{activo.codigo_qr}</span>
                        {activo.numero_serie && (
                          <span className="mt-1 block text-xs text-stone-500">Serie: {activo.numero_serie}</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-stone-900">{activo.nombre}</p>
                        <p className="text-xs text-stone-500">
                          {[activo.tipo, activo.marca, activo.modelo].filter(Boolean).join(' · ')}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-stone-700">
                        <p>{nombreEmpresa(activo.empresa_id, gestion?.empresas || [])}</p>
                        <p className="text-xs text-stone-500">{nombreSucursal(activo.sucursal_id, gestion?.sucursales || [])}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        {puedeCambiarEstado ? (
                          <select
                            aria-label={`Cambiar estado de ${activo.nombre}`}
                            value={activo.estado}
                            disabled={activoActualizando === activo.id}
                            onChange={(evento) => void cambiarEstado(activo, evento.target.value as EstadoActivoTI)}
                            className={`min-h-9 rounded-lg border border-stone-200 px-2 text-xs font-semibold disabled:opacity-50 ${claseEstado[activo.estado]}`}
                          >
                            {estadosActivo.map((estado) => (
                              <option key={estado} value={estado}>{etiquetaEstado[estado]}</option>
                            ))}
                          </select>
                        ) : (
                          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${claseEstado[activo.estado]}`}>
                            {etiquetaEstado[activo.estado]}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-stone-600">
                        {new Date(activo.creado_en).toLocaleDateString('es-PE')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!cargando && activosFiltrados.length > 0 && (
          <TablePagination
            page={pagina.page}
            totalPages={pagina.totalPages}
            totalRows={pagina.totalRows}
            onPageChange={pagina.setPage}
          />
        )}
      </section>

      {modalAbierto && (
        <div role="dialog" aria-modal="true" aria-labelledby="modal-activo-ti-titulo" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <form onSubmit={guardarActivo} className="max-h-[94vh] w-full max-w-3xl space-y-5 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Registro de activos</p>
                <h2 id="modal-activo-ti-titulo" className="text-lg font-bold text-stone-900">Registrar activo</h2>
              </div>
              <button type="button" onClick={() => setModalAbierto(false)} aria-label="Cerrar formulario" className="rounded-lg p-2 text-stone-600 hover:bg-stone-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</div>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-stone-700">
                Empresa
                <select
                  required
                  value={formulario.empresa_id}
                  disabled={gestion?.acceso.rol !== 'ADMIN_GLOBAL'}
                  onChange={(evento) => {
                    const empresaId = evento.target.value;
                    const primeraSucursal = gestion?.sucursales.find(
                      (sucursal) =>
                        sucursal.empresa_id === empresaId &&
                        Boolean(gestion && puedeAdministrarSucursal(gestion.acceso, sucursal.id))
                    );
                    actualizarFormulario({ empresa_id: empresaId, sucursal_id: primeraSucursal?.id || '' });
                  }}
                  className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900 disabled:bg-stone-100"
                >
                  <option value="">Selecciona una empresa</option>
                  {(gestion?.empresas || []).map((empresa) => <option key={empresa.id} value={empresa.id}>{empresa.nombre}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-stone-700">
                Sucursal
                <select
                  required
                  value={formulario.sucursal_id}
                  onChange={(evento) => actualizarFormulario({ sucursal_id: evento.target.value })}
                  className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"
                >
                  <option value="">Selecciona una sucursal</option>
                  {sucursalesFormulario.map((sucursal) => <option key={sucursal.id} value={sucursal.id}>{sucursal.nombre}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-stone-700">
                Nombre del activo
                <input required maxLength={150} value={formulario.nombre} onChange={(evento) => actualizarFormulario({ nombre: evento.target.value })} placeholder="Ej. Laptop Dell" className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" />
              </label>
              <label className="text-xs font-semibold text-stone-700">
                Tipo
                <input required maxLength={100} value={formulario.tipo} onChange={(evento) => actualizarFormulario({ tipo: evento.target.value })} placeholder="Ej. Maquinaria, equipo TI, herramienta" className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" />
              </label>
              <label className="text-xs font-semibold text-stone-700">
                Marca (opcional)
                <input maxLength={100} value={formulario.marca} onChange={(evento) => actualizarFormulario({ marca: evento.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" />
              </label>
              <label className="text-xs font-semibold text-stone-700">
                Modelo (opcional)
                <input maxLength={100} value={formulario.modelo} onChange={(evento) => actualizarFormulario({ modelo: evento.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" />
              </label>
              <label className="text-xs font-semibold text-stone-700">
                Número de serie (opcional)
                <input maxLength={150} value={formulario.numero_serie} onChange={(evento) => actualizarFormulario({ numero_serie: evento.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" />
              </label>
              <label className="text-xs font-semibold text-stone-700">
                Estado inicial
                <select value={formulario.estado} onChange={(evento) => actualizarFormulario({ estado: evento.target.value as EstadoActivoTI })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900">
                  {estadosActivo.map((estado) => <option key={estado} value={estado}>{etiquetaEstado[estado]}</option>)}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-stone-200 pt-4">
              <button type="button" onClick={() => setModalAbierto(false)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700">
                Cancelar
              </button>
              <button type="submit" disabled={guardando || sucursalesFormulario.length === 0} className="min-h-11 rounded-xl bg-amber-700 px-5 text-sm font-semibold text-white disabled:opacity-50">
                {guardando ? 'Registrando...' : 'Registrar activo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {activosParaImprimir.length > 0 && gestion && createPortal(
        <div className="activos-ti-print-area" aria-hidden="true">
          {activosParaImprimir.map((activo) => (
            <article key={activo.id} className="activos-ti-print-label">
              <QRCodeSVG value={activo.codigo_qr} size={136} level="M" />
              <p className="activos-ti-print-code">{activo.codigo_qr}</p>
              <p className="activos-ti-print-name">{activo.nombre}</p>
              <p className="activos-ti-print-meta">{activo.tipo} · {nombreSucursal(activo.sucursal_id, gestion.sucursales)}</p>
            </article>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
};
