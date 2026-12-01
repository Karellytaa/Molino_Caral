import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CalendarDays, ChevronDown, Menu, X, Calculator, Clock, FileText, Gift, HandCoins, IdCard, Lock, Palmtree, Pencil, Receipt, RefreshCw, Search, Users } from 'lucide-react';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Modal, Vacio } from './planillaComponentes';
import type { PerfilUsuario } from '../types/erp';
import type { ColaboradorPlanilla, ContratoPlanilla, ContratoPlanillaInput } from '../types/planillas';
import { cerrarContrato, listarPlanillas, registrarContrato, corregirAFP } from '../lib/planillas';
import { formatearSoles } from '../utils/erpRules';
import { PlanillaAsistencia } from './PlanillaAsistencia';
import { PlanillaMensual } from './PlanillaMensual';
import { PlanillaLiquidacion } from './PlanillaLiquidacion';
import { PlanillaAutomatica } from './PlanillaAutomatica';
import { PlanillaBeneficios } from './PlanillaBeneficios';
import { PlanillaFicha } from './PlanillaFicha';
import { PlanillaConceptos } from './PlanillaConceptos';
import { PlanillaHonorarios } from './PlanillaHonorarios';
import { PlanillaVacacionesCese } from './PlanillaVacacionesCese';
import { PlanillaCierreReportes } from './PlanillaCierreReportes';
import { AFP_PLANILLA } from '../types/planillas';
import { EMPRESA, NOMBRE_REGIMEN, REGLAS_REGIMEN } from '../config/empresa';

