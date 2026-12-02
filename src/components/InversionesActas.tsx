// EDM02 · Cartera de inversiones de TI con caso de negocio, beneficio real y revisión trimestral,
// y actas de la reunión mensual de gobierno con acuerdos, responsables y plazos vinculados a KPI.
import React, { useEffect, useState } from 'react';
import { CalendarCheck, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, FilaImporte, Indicador, Modal, Tarjeta, Vacio, useDialogos } from './planillaComponentes';
import { abrirImpresion, boton, campo, esc, etiquetaCampo, fechaPe, hoy, mensajeError, secundario, soles } from './planillaUi';
import {
  cambiarEstadoAcuerdo, crearActa, guardarInversion, listarActas, listarInversiones, NOMBRE_PROCESO, revisarInversion,
  type AcuerdoActa, type AcuerdoInput, type ActaReunion, type EstadoInversion, type InversionInput, type InversionTI,
} from '../lib/gobiernoTI';
import { EMPRESA } from '../config/empresa';

const ESTADOS: { id: EstadoInversion; texto: string; tono: 'gris' | 'azul' | 'dorado' | 'verde' | 'rojo' }[] = [
  { id: 'PROPUESTA', texto: 'Propuesta', tono: 'gris' }, { id: 'APROBADA', texto: 'Aprobada', tono: 'azul' }, { id: 'EN_EJECUCION', texto: 'En ejecución', tono: 'dorado' },
  { id: 'CERRADA', texto: 'Cerrada', tono: 'verde' }, { id: 'DESCARTADA', texto: 'Descartada', tono: 'rojo' },
];
const diasDesde = (f: string | null) => f ? Math.round((Date.now() - new Date(`${f.slice(0, 10)}T12:00:00`).getTime()) / 86400000) : null;
export const KPI_CODIGOS = ['HORAS_PARADA', 'PREVENTIVO_A_TIEMPO', 'CUMPLIMIENTO_PLAN', 'DATOS_COMPLETOS', 'DUPLICADOS', 'RESTAURACION_VERIFICADA', 'INVERSIONES_CON_CASO', 'REDUCCION_HORAS_MANUALES', 'REQUISITOS_CUBIERTOS'];

