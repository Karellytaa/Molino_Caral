import React, { useEffect, useMemo, useState } from 'react';
import { useDialogos } from './planillaComponentes';
import { AlertCircle, CheckCircle2, Factory, Plus, RefreshCw, Search, X } from 'lucide-react';
import {
  decidirLoteProduccion,
  listarProduccion,
  listarSalidasLoteProduccion,
  LoteProduccion,
  MateriaPrimaProduccion,
  ProductoProduccion,
  registrarLoteProduccion,
  SalidaLoteProduccion,
} from '../lib/produccion';
import { PerfilUsuario } from '../types/erp';
import { fechaCalendarioPeru, tienePermisoPorRoles } from '../utils/erpRules';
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

interface ProduccionProps {
  usuarioActual: PerfilUsuario;
}

const campoSalida = 'mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900';

interface FormularioProduccion {
  codigo_lote: string;
  fecha: string;
  turno: 'MANANA' | 'TARDE' | 'NOCHE';
  horas_operacion: string;
  materia_prima_id: string;
  kg_consumidos: string;
  salidas: FormularioSalida[];
  merma_kg: string;
  motivo_ajuste_merma: string;
}

interface FormularioSalida {
  clave: string;
  producto_id: string;
  presentacion_id: string;
  estiba_id: string;
  sacos: string;
  kg_salida: string;
}

function nuevaSalida(): FormularioSalida {
  return { clave: crypto.randomUUID(), producto_id: '', presentacion_id: '', estiba_id: '', sacos: '0', kg_salida: '' };
}

function formularioInicial(): FormularioProduccion {
  return {
    codigo_lote: '',
    fecha: fechaCalendarioPeru(),
    turno: 'MANANA',
    horas_operacion: '8',
    materia_prima_id: '',
    kg_consumidos: '',
    salidas: [nuevaSalida()],
    merma_kg: '0',
    motivo_ajuste_merma: '',
  };
}

function validar(form: FormularioProduccion, materiaPrima?: MateriaPrimaProduccion): string | null {
  if (!form.codigo_lote.trim() || !form.fecha || !form.materia_prima_id) {
    return 'Completa el código, la fecha y el lote de materia prima.';
  }
  const kg = Number(form.kg_consumidos);
  if (!Number.isFinite(kg) || kg <= 0) return 'Los kg consumidos deben ser mayores que cero.';
  if (!materiaPrima) return 'Selecciona un lote de cáscara disponible.';
  if (kg > materiaPrima.kg_disponibles) {
    return 'Los kg consumidos no pueden superar la disponibilidad del lote de cáscara.';
  }
  if (form.salidas.length === 0) return 'Agrega al menos una salida de producción.';
  for (const [indice, salida] of form.salidas.entries()) {
    if (!salida.producto_id || !salida.estiba_id) return `Selecciona producto y estiba en la salida ${indice + 1}.`;
    const kgSalida = Number(salida.kg_salida);
    if (!Number.isFinite(kgSalida) || kgSalida <= 0) return `Los kg de la salida ${indice + 1} deben ser mayores que cero.`;
    if (!Number.isInteger(Number(salida.sacos)) || Number(salida.sacos) < 0) {
      return `Ingresa una cantidad entera de sacos en la salida ${indice + 1}.`;
    }
  }
  const merma = Number(form.merma_kg);
  if (!Number.isFinite(merma) || merma < 0) return 'La merma no puede ser negativa.';
  if (merma > 0 && form.motivo_ajuste_merma.trim().length < 5) {
    return 'Indica un motivo de al menos 5 caracteres para la merma.';
  }
  return null;
}

