// Tablero de gobierno de TI (COBIT 2019): KPI y KGI de BAI04, APO14, EDM02 y BAI02 con semáforo,
// regla de escalamiento (desviación mayor al 10 % dos meses seguidos) y niveles de capacidad.
import React, { useEffect, useState } from 'react';
import { AlertOctagon, ClipboardEdit, Gauge, RefreshCw } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Modal, Tarjeta } from './planillaComponentes';
import { boton, campo, etiquetaCampo, mensajeError, mesActual, nombreMes, secundario } from './planillaUi';
import {
  guardarCapacidad, guardarKpiManual, listarKpiManual, NOMBRE_PROCESO, tableroCobit,
  type CapacidadProceso, type CodigoKpiManual, type KpiCobit, type KpiManual, type ProcesoCobit, type TableroCobit as Tablero,
} from '../lib/gobiernoTI';

const COLOR = { VERDE: 'bg-emerald-500', AMARILLO: 'bg-amber-400', ROJO: 'bg-red-500', SIN_DATO: 'bg-stone-300' } as const;
const TEXTO = { VERDE: 'Cumple', AMARILLO: 'Desviación leve', ROJO: 'Fuera de meta', SIN_DATO: 'Sin dato' } as const;
const PROCESOS: ProcesoCobit[] = ['BAI04', 'APO14', 'EDM02', 'BAI02'];
const MANUALES: { codigo: CodigoKpiManual; texto: string; ayuda: string }[] = [
  { codigo: 'LB_HORAS_PARADA', texto: 'Línea base de horas de parada al mes', ayuda: 'Promedio antes del plan preventivo. La meta es bajarla 30 %.' },
  { codigo: 'LB_HORAS_MANUALES', texto: 'Línea base de horas de trabajo manual al mes', ayuda: 'Horas que tomaban los registros en papel o Excel.' },
  { codigo: 'HORAS_MANUALES', texto: 'Horas de trabajo manual de este mes', ayuda: 'Medición del mes con el sistema en uso.' },
  { codigo: 'REQ_TOTAL', texto: 'Requisitos del negocio identificados', ayuda: 'Total de requisitos levantados con las áreas (BAI02).' },
  { codigo: 'REQ_CUBIERTOS', texto: 'Requisitos cubiertos por el sistema', ayuda: 'Requisitos ya implementados y aceptados.' },
];
const fmt = (k: KpiCobit, v: number | null) => v === null || v === undefined ? '—' : `${Number(v).toLocaleString('es-PE', { maximumFractionDigits: 1 })}${k.unidad === '%' ? ' %' : k.unidad === 'h' ? ' h' : ''}`;