import { boton, campo, panel, secundario } from './planillaUi';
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
  const regimenTexto = (r: string) => r in NOMBRE_REGIMEN ? NOMBRE_REGIMEN[r as keyof typeof NOMBRE_REGIMEN] : r;
  const filtrados = personal.filter(p => `${p.nombre_completo} ${p.cargo}`.toLowerCase().includes(busqueda.toLowerCase()));
  return <div className="space-y-5">
    <Encabezado titulo="Personal y contratos" descripcion="Registra el contrato de cada colaborador. Por defecto se usa el régimen de pequeña empresa (REMYPE); quien trabajaba antes de la inscripción conserva el régimen general."
      acciones={<button type="button" className={secundario} onClick={() => void cargar()} disabled={cargando || guardando}><RefreshCw className="h-4 w-4"/>Actualizar</button>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="Colaboradores activos" valor={cargando ? '—' : personal.filter(p => p.activo).length} />
        <Indicador etiqueta="Contratos vigentes" valor={cargando ? '—' : actuales.length} tono="verde" detalle={`${actuales.filter(c => c.regimen_laboral === 'PEQUENA_EMPRESA').length} en pequeña empresa`} />
        <Indicador etiqueta="Total básico mensual" valor={cargando ? '—' : formatearSoles(actuales.reduce((s,c) => s + Number(c.sueldo_basico), 0))} detalle="Montos de contrato, no es la planilla calculada" />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    <section className={panel}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="font-bold">Colaboradores</h3><p className="text-sm text-stone-500">Haz clic en un colaborador para ver su historial y registrar o cerrar contratos.</p></div>
        <label className="relative w-full sm:w-72"><Search className="absolute left-3 top-3.5 h-4 w-4 text-stone-400"/><input className={campo + ' pl-9'} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por nombre o cargo" aria-label="Buscar colaborador"/></label>
      </div>
      {cargando ? <p className="py-8 text-sm text-stone-500">Cargando personal...</p> : !filtrados.length ? <Vacio titulo="No hay colaboradores" texto="Crea las cuentas de los colaboradores en Usuarios y roles." /> :
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{filtrados.map(p => { const c = actuales.find(x => x.colaborador_id === p.id); return <button key={p.id} type="button" disabled={guardando} onClick={() => {setSeleccion(p.id);setForm(null);setCierre(null);}}
        className="group flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left transition hover:border-[#197348] hover:shadow-md">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EAF3EC] text-sm font-bold text-[#197348]">{p.nombre_completo.split(' ').map(x => x[0]).slice(0,2).join('')}</span>
        <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-stone-900">{p.nombre_completo}</span><span className="block truncate text-xs text-stone-500">{p.cargo}</span>
          <span className="mt-2 flex flex-wrap gap-1.5">{c ? <><Etiqueta tono="verde">{formatearSoles(Number(c.sueldo_basico))}</Etiqueta><Etiqueta tono={c.regimen_laboral === 'GENERAL' ? 'azul' : 'dorado'}>{regimenTexto(c.regimen_laboral)}</Etiqueta></> : <Etiqueta tono="gris">Sin contrato vigente</Etiqueta>}{!p.activo && <Etiqueta tono="rojo">Cuenta inactiva</Etiqueta>}</span></span>
      </button>; })}</div>}
    </section>

    <Modal abierto={!!persona} titulo={persona ? persona.nombre_completo : ''} descripcion={persona ? `${persona.cargo} · Historial de contratos` : ''} ancho="xl" onCerrar={() => { setSeleccion(''); setForm(null); setCierre(null); setCorreccion(null); }}
      pie={persona && <button type="button" className={boton} disabled={!persona.activo || guardando} onClick={() => setForm(nuevo(persona.id))}>+ Nuevo contrato</button>}>
      {persona && <div className="space-y-3">{historial.map(c => { const vig = vigente(c, d); return <div key={c.id} className={`rounded-2xl border p-4 ${vig ? 'border-emerald-200 bg-emerald-50/40' : 'border-stone-200'}`}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div>
          <div className="flex flex-wrap items-center gap-2"><p className="text-lg font-bold">{formatearSoles(Number(c.sueldo_basico))}</p>{vig ? <Etiqueta tono="verde">Vigente</Etiqueta> : <Etiqueta>Finalizado</Etiqueta>}<Etiqueta tono={c.regimen_laboral === 'GENERAL' ? 'azul' : 'dorado'}>{regimenTexto(c.regimen_laboral)}</Etiqueta></div>
          <p className="mt-1 text-sm text-stone-600">{fecha(c.fecha_inicio)} — {fecha(c.fecha_fin)} · {c.tipo_contrato.replaceAll('_',' ').toLowerCase()} · {c.regimen_pensionario}{c.afp ? ` ${c.afp}` : ''} · {c.horas_semanales} h/sem.{c.asignacion_familiar ? ' · con asignación familiar' : ''}</p></div>
          <div className="flex flex-wrap gap-2"><button className={secundario} type="button" disabled={guardando || (!!c.fecha_fin && c.fecha_fin <= c.fecha_inicio)} onClick={() => setCierre({id:c.id,fecha:d})}>Cerrar / acortar</button>{c.regimen_pensionario==='AFP'&&!AFP_PLANILLA.some(a=>a===c.afp)&&<button type="button" className={secundario} disabled={guardando} onClick={()=>setCorreccion({id:c.id,afp:''})}>Corregir AFP</button>}</div></div>
      </div>; })}{!historial.length && <Vacio titulo="Sin contratos" texto="Registra el primer contrato con el botón “Nuevo contrato”." />}</div>}
    </Modal>

    <Modal abierto={!!form} titulo="Registrar contrato" descripcion="Confirma el régimen y los datos con el contrato real. Un cambio de sueldo se registra como un nuevo contrato sin superposición." ancho="xl" onCerrar={() => setForm(null)}
      pie={<><button className={secundario} type="button" disabled={guardando} onClick={() => setForm(null)}>Cancelar</button><button form="form-contrato" className={boton} disabled={guardando}>{guardando ? 'Guardando...' : 'Guardar contrato'}</button></>}>
      {form && <form id="form-contrato" className="space-y-4" onSubmit={guardar}><div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-stone-700">Inicio<input className={campo} required type="date" value={form.fecha_inicio} onChange={e => cambiar('fecha_inicio',e.target.value)}/></label>
        <label className="text-sm font-medium text-stone-700">Fin (opcional salvo plazo fijo)<input className={campo} type="date" required={form.tipo_contrato==='PLAZO_FIJO'} min={form.fecha_inicio} value={form.fecha_fin || ''} onChange={e => cambiar('fecha_fin',e.target.value || null)}/></label>
        <label className="text-sm font-medium text-stone-700">Tipo de contrato<select className={campo} value={form.tipo_contrato} onChange={e => cambiar('tipo_contrato', e.target.value as ContratoPlanillaInput['tipo_contrato'])}><option value="INDETERMINADO">Indeterminado</option><option value="PLAZO_FIJO">Plazo fijo</option><option value="OTRO">Otro</option></select></label>
        <label className="text-sm font-medium text-stone-700">Régimen laboral<select className={campo} value={form.regimen_laboral} onChange={e => cambiar('regimen_laboral', e.target.value as ContratoPlanillaInput['regimen_laboral'])}><option value="PEQUENA_EMPRESA">Pequeña empresa (REMYPE)</option><option value="GENERAL">Régimen general</option><option value="MICROEMPRESA">Microempresa (REMYPE)</option><option value="OTRO">Otro</option></select><span className="mt-1 block text-xs text-stone-500">{form.regimen_laboral === 'PEQUENA_EMPRESA' ? `Vacaciones ${REGLAS_REGIMEN.PEQUENA_EMPRESA.diasVacaciones} días, CTS de 15 remuneraciones diarias por año, media gratificación, EsSalud 9 %.` : form.regimen_laboral === 'GENERAL' ? 'Úsalo para quien trabajaba antes de la inscripción en el REMYPE: conserva el régimen general.' : form.regimen_laboral === 'MICROEMPRESA' ? 'Sin CTS ni gratificación; vacaciones de 15 días.' : 'Requiere cálculo especializado.'}</span></label>
        <label className="text-sm font-medium text-stone-700">Sueldo básico mensual (S/)<input className={campo} type="number" min="0.01" max="9999999999.99" step="0.01" required value={form.sueldo_basico || ''} onChange={e => cambiar('sueldo_basico',Number(e.target.value))}/></label>
        <label className="text-sm font-medium text-stone-700">Horas semanales<input className={campo} type="number" min="0.01" max="48" step="0.01" required value={form.horas_semanales || ''} onChange={e => cambiar('horas_semanales',Number(e.target.value))}/></label>
        <label className="text-sm font-medium text-stone-700">Régimen pensionario<select className={campo} value={form.regimen_pensionario} onChange={e => cambiar('regimen_pensionario', e.target.value as ContratoPlanillaInput['regimen_pensionario'])}><option>ONP</option><option>AFP</option><option>OTRO</option></select></label>
        {form.regimen_pensionario === 'AFP' && <label className="text-sm font-medium text-stone-700">Entidad AFP<select className={campo} required value={form.afp || ''} onChange={e => cambiar('afp',e.target.value)}><option value="">Seleccionar AFP</option>{AFP_PLANILLA.map(a=><option key={a}>{a}</option>)}</select></label>}
      </div><label className="flex items-center gap-2 rounded-xl bg-stone-50 p-3 text-sm"><input type="checkbox" checked={form.asignacion_familiar} onChange={e => cambiar('asignacion_familiar',e.target.checked)}/>Asignación familiar aplicable (hijos menores de 18 años o que cursan estudios superiores)</label></form>}
    </Modal>

    <Modal abierto={!!correccion} titulo="Corregir AFP registrada por error" descripcion="Verifica la afiliación real. No uses esta opción para registrar un traslado de AFP." ancho="md" onCerrar={() => setCorreccion(null)}
      pie={<><button type="button" className={secundario} onClick={()=>setCorreccion(null)} disabled={guardando}>Cancelar</button><button form="form-afp" className={boton} disabled={guardando||!correccion?.afp}>Guardar corrección</button></>}>
      {correccion && <form id="form-afp" onSubmit={guardarCorreccion}><label className="block text-sm font-medium">AFP<select className={campo} required value={correccion.afp} onChange={e=>setCorreccion({...correccion,afp:e.target.value})}><option value="">Seleccionar AFP</option>{AFP_PLANILLA.map(a=><option key={a}>{a}</option>)}</select></label></form>}
    </Modal>

    <Modal abierto={!!cierre} titulo="Cerrar o acortar contrato" descripcion="Registra el último día del contrato. Se conserva el historial y no se desactiva la cuenta ERP. Para pagar los beneficios usa “Vacaciones y cese”." ancho="md" onCerrar={() => setCierre(null)}
      pie={<><button className={secundario} type="button" disabled={guardando} onClick={() => setCierre(null)}>Cancelar</button><button form="form-cierre" className={boton} disabled={guardando}>Confirmar cierre</button></>}>
      {cierre && <form id="form-cierre" onSubmit={finalizar}><label className="block text-sm font-medium">Último día del contrato<input type="date" className={campo} required value={cierre.fecha} onChange={e => setCierre({...cierre,fecha:e.target.value})}/></label></form>}
    </Modal>
  </div>;
};