function DetalleSalidas({ lote, onCerrar }: { lote: LoteProduccion; onCerrar: () => void }) {
  const [salidas, setSalidas] = useState<SalidaLoteProduccion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let activo = true;
    listarSalidasLoteProduccion(lote.id).then((datos) => {
      if (activo) setSalidas(datos);
    }).catch((err: unknown) => {
      if (activo) setError(err instanceof Error ? err.message : 'No se pudieron consultar las salidas.');
    }).finally(() => { if (activo) setCargando(false); });
    return () => { activo = false; };
  }, [lote.id]);

  const kgSalidas = salidas.reduce((total, salida) => total + salida.kg, 0);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="titulo-salidas" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <section className="max-h-[90vh] w-full max-w-3xl space-y-4 overflow-auto rounded-2xl bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="titulo-salidas" className="text-lg font-bold">Salidas del lote {lote.codigo_lote}</h2>
            <p className="text-sm text-stone-600">{lote.fecha} · {lote.estado}</p>
          </div>
          <button type="button" onClick={onCerrar} className="min-h-10 rounded-xl border border-stone-300 px-3 text-sm font-semibold">Cerrar</button>
        </div>
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        {cargando ? <p role="status" className="text-sm">Consultando salidas…</p> : !error && (
          salidas.length ? <>
            <p className="text-sm font-semibold">Total de salidas: {kgSalidas.toLocaleString('es-PE')} kg</p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-stone-200"><tr>
                  {['Producto', 'Presentación', 'Estiba', 'Sacos', 'Kilogramos'].map((item) => <th key={item} scope="col" className="p-2">{item}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-stone-200">{salidas.map((salida) => (
                  <tr key={salida.id}>
                    <th scope="row" className="p-2 font-semibold">{salida.producto}</th>
                    <td className="p-2">{salida.presentacion}</td>
                    <td className="p-2">{salida.estiba}</td>
                    <td className="p-2">{salida.sacos}</td>
                    <td className="p-2">{salida.kg.toLocaleString('es-PE')}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </> : <p className="text-sm">Este lote no tiene salidas registradas.</p>
        )}
      </section>
    </div>
  );
}

