import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDialogos } from './planillaComponentes';
import { CalendarClock, Plus, RefreshCw, Search } from 'lucide-react';
import { GestionActivosTI, obtenerGestionActivosTI } from '../lib/activosTI';
import {
  avanzarMantenimiento, campoFechaLima, duracionMinutos, estadosMantenimiento, listarMantenimientos,
  listarTecnicosMantenimiento, Mantenimiento, programarMantenimiento, TecnicoDisponible,
} from '../lib/mantenimientos';
import { formatearFechaPeru } from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';
import { OfflineSaveBanner } from './OfflineSaveBanner';
import {
  eliminarBorradorLocal,
  eliminarEnvioPendiente,
  esFalloDeConexion,
  guardarBorradorLocal,
  guardarEnvioPendiente,
  leerBorradorLocal,
  leerEnvioPendiente,
} from '../lib/offlineDrafts';

const boton = 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-stone-300 px-3 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50';
const primario = 'inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50';
const campo = 'mt-1 block min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm';

function formularioInicial(activo = '', fila?: Mantenimiento) {
  return {
    activo, fila: fila?.id, descripcion: fila?.descripcion ?? '',
    inicio: campoFechaLima(fila?.inicio_programado ?? new Date()),
    fin: campoFechaLima(fila?.fin_programado ?? new Date(Date.now() + 3_600_000)),
    tecnico: fila?.tecnico_id ?? '',
  };
}