// Navegación del módulo agrupada por tareas, con el flujo mensual de la planilla.
type Vista = 'contratos' | 'ficha' | 'asistencia' | 'incidencias' | 'consolidado' | 'conceptos' | 'mensual' | 'liquidacion' | 'automatico' | 'beneficios' | 'vacaciones' | 'honorarios' | 'cierre';
const GRUPOS: { titulo: string; items: { id: Vista; texto: string; ayuda: string; Icono: typeof Users }[] }[] = [
  { titulo: 'Personal', items: [
    { id: 'contratos', texto: 'Personal y contratos', ayuda: 'Contratos y régimen laboral', Icono: Users },
    { id: 'ficha', texto: 'Ficha del trabajador', ayuda: 'DNI, CUSPP, cuentas y seguros', Icono: IdCard },
  ] },
  { titulo: 'Asistencia', items: [
    { id: 'asistencia', texto: 'Asistencia diaria', ayuda: 'Marcaciones y jornadas', Icono: Clock },
    { id: 'incidencias', texto: 'Incidencias', ayuda: 'Horas extra, faltas y permisos', Icono: AlertCircle },
    { id: 'consolidado', texto: 'Resumen de asistencia', ayuda: 'Consolidado del mes', Icono: CalendarDays },
  ] },
  { titulo: 'Planilla del mes', items: [
    { id: 'conceptos', texto: 'Ingresos y descuentos', ayuda: 'Paso 1 · Adelantos, préstamos, feriados', Icono: HandCoins },
    { id: 'automatico', texto: 'Generar planilla', ayuda: 'Paso 2 · Cálculo por trabajador', Icono: Calculator },
    { id: 'liquidacion', texto: 'Descuentos y boletas', ayuda: 'Paso 3 · Aportes, boleta y entrega', Icono: FileText },
    { id: 'cierre', texto: 'Cierre y reportes', ayuda: 'Paso 4 · Cerrar, pagar y exportar', Icono: Lock },
    { id: 'mensual', texto: 'Revisión manual', ayuda: 'Casos especiales', Icono: Pencil },
  ] },
  { titulo: 'Beneficios', items: [
    { id: 'beneficios', texto: 'Beneficios sociales', ayuda: 'CTS y gratificaciones', Icono: Gift },
    { id: 'vacaciones', texto: 'Vacaciones y cese', ayuda: 'Goce vacacional y liquidación', Icono: Palmtree },
  ] },
  { titulo: 'Honorarios', items: [
    { id: 'honorarios', texto: 'Honorarios (4.ª cat.)', ayuda: 'Recibos por honorarios', Icono: Receipt },
  ] },
];
const FLUJO: { id: Vista; texto: string }[] = [
  { id: 'conceptos', texto: 'Ingresos y descuentos' }, { id: 'automatico', texto: 'Generar planilla' },
  { id: 'liquidacion', texto: 'Descuentos y boletas' }, { id: 'cierre', texto: 'Cierre y pago' },
];