export const Produccion: React.FC<ProduccionProps> = ({ usuarioActual }) => {
  const claveBorrador = `produccion-lote:${usuarioActual.id}`;
  const { dialogos, confirmar } = useDialogos();
  const [loteDetalle, setLoteDetalle] = useState<LoteProduccion | null>(null);
  const [lotes, setLotes] = useState<LoteProduccion[]>([]);
  const [materiasPrimas, setMateriasPrimas] = useState<MateriaPrimaProduccion[]>([]);
  const [productos, setProductos] = useState<ProductoProduccion[]>([]);
  const [presentaciones, setPresentaciones] = useState<Awaited<ReturnType<typeof listarProduccion>>['presentaciones']>([]);
  const [estibas, setEstibas] = useState<Awaited<ReturnType<typeof listarProduccion>>['estibas']>([]);
  const [busqueda, setBusqueda] = useState('');
  const [modal, setModal] = useState(false);
  const [formulario, setFormulario] = useState<FormularioProduccion>(() => leerBorradorLocal(claveBorrador, formularioInicial()));
  const [pendiente, setPendiente] = useState(() => Boolean(leerEnvioPendiente(claveBorrador)));
  const [reintentando, setReintentando] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const puedeRegistrar = tienePermisoPorRoles(usuarioActual.roles, ['operario', 'gerente_operaciones']);
  const puedeAprobar = tienePermisoPorRoles(usuarioActual.roles, ['gerente_operaciones']);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      const datos = await listarProduccion();
      setLotes(datos.lotes);
      setMateriasPrimas(datos.materiasPrimas);
      setProductos(datos.productos);
      setPresentaciones(datos.presentaciones);
      setEstibas(datos.estibas);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar Producción.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, []);

  useEffect(() => {
    if (modal) guardarBorradorLocal(claveBorrador, 'Lote de producción', formulario);
  }, [claveBorrador, formulario, modal]);

  const lotesFiltrados = useMemo(() => {
    const query = busqueda.trim().toLowerCase();
    if (!query) return lotes;
    return lotes.filter((lote) => `${lote.codigo_lote} ${lote.estado} ${lote.fecha}`.toLowerCase().includes(query));
  }, [busqueda, lotes]);
  const paginaLotes = useTablePagination(lotesFiltrados);

  const actualizar = (cambio: Partial<FormularioProduccion>) =>
    setFormulario((actual) => ({ ...actual, ...cambio }));

  const actualizarSalida = (clave: string, cambio: Partial<FormularioSalida>) =>
    setFormulario((actual) => ({
      ...actual,
      salidas: actual.salidas.map((salida) => salida.clave === clave ? { ...salida, ...cambio } : salida),
    }));

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault();
    await ejecutarGuardado(formulario);
  };

  const ejecutarGuardado = async (datos: FormularioProduccion) => {
    if (guardando || !puedeRegistrar) return;
    const materia = materiasPrimas.find((item) => item.id === datos.materia_prima_id);
    const errorValidacion = validar(datos, materia);
    if (errorValidacion) {
      setError(errorValidacion);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await registrarLoteProduccion(
        {
          codigo_lote: datos.codigo_lote,
          fecha: datos.fecha,
          turno: datos.turno,
          horas_operacion: Number(datos.horas_operacion),
          merma_kg: Number(datos.merma_kg),
          motivo_ajuste_merma: datos.motivo_ajuste_merma.trim() || null,
          variedad_id: materia!.variedad_id,
          materia_prima_id: materia!.id,
          kg_consumidos: Number(datos.kg_consumidos),
          salidas: datos.salidas.map((salida) => ({
            producto_id: salida.producto_id,
            presentacion_id: salida.presentacion_id || null,
            estiba_id: salida.estiba_id,
            sacos: Number(salida.sacos),
            kg: Number(salida.kg_salida),
          })),
        },
        usuarioActual
      );
      setModal(false);
      setFormulario(formularioInicial());
      eliminarBorradorLocal(claveBorrador);
      eliminarEnvioPendiente(claveBorrador);
      setPendiente(false);
      setMensaje('Lote de producción registrado en estado pendiente.');
      await cargar();
    } catch (err) {
      if (esFalloDeConexion(err)) {
        guardarBorradorLocal(claveBorrador, 'Lote de producción', datos);
        guardarEnvioPendiente(claveBorrador, 'Lote de producción', datos);
        setPendiente(true);
      }
      setError(err instanceof Error ? err.message : 'No se pudo registrar el lote.');
    } finally {
      setGuardando(false);
      setReintentando(false);
    }
  };

  const decidir = async (lote: LoteProduccion, decision: 'APROBADO' | 'RECHAZADO') => {
    const accion = decision === 'APROBADO' ? 'aprobar' : 'rechazar';
    if (!(await confirmar({ titulo: `${decision === 'APROBADO' ? 'Aprobar' : 'Rechazar'} lote ${lote.codigo_lote}`, descripcion: decision === 'APROBADO' ? 'El lote pasará al inventario y podrá venderse si aprueba el control de calidad.' : 'El lote quedará rechazado y no se podrá vender.', textoConfirmar: decision === 'APROBADO' ? 'Aprobar' : 'Rechazar', peligro: decision === 'RECHAZADO' }))) return;
    setError(null);
    try {
      await decidirLoteProduccion(lote.id, decision);
      setMensaje(`Lote ${lote.codigo_lote} actualizado correctamente.`);
      await cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el lote.');
    }
  };

  const reintentarGuardado = async () => {
    const pendienteGuardado = leerEnvioPendiente<FormularioProduccion>(claveBorrador);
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
    setFormulario(formularioInicial());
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
          <div>
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]"><Factory className="h-5 w-5" /></div>
            <h2 className="text-xl font-bold text-stone-900">Lotes de producción</h2>
            <p className="mt-1 text-sm text-stone-600">Registra el procesamiento, sus salidas y el rendimiento por lote.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {puedeRegistrar && <button type="button" onClick={() => { setError(null); setModal(true); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-700 px-4 text-sm font-semibold text-white hover:bg-amber-800"><Plus className="h-4 w-4" />Nuevo lote</button>}
          </div>
        </div>
        <div className="relative mt-5 max-w-lg"><Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><input value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Buscar por lote, fecha o estado..." className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 pl-10 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:bg-white focus:outline-none" /></div>
      </section>

      {mensaje && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><CheckCircle2 className="h-5 w-5" />{mensaje}</div>}
      {error && !modal && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /><span>{error}<button type="button" onClick={() => void cargar()} className="ml-3 font-semibold underline">Reintentar</button></span></div>}

      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-stone-200 p-4"><div><h2 className="font-bold text-stone-900">Historial de producción</h2><p className="mt-1 text-xs text-stone-500">{lotesFiltrados.length} lotes visibles</p></div><button type="button" onClick={() => void cargar()} disabled={cargando} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Actualizar</button></div>
        {cargando ? <p className="p-10 text-center text-sm text-stone-500">Cargando lotes reales...</p> : lotesFiltrados.length === 0 ? <p className="p-10 text-center text-sm text-stone-500">No hay lotes de producción registrados.</p> : <><div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead className="bg-stone-50 text-xs font-semibold text-stone-600"><tr><th className="px-4 py-3">Lote</th><th className="px-4 py-3">Fecha / turno</th><th className="px-4 py-3">Procesado</th><th className="px-4 py-3">Pilado</th><th className="px-4 py-3">Rendimiento</th><th className="px-4 py-3">Merma</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3">Acciones</th></tr></thead><tbody className="divide-y divide-stone-200">{paginaLotes.pageRows.map((lote) => <tr key={lote.id} className="hover:bg-stone-50/70"><td className="px-4 py-3.5 font-mono text-xs font-semibold text-stone-900">{lote.codigo_lote}</td><td className="px-4 py-3.5 text-stone-700">{lote.fecha} · {lote.turno}</td><td className="px-4 py-3.5 text-stone-700">{lote.rendimiento?.kg_cascara_entrada.toLocaleString('es-PE') || '0'} kg</td><td className="px-4 py-3.5 text-stone-700">{lote.rendimiento?.kg_arroz_pilado.toLocaleString('es-PE') || '0'} kg</td><td className="px-4 py-3.5 font-semibold text-[#197348]">{lote.rendimiento?.pct_arroz_pilado.toLocaleString('es-PE') || '0'}%</td><td className="px-4 py-3.5 text-stone-700">{lote.rendimiento?.kg_merma.toLocaleString('es-PE') || lote.merma_kg} kg</td><td className="px-4 py-3.5"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${lote.estado === 'APROBADO' ? 'bg-emerald-50 text-emerald-800' : lote.estado === 'RECHAZADO' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-800'}`}>{lote.estado}</span></td><td className="px-4 py-3.5"><button type="button" onClick={() => setLoteDetalle(lote)} className="mb-2 min-h-9 rounded-lg border border-stone-300 px-2.5 text-xs font-semibold">Ver salidas</button>{puedeAprobar && lote.estado === 'PENDIENTE' && <div className="flex gap-2"><button type="button" onClick={() => void decidir(lote, 'APROBADO')} className="rounded-lg bg-emerald-700 px-2.5 py-2 text-xs font-semibold text-white">Aprobar</button><button type="button" onClick={() => void decidir(lote, 'RECHAZADO')} className="rounded-lg bg-red-700 px-2.5 py-2 text-xs font-semibold text-white">Rechazar</button></div>}</td></tr>)}</tbody></table></div><TablePagination page={paginaLotes.page} totalPages={paginaLotes.totalPages} totalRows={paginaLotes.totalRows} onPageChange={paginaLotes.setPage} /></>}
      </section>

      {loteDetalle && <DetalleSalidas key={loteDetalle.id} lote={loteDetalle} onCerrar={() => setLoteDetalle(null)} />}
      {modal && <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"><form onSubmit={guardar} className="max-h-[94vh] w-full max-w-3xl space-y-5 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6"><div className="flex items-center justify-between border-b border-stone-200 pb-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Nueva producción</p><h2 className="text-lg font-bold text-stone-900">Registrar lote de producción</h2></div><button type="button" onClick={() => setModal(false)} className="rounded-lg p-2 text-stone-600 hover:bg-stone-100"><X className="h-5 w-5" /></button></div>
        <OfflineSaveBanner
          visible={pendiente}
          reintentando={reintentando}
          onRetry={() => void reintentarGuardado()}
          onDiscard={descartarBorrador}
        />
        {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</div>}<div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-stone-700">Código del lote<input required value={formulario.codigo_lote} onChange={(e) => actualizar({ codigo_lote: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Fecha<input required type="date" value={formulario.fecha} onChange={(e) => actualizar({ fecha: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Turno<select value={formulario.turno} onChange={(e) => actualizar({ turno: e.target.value as FormularioProduccion['turno'] })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="MANANA">Mañana</option><option value="TARDE">Tarde</option><option value="NOCHE">Noche</option></select></label><label className="text-xs font-semibold text-stone-700">Horas de operación<input required type="number" min="0.01" step="0.01" value={formulario.horas_operacion} onChange={(e) => actualizar({ horas_operacion: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700 sm:col-span-2">Lote de cáscara disponible<select required value={formulario.materia_prima_id} onChange={(e) => actualizar({ materia_prima_id: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="">Selecciona un lote</option>{materiasPrimas.map((item) => <option key={item.id} value={item.id}>{item.codigo_lote} · {item.variedad_nombre} · {item.kg_disponibles.toLocaleString('es-PE')} kg disponibles</option>)}</select></label><label className="text-xs font-semibold text-stone-700">Kg de cáscara procesados<input required type="number" min="0.01" step="0.01" value={formulario.kg_consumidos} onChange={(e) => actualizar({ kg_consumidos: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700">Merma (kg)<input required type="number" min="0" step="0.01" value={formulario.merma_kg} onChange={(e) => actualizar({ merma_kg: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label><label className="text-xs font-semibold text-stone-700 sm:col-span-2">Motivo de merma, si corresponde<input value={formulario.motivo_ajuste_merma} onChange={(e) => actualizar({ motivo_ajuste_merma: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-900" /></label></div>
        <fieldset disabled={guardando} className="space-y-3 border-t border-stone-200 pt-4">
          <legend className="sr-only">Salidas de producción</legend>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-stone-900">Salidas de producción</h3>
              <p className="text-xs text-stone-600">Cada salida queda pendiente y se aprueba junto con el lote.</p>
              <p className="text-xs font-semibold">Total de salidas: {formulario.salidas.reduce((total, salida) => total + (Number(salida.kg_salida) || 0), 0).toLocaleString('es-PE')} kg</p>
            </div>
            <button type="button" onClick={() => actualizar({ salidas: [...formulario.salidas, nuevaSalida()] })}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-stone-300 px-3 text-xs font-semibold"><Plus className="h-4 w-4" />Añadir salida</button>
          </div>
          {formulario.salidas.map((salida, indice) => (
            <div key={salida.clave} className="rounded-xl border border-stone-200 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold">Salida {indice + 1}</h4>
                {formulario.salidas.length > 1 && <button type="button"
                  onClick={() => actualizar({ salidas: formulario.salidas.filter((item) => item.clave !== salida.clave) })}
                  className="min-h-9 rounded-lg px-2 text-xs font-semibold text-red-700">Quitar salida {indice + 1}</button>}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-stone-700">Producto
                  <select required aria-label={`Producto de salida ${indice + 1}`} value={salida.producto_id} onChange={(e) => actualizarSalida(salida.clave, { producto_id: e.target.value })} className={campoSalida}>
                    <option value="">Selecciona un producto</option>
                    {productos.map((item) => <option key={item.id} value={item.id}>{item.nombre} · {item.categoria}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-stone-700">Presentación (opcional)
                  <select value={salida.presentacion_id} onChange={(e) => actualizarSalida(salida.clave, { presentacion_id: e.target.value })} className={campoSalida}>
                    <option value="">Sin presentación</option>
                    {presentaciones.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-stone-700">Estiba
                  <select required aria-label={`Estiba de salida ${indice + 1}`} value={salida.estiba_id} onChange={(e) => actualizarSalida(salida.clave, { estiba_id: e.target.value })} className={campoSalida}>
                    <option value="">Selecciona una estiba</option>
                    {estibas.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-stone-700">Sacos
                  <input required type="number" min="0" step="1" value={salida.sacos} onChange={(e) => actualizarSalida(salida.clave, { sacos: e.target.value })} className={campoSalida} />
                </label>
                <label className="text-xs font-semibold text-stone-700">Kg obtenidos
                  <input required type="number" min="0.01" step="0.01" value={salida.kg_salida} onChange={(e) => actualizarSalida(salida.clave, { kg_salida: e.target.value })} className={campoSalida} />
                </label>
              </div>
            </div>
          ))}
        </fieldset>
        <div className="flex justify-end gap-2 border-t border-stone-200 pt-4"><button type="button" onClick={() => setModal(false)} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700">Cancelar</button><button type="submit" disabled={guardando} className="min-h-11 rounded-xl bg-amber-700 px-5 text-sm font-semibold text-white disabled:opacity-50">{guardando ? 'Guardando...' : 'Registrar lote'}</button></div></form></div>}
    </div>
  );
};
