// APO14 · Gestión de datos: respaldos (exportación JSON/CSV y pruebas de restauración trimestrales)
// y calidad de datos (duplicados, registros incompletos e inventario de datos críticos con responsable).
import React, { useEffect, useState } from 'react';
import { DatabaseBackup, Download, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Modal, Tarjeta, Vacio } from './planillaComponentes';
import { boton, cabecera, campo, descargarTexto, etiquetaCampo, fechaPe, hoy, mensajeError, secundario, tabla } from './planillaUi';
import {
  exportarTabla, guardarDatoCritico, listarDatosCriticos, listarDuplicados, listarIncompletos, listarRespaldos, registrarRespaldo, TABLAS_EXPORTABLES,
  type DatoCritico, type Duplicado, type Incompleto, type Respaldo, type TipoRespaldo,
} from '../lib/gobiernoTI';

const TIPOS: Record<TipoRespaldo, string> = { EXPORTACION_SISTEMA: 'Exportación desde el sistema', RESPALDO_SUPABASE: 'Respaldo de Supabase', PRUEBA_RESTAURACION: 'Prueba de restauración' };
const trimestre = (f: string) => `${f.slice(0, 4)}-T${Math.floor((Number(f.slice(5, 7)) - 1) / 3) + 1}`;
const aCsv = (filas: Record<string, unknown>[]) => { if (!filas.length) return ''; const cols = Object.keys(filas[0]); return '﻿' + [cols.join(','), ...filas.map(f => cols.map(c => { const v = f[c]; const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return `"${s.replaceAll('"', '""')}"`; }).join(','))].join('\n'); };