export function InversionesTI({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const esGG = usuarioActual.roles.includes('gerente_general');
  const puedeAdministrar = esGG || usuarioActual.roles.includes('gerente_ti');
  const { dialogos, solicitar } = useDialogos();
  const [lista, setLista] = useState<InversionTI[]>([]);
  const [form, setForm] = useState<{ id: string | null; d: InversionInput } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const cargar = async () => { setCargando(true); setError(''); try { setLista(await listarInversiones()); } catch (e) { setError(mensajeError(e)); } finally { setCargando(false); } };
  useEffect(() => { void cargar(); }, []);

  const vigentes = lista.filter(i => i.estado !== 'DESCARTADA');
  const conCaso = vigentes.filter(i => (i.caso_negocio || '').trim().length >= 20);
  const porRevisar = lista.filter(i => ['APROBADA', 'EN_EJECUCION'].includes(i.estado) && (diasDesde(i.ultima_revision || i.caso_aprobado_en) ?? 999) > 90);
  const cerradas = lista.filter(i => i.estado === 'CERRADA');
  const logro = cerradas.length ? Math.round(cerradas.reduce((s, i) => s + (Number(i.beneficio_estimado) ? Number(i.beneficio_real || 0) / Number(i.beneficio_estimado) : 0), 0) / cerradas.length * 100) : null;

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!form) return;
    try { await guardarInversion(form.id, form.d); setForm(null); setMensaje('Inversión guardada.'); await cargar(); } catch (e) { setError(mensajeError(e)); }
  }
  async function revisar(i: InversionTI) {
    const v = await solicitar({ titulo: `Revisión trimestral · ${i.nombre}`, descripcion: '¿Se están obteniendo los beneficios esperados? Anota la conclusión y las acciones.', campos: [{ nombre: 'nota', etiqueta: 'Conclusión', tipo: 'textarea', requerido: true }], textoConfirmar: 'Registrar revisión' });
    if (!v) return;
    try { await revisarInversion(i.id, v.nota); setMensaje('Revisión registrada.'); await cargar(); } catch (e) { setError(mensajeError(e)); }
  }
  const abrir = (i?: InversionTI) => setForm(i ? { id: i.id, d: { nombre: i.nombre, proceso: i.proceso, caso_negocio: i.caso_negocio || '', costo_estimado: Number(i.costo_estimado), beneficio_estimado: Number(i.beneficio_estimado), costo_real: i.costo_real, beneficio_real: i.beneficio_real, estado: i.estado } }
    : { id: null, d: { nombre: '', proceso: 'BAI04', caso_negocio: '', costo_estimado: 0, beneficio_estimado: 0, costo_real: null, beneficio_real: null, estado: 'PROPUESTA' } });
  const sinCaso = form && form.d.estado !== 'PROPUESTA' && form.d.estado !== 'DESCARTADA' && form.d.caso_negocio.trim().length < 20;

  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Cartera de inversiones de TI" descripcion="Cada inversión necesita un caso de negocio antes de aprobarse. Se revisa cada trimestre y al cerrarla se compara el beneficio real con el estimado (EDM02)."
      acciones={<><button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Actualizar</button>{puedeAdministrar && <button type="button" className={boton} onClick={() => abrir()}><Plus className="h-4 w-4" />Nueva inversión</button>}</>}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador etiqueta="Inversiones vigentes" valor={cargando ? '—' : vigentes.length} detalle={soles(vigentes.reduce((s, i) => s + Number(i.costo_estimado), 0))} />
        <Indicador etiqueta="Con caso de negocio" valor={vigentes.length ? `${Math.round(conCaso.length / vigentes.length * 100)} %` : '—'} tono={conCaso.length === vigentes.length ? 'verde' : 'rojo'} detalle="Meta 100 %" />
        <Indicador etiqueta="Revisión pendiente" valor={cargando ? '—' : porRevisar.length} tono={porRevisar.length ? 'dorado' : 'neutro'} detalle="Más de 90 días sin revisar" />
        <Indicador etiqueta="Beneficio logrado" valor={logro === null ? '—' : `${logro} %`} detalle="Real / estimado en cerradas" tono={logro === null ? 'neutro' : logro >= 80 ? 'verde' : 'dorado'} />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    {cargando ? <p className="py-8 text-sm text-stone-500">Cargando...</p> : !lista.length ? <Vacio titulo="Sin inversiones registradas" texto="Registra proyectos como el módulo de mantenimiento, el respaldo en la nube o los equipos de laboratorio." /> :
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{lista.map(i => { const e = ESTADOS.find(x => x.id === i.estado)!; const roi = Number(i.costo_estimado) ? Math.round((Number(i.beneficio_estimado) - Number(i.costo_estimado)) / Number(i.costo_estimado) * 100) : null;
        return <div key={i.id} className="flex flex-col rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-2"><p className="font-bold text-stone-900">{i.nombre}</p><Etiqueta tono={e.tono}>{e.texto}</Etiqueta></div>
          <p className="text-xs text-stone-500">{NOMBRE_PROCESO[i.proceso]}</p>
          <p className="mt-2 line-clamp-3 text-sm text-stone-600">{i.caso_negocio || <span className="text-red-700">Sin caso de negocio</span>}</p>
          <div className="mt-3"><FilaImporte etiqueta="Costo estimado" valor={soles(i.costo_estimado)} /><FilaImporte etiqueta="Beneficio estimado" valor={`${soles(i.beneficio_estimado)}${roi !== null ? ` (ROI ${roi} %)` : ''}`} />
            {i.beneficio_real !== null && <FilaImporte etiqueta="Beneficio real" valor={soles(i.beneficio_real)} fuerte />}</div>
          <p className="mt-2 text-xs text-stone-500">{i.ultima_revision ? `Última revisión ${fechaPe(i.ultima_revision)}: ${i.nota_revision}` : 'Sin revisiones'}</p>
          {puedeAdministrar && !['CERRADA', 'DESCARTADA'].includes(i.estado) && <div className="mt-auto flex gap-2 pt-3"><button type="button" className={secundario} onClick={() => abrir(i)}>Editar</button>{esGG && i.estado !== 'PROPUESTA' && <button type="button" className={secundario} onClick={() => void revisar(i)}><CalendarCheck className="h-4 w-4" />Revisar</button>}</div>}
        </div>; })}</div>}

    <Modal abierto={!!form} titulo={form?.id ? 'Editar inversión' : 'Nueva inversión de TI'} ancho="xl" onCerrar={() => setForm(null)}
      pie={<><button type="button" className={secundario} onClick={() => setForm(null)}>Cancelar</button><button form="form-inv" className={boton} disabled={!!sinCaso}>Guardar</button></>}>
      {form && <form id="form-inv" onSubmit={guardar} className="grid gap-3 sm:grid-cols-2">
        <label className={`${etiquetaCampo} sm:col-span-2`}>Nombre<input className={campo} required minLength={3} maxLength={150} value={form.d.nombre} onChange={e => setForm({ ...form, d: { ...form.d, nombre: e.target.value } })} /></label>
        <label className={etiquetaCampo}>Proceso COBIT<select className={campo} value={form.d.proceso} onChange={e => setForm({ ...form, d: { ...form.d, proceso: e.target.value as InversionInput['proceso'] } })}>{(['BAI04', 'APO14', 'EDM02', 'BAI02', 'OTRO'] as const).map(p => <option key={p} value={p}>{NOMBRE_PROCESO[p]}</option>)}</select></label>
        <label className={etiquetaCampo}>Estado<select className={campo} value={form.d.estado} onChange={e => setForm({ ...form, d: { ...form.d, estado: e.target.value as EstadoInversion } })}>{ESTADOS.map(x => <option key={x.id} value={x.id}>{x.texto}</option>)}</select></label>
        <label className={`${etiquetaCampo} sm:col-span-2`}>Caso de negocio<textarea className={campo} rows={4} value={form.d.caso_negocio} onChange={e => setForm({ ...form, d: { ...form.d, caso_negocio: e.target.value } })} placeholder="Problema que resuelve, beneficio esperado medible y cómo se medirá. Ej.: reducir 30 % las horas de parada con un plan preventivo." />
          <span className="mt-1 block text-xs font-normal text-stone-500">{form.d.caso_negocio.trim().length} caracteres · mínimo 20 para aprobar.</span></label>
        {sinCaso && <div className="sm:col-span-2"><Alerta tono="aviso">No se puede aprobar ni ejecutar una inversión sin caso de negocio.</Alerta></div>}
        <label className={etiquetaCampo}>Costo estimado (S/)<input className={campo} type="number" min={0} step="0.01" value={form.d.costo_estimado} onChange={e => setForm({ ...form, d: { ...form.d, costo_estimado: Number(e.target.value) } })} /></label>
        <label className={etiquetaCampo}>Beneficio estimado (S/)<input className={campo} type="number" min={0} step="0.01" value={form.d.beneficio_estimado} onChange={e => setForm({ ...form, d: { ...form.d, beneficio_estimado: Number(e.target.value) } })} /></label>
        {form.id && <><label className={etiquetaCampo}>Costo real (S/)<input className={campo} type="number" min={0} step="0.01" value={form.d.costo_real ?? ''} onChange={e => setForm({ ...form, d: { ...form.d, costo_real: e.target.value === '' ? null : Number(e.target.value) } })} /></label>
          <label className={etiquetaCampo}>Beneficio real (S/)<input className={campo} type="number" min={0} step="0.01" required={form.d.estado === 'CERRADA'} value={form.d.beneficio_real ?? ''} onChange={e => setForm({ ...form, d: { ...form.d, beneficio_real: e.target.value === '' ? null : Number(e.target.value) } })} /></label></>}
      </form>}
    </Modal>
  </div>;
}

