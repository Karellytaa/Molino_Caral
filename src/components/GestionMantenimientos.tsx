import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Plus, RefreshCw } from 'lucide-react';
import { GestionActivosTI, obtenerGestionActivosTI } from '../lib/activosTI';
import {
  avanzarMantenimiento, campoFechaLima, duracionMinutos, estadosMantenimiento, listarMantenimientos,
  listarTecnicosMantenimiento, Mantenimiento, programarMantenimiento, TecnicoDisponible,
} from '../lib/mantenimientos';
import { formatearFechaPeru } from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';

const boton = 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-stone-300 px-3 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50';
const primario = 'inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50';
const campo = 'mt-1 block min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm';

function formularioInicial(activo = '', fila?: Mantenimiento) {
  return {
    activo, fila: fila?.id, descripcion: fila?.descripcion ?? '',
    inicio: campoFechaLima(fila?.inicio_programado ?? new Date()),
    fin: campoFechaLima(fila?.fin_programado ?? new Date(Date.now() + 3_600_000)),
    sla: fila?.sla_minutos?.toString() ?? '', tecnico: fila?.tecnico_id ?? '',
  };
}

export function GestionMantenimientos({ usuarioId, activoInicial }: { usuarioId: string; activoInicial: string | null }) {
  const [gestion, setGestion] = useState<GestionActivosTI | null>(null);
  const [filas, setFilas] = useState<Mantenimiento[]>([]);
  const [filtro, setFiltro] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [form, setForm] = useState<ReturnType<typeof formularioInicial> | null>(null);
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

  async function guardar(evento: React.FormEvent) {
    evento.preventDefault();
    if (!form || guardando || cargandoTecnicos || !tecnicos.some((t) => t.id === form.tecnico && t.disponible)) return;
    setGuardando(true);
    setErrorForm('');
    try {
      const { fila, sla, ...datos } = form;
      await programarMantenimiento({ ...datos, id: fila, sla: Number(sla) });
      setForm(null);
      setMensaje('Mantenimiento programado y asignado.');
      await cargar();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'No se pudo programar el mantenimiento.');
    } finally { setGuardando(false); }
  }

  async function cancelar(fila: Mantenimiento) {
    if (!window.confirm('¿Cancelar este mantenimiento?')) return;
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

  return (
    <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-bold"><CalendarClock className="h-5 w-5" /> Agenda de mantenimientos</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={boton} disabled={cargando || guardando} onClick={() => void cargar()}><RefreshCw className="h-4 w-4" /> Actualizar</button>
          {activos.length > 0 && <button type="button" className={primario} onClick={() => { setErrorForm(''); setForm(formularioInicial()); }}><Plus className="h-4 w-4" /> Programar mantenimiento</button>}
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        <input className="min-h-11 rounded-xl border border-stone-300 px-3 text-sm" type="search" value={busqueda} placeholder="Buscar activo o técnico" aria-label="Buscar activo o técnico" onChange={(e) => setBusqueda(e.target.value)} />
        <select className="min-h-11 rounded-xl border border-stone-300 px-3 text-sm" aria-label="Estado del mantenimiento" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="">Todos los estados</option>
          {Object.entries(estadosMantenimiento).map(([valor, texto]) => <option key={valor} value={valor}>{texto}</option>)}
        </select>
      </div>
      {mensaje && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{mensaje}</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {cargando ? <p role="status">Cargando mantenimientos…</p> : !error && (visibles.length === 0
        ? <p className="text-sm text-stone-600">No hay mantenimientos para esta consulta.</p>
        : <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-stone-200"><tr>
                {['Activo y descripción','Registro','Inicio y fin programados','Tiempo previsto / real','SLA','Técnico','Estado','Acciones'].map((texto) => <th className="p-3" scope="col" key={texto}>{texto}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-stone-200">{pagina.pageRows.map((item) => {
                const sede = gestion?.activos.find((a) => a.id === item.activo_id)?.sucursal_id;
                const previsto = duracionMinutos(item.inicio_programado, item.fin_programado);
                const real = duracionMinutos(item.inicio_real, item.fin_real);
                return <tr key={item.id}>
                  <th className="min-w-40 p-3" scope="row">{item.activo?.nombre ?? 'Activo'}<span className="block font-normal text-stone-600">{item.descripcion}</span></th>
                  <td className="whitespace-nowrap p-3">{formatearFechaPeru(item.fecha_registro)}</td>
                  <td className="whitespace-nowrap p-3">{formatearFechaPeru(item.inicio_programado ?? '')}<span className="block">{formatearFechaPeru(item.fin_programado ?? '')}</span></td>
                  <td className="p-3">{previsto === null ? '—' : `${previsto} min`} / {real === null ? '—' : `${real} min`}{item.fin_real && <span className="block text-xs">{formatearFechaPeru(item.fin_real)}</span>}</td>
                  <td className="p-3">{item.sla_minutos ? `${item.sla_minutos} min` : '—'}{real !== null && item.sla_minutos && <span className="block text-xs">{real <= item.sla_minutos ? 'Cumplido' : 'Excedido'}</span>}</td>
                  <td className="p-3">{item.tecnico?.nombre ?? '—'}</td>
                  <td className="p-3">{estadosMantenimiento[item.estado]}{item.detalle_cierre && <span className="block text-xs">{item.detalle_cierre}</span>}</td>
                  <td className="p-3">{sede && puedeGestionar(sede) && ['PENDIENTE','PROGRAMADO'].includes(item.estado) && <div className="flex gap-2">
                    <button type="button" className={boton} disabled={guardando} onClick={() => { setErrorForm(''); setForm(formularioInicial(item.activo_id, item)); }}>{item.estado === 'PENDIENTE' ? 'Asignar' : 'Reprogramar'}</button>
                    <button type="button" className={boton} disabled={guardando} onClick={() => void cancelar(item)}>Cancelar</button>
                  </div>}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          <TablePagination page={pagina.page} totalPages={pagina.totalPages} totalRows={pagina.totalRows} onPageChange={pagina.setPage} />
        </>)}

      {form && <div role="dialog" aria-modal="true" aria-labelledby="titulo-programacion"
        className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
        <form onSubmit={guardar} className="max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5">
          <h3 id="titulo-programacion" className="text-lg font-bold">Programar mantenimiento</h3>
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
              <label className="text-sm font-semibold">SLA (minutos)<input required type="number" min="1" max="2147483647" step="1" className={campo} value={form.sla} onChange={(e) => setForm({ ...form, sla: e.target.value })} /></label>
              {form.inicio && form.fin && form.inicio < form.fin && <p className="self-center text-sm">Duración prevista: {duracionMinutos(form.inicio + '-05:00', form.fin + '-05:00')} min</p>}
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
    </section>
  );
}