export function Respaldos({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const puede = usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_operaciones' || r === 'gerente_finanzas' || r === 'gerente_ti');
  const [lista, setLista] = useState<Respaldo[]>([]);
  const [form, setForm] = useState<{ fecha: string; tipo: TipoRespaldo; alcance: string; exitoso: boolean; verificada: boolean; observacion: string } | null>(null);
  const [exportando, setExportando] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const cargar = async () => { setCargando(true); setError(''); try { setLista(await listarRespaldos()); } catch (e) { setError(mensajeError(e)); } finally { setCargando(false); } };
  useEffect(() => { void cargar(); }, []);

  const tAct = trimestre(hoy());
  const pruebaTrim = lista.find(r => r.tipo === 'PRUEBA_RESTAURACION' && r.exitoso && r.restauracion_verificada && trimestre(r.fecha) === tAct);
  const ultimo = lista.find(r => r.tipo !== 'PRUEBA_RESTAURACION' && r.exitoso);
  const diasUltimo = ultimo ? Math.round((Date.now() - new Date(`${ultimo.fecha}T12:00:00`).getTime()) / 86400000) : null;

  async function exportar(formato: 'json' | 'csv') {
    setExportando(formato); setError('');
    const datos: Record<string, Record<string, unknown>[]> = {}; const fallos: string[] = [];
    for (const t of TABLAS_EXPORTABLES) { try { datos[t] = await exportarTabla(t); } catch { fallos.push(t); } }
    const fecha = hoy();
    if (formato === 'json') descargarTexto(`respaldo-molino-caral-${fecha}.json`, JSON.stringify({ generado: new Date().toISOString(), usuario: usuarioActual.nombre_completo, tablas: datos }, null, 1), 'application/json');
    else for (const [t, filas] of Object.entries(datos)) if (filas.length) descargarTexto(`${t}-${fecha}.csv`, aCsv(filas), 'text/csv');
    const total = Object.values(datos).reduce((s, f) => s + f.length, 0);
    try { if (puede) await registrarRespaldo({ fecha, tipo: 'EXPORTACION_SISTEMA', alcance: `${Object.keys(datos).length} tablas · ${total} registros · ${formato.toUpperCase()}`, exitoso: fallos.length === 0, verificada: false, observacion: fallos.length ? `Sin acceso a: ${fallos.join(', ')}` : '' }); }
    catch (e) { setError(mensajeError(e)); }
    setExportando(''); setMensaje(`Exportación lista: ${total} registros${fallos.length ? ` (sin acceso a ${fallos.length} tablas por tu rol)` : ''}. Guarda el archivo fuera de la planta.`); await cargar();
  }
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!form) return;
    try { await registrarRespaldo(form); setForm(null); setMensaje('Registro guardado.'); await cargar(); } catch (e) { setError(mensajeError(e)); }
  }

  return <div className="space-y-5">
    <Encabezado titulo="Respaldos y restauración" descripcion="Exporta los datos críticos y registra cada trimestre una prueba de restauración: un respaldo que nunca se probó no garantiza recuperar la información."
      acciones={<><button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Actualizar</button>{puede && <button type="button" className={secundario} onClick={() => setForm({ fecha: hoy(), tipo: 'PRUEBA_RESTAURACION', alcance: '', exitoso: true, verificada: true, observacion: '' })}><Plus className="h-4 w-4" />Registrar respaldo o prueba</button>}</>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="Último respaldo" valor={ultimo ? fechaPe(ultimo.fecha) : 'Nunca'} tono={diasUltimo === null || diasUltimo > 7 ? 'rojo' : 'verde'} detalle={diasUltimo === null ? 'Haz el primero hoy' : `Hace ${diasUltimo} días`} />
        <Indicador etiqueta={`Prueba de restauración ${tAct}`} valor={pruebaTrim ? 'Realizada' : 'Pendiente'} tono={pruebaTrim ? 'verde' : 'rojo'} detalle={pruebaTrim ? fechaPe(pruebaTrim.fecha) : 'Obligatoria cada trimestre'} />
        <Indicador etiqueta="Registros en el historial" valor={cargando ? '—' : lista.length} />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    <Tarjeta titulo="Exportar datos críticos" descripcion={`Clientes, agricultores, proveedores, lotes, calidad, pedidos, cuotas, inventario, mantenimiento y compras (${TABLAS_EXPORTABLES.length} tablas).`}>
      <div className="flex flex-wrap gap-2"><button type="button" className={boton} disabled={!!exportando} onClick={() => void exportar('json')}><DatabaseBackup className="h-4 w-4" />{exportando === 'json' ? 'Exportando...' : 'Descargar respaldo JSON'}</button>
        <button type="button" className={secundario} disabled={!!exportando} onClick={() => void exportar('csv')}><Download className="h-4 w-4" />{exportando === 'csv' ? 'Exportando...' : 'Descargar CSV por tabla'}</button></div>
      <p className="mt-2 text-xs text-stone-500">Cada exportación se registra automáticamente. El respaldo completo de la base se hace desde Supabase (Database › Backups) y se registra con el botón de arriba.</p>
    </Tarjeta>
    <Tarjeta titulo="Historial">{!lista.length ? <Vacio titulo="Sin respaldos registrados" /> : <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Tipo</th><th className="px-3 py-2">Alcance</th><th className="px-3 py-2">Resultado</th><th className="px-3 py-2">Observación</th></tr></thead>
      <tbody className="divide-y divide-stone-100">{lista.map(r => <tr key={r.id}><td className="px-3 py-2">{fechaPe(r.fecha)}</td><td className="px-3 py-2">{TIPOS[r.tipo]}</td><td className="px-3 py-2">{r.alcance}</td>
        <td className="px-3 py-2">{!r.exitoso ? <Etiqueta tono="rojo">Falló</Etiqueta> : r.restauracion_verificada ? <Etiqueta tono="verde">Restauración verificada</Etiqueta> : <Etiqueta tono="azul">Exitoso</Etiqueta>}</td><td className="px-3 py-2 text-stone-600">{r.observacion || '—'}</td></tr>)}</tbody></table></div>}</Tarjeta>
    <Modal abierto={!!form} titulo="Registrar respaldo o prueba de restauración" ancho="lg" onCerrar={() => setForm(null)} pie={<><button type="button" className={secundario} onClick={() => setForm(null)}>Cancelar</button><button form="form-resp" className={boton}>Guardar</button></>}>
      {form && <form id="form-resp" onSubmit={guardar} className="grid gap-3 sm:grid-cols-2">
        <label className={etiquetaCampo}>Tipo<select className={campo} value={form.tipo} onChange={e => setForm({ ...form, tipo: e.target.value as TipoRespaldo, verificada: e.target.value === 'PRUEBA_RESTAURACION' })}>{Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className={etiquetaCampo}>Fecha<input className={campo} type="date" max={hoy()} required value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} /></label>
        <label className={`${etiquetaCampo} sm:col-span-2`}>Alcance<input className={campo} required value={form.alcance} onChange={e => setForm({ ...form, alcance: e.target.value })} placeholder={form.tipo === 'PRUEBA_RESTAURACION' ? 'Ej.: restauración del respaldo del 01/12 en base de prueba' : 'Ej.: base completa'} /></label>
        <label className="flex items-center gap-2 rounded-xl bg-stone-50 p-3 text-sm"><input type="checkbox" checked={form.exitoso} onChange={e => setForm({ ...form, exitoso: e.target.checked })} />Terminó con éxito</label>
        {form.tipo === 'PRUEBA_RESTAURACION' && <label className="flex items-center gap-2 rounded-xl bg-stone-50 p-3 text-sm"><input type="checkbox" checked={form.verificada} onChange={e => setForm({ ...form, verificada: e.target.checked })} />Se verificó que los datos restaurados están completos</label>}
        <label className={`${etiquetaCampo} sm:col-span-2`}>Observación<textarea className={campo} rows={2} value={form.observacion} onChange={e => setForm({ ...form, observacion: e.target.value })} placeholder="Registros contados, tiempo de restauración, problemas" /></label>
      </form>}
    </Modal>
  </div>;
}

