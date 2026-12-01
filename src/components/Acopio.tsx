import React, { useEffect, useMemo, useState } from 'react';
import { Catalogos } from './Catalogos';
import { puedeGestionarCatalogo } from '../lib/catalogos';
import { AlertCircle, CheckCircle2, FileText, Plus, RefreshCw, Search, Wheat, X } from 'lucide-react';
import {
  listarAcopio,
  LoteCascara,
  CotizacionCompra,
  registrarCotizacionCompra,
  registrarLoteCascara,
} from '../lib/acopio';
import { PerfilUsuario } from '../types/erp';
import { tienePermisoPorRoles } from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';
import { ComprobantesProveedor } from './ComprobantesProveedor';
import { ReporteComprobantesProveedor } from './ReporteComprobantesProveedor';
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

interface AcopioProps {
  usuarioActual: PerfilUsuario;
  /** Sección del submenú: recepciones de cáscara o comprobantes de proveedor. */
  seccion?: 'recepciones' | 'comprobantes';
}

interface FormularioAcopio {
  codigo_lote: string;
  agricultor_id: string;
  variedad_id: string;
  sacos: string;
  kg: string;
  humedad_pct: string;
  rend_integral_pct: string;
  rend_blanco_pct: string;
  fecha: string;
}

const fechaHoy = () => new Date().toISOString().slice(0, 10);
const inicial: FormularioAcopio = {
  codigo_lote: '',
  agricultor_id: '',
  variedad_id: '',
  sacos: '',
  kg: '',
  humedad_pct: '',
  rend_integral_pct: '',
  rend_blanco_pct: '',
  fecha: fechaHoy(),
};

function validar(formulario: FormularioAcopio): string | null {
  if (!formulario.codigo_lote.trim()) return 'El código del lote es obligatorio.';
  if (!formulario.agricultor_id) return 'Selecciona un agricultor.';
  if (!formulario.variedad_id) return 'Selecciona una variedad.';
  if (!Number.isInteger(Number(formulario.sacos)) || Number(formulario.sacos) <= 0) {
    return 'Los sacos deben ser un número entero mayor que cero.';
  }
  if (!Number.isFinite(Number(formulario.kg)) || Number(formulario.kg) <= 0) {
    return 'El peso debe ser mayor que cero.';
  }
  for (const [label, value] of [
    ['humedad', formulario.humedad_pct],
    ['rendimiento integral', formulario.rend_integral_pct],
    ['rendimiento blanco', formulario.rend_blanco_pct],
  ]) {
    if (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100) {
      return `${label} debe estar entre 0 y 100%.`;
    }
  }
  if (!formulario.fecha) return 'La fecha de recepción es obligatoria.';
  return null;
}

