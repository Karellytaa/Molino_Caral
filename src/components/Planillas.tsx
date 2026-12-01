import React, { useEffect, useState } from 'react';
import { RefreshCw, Search, Users, Wallet, ClipboardList } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import type { ColaboradorPlanilla, ContratoPlanilla, ContratoPlanillaInput } from '../types/planillas';
import { cerrarContrato, listarPlanillas, registrarContrato, corregirAFP } from '../lib/planillas';
import { formatearSoles } from '../utils/erpRules';
import { PlanillaAsistencia } from './PlanillaAsistencia';
import { PlanillaMensual } from './PlanillaMensual';
import { PlanillaLiquidacion } from './PlanillaLiquidacion';
import { PlanillaAutomatica } from './PlanillaAutomatica';
import { PlanillaBeneficios } from './PlanillaBeneficios';
import { AFP_PLANILLA } from '../types/planillas';
import { EMPRESA, NOMBRE_REGIMEN, REGLAS_REGIMEN } from '../config/empresa';

const campo = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900';
const panel = 'rounded-2xl border border-stone-200 bg-white p-5 shadow-sm';
const boton = 'rounded-xl bg-[#197348] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secundario = 'rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-700 disabled:opacity-50';
const hoy = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(new Date());
const fecha = (d: string | null) => d ? d.split('-').reverse().join('/') : 'Sin fecha de fin';
const vigente = (c: ContratoPlanilla, d: string) => c.fecha_inicio <= d && (!c.fecha_fin || c.fecha_fin >= d);
function nuevo(id: string): ContratoPlanillaInput {
  return { colaborador_id: id, fecha_inicio: hoy(), fecha_fin: null, tipo_contrato: 'INDETERMINADO', regimen_laboral: EMPRESA.regimenLaboral, sueldo_basico: 0, horas_semanales: 48, regimen_pensionario: 'ONP', afp: null, asignacion_familiar: false };
}