export function TableroCobit({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const roles = usuarioActual.roles;
  const esGG = roles.includes('gerente_general');
  const puedeTI = roles.includes('gerente_ti');
  const puedeKpi = esGG || puedeTI || roles.includes('gerente_operaciones');
  const [mes, setMes] = useState(mesActual());
  const [datos, setDatos] = useState<Tablero | null>(null);
  const [manuales, setManuales] = useState<KpiManual[]>([]);
  const [formKpi, setFormKpi] = useState<Record<string, string> | null>(null);
  const [formCap, setFormCap] = useState<(CapacidadProceso & { evaluador: string; revisor: string; evidencia: string }) | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  const cargar = async () => {
    setCargando(true); setError('');
    try { const [t, m] = await Promise.all([tableroCobit(mes), listarKpiManual()]); setDatos(t); setManuales(m); } catch (e) { setError(mensajeError(e)); } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, [mes]);

  const kpis = datos?.kpis || [];
  const escalar = kpis.filter(k => k.escalar);
  const cumplen = kpis.filter(k => k.semaforo === 'VERDE').length;
  const conDato = kpis.filter(k => k.semaforo !== 'SIN_DATO').length;
  const vigente = (c: CodigoKpiManual) => manuales.filter(x => x.codigo === c && x.mes.slice(0, 7) <= mes).sort((a, b) => b.mes.localeCompare(a.mes))[0];

  async function guardarKpis(e: React.FormEvent) {
    e.preventDefault(); if (!formKpi) return;
    try {
      for (const m of MANUALES) if (formKpi[m.codigo] !== '' && formKpi[m.codigo] !== undefined && Number(formKpi[m.codigo]) !== Number(manuales.find(x => x.codigo === m.codigo && x.mes.slice(0, 7) === mes)?.valor ?? NaN))
        await guardarKpiManual(mes, m.codigo, Number(formKpi[m.codigo]), '');
      setFormKpi(null); setMensaje('Indicadores manuales guardados.'); await cargar();
    } catch (e) { setError(mensajeError(e)); }
  }
  async function guardarCap(e: React.FormEvent) {
    e.preventDefault(); if (!formCap) return;
    try { await guardarCapacidad(formCap); setFormCap(null); setMensaje('Nivel de capacidad actualizado.'); await cargar(); } catch (e) { setError(mensajeError(e)); }
  }

  return <div className="space-y-5">
    <Encabezado titulo="Tablero de gobierno de TI" descripcion="Indicadores COBIT 2019 que revisa la gerencia en la reunión mensual. Un indicador se escala cuando se desvía más de 10 % de su meta dos meses seguidos."
      acciones={<><input type="month" aria-label="Mes" className={`${campo} !mt-0 w-40`} value={mes} onChange={e => e.target.value && setMes(e.target.value)} />
        <button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando}><RefreshCw className="h-4 w-4" />Actualizar</button>
        {puedeKpi && <button type="button" className={boton} onClick={() => setFormKpi(Object.fromEntries(MANUALES.map(m => [m.codigo, String(manuales.find(x => x.codigo === m.codigo && x.mes.slice(0, 7) === mes)?.valor ?? '')])))}><ClipboardEdit className="h-4 w-4" />Datos del mes</button>}</>}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador etiqueta="Indicadores en meta" valor={cargando ? '—' : `${cumplen} de ${conDato}`} tono={conDato && cumplen === conDato ? 'verde' : 'dorado'} detalle={`${kpis.length - conDato} sin dato`} />
        <Indicador etiqueta="Por escalar" valor={cargando ? '—' : escalar.length} tono={escalar.length ? 'rojo' : 'verde'} detalle="Desviación > 10 % dos meses" />
        <Indicador etiqueta="Acuerdos pendientes" valor={datos?.acuerdos.pendientes ?? '—'} detalle={`${datos?.acuerdos.vencidos ?? 0} con plazo vencido`} tono={datos?.acuerdos.vencidos ? 'rojo' : 'neutro'} />
        <Indicador etiqueta="Periodo" valor={nombreMes(mes).replace(/^./, c => c.toUpperCase())} />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    {escalar.length > 0 && <Alerta tono="error" titulo="Escalar a la gerencia general">{escalar.map(k => `${k.proceso} · ${k.nombre}: ${fmt(k, k.valor)} frente a la meta ${fmt(k, k.meta)}`).join(' · ')}. Registra el acuerdo correctivo en las actas.</Alerta>}

    <div className="grid gap-5 lg:grid-cols-2">{PROCESOS.map(p => { const lista = kpis.filter(k => k.proceso === p); const cap = datos?.capacidad.find(c => c.proceso === p);
      return <Tarjeta key={p} titulo={NOMBRE_PROCESO[p]} acciones={cap && <button type="button" disabled={!esGG && !puedeTI} onClick={() => setFormCap({ ...cap, evaluador: cap.evaluador || '', revisor: cap.revisor || '', evidencia: cap.evidencia || '' })} className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF3EC] px-3 py-1 text-xs font-bold text-[#197348] enabled:hover:bg-emerald-100"><Gauge className="h-3.5 w-3.5" />Capacidad {cap.nivel_actual} / meta {cap.nivel_meta}</button>}>
        <div className="space-y-3">{lista.map(k => <div key={k.codigo} className="flex items-start gap-3 rounded-2xl border border-stone-200 p-3">
          <span className={`mt-1 h-3.5 w-3.5 shrink-0 rounded-full ${COLOR[k.semaforo]}`} title={TEXTO[k.semaforo]} />
          <div className="min-w-0 flex-1"><p className="font-semibold text-stone-900">{k.nombre}</p>
            <p className="text-xs text-stone-500">Meta {k.sentido === 'MAYOR' ? '≥' : '≤'} {fmt(k, k.meta)} · mes anterior {fmt(k, k.valor_anterior)}{k.desviacion ? ` · desviación ${k.desviacion} %` : ''}</p></div>
          <div className="text-right"><p className="text-lg font-bold">{fmt(k, k.valor)}</p>{k.escalar ? <Etiqueta tono="rojo"><AlertOctagon className="mr-1 h-3 w-3" />Escalar</Etiqueta> : <Etiqueta tono={k.semaforo === 'VERDE' ? 'verde' : k.semaforo === 'AMARILLO' ? 'dorado' : k.semaforo === 'ROJO' ? 'rojo' : 'gris'}>{TEXTO[k.semaforo]}</Etiqueta>}</div>
        </div>)}</div>
        {cap && <div className="mt-3"><div className="flex h-2 gap-1">{[1, 2, 3, 4, 5].map(n => <div key={n} className={`flex-1 rounded-full ${n <= cap.nivel_actual ? 'bg-[#197348]' : n <= cap.nivel_meta ? 'bg-amber-200' : 'bg-stone-100'}`} />)}</div>
          <p className="mt-1 text-xs text-stone-500">Nivel de capacidad (0-5). Verde: alcanzado · ámbar: brecha hasta la meta. {cap.evidencia}</p></div>}
      </Tarjeta>; })}</div>

    <Modal abierto={!!formKpi} titulo={`Datos manuales · ${nombreMes(mes)}`} descripcion="Valores que el sistema no puede medir solo. Las líneas base se mantienen hasta que registres una nueva." ancho="lg" onCerrar={() => setFormKpi(null)}
      pie={<><button type="button" className={secundario} onClick={() => setFormKpi(null)}>Cancelar</button><button form="form-kpi" className={boton}>Guardar</button></>}>
      {formKpi && <form id="form-kpi" onSubmit={guardarKpis} className="space-y-3">{MANUALES.map(m => { const v = vigente(m.codigo); return <label key={m.codigo} className={etiquetaCampo}>{m.texto}
        <input className={campo} type="number" min={0} step="0.01" value={formKpi[m.codigo]} placeholder={v ? `Vigente: ${v.valor} (desde ${nombreMes(v.mes.slice(0, 7))})` : 'Sin registrar'} onChange={e => setFormKpi({ ...formKpi, [m.codigo]: e.target.value })} />
        <span className="mt-1 block text-xs font-normal text-stone-500">{m.ayuda}</span></label>; })}</form>}
    </Modal>

    <Modal abierto={!!formCap} titulo={formCap ? `Nivel de capacidad · ${NOMBRE_PROCESO[formCap.proceso]}` : ''} descripcion="Escala COBIT 2019: 0 incompleto · 1 inicial · 2 gestionado · 3 definido · 4 cuantitativo · 5 optimizado." ancho="md" onCerrar={() => setFormCap(null)}
      pie={<><button type="button" className={secundario} onClick={() => setFormCap(null)}>Cancelar</button><button form="form-cap" className={boton}>Guardar evaluación</button></>}>
      {formCap && <form id="form-cap" onSubmit={guardarCap} className="grid gap-3 sm:grid-cols-2">
        <label className={etiquetaCampo}>Nivel actual<select className={campo} value={formCap.nivel_actual} onChange={e => setFormCap({ ...formCap, nivel_actual: Number(e.target.value) })}>{[0, 1, 2, 3, 4, 5].map(n => <option key={n}>{n}</option>)}</select></label>
        <label className={etiquetaCampo}>Nivel meta<select className={campo} value={formCap.nivel_meta} onChange={e => setFormCap({ ...formCap, nivel_meta: Number(e.target.value) })}>{[0, 1, 2, 3, 4, 5].map(n => <option key={n}>{n}</option>)}</select></label>
        <label className={etiquetaCampo}>Evaluador<input className={campo} value={formCap.evaluador} onChange={e => setFormCap({ ...formCap, evaluador: e.target.value })} /></label>
        <label className={etiquetaCampo}>Revisor<input className={campo} value={formCap.revisor} onChange={e => setFormCap({ ...formCap, revisor: e.target.value })} /></label>
        <label className={`${etiquetaCampo} sm:col-span-2`}>Evidencia<textarea className={campo} rows={3} required minLength={5} value={formCap.evidencia} onChange={e => setFormCap({ ...formCap, evidencia: e.target.value })} placeholder="Ej.: plan preventivo documentado y ejecutado 3 meses seguidos con registros en el sistema" /></label>
      </form>}
    </Modal>
  </div>;
}