export function ActasReunion({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const puede = usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_operaciones' || r === 'gerente_finanzas' || r === 'gerente_ti');
  const { dialogos, solicitar } = useDialogos();
  const [actas, setActas] = useState<ActaReunion[]>([]);
  const [acuerdos, setAcuerdos] = useState<AcuerdoActa[]>([]);
  const [form, setForm] = useState<{ fecha: string; asistentes: string; temas: string; acuerdos: AcuerdoInput[] } | null>(null);
  const [ver, setVer] = useState<ActaReunion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const cargar = async () => { setCargando(true); setError(''); try { const r = await listarActas(); setActas(r.actas); setAcuerdos(r.acuerdos); } catch (e) { setError(mensajeError(e)); } finally { setCargando(false); } };
  useEffect(() => { void cargar(); }, []);
  const d = hoy();
  const pendientes = acuerdos.filter(a => a.estado !== 'CUMPLIDO');
  const vencidos = pendientes.filter(a => a.plazo < d);

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!form) return;
    try { await crearActa(form.fecha, form.asistentes, form.temas, form.acuerdos.filter(a => a.acuerdo.trim())); setForm(null); setMensaje('Acta registrada.'); await cargar(); } catch (e) { setError(mensajeError(e)); }
  }
  async function cerrar(a: AcuerdoActa) {
    const v = await solicitar({ titulo: 'Actualizar acuerdo', descripcion: a.acuerdo, campos: [
      { nombre: 'estado', etiqueta: 'Estado', tipo: 'select', opciones: [['CUMPLIDO', 'Cumplido'], ['VENCIDO_REPROGRAMADO', 'Reprogramar plazo']] },
      { nombre: 'plazo', etiqueta: 'Nuevo plazo (solo si se reprograma)', tipo: 'date', valor: a.plazo }], textoConfirmar: 'Guardar' });
    if (!v) return;
    try { await cambiarEstadoAcuerdo(a.id, v.estado as AcuerdoActa['estado'], v.estado === 'VENCIDO_REPROGRAMADO' ? v.plazo : undefined); setMensaje('Acuerdo actualizado.'); await cargar(); } catch (e) { setError(mensajeError(e)); }
  }
  const imprimir = (acta: ActaReunion) => {
    const ac = acuerdos.filter(a => a.acta_id === acta.id);
    abrirImpresion(`Acta ${acta.fecha}`, `<h1>Acta de reunión de gobierno de TI</h1><p>${esc(EMPRESA.razonSocial)} · ${fechaPe(acta.fecha)}</p><h2>Asistentes</h2><p>${esc(acta.asistentes)}</p><h2>Temas tratados</h2><p>${esc(acta.temas).replace(/\n/g, '<br>')}</p>
      <h2>Acuerdos</h2><table><tr><th>Acuerdo</th><th>Responsable</th><th>Plazo</th><th>KPI</th><th>Estado</th></tr>${ac.map(a => `<tr><td>${esc(a.acuerdo)}</td><td>${esc(a.responsable)}</td><td>${fechaPe(a.plazo)}</td><td>${esc(a.kpi_codigo || '—')}</td><td>${esc(a.estado)}</td></tr>`).join('')}</table>
      <div class="firmas"><div>Gerente general</div><div>Gerente de operaciones</div><div>Gerente de finanzas</div></div>`);
  };
  const tonoAcuerdo = (a: AcuerdoActa) => a.estado === 'CUMPLIDO' ? 'verde' : a.plazo < d ? 'rojo' : 'dorado';

  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Actas de la reunión mensual" descripcion="Registro de la reunión de gobierno: qué se acordó, quién lo hace, para cuándo y qué indicador busca mejorar."
      acciones={<><button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Actualizar</button>{puede && <button type="button" className={boton} onClick={() => setForm({ fecha: d, asistentes: '', temas: 'Revisión del tablero COBIT del mes', acuerdos: [{ acuerdo: '', responsable: '', plazo: d, kpi_codigo: '' }] })}><Plus className="h-4 w-4" />Nueva acta</button>}</>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="Actas registradas" valor={cargando ? '—' : actas.length} detalle={actas[0] ? `Última: ${fechaPe(actas[0].fecha)}` : undefined} />
        <Indicador etiqueta="Acuerdos pendientes" valor={cargando ? '—' : pendientes.length} tono={pendientes.length ? 'dorado' : 'verde'} />
        <Indicador etiqueta="Con plazo vencido" valor={cargando ? '—' : vencidos.length} tono={vencidos.length ? 'rojo' : 'verde'} />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    <div className="grid gap-5 xl:grid-cols-3">
      <Tarjeta titulo="Seguimiento de acuerdos" className="xl:col-span-2">{!pendientes.length ? <Vacio titulo="No hay acuerdos pendientes" /> : <div className="space-y-2">{pendientes.map(a => <div key={a.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-stone-200 p-3">
        <div className="min-w-0 flex-1"><p className="font-semibold">{a.acuerdo}</p><p className="text-xs text-stone-500">{a.responsable} · plazo {fechaPe(a.plazo)}{a.kpi_codigo ? ` · KPI ${a.kpi_codigo}` : ''}</p></div>
        <Etiqueta tono={tonoAcuerdo(a)}>{a.plazo < d ? 'Vencido' : 'En plazo'}</Etiqueta>{puede && <button type="button" className={secundario} onClick={() => void cerrar(a)}>Actualizar</button>}</div>)}</div>}</Tarjeta>
      <Tarjeta titulo="Actas">{!actas.length ? <Vacio titulo="Sin actas" /> : <div className="space-y-2">{actas.map(a => <button key={a.id} type="button" onClick={() => setVer(a)} className="block w-full rounded-2xl border border-stone-200 p-3 text-left hover:border-[#197348]">
        <p className="font-semibold">{fechaPe(a.fecha)}</p><p className="truncate text-xs text-stone-500">{a.asistentes}</p><p className="text-xs text-stone-500">{acuerdos.filter(x => x.acta_id === a.id).length} acuerdos</p></button>)}</div>}</Tarjeta>
    </div>

    <Modal abierto={!!ver} titulo={ver ? `Acta del ${fechaPe(ver.fecha)}` : ''} descripcion={ver?.asistentes} ancho="xl" onCerrar={() => setVer(null)} pie={ver && <button type="button" className={boton} onClick={() => imprimir(ver)}>Imprimir / PDF</button>}>
      {ver && <div className="space-y-3"><p className="whitespace-pre-line text-sm text-stone-700">{ver.temas}</p>{acuerdos.filter(a => a.acta_id === ver.id).map(a => <div key={a.id} className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 p-3 text-sm"><span><b>{a.acuerdo}</b> · {a.responsable} · {fechaPe(a.plazo)}</span><Etiqueta tono={tonoAcuerdo(a)}>{a.estado === 'CUMPLIDO' ? 'Cumplido' : 'Pendiente'}</Etiqueta></div>)}</div>}
    </Modal>
    <Modal abierto={!!form} titulo="Nueva acta de reunión" ancho="xl" onCerrar={() => setForm(null)} pie={<><button type="button" className={secundario} onClick={() => setForm(null)}>Cancelar</button><button form="form-acta" className={boton}>Guardar acta</button></>}>
      {form && <form id="form-acta" onSubmit={guardar} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[180px_1fr]"><label className={etiquetaCampo}>Fecha<input className={campo} type="date" required value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} /></label>
          <label className={etiquetaCampo}>Asistentes<input className={campo} required minLength={3} value={form.asistentes} onChange={e => setForm({ ...form, asistentes: e.target.value })} placeholder="Gerente general, gerente de operaciones, gerente de finanzas" /></label></div>
        <label className={etiquetaCampo}>Temas tratados<textarea className={campo} rows={3} required value={form.temas} onChange={e => setForm({ ...form, temas: e.target.value })} /></label>
        <div className="flex items-center justify-between"><p className="text-sm font-semibold text-stone-700">Acuerdos</p><button type="button" className="text-sm font-semibold text-[#197348] hover:underline" onClick={() => setForm({ ...form, acuerdos: [...form.acuerdos, { acuerdo: '', responsable: '', plazo: form.fecha, kpi_codigo: '' }] })}>+ Agregar acuerdo</button></div>
        {form.acuerdos.map((a, i) => { const set = (c: Partial<AcuerdoInput>) => setForm({ ...form, acuerdos: form.acuerdos.map((x, j) => j === i ? { ...x, ...c } : x) });
          return <div key={i} className="grid gap-2 rounded-xl border border-stone-200 p-2 sm:grid-cols-[2fr_1fr_140px_1fr_36px]">
            <input aria-label="Acuerdo" className={`${campo} !mt-0`} placeholder="Acuerdo" value={a.acuerdo} onChange={e => set({ acuerdo: e.target.value })} />
            <input aria-label="Responsable" className={`${campo} !mt-0`} placeholder="Responsable" required={!!a.acuerdo} value={a.responsable} onChange={e => set({ responsable: e.target.value })} />
            <input aria-label="Plazo" className={`${campo} !mt-0`} type="date" required value={a.plazo} onChange={e => set({ plazo: e.target.value })} />
            <select aria-label="KPI vinculado" className={`${campo} !mt-0`} value={a.kpi_codigo} onChange={e => set({ kpi_codigo: e.target.value })}><option value="">Sin KPI</option>{KPI_CODIGOS.map(k => <option key={k}>{k}</option>)}</select>
            <button type="button" aria-label="Quitar" className="rounded-lg p-2 text-stone-400 hover:bg-red-50 hover:text-red-700" onClick={() => setForm({ ...form, acuerdos: form.acuerdos.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button></div>; })}
      </form>}
    </Modal>
  </div>;
}