const PlanillaContratos: React.FC<{ usuarioActual: PerfilUsuario }> = ({ usuarioActual }) => {
  const [personal, setPersonal] = useState<ColaboradorPlanilla[]>([]);
  const [contratos, setContratos] = useState<ContratoPlanilla[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [seleccion, setSeleccion] = useState('');
  const [form, setForm] = useState<ContratoPlanillaInput | null>(null);
  const [correccion,setCorreccion]=useState<{id:string;afp:string}|null>(null);
  const [cierre, setCierre] = useState<{ id: string; fecha: string } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const permitido = usuarioActual.activo && usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas');
  const cargar = async () => {
    setCargando(true); setError('');
    try { const d = await listarPlanillas(); setPersonal(d.personal); setContratos(d.contratos); }
    catch (e) { setPersonal([]); setContratos([]); setError(e instanceof Error ? e.message : 'No se pudo cargar Planillas.'); }
    finally { setCargando(false); }
  };
  useEffect(() => { if (permitido) void cargar(); }, [usuarioActual.id, permitido]);
  const d = hoy();
  const actuales = contratos.filter(c => vigente(c, d));
  const persona = personal.find(p => p.id === seleccion);
  const historial = contratos.filter(c => c.colaborador_id === seleccion);
  const cambiar = <K extends keyof ContratoPlanillaInput,>(k: K, v: ContratoPlanillaInput[K]) => setForm(f => f ? { ...f, [k]: v } : f);
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!form || guardando) return;
    setGuardando(true); setError(''); setMensaje('');
    try { await registrarContrato(form); setForm(null); setMensaje('Contrato registrado correctamente.'); await cargar(); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo registrar.'); }
    finally { setGuardando(false); }
  }
  async function guardarCorreccion(e:React.FormEvent) {
    e.preventDefault();if(!correccion||guardando)return;
    setGuardando(true);setError('');setMensaje('');
    try {await corregirAFP(correccion.id,correccion.afp);setCorreccion(null);setMensaje('AFP corregida. Revisa los borradores mensuales afectados.');await cargar();}
    catch(e){setError(e instanceof Error?e.message:'No se pudo corregir la AFP.');}finally{setGuardando(false);}
  }
  async function finalizar(e: React.FormEvent) {
    e.preventDefault(); if (!cierre || guardando) return;
    setGuardando(true); setError(''); setMensaje('');
    try { await cerrarContrato(cierre.id, cierre.fecha); setCierre(null); setMensaje('Fecha de cierre registrada.'); await cargar(); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo cerrar.'); }
    finally { setGuardando(false); }
  }
  if (!permitido) return <div className={panel}>Acceso no autorizado.</div>;
  return <div className="space-y-5">
    <div className="grid gap-4 sm:grid-cols-3">
      {[{ label: 'Colaboradores disponibles', valor: personal.filter(p => p.activo).length, Icon: Users }, { label: 'Contratos vigentes', valor: actuales.length, Icon: ClipboardList }, { label: 'Total básico contractual', valor: formatearSoles(actuales.reduce((s,c) => s + Number(c.sueldo_basico), 0)), Icon: Wallet }].map(({label,valor,Icon}) => <div key={label} className={panel}><Icon className="mb-3 h-5 w-5 text-[#197348]"/><p className="text-xs font-semibold uppercase text-stone-500">{label}</p><p className="mt-2 text-2xl font-bold text-stone-900">{cargando ? '—' : valor}</p></div>)}
    </div>
    <div className="text-xs text-stone-500">Configuración laboral · Los importes contractuales no son una planilla calculada.</div>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {mensaje && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{mensaje}</div>}
    <section className={panel}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">Personal vinculado</h2><p className="text-xs text-stone-500">Colaboradores registrados en Usuarios y roles.</p></div><button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando || guardando}><RefreshCw className="mr-2 inline h-4 w-4"/>Actualizar</button></div>
      <label className="relative block"><Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400"/><input className={campo + ' pl-9'} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por nombre o cargo" aria-label="Buscar colaborador"/></label>
      {cargando ? <p className="py-8 text-sm text-stone-500">Cargando personal...</p> : <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500"><tr>{['Colaborador','Cargo','Cuenta ERP','Contrato vigente','Acción'].map(t => <th key={t} className="p-3">{t}</th>)}</tr></thead><tbody>
      {personal.filter(p => `${p.nombre_completo} ${p.cargo}`.toLowerCase().includes(busqueda.toLowerCase())).map(p => { const c = actuales.find(x => x.colaborador_id === p.id); return <tr key={p.id} className="border-b border-stone-100"><td className="p-3 font-medium">{p.nombre_completo}</td><td className="p-3">{p.cargo}</td><td className="p-3">{p.activo ? 'Activa' : 'Inactiva'}</td><td className="p-3">{c ? formatearSoles(Number(c.sueldo_basico)) : 'Sin contrato vigente'}</td><td className="p-3"><button type="button" className={secundario} disabled={guardando} onClick={() => {setSeleccion(p.id);setForm(null);setCierre(null);}}>Ver ficha</button></td></tr>; })}
      </tbody></table>{personal.length === 0 && <p className="py-5 text-sm text-stone-500">No hay colaboradores disponibles.</p>}</div>}
    </section>
    {persona && <section className={panel}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">Ficha laboral: {persona.nombre_completo}</h2><p className="text-xs text-stone-500">{persona.cargo} · Historial contractual</p></div><button type="button" className={boton} disabled={!persona.activo || guardando || !!form || !!cierre} onClick={() => setForm(nuevo(persona.id))}>Nuevo contrato</button></div>
      <div className="space-y-2">{historial.map(c => <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 p-3 text-sm"><div><p className="font-semibold">{formatearSoles(Number(c.sueldo_basico))} · {c.tipo_contrato.replaceAll('_',' ')}</p><p className="text-xs text-stone-500">{fecha(c.fecha_inicio)} — {fecha(c.fecha_fin)} · {c.regimen_laboral in NOMBRE_REGIMEN ? NOMBRE_REGIMEN[c.regimen_laboral as keyof typeof NOMBRE_REGIMEN] : c.regimen_laboral} · {c.regimen_pensionario}{c.afp ? ` / ${c.afp}` : ''} · {c.horas_semanales} h/sem.</p></div><button className={secundario} type="button" disabled={guardando || !!form || !!cierre || (!!c.fecha_fin && c.fecha_fin <= c.fecha_inicio)} onClick={() => setCierre({id:c.id,fecha:d})}>Cerrar / acortar</button>{c.regimen_pensionario==='AFP'&&!AFP_PLANILLA.some(a=>a===c.afp)&&<button type="button" className={secundario} disabled={guardando} onClick={()=>setCorreccion({id:c.id,afp:''})}>Corregir AFP inválida</button>}</div>)}{!historial.length && <p className="text-sm text-stone-500">Aún no se ha registrado información laboral.</p>}</div>
      {form && <form className="mt-5 space-y-4 border-t border-stone-200 pt-4" onSubmit={guardar}><h3 className="font-semibold">Registrar contrato</h3><p className="text-xs text-stone-500">Confirma el régimen y los datos con el contrato real. Los cambios de sueldo se registran como un nuevo periodo sin superposición.</p><div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Inicio<input className={campo} required type="date" value={form.fecha_inicio} onChange={e => cambiar('fecha_inicio',e.target.value)}/></label>
        <label className="text-sm">Fin (opcional salvo plazo fijo)<input className={campo} type="date" required={form.tipo_contrato==='PLAZO_FIJO'} min={form.fecha_inicio} value={form.fecha_fin || ''} onChange={e => cambiar('fecha_fin',e.target.value || null)}/></label>
        <label className="text-sm">Tipo de contrato<select className={campo} value={form.tipo_contrato} onChange={e => cambiar('tipo_contrato', e.target.value as ContratoPlanillaInput['tipo_contrato'])}><option value="INDETERMINADO">Indeterminado</option><option value="PLAZO_FIJO">Plazo fijo</option><option value="OTRO">Otro</option></select></label>
        <label className="text-sm">Régimen laboral<select className={campo} value={form.regimen_laboral} onChange={e => cambiar('regimen_laboral', e.target.value as ContratoPlanillaInput['regimen_laboral'])}><option value="PEQUENA_EMPRESA">Pequeña empresa (REMYPE)</option><option value="GENERAL">Régimen general</option><option value="MICROEMPRESA">Microempresa (REMYPE)</option><option value="OTRO">Otro</option></select><span className="mt-1 block text-xs text-stone-500">{form.regimen_laboral === 'PEQUENA_EMPRESA' ? `Vacaciones ${REGLAS_REGIMEN.PEQUENA_EMPRESA.diasVacaciones} días, CTS de 15 remuneraciones diarias por año, media gratificación, EsSalud 9 %.` : form.regimen_laboral === 'GENERAL' ? 'Úsalo para quien trabajaba antes de la inscripción en el REMYPE: conserva el régimen general.' : form.regimen_laboral === 'MICROEMPRESA' ? 'Sin CTS ni gratificación; vacaciones de 15 días.' : 'Requiere cálculo especializado.'}</span></label>
        <label className="text-sm">Sueldo básico mensual (S/)<input className={campo} type="number" min="0.01" max="9999999999.99" step="0.01" required value={form.sueldo_basico || ''} onChange={e => cambiar('sueldo_basico',Number(e.target.value))}/></label>
        <label className="text-sm">Horas semanales<input className={campo} type="number" min="0.01" max="48" step="0.01" required value={form.horas_semanales || ''} onChange={e => cambiar('horas_semanales',Number(e.target.value))}/></label>
        <label className="text-sm">Régimen pensionario<select className={campo} value={form.regimen_pensionario} onChange={e => cambiar('regimen_pensionario', e.target.value as ContratoPlanillaInput['regimen_pensionario'])}><option>ONP</option><option>AFP</option><option>OTRO</option></select></label>
        {form.regimen_pensionario === 'AFP' && <label className="text-sm">Entidad AFP<select className={campo} required value={form.afp || ''} onChange={e => cambiar('afp',e.target.value)}><option value="">Seleccionar AFP</option>{AFP_PLANILLA.map(a=><option key={a}>{a}</option>)}</select></label>}
      </div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.asignacion_familiar} onChange={e => cambiar('asignacion_familiar',e.target.checked)}/>Asignación familiar aplicable (verificada)</label><div className="flex flex-wrap justify-end gap-2"><button className={secundario} type="button" disabled={guardando} onClick={() => setForm(null)}>Cancelar</button><button className={boton} disabled={guardando}>{guardando ? 'Guardando...' : 'Guardar contrato'}</button></div></form>}
      {correccion && <form className="mt-5 space-y-3 border-t border-stone-200 pt-4" onSubmit={guardarCorreccion}><h3 className="font-semibold">Corregir AFP registrada por error</h3><p className="text-xs text-stone-500">Verifica la afiliación real. No uses esta opción para registrar un traslado de AFP.</p><select className={campo} required value={correccion.afp} onChange={e=>setCorreccion({...correccion,afp:e.target.value})}><option value="">Seleccionar AFP</option>{AFP_PLANILLA.map(a=><option key={a}>{a}</option>)}</select><div className="flex justify-end gap-2"><button type="button" className={secundario} onClick={()=>setCorreccion(null)} disabled={guardando}>Cancelar</button><button className={boton} disabled={guardando||!correccion.afp}>Guardar corrección</button></div></form>}
      {cierre && <form className="mt-5 space-y-3 border-t border-stone-200 pt-4" onSubmit={finalizar}><h3 className="font-semibold">Registrar fecha de cierre contractual</h3><p className="text-xs text-stone-500">Esta acción conserva el historial y no desactiva la cuenta ERP.</p><label className="block text-sm">Último día del contrato<input type="date" className={campo} required value={cierre.fecha} onChange={e => setCierre({...cierre,fecha:e.target.value})}/></label><div className="flex gap-2 justify-end"><button className={secundario} type="button" disabled={guardando} onClick={() => setCierre(null)}>Cancelar</button><button className={boton} disabled={guardando}>Confirmar cierre</button></div></form>}
    </section>}
  </div>;
};

// Conserva la vista de contratos y añade navegación interna al módulo.
export const Planillas: React.FC<{ usuarioActual: PerfilUsuario }> = ({ usuarioActual }) => {
  const [vista, setVista] = useState<'contratos' | 'asistencia' | 'incidencias' | 'consolidado' | 'mensual' | 'liquidacion' | 'automatico' | 'beneficios'>('asistencia');
  const opciones = [ ['asistencia','Asistencia diaria'], ['automatico','Generar planilla'], ['contratos','Personal y contratos'], ['incidencias','Incidencias'], ['consolidado','Resumen mensual'], ['beneficios','Beneficios sociales'], ['mensual','Revisión manual'], ['liquidacion','Descuentos y aportes'] ] as const;
  if (!usuarioActual.activo || !usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas')) return <div className={panel}>Acceso no autorizado.</div>;
  return <div className="space-y-5">
    <nav aria-label="Secciones de planillas" className="flex flex-wrap gap-2 rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
      {opciones.map(([id,label]) => <button key={id} type="button" aria-pressed={vista===id} className={vista===id?boton:secundario} onClick={()=>setVista(id)}>{label}</button>)}
    </nav>
    {vista==='automatico' ? <PlanillaAutomatica usuarioActual={usuarioActual}/> : vista==='beneficios' ? <PlanillaBeneficios usuarioActual={usuarioActual}/> : vista==='contratos' ? <PlanillaContratos usuarioActual={usuarioActual}/> : vista==='mensual' ? <PlanillaMensual usuarioActual={usuarioActual}/> : vista==='liquidacion' ? <PlanillaLiquidacion usuarioActual={usuarioActual}/> : <PlanillaAsistencia usuarioActual={usuarioActual} vista={vista}/>}
  </div>;
};
