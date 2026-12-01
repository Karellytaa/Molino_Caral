import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import type { ContratoPlanilla } from '../types/planillas';
import type { EmpresaConfiguracion, FichaTrabajador, FilaFicha } from '../types/planillasExtra';
import { listarPlanillas } from '../lib/planillas';
import { actualizarTasasSeguros, guardarFicha, listarFichas, obtenerEmpresa } from '../lib/planillasExtra';
import { EMPRESA } from '../config/empresa';
import { boton, cabecera, campo, fechaPe, hoy, mensajeError, nombreRegimen, panel, secundario, tabla } from './planillaUi';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Modal, Vacio, btnTexto } from './planillaComponentes';

const vacia = (): FichaTrabajador => ({
  fecha_ingreso: hoy(), area: '', fecha_nacimiento: '', direccion: '', cuspp: '', fecha_afiliacion_afp: '', condicion_pension: 'APORTANTE',
  seguro_salud: 'ESSALUD', eps_entidad: '', banco_sueldo: '', cuenta_sueldo: '', banco_cts: '', cuenta_cts: '', vida_ley: true,
  vida_ley_aseguradora: '', vida_ley_poliza: '', sctr: false, sctr_aseguradora: '', sctr_poliza: '',
});
const BANCOS = ['BCP', 'BBVA', 'Interbank', 'Scotiabank', 'Banco de la Nación', 'Caja Piura', 'Caja Trujillo', 'Caja Sullana', 'Otro'];

// Una ficha está completa cuando tiene lo que exige la boleta de pago y el pago del sueldo.
function pendientes(f: FichaTrabajador | null, contrato?: ContratoPlanilla) {
  if (!f) return ['Sin ficha'];
  const p: string[] = [];
  if (contrato?.regimen_pensionario === 'AFP' && !f.cuspp) p.push('CUSPP');
  if (!f.cuenta_sueldo) p.push('Cuenta de sueldo');
  if (contrato && contrato.regimen_laboral !== 'MICROEMPRESA' && !f.cuenta_cts) p.push('Cuenta CTS');
  if (f.vida_ley && !f.vida_ley_poliza) p.push('Póliza Vida Ley');
  return p;
}