export function GestionMantenimientos({ usuarioId, activoInicial }: { usuarioId: string; activoInicial: string | null }) {
  const claveBorrador = `mantenimiento:${usuarioId}`;
  const { dialogos, confirmar } = useDialogos();
  const [gestion, setGestion] = useState<GestionActivosTI | null>(null);
  const [filas, setFilas] = useState<Mantenimiento[]>([]);
  const [filtro, setFiltro] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [form, setForm] = useState<ReturnType<typeof formularioInicial> | null>(() =>
    leerBorradorLocal<ReturnType<typeof formularioInicial> | null>(claveBorrador, null)
  );
  const [pendiente, setPendiente] = useState(() => Boolean(leerEnvioPendiente(claveBorrador)));
  const [reintentando, setReintentando] = useState(false);
  const [tecnicos, setTecnicos] = useState<TecnicoDisponible[]>([]);
  const [cargandoTecnicos, setCargandoTecnicos] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [errorForm, setErrorForm] = useState('');
  const [errorTecnicos, setErrorTecnicos] = useState('');
  const [mensaje, setMensaje] = useState('');
  const abiertoInicial = useRef(false);

  const puedeGestionar = (sede: string) => gestion?.acceso.rol === 'ADMIN_GLOBAL'
    || gestion?.acceso.rol === 'ADMIN_EMPRESA' && Boolean(gestion.acceso.sucursales_administrables?.includes(sede));
  const activos = gestion?.activos.filter((activo) => activo.estado !== 'Retirado' && puedeGestionar(activo.sucursal_id)) ?? [];

  async function cargar() {
    setCargando(true);
    setError('');
    try {
      const [permisos, datos] = await Promise.all([obtenerGestionActivosTI(usuarioId), listarMantenimientos()]);
      setGestion(permisos);
      setFilas(datos);
      if (activoInicial && !abiertoInicial.current) {
        abiertoInicial.current = true;
        const abiertos = datos.filter((item) => item.activo_id === activoInicial && ['PENDIENTE','PROGRAMADO','EN_CURSO'].includes(item.estado));
        const fila = abiertos.find((item) => item.estado === 'PENDIENTE')
          ?? abiertos.find((item) => item.estado === 'EN_CURSO')
          ?? abiertos.sort((a, b) => (a.inicio_programado ?? '').localeCompare(b.inicio_programado ?? ''))[0];
        if (fila?.estado === 'EN_CURSO') setMensaje('El mantenimiento de este activo ya está en curso.');
        else setForm(formularioInicial(activoInicial, fila));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron consultar los mantenimientos.');
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => { void cargar(); }, [usuarioId, activoInicial]);

  useEffect(() => {
    if (form) guardarBorradorLocal(claveBorrador, 'Programación de mantenimiento', form);
  }, [claveBorrador, form]);

  useEffect(() => {
    if (cargando || guardando || error) return;
    let vigente = true;
    const actualizarAgenda = async () => {
      if (document.hidden) return;
      try {
        const datos = await listarMantenimientos();
        if (vigente) setFilas(datos);
      } catch {
        // La consulta manual muestra el error y permite reintentar.
      }
    };
    const intervalo = window.setInterval(() => void actualizarAgenda(), 30_000);
    document.addEventListener('visibilitychange', actualizarAgenda);
    return () => {
      vigente = false;
      window.clearInterval(intervalo);
      document.removeEventListener('visibilitychange', actualizarAgenda);
    };
  }, [usuarioId, cargando, guardando, error]);

  const activoId = form?.activo;
  const inicio = form?.inicio;
  const fin = form?.fin;
  const filaId = form?.fila;

  useEffect(() => {
    let vigente = true;
    setTecnicos([]);
    setCargandoTecnicos(false);
    setErrorTecnicos('');
    if (!activoId || !inicio || !fin || inicio >= fin) return;
    setCargandoTecnicos(true);
    listarTecnicosMantenimiento(activoId, inicio, fin, filaId).then((datos) => {
      if (!vigente) return;
      setTecnicos(datos);
      setForm((actual) => actual && ({
        ...actual,
        tecnico: datos.some((t) => t.id === actual.tecnico && t.disponible)
          ? actual.tecnico : datos.find((t) => t.disponible)?.id ?? '',
      }));
    }).catch((err: unknown) => {
      if (vigente) setErrorTecnicos(err instanceof Error ? err.message : 'No se pudo consultar la disponibilidad.');
    }).finally(() => { if (vigente) setCargandoTecnicos(false); });
    return () => { vigente = false; };
  }, [activoId, inicio, fin, filaId]);

  const visibles = useMemo(() => filas.filter((item) => (!filtro || item.estado === filtro)
    && [item.activo?.nombre, item.tecnico?.nombre, item.descripcion].some((valor) =>
      valor?.toLowerCase().includes(busqueda.trim().toLowerCase())
    )), [filas, filtro, busqueda]);
  const pagina = useTablePagination(visibles);
  const tarjetas = [
    { titulo: 'Mantenimientos visibles', cantidad: filas.length, color: 'bg-[#eaf3ec] text-[#197348]' },
    { titulo: 'En agenda', cantidad: filas.filter((item) => ['PENDIENTE', 'PROGRAMADO'].includes(item.estado)).length, color: 'bg-blue-50 text-blue-800' },
    { titulo: 'En curso', cantidad: filas.filter((item) => item.estado === 'EN_CURSO').length, color: 'bg-amber-50 text-amber-800' },
    { titulo: 'Finalizados', cantidad: filas.filter((item) => item.estado === 'FINALIZADO').length, color: 'bg-emerald-50 text-emerald-800' },
  ];

  async function guardar(evento: React.FormEvent) {
    evento.preventDefault();
    await ejecutarGuardado(form);
  }

  async function ejecutarGuardado(datos: ReturnType<typeof formularioInicial> | null) {
    if (!datos || guardando || cargandoTecnicos || !tecnicos.some((t) => t.id === datos.tecnico && t.disponible)) return;
    setGuardando(true);
    setErrorForm('');
    try {
      const { fila, ...campos } = datos;
      await programarMantenimiento({ ...campos, id: fila });
      setForm(null);
      eliminarBorradorLocal(claveBorrador);
      eliminarEnvioPendiente(claveBorrador);
      setPendiente(false);
      setMensaje('Mantenimiento programado y asignado.');
      await cargar();
    } catch (err) {
      if (esFalloDeConexion(err)) {
        guardarBorradorLocal(claveBorrador, 'Programación de mantenimiento', datos);
        guardarEnvioPendiente(claveBorrador, 'Programación de mantenimiento', datos);
        setPendiente(true);
      }
      setErrorForm(err instanceof Error ? err.message : 'No se pudo programar el mantenimiento.');
    } finally {
      setGuardando(false);
      setReintentando(false);
    }
  }

  async function cancelar(fila: Mantenimiento) {
    if (!(await confirmar({ titulo: 'Cancelar mantenimiento', descripcion: 'El mantenimiento quedará cancelado y no se podrá reabrir.', textoConfirmar: 'Cancelar mantenimiento', peligro: true }))) return;
    setGuardando(true);
    setError('');
    try {
      await avanzarMantenimiento(fila.id, 'CANCELAR');
      setMensaje('Mantenimiento cancelado.');
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cancelar.');
    } finally { setGuardando(false); }
  }

  const reintentarGuardado = async () => {
    const pendienteGuardado = leerEnvioPendiente<ReturnType<typeof formularioInicial>>(claveBorrador);
    if (!pendienteGuardado) return;
    setForm(pendienteGuardado.datos);
    setReintentando(true);
    setGuardando(true);
    setErrorForm('');
    await ejecutarGuardado(pendienteGuardado.datos);
  };

  const descartarBorrador = () => {
    eliminarBorradorLocal(claveBorrador);
    eliminarEnvioPendiente(claveBorrador);
    setPendiente(false);
    setForm(null);
  };

  return (
    <div className="space-y-6">
      {dialogos}
      <OfflineSaveBanner
        visible={pendiente}
        reintentando={reintentando}
        onRetry={() => void reintentarGuardado()}
        onDiscard={descartarBorrador}
      />
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]">
              <CalendarClock className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-xl font-bold text-stone-900">Agenda de mantenimientos</h2>
              <p className="mt-1 text-sm text-stone-600">Programa trabajos, asigna técnicos y consulta fechas, duración y SLA.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={boton} disabled={cargando || guardando} onClick={() => void cargar()}>
              <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} /> Actualizar
            </button>
            {activos.length > 0 && <button type="button" className={primario} onClick={() => { setErrorForm(''); setForm(formularioInicial()); }}>
              <Plus className="h-4 w-4" /> Programar mantenimiento
            </button>}
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {tarjetas.map(({ titulo, cantidad, color }) => (
            <div key={titulo} className="rounded-xl border border-stone-200 bg-white p-4">
              <span className={`mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg ${color}`}>
                <CalendarClock className="h-4 w-4" />
              </span>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{titulo}</p>
              <p className="mt-1 text-2xl font-bold text-stone-900">{cargando ? '—' : cantidad}</p>
            </div>
          ))}
        </div>
      </section>

      {mensaje && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{mensaje}</div>}
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">{error}</div>}

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="grid gap-3 sm:grid-cols-[minmax(16rem,1fr)_minmax(12rem,0.6fr)]">
          <label className="relative block">
            <span className="sr-only">Buscar activo, técnico o descripción</span>
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 pl-10 pr-3 text-sm text-stone-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
              type="search"
              value={busqueda}
              placeholder="Buscar activo, técnico o descripción..."
              aria-label="Buscar activo, técnico o descripción"
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </label>
          <select
            className="min-h-11 rounded-xl border border-stone-300 bg-stone-50/60 px-3 text-sm text-stone-900"
            aria-label="Filtrar por estado del mantenimiento"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
          >
            <option value="">Todos los estados</option>
            {Object.entries(estadosMantenimiento).map(([valor, texto]) => <option key={valor} value={valor}>{texto}</option>)}
          </select>
        </div>
        <div className="mt-4 border-t border-stone-200 pt-4">
          <p className="text-sm text-stone-600">{visibles.length} mantenimientos coinciden con los filtros</p>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="border-b border-stone-200 p-4">
          <h2 className="font-bold text-stone-900">Registro de mantenimientos</h2>
          <p className="mt-1 text-xs text-stone-500">Programa, asigna y consulta el estado y cumplimiento de los trabajos.</p>
        </div>
        {cargando ? <p role="status" className="p-10 text-center text-sm text-stone-500">Cargando mantenimientos...</p> : error ? (
          <p className="p-10 text-center text-sm text-stone-500">No se pudo cargar la agenda de mantenimientos.</p>
        ) : visibles.length === 0 ? (
          <div className="p-10 text-center">
            <CalendarClock className="mx-auto h-8 w-8 text-stone-400" />
            <p className="mt-3 text-sm font-semibold text-stone-700">No hay mantenimientos para mostrar.</p>
            <p className="mt-1 text-xs text-stone-500">Prueba con otros filtros o programa un mantenimiento nuevo.</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1150px] text-left text-sm">
                <thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr>
                  {['Activo y descripción','Registro','Inicio y fin programados','Tiempo previsto / real','SLA previsto / real','Técnico','Estado','Acciones'].map((texto) => <th className="px-4 py-3" scope="col" key={texto}>{texto}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-stone-200">{pagina.pageRows.map((item) => {
                  const sede = gestion?.activos.find((a) => a.id === item.activo_id)?.sucursal_id;
                  const previsto = duracionMinutos(item.inicio_programado, item.fin_programado);
                  const real = duracionMinutos(item.inicio_real, item.fin_real);
                  return <tr key={item.id} className="hover:bg-stone-50/70">
                    <th className="min-w-40 px-4 py-3.5" scope="row">
                      <p className="font-semibold text-stone-900">{item.activo?.nombre ?? 'Activo'}</p>
                      <p className="text-xs font-normal text-stone-500">{item.descripcion}</p>
                    </th>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-stone-600">{formatearFechaPeru(item.fecha_registro)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-stone-700">
                      {formatearFechaPeru(item.inicio_programado ?? '')}<span className="block">{formatearFechaPeru(item.fin_programado ?? '')}</span>
                    </td>
                    <td className="px-4 py-3.5 text-stone-700">
                      {previsto === null ? '—' : `${previsto} min`} / {real === null ? '—' : `${real} min`}
                      {item.fin_real && <span className="block text-xs text-stone-500">{formatearFechaPeru(item.fin_real)}</span>}
                    </td>
                    <td className="px-4 py-3.5 text-stone-700">
                      {item.sla_minutos === null ? '—' : <>{item.sla_minutos} min / {real === null ? '—' : `${real} min`}</>}
                      {real !== null && item.sla_minutos !== null && <span className="block text-xs">{real <= item.sla_minutos ? 'Cumplido' : 'Excedido'}</span>}
                    </td>
                    <td className="px-4 py-3.5 text-stone-700">{item.tecnico?.nombre ?? '—'}</td>
                    <td className="px-4 py-3.5 text-stone-700">
                      {estadosMantenimiento[item.estado]}{item.detalle_cierre && <span className="block text-xs text-stone-500">{item.detalle_cierre}</span>}
                    </td>
                    <td className="px-4 py-3.5">
                      {sede && puedeGestionar(sede) && ['PENDIENTE','PROGRAMADO'].includes(item.estado) && <div className="flex gap-2">
                        <button type="button" className={boton} disabled={guardando} onClick={() => { setErrorForm(''); setForm(formularioInicial(item.activo_id, item)); }}>{item.estado === 'PENDIENTE' ? 'Asignar' : 'Reprogramar'}</button>
                        <button type="button" className={boton} disabled={guardando} onClick={() => void cancelar(item)}>Cancelar</button>
                      </div>}
                    </td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            <TablePagination page={pagina.page} totalPages={pagina.totalPages} totalRows={pagina.totalRows} onPageChange={pagina.setPage} />
          </>
        )}
      </section>

      {form && <div role="dialog" aria-modal="true" aria-labelledby="titulo-programacion"
        className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
        <form onSubmit={guardar} className="max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5">
          <h3 id="titulo-programacion" className="text-lg font-bold">Programar mantenimiento</h3>
          <OfflineSaveBanner
            visible={pendiente}
            reintentando={reintentando}
            onRetry={() => void reintentarGuardado()}
            onDiscard={descartarBorrador}
          />
          {errorForm && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{errorForm}</p>}
          <fieldset disabled={guardando} className="space-y-3">
            <label className="block text-sm font-semibold">Activo
              <select required disabled={Boolean(form.fila)} className={campo} value={form.activo} onChange={(e) => setForm({ ...form, activo: e.target.value, tecnico: '' })}>
                <option value="">Selecciona un activo</option>
                {activos.map((a) => <option key={a.id} value={a.id}>{a.nombre} · {gestion?.sucursales.find((s) => s.id === a.sucursal_id)?.nombre ?? a.codigo_qr}</option>)}
              </select>
            </label>
            <label className="block text-sm font-semibold">Descripción<textarea required rows={3} className={campo} value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold">Inicio programado<input required type="datetime-local" className={campo} value={form.inicio} onChange={(e) => setForm({ ...form, inicio: e.target.value })} /></label>
              <label className="text-sm font-semibold">Fin programado<input required min={form.inicio} type="datetime-local" className={campo} value={form.fin} onChange={(e) => setForm({ ...form, fin: e.target.value })} /></label>
              {form.inicio && form.fin && form.inicio < form.fin && <p className="self-center text-sm">Duración prevista: {duracionMinutos(form.inicio + '-05:00', form.fin + '-05:00')} min. Se usará como SLA previsto; el tiempo real se calculará al finalizar.</p>}
            </div>
            <label className="block text-sm font-semibold" htmlFor="tecnico-mantenimiento">Técnico</label>
            <select id="tecnico-mantenimiento" required className={campo} value={form.tecnico} disabled={cargandoTecnicos || !form.activo} onChange={(e) => setForm({ ...form, tecnico: e.target.value })}>
              <option value="">{cargandoTecnicos ? 'Consultando disponibilidad…' : 'Selecciona un técnico'}</option>
              {tecnicos.map((t) => <option key={t.id} value={t.id} disabled={!t.disponible}>{t.nombre} · {t.incidentes} incidentes · {t.mantenimientos} mantenimientos{t.disponible ? '' : ' · Ocupado'}</option>)}
            </select>
            {errorTecnicos && <p role="alert" className="text-sm text-red-700">{errorTecnicos}</p>}
            {!errorTecnicos && !cargandoTecnicos && form.activo && form.inicio < form.fin && !tecnicos.some((t) => t.disponible)
              && <p className="text-sm text-stone-600">No hay técnicos disponibles en esta sucursal para el horario seleccionado.</p>}
          </fieldset>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={guardando} className={boton} onClick={() => setForm(null)}>Cerrar</button>
            <button type="submit" disabled={guardando || cargandoTecnicos || !tecnicos.some((t) => t.id === form.tecnico && t.disponible)} className={primario}>{guardando ? 'Guardando…' : 'Guardar programación'}</button>
          </div>
        </form>
      </div>}
    </div>
  );
}
