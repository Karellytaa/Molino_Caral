// Control de calidad (laboratorio) por lote: humedad, quebrado, blancura, impurezas y cocción
// frente a los parámetros de calibración. El servidor decide el resultado y un lote rechazado no se despacha.
import React, { useEffect, useMemo, useState } from 'react';
import { FlaskConical, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Modal, Tarjeta, Vacio } from './planillaComponentes';
import { boton, cabecera, campo, etiquetaCampo, fechaPe, mensajeError, secundario, tabla } from './planillaUi';
import {
  guardarParametrosCalidad, listarAnalisisCalidad, listarLotesRecientes, obtenerParametrosCalidad, registrarAnalisisCalidad,
  type AnalisisCalidad, type AnalisisCalidadInput, type LoteBasico, type ParametrosCalidad, type ResultadoCalidad,
} from '../lib/operaciones';

export const nombreTurno = (t: string) => ({ MANANA: 'mañana', TARDE: 'tarde', NOCHE: 'noche' } as Record<string, string>)[t] || t.toLowerCase();
export const tonoCalidad = (r: string): 'verde' | 'dorado' | 'rojo' | 'gris' => r === 'APROBADO' ? 'verde' : r === 'OBSERVADO' ? 'dorado' : r === 'RECHAZADO' ? 'rojo' : 'gris';
export const textoCalidad = (r: string) => ({ APROBADO: 'Conforme', OBSERVADO: 'Observado', RECHAZADO: 'No conforme', SIN_ANALISIS: 'Sin análisis' } as Record<string, string>)[r] || r;

// Vista previa del resultado con las mismas reglas que aplica el servidor.
function previsualizar(a: AnalisisCalidadInput, p: ParametrosCalidad): { r: ResultadoCalidad; motivos: string[] } {
  const rech: string[] = []; const obs: string[] = [];
  if (a.humedad_pct > p.humedad_max) rech.push(`Humedad ${a.humedad_pct} % (máx. ${p.humedad_max} %)`);
  if (a.quebrado_pct > p.quebrado_max) rech.push(`Quebrado ${a.quebrado_pct} % (máx. ${p.quebrado_max} %)`);
  if (a.coccion === 'DEFICIENTE') rech.push('Cocción deficiente');
  if (a.blancura < p.blancura_min) obs.push(`Blancura ${a.blancura} (mín. ${p.blancura_min})`);
  if (a.impurezas_pct > p.impurezas_max) obs.push(`Impurezas ${a.impurezas_pct} % (máx. ${p.impurezas_max} %)`);
  if (a.coccion === 'REGULAR') obs.push('Cocción regular');
  return rech.length ? { r: 'RECHAZADO', motivos: [...rech, ...obs] } : obs.length ? { r: 'OBSERVADO', motivos: obs } : { r: 'APROBADO', motivos: [] };
}