export function PlanillaFicha({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const permitido = usuarioActual.activo && usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas');
  const [filas, setFilas] = useState<FilaFicha[]>([]);
  const [contratos, setContratos] = useState<ContratoPlanilla[]>([]);
  const [empresa, setEmpresa] = useState<EmpresaConfiguracion | null>(null);
  const [seleccion, setSeleccion] = useState<FilaFicha | null>(null);
  const [form, setForm] = useState<FichaTrabajador>(vacia());
  const [tasas, setTasas] = useState({ vida: '0', salud: '0', pension: '0' });
  const [verTasas, setVerTasas] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  async function cargar() {
    setCargando(true); setError('');
    try {
      const [f, p, e] = await Promise.all([listarFichas(), listarPlanillas(), obtenerEmpresa()]);
      setFilas(f); setContratos(p.contratos); setEmpresa(e);
      if (e) setTasas({ vida: String(e.tasa_vida_ley), salud: String(e.tasa_sctr_salud), pension: String(e.tasa_sctr_pension) });
    } catch (e) { setError(mensajeError(e) + ' ¿Ejecutaste las migraciones 41 a 46 en Supabase?'); }
    finally { setCargando(false); }
  }
  useEffect(() => { if (permitido) void cargar(); }, [usuarioActual.id, permitido]);

  const contratoDe = (id: string) => contratos.find(c => c.colaborador_id === id && (!c.fecha_fin || c.fecha_fin >= hoy())) || contratos.find(c => c.colaborador_id === id);
  const cambiar = <K extends keyof FichaTrabajador>(k: K, v: FichaTrabajador[K]) => setForm(f => ({ ...f, [k]: v }));

  function abrir(f: FilaFicha) {
    setSeleccion(f); setMensaje(''); setError('');
    const c = contratoDe(f.colaborador_id);
    const base = f.ficha ? { ...vacia(), ...Object.fromEntries(Object.entries(f.ficha).map(([k, v]) => [k, v ?? ''])) } as FichaTrabajador : { ...vacia(), fecha_ingreso: c?.fecha_inicio || hoy() };
    setForm(base);
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!seleccion) return;
    setOcupado(true); setError(''); setMensaje('');
    try {
      await guardarFicha(seleccion.colaborador_id, { ...form, cuspp: form.cuspp ? form.cuspp.toUpperCase() : '' });
      setMensaje(`Ficha de ${seleccion.nombre_completo} guardada.`); setSeleccion(null); await cargar();
    } catch (e) { setError(mensajeError(e)); }
    finally { setOcupado(false); }
  }

  async function guardarTasas(e: React.FormEvent) {
    e.preventDefault(); setOcupado(true); setError(''); setMensaje('');
    try { await actualizarTasasSeguros(Number(tasas.vida), Number(tasas.salud), Number(tasas.pension)); setMensaje('Tasas de seguros actualizadas.'); setVerTasas(false); await cargar(); }
    catch (e) { setError(mensajeError(e)); }
    finally { setOcupado(false); }
  }

  if (!permitido) return <div className={panel}>Acceso no autorizado.</div>;
  const c = seleccion ? contratoDe(seleccion.colaborador_id) : undefined;
  const visibles = filas.filter(f => `${f.nombre_completo} ${f.dni} ${f.cargo}`.toLowerCase().includes(busqueda.toLowerCase()));
  const completas = filas.filter(f => !pendientes(f.ficha, contratoDe(f.colaborador_id)).length).length;
  return <div className="space-y-5">
    <Encabezado titulo="Ficha del trabajador" descripcion="Datos que exige la boleta de pago (D.S. 001-98-TR) y la planilla electrónica: DNI, CUSPP, fecha de ingreso, cuentas, seguro de salud, Vida Ley y SCTR."
      acciones={<><button className={secundario} onClick={() => setVerTasas(true)}>Seguros del empleador</button><button className={secundario} disabled={cargando || ocupado} onClick={() => void cargar()}><RefreshCw className="h-4 w-4" />Actualizar</button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="Empleador" valor={<span className="text-base">{empresa?.razon_social || EMPRESA.razonSocial}</span>} detalle={`RUC ${empresa?.ruc || EMPRESA.ruc}`} />
        <Indicador etiqueta="Régimen laboral propuesto" valor={<span className="text-base">{nombreRegimen(empresa?.regimen_laboral || EMPRESA.regimenLaboral)}</span>} tono="dorado" />
        <Indicador etiqueta="Fichas completas" valor={`${completas} de ${filas.length}`} tono={completas === filas.length && filas.length ? 'verde' : 'neutro'} detalle="Con CUSPP, cuentas y pólizas" />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />

    <section className={panel}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-bold">Colaboradores</h3><p className="text-sm text-stone-500">Haz clic en “Completar” o “Editar” para abrir la ficha.</p></div>
        <input className={campo + ' sm:w-72'} placeholder="Buscar por nombre, DNI o cargo" value={busqueda} onChange={e => setBusqueda(e.target.value)} /></div>
      {cargando ? <p className="text-sm text-stone-500">Cargando...</p> : !visibles.length ? <Vacio titulo="No hay colaboradores" /> : <div className="overflow-x-auto rounded-2xl border border-stone-200"><table className={tabla}>
        <thead className={cabecera}><tr>{['Colaborador', 'Ingreso', 'Régimen', 'Estado de la ficha', ''].map(t => <th key={t} className="px-4 py-3">{t}</th>)}</tr></thead>
        <tbody>{visibles.map(f => {
          const ct = contratoDe(f.colaborador_id); const p = pendientes(f.ficha, ct);
          return <tr key={f.colaborador_id} className="border-t border-stone-100 hover:bg-stone-50/60">
            <td className="px-4 py-3"><p className="font-semibold">{f.nombre_completo}</p><p className="text-xs text-stone-500">DNI {f.dni} · {f.cargo}</p></td>
            <td className="px-4 py-3">{fechaPe(f.ficha?.fecha_ingreso)}</td>
            <td className="px-4 py-3">{ct ? <Etiqueta tono={ct.regimen_laboral === 'GENERAL' ? 'azul' : 'dorado'}>{nombreRegimen(ct.regimen_laboral)}</Etiqueta> : <Etiqueta>Sin contrato</Etiqueta>}</td>
            <td className="px-4 py-3">{p.length ? <div className="flex flex-wrap gap-1">{p.map(x => <Etiqueta key={x} tono={x === 'Sin ficha' ? 'rojo' : 'dorado'}>{x === 'Sin ficha' ? x : 'Falta ' + x.toLowerCase()}</Etiqueta>)}</div> : <Etiqueta tono="verde">Completa</Etiqueta>}</td>
            <td className="px-4 py-3 text-right"><button className={f.ficha ? secundario : boton} onClick={() => abrir(f)}>{f.ficha ? 'Editar' : 'Completar'}</button></td>
          </tr>;
        })}</tbody></table></div>}
    </section>

    <Modal abierto={!!seleccion} ancho="xl" titulo={seleccion ? `Ficha de ${seleccion.nombre_completo}` : ''} onCerrar={() => setSeleccion(null)}
      descripcion={seleccion && <>DNI {seleccion.dni}{c ? ` · ${nombreRegimen(c.regimen_laboral)} · ${c.regimen_pensionario}${c.afp ? ' ' + c.afp : ''} · desde ${fechaPe(c.fecha_inicio)}` : ' · sin contrato registrado'}</>}
      pie={<><button type="button" className={secundario} onClick={() => setSeleccion(null)}>Cancelar</button><button form="form-ficha" className={boton} disabled={ocupado}>{ocupado ? 'Guardando...' : 'Guardar ficha'}</button></>}>
      <form id="form-ficha" className="space-y-6" onSubmit={guardar}>
      <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-1 text-sm font-bold text-[#197348] sm:col-span-3">Datos personales y laborales</legend>
        <label className="text-sm font-medium text-stone-700">Fecha de ingreso<input className={campo} type="date" required value={form.fecha_ingreso} onChange={e => cambiar('fecha_ingreso', e.target.value)} /></label>
        <label className="text-sm font-medium text-stone-700">Área<input className={campo} value={form.area || ''} onChange={e => cambiar('area', e.target.value)} placeholder="Producción, Acopio..." /></label>
        <label className="text-sm font-medium text-stone-700">Fecha de nacimiento<input className={campo} type="date" max={hoy()} value={form.fecha_nacimiento || ''} onChange={e => cambiar('fecha_nacimiento', e.target.value)} /></label>
        <label className="text-sm sm:col-span-3">Dirección<input className={campo} value={form.direccion || ''} onChange={e => cambiar('direccion', e.target.value)} /></label>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-1 text-sm font-bold text-[#197348] sm:col-span-3">Pensión y salud</legend>
        <label className="text-sm font-medium text-stone-700">CUSPP (código AFP){c?.regimen_pensionario === 'AFP' && ' *'}<input className={campo} maxLength={12} pattern="[A-Za-z0-9]{12}" required={c?.regimen_pensionario === 'AFP'} value={form.cuspp || ''} onChange={e => cambiar('cuspp', e.target.value.toUpperCase())} placeholder="12 caracteres" /></label>
        <label className="text-sm font-medium text-stone-700">Fecha de afiliación AFP<input className={campo} type="date" value={form.fecha_afiliacion_afp || ''} onChange={e => cambiar('fecha_afiliacion_afp', e.target.value)} /></label>
        <label className="text-sm font-medium text-stone-700">Condición pensionaria<select className={campo} value={form.condicion_pension} onChange={e => cambiar('condicion_pension', e.target.value as FichaTrabajador['condicion_pension'])}><option value="APORTANTE">Aportante</option><option value="PENSIONISTA">Pensionista</option><option value="EXONERADO">Exonerado</option></select></label>
        <label className="text-sm font-medium text-stone-700">Seguro de salud<select className={campo} value={form.seguro_salud} onChange={e => cambiar('seguro_salud', e.target.value as FichaTrabajador['seguro_salud'])}><option value="ESSALUD">EsSalud (9 %)</option><option value="EPS">EPS</option><option value="SIS">SIS (solo microempresa)</option></select></label>
        {form.seguro_salud === 'EPS' && <label className="text-sm font-medium text-stone-700">Entidad EPS<input className={campo} required value={form.eps_entidad || ''} onChange={e => cambiar('eps_entidad', e.target.value)} /></label>}
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-4"><legend className="mb-1 text-sm font-bold text-[#197348] sm:col-span-3">Cuentas bancarias</legend>
        <label className="text-sm font-medium text-stone-700">Banco (sueldo)<select className={campo} value={form.banco_sueldo || ''} onChange={e => cambiar('banco_sueldo', e.target.value)}><option value="">Seleccionar</option>{BANCOS.map(b => <option key={b}>{b}</option>)}</select></label>
        <label className="text-sm font-medium text-stone-700">Cuenta de sueldo<input className={campo} pattern="[0-9-]{6,30}" value={form.cuenta_sueldo || ''} onChange={e => cambiar('cuenta_sueldo', e.target.value)} /></label>
        <label className="text-sm font-medium text-stone-700">Banco (CTS)<select className={campo} value={form.banco_cts || ''} onChange={e => cambiar('banco_cts', e.target.value)}><option value="">Seleccionar</option>{BANCOS.map(b => <option key={b}>{b}</option>)}</select></label>
        <label className="text-sm font-medium text-stone-700">Cuenta CTS<input className={campo} pattern="[0-9-]{6,30}" value={form.cuenta_cts || ''} onChange={e => cambiar('cuenta_cts', e.target.value)} /></label>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-1 text-sm font-bold text-[#197348] sm:col-span-3">Seguros a cargo del empleador</legend>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.vida_ley} onChange={e => cambiar('vida_ley', e.target.checked)} />Seguro Vida Ley (obligatorio desde el primer día)</label>
        <label className="text-sm font-medium text-stone-700">Aseguradora Vida Ley<input className={campo} value={form.vida_ley_aseguradora || ''} onChange={e => cambiar('vida_ley_aseguradora', e.target.value)} /></label>
        <label className="text-sm font-medium text-stone-700">N.º de póliza Vida Ley<input className={campo} value={form.vida_ley_poliza || ''} onChange={e => cambiar('vida_ley_poliza', e.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.sctr} onChange={e => cambiar('sctr', e.target.checked)} />SCTR (trabajo de riesgo: planta y maquinaria)</label>
        {form.sctr && <><label className="text-sm font-medium text-stone-700">Aseguradora SCTR<input className={campo} value={form.sctr_aseguradora || ''} onChange={e => cambiar('sctr_aseguradora', e.target.value)} /></label>
          <label className="text-sm font-medium text-stone-700">N.º de póliza SCTR *<input className={campo} required value={form.sctr_poliza || ''} onChange={e => cambiar('sctr_poliza', e.target.value)} /></label></>}
      </fieldset>
      </form>
    </Modal>

    <Modal abierto={verTasas} ancho="md" titulo="Seguros del empleador" descripcion="Tasas de las pólizas contratadas. Se aplican sobre la remuneración del mes y se suman al costo laboral." onCerrar={() => setVerTasas(false)}
      pie={<><button type="button" className={secundario} onClick={() => setVerTasas(false)}>Cancelar</button><button form="form-tasas" className={boton} disabled={ocupado}>Guardar tasas</button></>}>
      <form id="form-tasas" className="grid gap-3 sm:grid-cols-3" onSubmit={guardarTasas}>
        <label className="text-sm font-medium text-stone-700">Vida Ley (%)<input className={campo} type="number" min="0" max="10" step="0.0001" value={tasas.vida} onChange={e => setTasas(t => ({ ...t, vida: e.target.value }))} /></label>
        <label className="text-sm font-medium text-stone-700">SCTR salud (%)<input className={campo} type="number" min="0" max="10" step="0.0001" value={tasas.salud} onChange={e => setTasas(t => ({ ...t, salud: e.target.value }))} /></label>
        <label className="text-sm font-medium text-stone-700">SCTR pensión (%)<input className={campo} type="number" min="0" max="10" step="0.0001" value={tasas.pension} onChange={e => setTasas(t => ({ ...t, pension: e.target.value }))} /></label>
      </form>
    </Modal>
  </div>;
}