export const Acopio: React.FC<AcopioProps> = ({ usuarioActual, seccion = 'recepciones' }) => {
  const claveBorrador = `acopio-recepcion:${usuarioActual.id}`;
  const [gestionCatalogo, setGestionCatalogo] = useState<'proveedores' | 'agricultores' | null>(null);
  const [lotes, setLotes] = useState<LoteCascara[]>([]);
  const [agricultores, setAgricultores] = useState<Awaited<ReturnType<typeof listarAcopio>>['catalogos']['agricultores']>([]);
  const [variedades, setVariedades] = useState<Awaited<ReturnType<typeof listarAcopio>>['catalogos']['variedades']>([]);
  const [cotizaciones, setCotizaciones] = useState<CotizacionCompra[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [modal, setModal] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [formulario, setFormulario] = useState<FormularioAcopio>(() => leerBorradorLocal(claveBorrador, inicial));
  const [pendiente, setPendiente] = useState(() => Boolean(leerEnvioPendiente(claveBorrador)));
  const [reintentando, setReintentando] = useState(false);
  const [cotizacionLote, setCotizacionLote] = useState('');
  const [precioFanega, setPrecioFanega] = useState('');
  const [guardandoCotizacion, setGuardandoCotizacion] = useState(false);
  const [loteComprobantes, setLoteComprobantes] = useState<LoteCascara | null>(null);
  const puedeRegistrar = tienePermisoPorRoles(usuarioActual.roles, [
    'operario',
    'gerente_general',
    'gerente_acopio',
  ]);
  const puedeCotizar = tienePermisoPorRoles(usuarioActual.roles, ['gerente_general']);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const resultado = await listarAcopio();
      setLotes(resultado.lotes);
      setAgricultores(resultado.catalogos.agricultores);
      setVariedades(resultado.catalogos.variedades);
      setCotizaciones(resultado.cotizaciones);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar Acopio.');
    } finally {
      setCargando(false);
    }
  };

  const guardarCotizacion = async (event: React.FormEvent) => {
    event.preventDefault();
    const precio = Number(precioFanega);
    if (!cotizacionLote || !Number.isFinite(precio) || precio <= 0) {
      setError('Selecciona un lote e ingresa un precio de fanega mayor que cero.');
      return;
    }
    setGuardandoCotizacion(true);
    setError(null);
    try {
      await registrarCotizacionCompra(cotizacionLote, precio);
      setCotizacionLote('');
      setPrecioFanega('');
      setMensaje('Cotización registrada correctamente.');
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la cotización.');
    } finally {
      setGuardandoCotizacion(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, []);

  useEffect(() => {
    if (modal) guardarBorradorLocal(claveBorrador, 'Recepción de cáscara', formulario);
  }, [claveBorrador, formulario, modal]);

  const filtrados = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    if (!consulta) return lotes;
    return lotes.filter((lote) =>
      [lote.codigo_lote, lote.agricultor?.nombre, lote.variedad?.nombre]
        .filter(Boolean)
        .some((valor) => String(valor).toLowerCase().includes(consulta))
    );
  }, [busqueda, lotes]);
  const paginaCotizaciones = useTablePagination(cotizaciones);
  const paginaLotes = useTablePagination(filtrados);

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault();
    await ejecutarGuardado();
  };

  const ejecutarGuardado = async (datos = formulario) => {
    const errorValidacion = validar(datos);
    if (errorValidacion) {
      setError(errorValidacion);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await registrarLoteCascara(
        {
          ...datos,
          sacos: Number(datos.sacos),
          kg: Number(datos.kg),
          humedad_pct: Number(datos.humedad_pct),
          rend_integral_pct: Number(datos.rend_integral_pct),
          rend_blanco_pct: Number(datos.rend_blanco_pct),
        },
        usuarioActual
      );
      setModal(false);
      setFormulario(inicial);
      eliminarBorradorLocal(claveBorrador);
      eliminarEnvioPendiente(claveBorrador);
      setPendiente(false);
      setMensaje('Recepción registrada correctamente.');
      await cargar();
    } catch (err) {
      if (esFalloDeConexion(err)) {
        guardarBorradorLocal(claveBorrador, 'Recepción de cáscara', datos);
        guardarEnvioPendiente(claveBorrador, 'Recepción de cáscara', datos);
        setPendiente(true);
      }
      setError(err instanceof Error ? err.message : 'No se pudo registrar la recepción.');
    } finally {
      setGuardando(false);
      setReintentando(false);
    }
  };

  if (gestionCatalogo && puedeGestionarCatalogo(gestionCatalogo, usuarioActual.roles)) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => { setGestionCatalogo(null); void cargar(); }}
          className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700 hover:bg-stone-50">
          Volver a Acopio
        </button>
        <Catalogos usuarioActual={usuarioActual} soloCatalogo={gestionCatalogo} />
      </div>
    );
  }

  if (seccion === 'comprobantes') return <ReporteComprobantesProveedor agricultores={agricultores} usuarioActual={usuarioActual} />;

  const reintentarGuardado = async () => {
    const pendienteGuardado = leerEnvioPendiente<FormularioAcopio>(claveBorrador);
    if (!pendienteGuardado) return;
    setFormulario(pendienteGuardado.datos);
    setReintentando(true);
    setGuardando(true);
    setError(null);
    await ejecutarGuardado(pendienteGuardado.datos);
  };

  const descartarBorrador = () => {
    eliminarBorradorLocal(claveBorrador);
    eliminarEnvioPendiente(claveBorrador);
    setPendiente(false);
    setFormulario(inicial);
  };

  return (
    <div className="space-y-6">
      <OfflineSaveBanner
        visible={pendiente}
        reintentando={reintentando}
        onRetry={() => void reintentarGuardado()}
        onDiscard={descartarBorrador}
      />
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]">
              <Wheat className="h-5 w-5" />
            </div>
            <h2 className="text-xl font-bold text-stone-900">Recepción de arroz cáscara</h2>
            <p className="mt-1 text-sm text-stone-600">Registra lotes recibidos y consulta el historial de acopio.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {puedeGestionarCatalogo('proveedores', usuarioActual.roles) && (
              <button type="button" onClick={() => setGestionCatalogo('proveedores')}
                className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700 hover:bg-stone-50">
                Gestionar proveedores
              </button>
            )}
            {puedeGestionarCatalogo('agricultores', usuarioActual.roles) && (
              <button type="button" onClick={() => setGestionCatalogo('agricultores')}
                className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700 hover:bg-stone-50">
                Gestionar agricultores
              </button>
            )}
            {puedeRegistrar && (
              <button type="button" onClick={() => { setError(null); setModal(true); }} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-amber-700 px-4 text-sm font-semibold text-white hover:bg-amber-800">
                <Plus className="h-4 w-4" /> Nueva recepción
              </button>
            )}
          </div>
        </div>
        <div className="mt-5 relative max-w-lg">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Buscar por lote, agricultor o variedad..." className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 pl-10 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:bg-white focus:outline-none" />
        </div>
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-bold text-stone-900">Cotizaciones de compra</h2>
            <p className="mt-1 text-xs text-stone-500">
              El costo total se calcula automáticamente según el peso del lote.
            </p>
          </div>
          {puedeCotizar && (
            <form onSubmit={guardarCotizacion} className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-semibold text-stone-700">
                Lote
                <select value={cotizacionLote} onChange={(event) => setCotizacionLote(event.target.value)} className="mt-1 min-h-10 rounded-lg border border-stone-300 px-2 text-sm text-stone-900">
                  <option value="">Selecciona</option>
                  {lotes.filter((lote) => !cotizaciones.some((item) => item.lote_cascara_id === lote.id)).map((lote) => (
                    <option key={lote.id} value={lote.id}>{lote.codigo_lote}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-stone-700">
                Precio/fanega
                <input type="number" min="0.01" step="0.01" value={precioFanega} onChange={(event) => setPrecioFanega(event.target.value)} className="mt-1 min-h-10 w-32 rounded-lg border border-stone-300 px-2 text-sm text-stone-900" />
              </label>
              <button type="submit" disabled={guardandoCotizacion} className="min-h-10 rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white disabled:opacity-50">{guardandoCotizacion ? 'Guardando...' : 'Registrar'}</button>
            </form>
          )}
        </div>
        {cotizaciones.length === 0 ? (
          <p className="mt-4 rounded-xl bg-stone-50 p-4 text-center text-sm text-stone-500">No hay cotizaciones registradas.</p>
        ) : (
          <>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-3 py-2">Lote</th><th className="px-3 py-2">Precio/fanega</th><th className="px-3 py-2">Costo total</th><th className="px-3 py-2">Fecha</th></tr></thead>
              <tbody className="divide-y divide-stone-200">
                {paginaCotizaciones.pageRows.map((cotizacion) => <tr key={cotizacion.id}><td className="px-3 py-3 font-mono text-xs text-stone-900">{cotizacion.lote?.codigo_lote || '—'}</td><td className="px-3 py-3 text-stone-700">S/ {Number(cotizacion.precio_fanega).toLocaleString('es-PE', { minimumFractionDigits: 2 })}</td><td className="px-3 py-3 font-semibold text-stone-900">S/ {Number(cotizacion.costo_total).toLocaleString('es-PE', { minimumFractionDigits: 2 })}</td><td className="px-3 py-3 text-stone-600">{new Date(cotizacion.fecha).toLocaleDateString('es-PE')}</td></tr>)}
              </tbody>
            </table>
          </div>
          <TablePagination page={paginaCotizaciones.page} totalPages={paginaCotizaciones.totalPages} totalRows={paginaCotizaciones.totalRows} onPageChange={paginaCotizaciones.setPage} />
          </>
        )}
      </section>

      {mensaje && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><CheckCircle2 className="h-5 w-5" />{mensaje}</div>}
      {error && !modal && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /><span>{error}<button type="button" onClick={() => void cargar()} className="ml-3 font-semibold underline">Reintentar</button></span></div>}

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-stone-200 p-4 sm:p-5">
          <div><h2 className="font-bold text-stone-900">Historial de recepciones</h2><p className="mt-1 text-xs text-stone-500">{filtrados.length} lotes visibles</p></div>
          <button type="button" onClick={() => void cargar()} disabled={cargando} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Actualizar</button>
        </div>
        {cargando ? <p className="p-10 text-center text-sm text-stone-500">Cargando recepciones reales...</p> : filtrados.length === 0 ? <p className="p-10 text-center text-sm text-stone-500">No hay recepciones registradas.</p> : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
                <tr><th className="px-4 py-3">Lote</th><th className="px-4 py-3">Agricultor</th><th className="px-4 py-3">Variedad</th><th className="px-4 py-3">Fecha</th><th className="px-4 py-3">Peso</th><th className="px-4 py-3">Parámetros</th><th className="px-4 py-3">Disponible</th><th className="px-4 py-3">Documentos</th></tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {paginaLotes.pageRows.map((lote) => (
                  <tr key={lote.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-3.5 font-mono text-xs font-semibold text-stone-900">{lote.codigo_lote}</td>
                    <td className="px-4 py-3.5 text-stone-700">{lote.agricultor?.nombre || '—'}</td>
                    <td className="px-4 py-3.5 text-stone-700">{lote.variedad?.nombre || '—'}</td>
                    <td className="px-4 py-3.5 text-stone-600">{lote.fecha}</td>
                    <td className="px-4 py-3.5 font-semibold text-stone-900">{lote.kg.toLocaleString('es-PE')} kg · {lote.sacos} sacos</td>
                    <td className="px-4 py-3.5 text-xs text-stone-600">{lote.humedad_pct}% humedad · {lote.rend_integral_pct}% integral · {lote.rend_blanco_pct}% blanco</td>
                    <td className="px-4 py-3.5 font-semibold text-emerald-700">{lote.kg_disponibles.toLocaleString('es-PE')} kg</td>
                    <td className="px-4 py-3.5">
                      <button type="button" onClick={() => setLoteComprobantes(lote)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-300 px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50">
                        <FileText className="h-4 w-4" />Comprobantes
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination page={paginaLotes.page} totalPages={paginaLotes.totalPages} totalRows={paginaLotes.totalRows} onPageChange={paginaLotes.setPage} />
          </>
        )}
      </section>

      {loteComprobantes && (
        <ComprobantesProveedor
          lote={loteComprobantes}
          agricultores={agricultores}
          usuarioActual={usuarioActual}
          onClose={() => setLoteComprobantes(null)}
        />
      )}

      {modal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <form onSubmit={guardar} className="max-h-[92vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Nueva recepción</p><h2 className="text-lg font-bold text-stone-900">Registrar lote de arroz cáscara</h2></div><button type="button" onClick={() => setModal(false)} className="rounded-lg p-2 text-stone-600 hover:bg-stone-100"><X className="h-5 w-5" /></button></div>
            <OfflineSaveBanner
              visible={pendiente}
              reintentando={reintentando}
              onRetry={() => void reintentarGuardado()}
              onDiscard={descartarBorrador}
            />
            {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</div>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-stone-700">Código del lote<input required value={formulario.codigo_lote} onChange={(e) => setFormulario({ ...formulario, codigo_lote: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label>
              <label className="text-xs font-semibold text-stone-700">Fecha de recepción<input required type="date" value={formulario.fecha} onChange={(e) => setFormulario({ ...formulario, fecha: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label>
              <label className="text-xs font-semibold text-stone-700">Agricultor<select required value={formulario.agricultor_id} onChange={(e) => setFormulario({ ...formulario, agricultor_id: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona un agricultor</option>{agricultores.map((item) => <option key={item.id} value={item.id}>{item.nombre} · {item.documento}</option>)}</select></label>
              <label className="text-xs font-semibold text-stone-700">Variedad<select required value={formulario.variedad_id} onChange={(e) => setFormulario({ ...formulario, variedad_id: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona una variedad</option>{variedades.map((item) => <option key={item.id} value={item.id}>{item.nombre} · {item.codigo}</option>)}</select></label>
              <label className="text-xs font-semibold text-stone-700">Sacos<input required type="number" min="1" step="1" value={formulario.sacos} onChange={(e) => setFormulario({ ...formulario, sacos: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label>
              <label className="text-xs font-semibold text-stone-700">Peso neto (kg)<input required type="number" min="0.01" step="0.01" value={formulario.kg} onChange={(e) => setFormulario({ ...formulario, kg: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label>
              <label className="text-xs font-semibold text-stone-700">Humedad (%)<input required type="number" min="0" max="100" step="0.01" value={formulario.humedad_pct} onChange={(e) => setFormulario({ ...formulario, humedad_pct: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label>
              <label className="text-xs font-semibold text-stone-700">Rendimiento integral (%)<input required type="number" min="0" max="100" step="0.01" value={formulario.rend_integral_pct} onChange={(e) => setFormulario({ ...formulario, rend_integral_pct: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label>
              <label className="text-xs font-semibold text-stone-700">Rendimiento blanco (%)<input required type="number" min="0" max="100" step="0.01" value={formulario.rend_blanco_pct} onChange={(e) => setFormulario({ ...formulario, rend_blanco_pct: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label>
            </div>
            <p className="text-xs text-stone-500">El esquema actual registra peso neto, sacos, humedad y rendimientos de laboratorio. No existen campos separados para peso bruto, tara u observaciones.</p>
            <div className="flex justify-end gap-2 border-t border-stone-200 pt-4"><button type="button" onClick={() => setModal(false)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700">Cancelar</button><button type="submit" disabled={guardando} className="min-h-11 rounded-xl bg-amber-700 px-5 text-sm font-semibold text-white disabled:opacity-50">{guardando ? 'Guardando...' : 'Registrar recepción'}</button></div>
          </form>
        </div>
      )}
    </div>
  );
};