export function ControlCalidad({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const roles = usuarioActual.roles;
  const puedeAnalizar = roles.some(r => r === 'operario' || r === 'gerente_operaciones' || r === 'gerente_general');
  const puedeParametrizar = roles.some(r => r === 'gerente_operaciones' || r === 'gerente_general');
  const [lotes, setLotes] = useState<LoteBasico[]>([]);
  const [analisis, setAnalisis] = useState<AnalisisCalidad[]>([]);
  const [param, setParam] = useState<ParametrosCalidad | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [form, setForm] = useState<AnalisisCalidadInput | null>(null);
  const [formParam, setFormParam] = useState<ParametrosCalidad | null>(null);
  const [detalle, setDetalle] = useState<LoteBasico | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  const cargar = async () => {
    setCargando(true); setError('');
    try { const [l, a, p] = await Promise.all([listarLotesRecientes(), listarAnalisisCalidad(), obtenerParametrosCalidad()]); setLotes(l); setAnalisis(a); setParam(p); }
    catch (e) { setError(mensajeError(e)); } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, []);

  const ultimo = useMemo(() => { const m: Record<string, AnalisisCalidad> = {}; for (const a of analisis) if (!m[a.lote_produccion_id]) m[a.lote_produccion_id] = a; return m; }, [analisis]);
  const estado = (id: string) => ultimo[id]?.resultado || 'SIN_ANALISIS';
  const filtrados = lotes.filter(l => `${l.codigo_lote} ${l.fecha} ${textoCalidad(estado(l.id))}`.toLowerCase().includes(busqueda.toLowerCase()));
  const sinAnalisis = lotes.filter(l => l.estado !== 'RECHAZADO' && !ultimo[l.id]);
  const conteo = (r: string) => lotes.filter(l => estado(l.id) === r).length;
  const vista = form && param ? previsualizar(form, param) : null;

  const nuevo = (lote: string): AnalisisCalidadInput => ({ lote_produccion_id: lote, humedad_pct: 13, quebrado_pct: 5, blancura: 40, impurezas_pct: 0.5, coccion: 'BUENA', calibracion_obtenida: '', observacion: '' });
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!form || guardando) return;
    setGuardando(true); setError('');
    try {
      const r = await registrarAnalisisCalidad(form); setForm(null);
      setMensaje(r.resultado === 'RECHAZADO' ? `Lote no conforme: ${r.motivo}. No podrá despacharse.` : r.resultado === 'OBSERVADO' ? `Lote observado: ${r.motivo}.` : 'Lote conforme con la calibración.');
      await cargar();
    } catch (e) { setError(mensajeError(e)); } finally { setGuardando(false); }
  }
  async function guardarParam(e: React.FormEvent) {
    e.preventDefault(); if (!formParam) return;
    setGuardando(true); setError('');
    try { await guardarParametrosCalidad(formParam); setFormParam(null); setMensaje('Parámetros de calidad actualizados.'); await cargar(); }
    catch (e) { setError(mensajeError(e)); } finally { setGuardando(false); }
  }
  const num = (k: keyof AnalisisCalidadInput, etiqueta: string, max: number, ayuda: string) => form && <label className={etiquetaCampo}>{etiqueta}
    <input className={campo} type="number" step="0.01" min={0} max={max} required value={form[k] as number} onChange={e => setForm({ ...form, [k]: Number(e.target.value) })} /><span className="mt-1 block text-xs font-normal text-stone-500">{ayuda}</span></label>;

  return <div className="space-y-5">
    <Encabezado titulo="Control de calidad por lote" descripcion="Registra el análisis de laboratorio de cada lote. El sistema lo compara con la calibración: un lote no conforme queda bloqueado para despacho."
      acciones={<><button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Actualizar</button>
        {puedeParametrizar && param && <button type="button" className={secundario} onClick={() => setFormParam({ ...param })}><SlidersHorizontal className="h-4 w-4" />Parámetros</button>}</>}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador etiqueta="Conformes" valor={cargando ? '—' : conteo('APROBADO')} tono="verde" />
        <Indicador etiqueta="Observados" valor={cargando ? '—' : conteo('OBSERVADO')} tono="dorado" detalle="Se pueden vender con aviso" />
        <Indicador etiqueta="No conformes" valor={cargando ? '—' : conteo('RECHAZADO')} tono={conteo('RECHAZADO') ? 'rojo' : 'neutro'} detalle="Bloqueados para despacho" />
        <Indicador etiqueta="Sin análisis" valor={cargando ? '—' : sinAnalisis.length} tono={sinAnalisis.length ? 'dorado' : 'neutro'} />
      </div>
      {param && <p className="mt-3 text-xs text-stone-500">Calibración vigente: humedad ≤ {param.humedad_max} % · quebrado ≤ {param.quebrado_max} % · blancura ≥ {param.blancura_min} · impurezas ≤ {param.impurezas_max} % · cocción buena.</p>}
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    <Tarjeta titulo="Lotes de producción" acciones={<label className="relative w-full sm:w-72"><Search className="absolute left-3 top-3.5 h-4 w-4 text-stone-400" /><input className={`${campo} pl-9`} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar lote o resultado" aria-label="Buscar lote" /></label>}>
      {cargando ? <p className="py-8 text-sm text-stone-500">Cargando...</p> : !filtrados.length ? <Vacio titulo="No hay lotes" /> :
        <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Lote</th><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Estado del lote</th><th className="px-3 py-2">Calidad</th><th className="px-3 py-2">Último análisis</th><th className="px-3 py-2" /></tr></thead>
          <tbody className="divide-y divide-stone-100">{filtrados.map(l => { const a = ultimo[l.id]; return <tr key={l.id}>
            <td className="px-3 py-2 font-semibold">{l.codigo_lote}</td><td className="px-3 py-2">{fechaPe(l.fecha)} · {nombreTurno(l.turno)}</td><td className="px-3 py-2"><Etiqueta>{l.estado}</Etiqueta></td>
            <td className="px-3 py-2"><Etiqueta tono={tonoCalidad(estado(l.id))}>{textoCalidad(estado(l.id))}</Etiqueta></td>
            <td className="px-3 py-2 text-xs text-stone-600">{a ? `H ${a.humedad_pct} % · Q ${a.quebrado_pct} % · B ${a.blancura} · ${a.coccion.toLowerCase()}` : '—'}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right">{a && <button type="button" className="mr-3 text-sm font-semibold text-[#197348] hover:underline" onClick={() => setDetalle(l)}>Historial</button>}
              {puedeAnalizar && l.estado !== 'RECHAZADO' && <button type="button" className={secundario} onClick={() => setForm(nuevo(l.id))}><FlaskConical className="h-4 w-4" />{a ? 'Nuevo análisis' : 'Analizar'}</button>}</td>
          </tr>; })}</tbody></table></div>}
    </Tarjeta>

    <Modal abierto={!!form} titulo={`Análisis de laboratorio · ${lotes.find(l => l.id === form?.lote_produccion_id)?.codigo_lote || ''}`} descripcion="Ingresa los resultados de la muestra. El resultado final lo calcula el sistema." ancho="xl" onCerrar={() => setForm(null)}
      pie={<><button type="button" className={secundario} onClick={() => setForm(null)}>Cancelar</button><button form="form-calidad" className={boton} disabled={guardando}>{guardando ? 'Guardando...' : 'Registrar análisis'}</button></>}>
      {form && param && <form id="form-calidad" onSubmit={guardar} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {num('humedad_pct', 'Humedad (%)', 40, `Máximo ${param.humedad_max} %`)}
          {num('quebrado_pct', 'Quebrado (%)', 100, `Máximo ${param.quebrado_max} %`)}
          {num('blancura', 'Blancura', 100, `Mínimo ${param.blancura_min}`)}
          {num('impurezas_pct', 'Impurezas (%)', 100, `Máximo ${param.impurezas_max} %`)}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={etiquetaCampo}>Prueba de cocción<select className={campo} value={form.coccion} onChange={e => setForm({ ...form, coccion: e.target.value as AnalisisCalidadInput['coccion'] })}><option value="BUENA">Buena</option><option value="REGULAR">Regular</option><option value="DEFICIENTE">Deficiente</option></select></label>
          <label className={etiquetaCampo}>Calibración obtenida<input className={campo} value={form.calibracion_obtenida} onChange={e => setForm({ ...form, calibracion_obtenida: e.target.value })} placeholder="Ej.: Extra, Superior, Corriente" /></label>
        </div>
        <label className={etiquetaCampo}>Observación<textarea className={campo} rows={2} value={form.observacion} onChange={e => setForm({ ...form, observacion: e.target.value })} /></label>
        {vista && <Alerta tono={vista.r === 'APROBADO' ? 'exito' : vista.r === 'OBSERVADO' ? 'aviso' : 'error'} titulo={`Resultado previsto: ${textoCalidad(vista.r)}`}>{vista.motivos.length ? vista.motivos.join(' · ') : 'Cumple todos los parámetros de calibración.'}{vista.r === 'RECHAZADO' && ' El lote no podrá pasar a orden de despacho.'}</Alerta>}
      </form>}
    </Modal>

    <Modal abierto={!!detalle} titulo={`Historial de calidad · ${detalle?.codigo_lote || ''}`} ancho="xl" onCerrar={() => setDetalle(null)}>
      {detalle && <table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Humedad</th><th className="px-3 py-2">Quebrado</th><th className="px-3 py-2">Blancura</th><th className="px-3 py-2">Impurezas</th><th className="px-3 py-2">Cocción</th><th className="px-3 py-2">Resultado</th></tr></thead>
        <tbody className="divide-y divide-stone-100">{analisis.filter(a => a.lote_produccion_id === detalle.id).map(a => <tr key={a.id}><td className="px-3 py-2">{fechaPe(a.fecha)}</td><td className="px-3 py-2">{a.humedad_pct} %</td><td className="px-3 py-2">{a.quebrado_pct} %</td><td className="px-3 py-2">{a.blancura}</td><td className="px-3 py-2">{a.impurezas_pct} %</td><td className="px-3 py-2">{a.coccion.toLowerCase()}</td>
          <td className="px-3 py-2"><Etiqueta tono={tonoCalidad(a.resultado)}>{textoCalidad(a.resultado)}</Etiqueta>{a.motivo && <p className="mt-0.5 text-xs text-stone-500">{a.motivo}</p>}</td></tr>)}</tbody></table>}
    </Modal>

    <Modal abierto={!!formParam} titulo="Parámetros de calibración" descripcion="Límites contra los que se evalúa cada análisis. Ajústalos a la calibración pactada con los clientes." ancho="md" onCerrar={() => setFormParam(null)}
      pie={<><button type="button" className={secundario} onClick={() => setFormParam(null)}>Cancelar</button><button form="form-param" className={boton} disabled={guardando}>Guardar</button></>}>
      {formParam && <form id="form-param" onSubmit={guardarParam} className="grid gap-3 sm:grid-cols-2">
        {([['humedad_max', 'Humedad máxima (%)'], ['quebrado_max', 'Quebrado máximo (%)'], ['blancura_min', 'Blancura mínima'], ['impurezas_max', 'Impurezas máximas (%)']] as const).map(([k, t]) =>
          <label key={k} className={etiquetaCampo}>{t}<input className={campo} type="number" step="0.01" min={0} max={100} required value={formParam[k]} onChange={e => setFormParam({ ...formParam, [k]: Number(e.target.value) })} /></label>)}
      </form>}
    </Modal>
  </div>;
}