export const Planillas: React.FC<{ usuarioActual: PerfilUsuario }> = ({ usuarioActual }) => {
  const [vista, setVista] = useState<Vista>('asistencia');
  const [abierto, setAbierto] = useState<string | null>(null);
  const [menuMovil, setMenuMovil] = useState(false);
  const barra = useRef<HTMLElement | null>(null);
  // Cierra el desplegable al hacer clic fuera o al presionar Escape.
  useEffect(() => {
    const fuera = (e: MouseEvent) => { if (barra.current && !barra.current.contains(e.target as Node)) setAbierto(null); };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAbierto(null); setMenuMovil(false); } };
    document.addEventListener('mousedown', fuera); document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
  }, []);
  if (!usuarioActual.activo || !usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas')) return <div className={panel}>Acceso no autorizado.</div>;
  const paso = FLUJO.findIndex(x => x.id === vista);
  const grupoActivo = GRUPOS.find(g => g.items.some(i => i.id === vista));
  const itemActivo = grupoActivo?.items.find(i => i.id === vista);
  const ir = (id: Vista) => { setVista(id); setAbierto(null); setMenuMovil(false); };
  const contenido = vista==='ficha' ? <PlanillaFicha usuarioActual={usuarioActual}/> : vista==='conceptos' ? <PlanillaConceptos usuarioActual={usuarioActual}/> : vista==='honorarios' ? <PlanillaHonorarios usuarioActual={usuarioActual}/> : vista==='vacaciones' ? <PlanillaVacacionesCese usuarioActual={usuarioActual}/> : vista==='cierre' ? <PlanillaCierreReportes usuarioActual={usuarioActual}/> : vista==='automatico' ? <PlanillaAutomatica usuarioActual={usuarioActual}/> : vista==='beneficios' ? <PlanillaBeneficios usuarioActual={usuarioActual}/> : vista==='contratos' ? <PlanillaContratos usuarioActual={usuarioActual}/> : vista==='mensual' ? <PlanillaMensual usuarioActual={usuarioActual}/> : vista==='liquidacion' ? <PlanillaLiquidacion usuarioActual={usuarioActual}/> : <PlanillaAsistencia usuarioActual={usuarioActual} vista={vista}/>;
  return <div className="space-y-5">
    <nav ref={barra} aria-label="Secciones de planillas" className="relative z-30 rounded-2xl bg-[#0F472D] shadow-md">
      {/* Escritorio: barra horizontal con menús desplegables */}
      <ul className="hidden items-stretch gap-1 px-3 lg:flex">
        {GRUPOS.map(g => {
          const activo = g === grupoActivo; const simple = g.items.length === 1; const desplegado = abierto === g.titulo;
          return <li key={g.titulo} className="relative" onMouseEnter={() => !simple && setAbierto(g.titulo)} onMouseLeave={() => setAbierto(a => a === g.titulo ? null : a)}>
            <button type="button" aria-haspopup={simple ? undefined : 'menu'} aria-expanded={simple ? undefined : desplegado}
              onClick={() => simple ? ir(g.items[0].id) : setAbierto(g.titulo)}
              className={`flex h-14 items-center gap-1.5 px-3 text-sm font-extrabold uppercase tracking-wide transition ${activo ? 'text-[#F4B82E]' : 'text-white hover:text-[#F4B82E]'}`}>
              <span className={`border-b-2 pb-0.5 ${activo ? 'border-[#F4B82E]' : 'border-transparent'}`}>{g.titulo}</span>
              {!simple && <ChevronDown className={`h-4 w-4 transition-transform ${desplegado ? 'rotate-180' : ''}`} />}
            </button>
            {!simple && desplegado && <div role="menu" className="absolute left-0 top-full w-72 pt-1">
              <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white py-2 shadow-xl">
                {g.items.map(({ id, texto, ayuda, Icono }) => <button key={id} type="button" role="menuitem" onClick={() => ir(id)}
                  className={`flex w-full items-start gap-3 px-4 py-2.5 text-left transition ${vista === id ? 'bg-[#EAF3EC]' : 'hover:bg-stone-50'}`}>
                  <Icono className="mt-0.5 h-4 w-4 shrink-0 text-[#197348]" />
                  <span><span className={`block text-sm font-semibold ${vista === id ? 'text-[#197348]' : 'text-stone-800'}`}>{texto}</span><span className="block text-xs text-stone-500">{ayuda}</span></span>
                </button>)}
              </div>
            </div>}
          </li>;
        })}
      </ul>
      {/* Celular y tableta: botón que despliega todas las secciones */}
      <div className="lg:hidden">
        <button type="button" aria-expanded={menuMovil} onClick={() => setMenuMovil(m => !m)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-white">
          <span><span className="block text-[11px] font-bold uppercase tracking-wider text-[#F4B82E]">{grupoActivo?.titulo}</span><span className="block font-bold">{itemActivo?.texto}</span></span>
          {menuMovil ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
        {menuMovil && <div className="space-y-3 border-t border-white/10 px-3 pb-3 pt-2">{GRUPOS.map(g => <div key={g.titulo}>
          <p className="px-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#F4B82E]">{g.titulo}</p>
          {g.items.map(({ id, texto, Icono }) => <button key={id} type="button" onClick={() => ir(id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold ${vista === id ? 'bg-white text-[#197348]' : 'text-white hover:bg-white/10'}`}><Icono className="h-4 w-4 shrink-0" />{texto}</button>)}
        </div>)}</div>}
      </div>
    </nav>
    {paso >= 0 && <ol aria-label="Flujo mensual de la planilla" className="grid grid-cols-2 gap-2 rounded-3xl border border-stone-200 bg-white p-2 shadow-sm sm:grid-cols-4">
      {FLUJO.map((x, i) => <li key={x.id}><button type="button" onClick={() => ir(x.id)} aria-current={i === paso ? 'step' : undefined}
        className={`flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-left text-sm transition ${i === paso ? 'bg-[#EAF3EC] font-bold text-[#197348]' : 'text-stone-500 hover:bg-stone-50'}`}>
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i === paso ? 'bg-[#197348] text-white' : 'bg-stone-100 text-stone-500'}`}>{i + 1}</span>{x.texto}
      </button></li>)}
    </ol>}
    {contenido}
  </div>;
};