export function CalidadDatos({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const puedeEditarDatosCriticos = usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_ti');
  const [dup, setDup] = useState<Duplicado[]>([]);
  const [inc, setInc] = useState<Incompleto[]>([]);
  const [criticos, setCriticos] = useState<DatoCritico[]>([]);
  const [form, setForm] = useState<{ id: string | null; d: Omit<DatoCritico, 'id'> } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const cargar = async () => {
    setCargando(true); setError('');
    try { const [a, b, c] = await Promise.all([listarDuplicados(), listarIncompletos(), listarDatosCriticos()]); setDup(a); setInc(b); setCriticos(c); } catch (e) { setError(mensajeError(e)); } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, []);
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!form) return;
    try { await guardarDatoCritico(form.id, form.d); setForm(null); setMensaje('Dato crítico guardado.'); await cargar(); } catch (e) { setError(mensajeError(e)); }
  }
  const nuevo = (): Omit<DatoCritico, 'id'> => ({ dato: '', area: '', tabla_origen: '', responsable: '', clasificacion: 'INTERNO', frecuencia_respaldo: 'DIARIA', activo: true });

  return <div className="space-y-5">
    <Encabezado titulo="Calidad de datos" descripcion="Detecta clientes, agricultores y proveedores repetidos o con datos faltantes, y mantiene el inventario de datos críticos con su responsable."
      acciones={<button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Volver a revisar</button>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="Posibles duplicados" valor={cargando ? '—' : dup.length} tono={dup.length ? 'rojo' : 'verde'} detalle="Meta: 0" />
        <Indicador etiqueta="Registros incompletos" valor={cargando ? '—' : inc.length} tono={inc.length ? 'dorado' : 'verde'} detalle="Sin documento o contacto" />
        <Indicador etiqueta="Datos críticos inventariados" valor={cargando ? '—' : criticos.filter(c => c.activo).length} />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    <div className="grid gap-5 xl:grid-cols-2">
      <Tarjeta titulo="Posibles duplicados" descripcion="Nombres iguales al quitar tildes, mayúsculas y espacios, o mismo documento. Corrígelos en Catálogos.">
        {!dup.length ? <Vacio titulo="Sin duplicados" texto="Los maestros están limpios." /> : <div className="space-y-2">{dup.map((d, i) => <div key={i} className="rounded-2xl border border-red-200 bg-red-50/40 p-3"><p className="text-sm font-semibold">{d.maestro} · {d.criterio} <Etiqueta tono="rojo">{d.cantidad}</Etiqueta></p><p className="text-xs text-stone-600">{d.nombres}</p></div>)}</div>}
      </Tarjeta>
      <Tarjeta titulo="Registros incompletos">
        {!inc.length ? <Vacio titulo="Todo completo" /> : <div className="max-h-96 overflow-y-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Maestro</th><th className="px-3 py-2">Nombre</th><th className="px-3 py-2">Falta</th></tr></thead>
          <tbody className="divide-y divide-stone-100">{inc.map(r => <tr key={r.maestro + r.id}><td className="px-3 py-2">{r.maestro}</td><td className="px-3 py-2">{r.nombre}</td><td className="px-3 py-2"><Etiqueta tono="dorado">{r.faltantes}</Etiqueta></td></tr>)}</tbody></table></div>}
      </Tarjeta>
    </div>
    <Tarjeta titulo="Inventario de datos críticos" descripcion="Qué información es vital para el molino, dónde está y quién responde por ella." acciones={puedeEditarDatosCriticos && <button type="button" className={boton} onClick={() => setForm({ id: null, d: nuevo() })}><Plus className="h-4 w-4" />Agregar</button>}>
      {!criticos.length ? <Vacio titulo="Sin datos críticos" /> : <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Dato</th><th className="px-3 py-2">Área</th><th className="px-3 py-2">Origen</th><th className="px-3 py-2">Responsable</th><th className="px-3 py-2">Clasificación</th><th className="px-3 py-2">Respaldo</th><th className="px-3 py-2" /></tr></thead>
        <tbody className="divide-y divide-stone-100">{criticos.map(c => <tr key={c.id} className={c.activo ? '' : 'text-stone-400'}><td className="px-3 py-2 font-semibold"><ShieldCheck className="mr-1 inline h-4 w-4 text-[#197348]" />{c.dato}</td><td className="px-3 py-2">{c.area}</td><td className="px-3 py-2 text-xs">{c.tabla_origen || '—'}</td><td className="px-3 py-2">{c.responsable}</td>
          <td className="px-3 py-2"><Etiqueta tono={c.clasificacion === 'CONFIDENCIAL' ? 'rojo' : c.clasificacion === 'INTERNO' ? 'dorado' : 'gris'}>{c.clasificacion}</Etiqueta></td><td className="px-3 py-2">{c.frecuencia_respaldo.toLowerCase()}</td>
          <td className="px-3 py-2 text-right">{puedeEditarDatosCriticos && <button type="button" className="text-sm font-semibold text-[#197348] hover:underline" onClick={() => setForm({ id: c.id, d: { dato: c.dato, area: c.area, tabla_origen: c.tabla_origen || '', responsable: c.responsable, clasificacion: c.clasificacion, frecuencia_respaldo: c.frecuencia_respaldo, activo: c.activo } })}>Editar</button>}</td></tr>)}</tbody></table></div>}
    </Tarjeta>
    <Modal abierto={!!form} titulo={form?.id ? 'Editar dato crítico' : 'Nuevo dato crítico'} ancho="lg" onCerrar={() => setForm(null)} pie={<><button type="button" className={secundario} onClick={() => setForm(null)}>Cancelar</button><button form="form-dc" className={boton}>Guardar</button></>}>
      {form && <form id="form-dc" onSubmit={guardar} className="grid gap-3 sm:grid-cols-2">
        <label className={`${etiquetaCampo} sm:col-span-2`}>Dato<input className={campo} required value={form.d.dato} onChange={e => setForm({ ...form, d: { ...form.d, dato: e.target.value } })} /></label>
        <label className={etiquetaCampo}>Área<input className={campo} required value={form.d.area} onChange={e => setForm({ ...form, d: { ...form.d, area: e.target.value } })} /></label>
        <label className={etiquetaCampo}>Responsable<input className={campo} required value={form.d.responsable} onChange={e => setForm({ ...form, d: { ...form.d, responsable: e.target.value } })} /></label>
        <label className={etiquetaCampo}>Tablas de origen<input className={campo} value={form.d.tabla_origen || ''} onChange={e => setForm({ ...form, d: { ...form.d, tabla_origen: e.target.value } })} /></label>
        <label className={etiquetaCampo}>Clasificación<select className={campo} value={form.d.clasificacion} onChange={e => setForm({ ...form, d: { ...form.d, clasificacion: e.target.value as DatoCritico['clasificacion'] } })}><option value="PUBLICO">Público</option><option value="INTERNO">Interno</option><option value="CONFIDENCIAL">Confidencial</option></select></label>
        <label className={etiquetaCampo}>Frecuencia de respaldo<select className={campo} value={form.d.frecuencia_respaldo} onChange={e => setForm({ ...form, d: { ...form.d, frecuencia_respaldo: e.target.value } })}>{['DIARIA', 'SEMANAL', 'MENSUAL'].map(x => <option key={x}>{x}</option>)}</select></label>
        {form.id && <label className="flex items-center gap-2 self-end rounded-xl bg-stone-50 p-3 text-sm"><input type="checkbox" checked={form.d.activo} onChange={e => setForm({ ...form, d: { ...form.d, activo: e.target.checked } })} />Vigente</label>}
      </form>}
    </Modal>
  </div>;
}
