import React, { useEffect, useState } from 'react';
import type { PerfilUsuario } from '../types/erp';
import type { ColaboradorPlanilla, ContratoPlanilla, AsistenciaPlanilla, IncidenciaPlanilla } from '../types/planillas';
import type { TipoBeneficio, EntradaBeneficio, ResultadoBeneficio, BeneficioGuardado } from '../types/planillaAutomatica';
import { listarPlanillas } from '../lib/planillas';
import { calcularBeneficio, listarBeneficios, obtenerParametrosMes } from '../lib/planillaAutomatica';
import { supabase } from '../lib/supabase';
import { formatearSoles } from '../utils/erpRules';
import { NOMBRE_REGIMEN, REGLAS_REGIMEN, type RegimenLaboral } from '../config/empresa';
import { listarFichas, registrarPagoBeneficio } from '../lib/planillasExtra';
import type { FilaFicha } from '../types/planillasExtra';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Modal, useDialogos } from './planillaComponentes';
import { boton as btnP, campo as campoN, panel as panelN, secundario as secN } from './planillaUi';

const panel = panelN;
const campo = campoN;
const boton = btnP;
const secundario = secN;
const hoy = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(new Date());
const soles = (v: number) => formatearSoles(Number(v));
const nombres = { CTS: 'CTS', GRATIFICACION: 'Gratificación', VACACIONES: 'Vacaciones' };
type BeneficioConPago = BeneficioGuardado & { estado?: 'ESTIMADO' | 'PAGADO'; fecha_pago?: string | null; banco?: string | null; constancia?: string | null };
const inicial: EntradaBeneficio = { base: 0, meses: 0, dias: 0, grati: 0, tasa: 9, derecho: 0, tomado: 0, verificado: false, sustento: '' };
const mensajeError = (e: unknown) => e instanceof Error ? e.message : 'No se pudo completar la operación.';
const fecha = (s: string) => new Date(s + 'T00:00:00Z');
const iso = (d: Date) => d.toISOString().slice(0, 10);
const dia = 86400000;
const red = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const menor = (a: string, b: string) => a < b ? a : b;
const reglas = (r: string) => REGLAS_REGIMEN[(r in REGLAS_REGIMEN ? r : 'OTRO') as RegimenLaboral];
// Régimen general y pequeña empresa: CTS, gratificación y vacaciones. Microempresa: solo vacaciones.
function regimenAdmite(r: string, tipo: TipoBeneficio) {
  if (r === 'GENERAL' || r === 'PEQUENA_EMPRESA') return true;
  return r === 'MICROEMPRESA' && tipo === 'VACACIONES';
}
const mayor = (a: string, b: string) => a > b ? a : b;

function sumarMeses(s: string, cantidad: number) {
  const d = fecha(s);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + cantidad;
  const ultimo = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), ultimo))));
}

function inicioSemestre(tipo: TipoBeneficio, corte: string, alta: string) {
  const d = fecha(corte), y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (tipo === 'VACACIONES') return alta;
  if (tipo === 'GRATIFICACION') return iso(new Date(Date.UTC(y, m < 6 ? 0 : 6, 1)));
  return iso(new Date(Date.UTC(m < 4 ? y - 1 : y, m < 4 ? 10 : m < 10 ? 4 : 10, 1)));
}

function ultimoCierreCTS(corte: string) {
  const y = Number(corte.slice(0, 4));
  return corte >= `${y}-10-31` ? `${y}-10-31` : corte >= `${y}-04-30` ? `${y}-04-30` : `${y - 1}-10-31`;
}

// Tiempo referencial del contrato: un mes calendario completo equivale a 30 días.
// Los días parciales se computan provisionalmente; Finanzas verifica el récord real.
function periodo(desde: string, hasta: string) {
  let completos = 0, equivalentes = 0;
  if (desde > hasta) return { completos, equivalentes };
  const d = fecha(desde);
  let cursor = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  while (iso(cursor) <= hasta) {
    const fin = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0));
    const a = mayor(iso(cursor), desde), b = menor(iso(fin), hasta);
    if (a === iso(cursor) && b === iso(fin)) { completos++; equivalentes += 30; }
    else equivalentes += Math.min(30, Math.max(0, Math.round((fecha(b).getTime() - fecha(a).getTime()) / dia) + 1));
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }
  return { completos, equivalentes };
}

function anosCumplidos(alta: string, corte: string) {
  let anos = Math.max(0, Number(corte.slice(0, 4)) - Number(alta.slice(0, 4)));
  if (sumarMeses(alta, anos * 12) > corte) anos--;
  return Math.max(0, anos);
}

// Consulta únicamente las jornadas del contrato y sus incidencias, con paginación.
type Jornada = AsistenciaPlanilla & { planilla_incidencias: IncidenciaPlanilla[] | null };
async function historialAsistencia(id: string, desde: string, corte: string) {
  if (!supabase) throw new Error('Supabase no está configurado.');
  const jornadas: Jornada[] = [];
  for (let i = 0; ; i += 200) {
    const { data, error } = await supabase.from('planilla_asistencias')
      .select('*,planilla_incidencias(*)').eq('contrato_id', id)
      .gte('fecha', desde).lte('fecha', corte).order('id').range(i, i + 199);
    if (error) throw new Error(error.message);
    jornadas.push(...((data || []) as Jornada[]));
    if ((data || []).length < 200) return jornadas;
  }
}

type Datos = { form: EntradaBeneficio; desde: string; alertas: string[]; vacacionesRegistradas: number; ausencias: number; jornadas: number };

async function preparar(c: ContratoPlanilla, tipo: TipoBeneficio, corte: string, contratos: ContratoPlanilla[], historial: BeneficioGuardado[]): Promise<Datos> {
  const desde = mayor(c.fecha_inicio, inicioSemestre(tipo, corte, c.fecha_inicio));
  const [config, jornadas] = await Promise.all([
    c.asignacion_familiar ? obtenerParametrosMes(corte.slice(0, 7)) : Promise.resolve(null),
    historialAsistencia(c.id, desde, corte)
  ]);
  const alertas: string[] = [];
  const anteriores = contratos.some(x => x.id !== c.id && x.colaborador_id === c.colaborador_id && x.fecha_inicio < c.fecha_inicio);
  if (anteriores) alertas.push('Hay contratos anteriores: verifica continuidad laboral y beneficios acumulados.');
  const familiar = c.asignacion_familiar ? (config ? Number(config.parametros.asignacion) : NaN) : 0;
  if (!Number.isFinite(familiar)) alertas.push('Falta la asignación familiar del mes: configura los parámetros o ingresa la base revisada.');
  const form = { ...inicial, base: red(Number(c.sueldo_basico) + familiar) };
  const aprobada = (j: Jornada, t: IncidenciaPlanilla['tipo']) => (j.planilla_incidencias || []).some(i => i.tipo === t && i.estado === 'APROBADA');
  const ausencias = jornadas.filter(j => aprobada(j, 'FALTA_INJUSTIFICADA') || aprobada(j, 'PERMISO_SIN_GOCE')).length;
  const vacacionesRegistradas = jornadas.filter(j => aprobada(j, 'VACACIONES')).length;
  const pendientes = jornadas.filter(j => (j.planilla_incidencias || []).some(i => i.estado === 'PENDIENTE') || (j.estado === 'AUSENTE' && !(j.planilla_incidencias || []).some(i => i.estado === 'APROBADA'))).length;
  const extras = jornadas.filter(j => aprobada(j, 'HORAS_EXTRA')).length;
  if (pendientes) alertas.push(`${pendientes} jornadas con incidencias pendientes o ausencias sin clasificar. Revisa el récord.`);
  if (extras) alertas.push('Hay sobretiempo aprobado. Verifica remuneración variable regular efectivamente percibida y ajusta la base si corresponde.');
  if (ausencias) alertas.push(`${ausencias} faltas o permisos sin goce aprobados; verifica su efecto en el beneficio.`);
  if (!jornadas.length) alertas.push('No hay jornadas registradas en este tramo. El cálculo se basa en el contrato.');
  const p = periodo(desde, corte);
  if (tipo === 'CTS') {
    const antiguedadMinima = sumarMeses(c.fecha_inicio, 1) <= iso(new Date(fecha(corte).getTime() + dia));
    const total = antiguedadMinima ? Math.min(180, Math.max(0, p.equivalentes - ausencias)) : 0;
    form.meses = Math.floor(total / 30);
    form.dias = total % 30;
    if (!antiguedadMinima) alertas.push('El contrato aún no alcanza un mes de servicios. CTS provisional en cero, salvo continuidad previa.');
    if (c.regimen_laboral === 'PEQUENA_EMPRESA') alertas.push('Pequeña empresa: CTS de 15 remuneraciones diarias por año (mitad del régimen general), con tope acumulado de 90 remuneraciones diarias. Ingresa la media gratificación percibida.');
    if (!['04-30', '10-31'].includes(corte.slice(5))) alertas.push('CTS acumulada al corte elegido; no es un depósito semestral ordinario.');
    const d = fecha(corte), y = d.getUTCFullYear(), m = d.getUTCMonth();
    const gratiMes = iso(new Date(Date.UTC(m < 4 ? y - 1 : y, m < 4 || m >= 10 ? 11 : 6, 1)));
    // Noviembre a abril: gratificación de diciembre; mayo a octubre: julio.
    // Para cortes parciales anteriores al pago no se presume que hubo un abono.
    const finGrati = iso(new Date(Date.UTC(fecha(gratiMes).getUTCFullYear(), fecha(gratiMes).getUTCMonth() + 1, 0)));
    const inicioGrati = iso(new Date(Date.UTC(fecha(gratiMes).getUTCFullYear(), fecha(gratiMes).getUTCMonth() === 6 ? 0 : 6, 1)));
    const finSemestreGrati = fecha(gratiMes).getUTCMonth() === 6 ? `${fecha(gratiMes).getUTCFullYear()}-06-30` : finGrati;
    const posible = anteriores || (gratiMes <= corte && c.fecha_inicio <= menor(corte, finSemestreGrati));
    form.grati = posible ? NaN : 0;
    if (posible) {
      const estimacion = historial.find(b => b.contrato_id === c.id && b.tipo === 'GRATIFICACION' && b.corte >= inicioGrati && b.corte <= menor(corte, finSemestreGrati));
      alertas.push('Confirma la gratificación realmente percibida. ' + (estimacion ? `Existe una estimación de ${soles(estimacion.resultado.monto)}, pero no acredita pago.` : 'No existe un registro de pago en este módulo.'));
    }
  } else if (tipo === 'GRATIFICACION') {
    form.meses = Math.min(6, p.completos);
    form.tasa = NaN;
    if (c.regimen_laboral === 'PEQUENA_EMPRESA') alertas.push('Pequeña empresa: la gratificación es media remuneración en julio y en diciembre, más la bonificación extraordinaria.');
    if (form.meses > 0) alertas.push('La cobertura EsSalud o EPS se toma de la ficha del trabajador; si no tiene ficha, selecciónala.');
    else alertas.push('No hay meses calendario completos en el semestre al corte seleccionado.');
  } else {
    const anos = anosCumplidos(c.fecha_inicio, corte);
    const diasPorAno = reglas(c.regimen_laboral).diasVacaciones;
    form.derecho = anos * diasPorAno <= 365 ? anos * diasPorAno : NaN;
    if (anos * diasPorAno > 365) alertas.push('El derecho teórico excede el límite del registro (365 días). Revisa los periodos de vacaciones por separado.');
    form.tomado = anos > 0 || vacacionesRegistradas > 0 || anteriores ? NaN : 0;
    if (anos > 0) alertas.push(`El derecho sugerido supone ${diasPorAno} días por año (${NOMBRE_REGIMEN[(c.regimen_laboral in NOMBRE_REGIMEN ? c.regimen_laboral : 'OTRO') as RegimenLaboral]}) y cumplimiento del récord. Verifica el derecho real y días gozados.`);
    if (vacacionesRegistradas) alertas.push(`${vacacionesRegistradas} jornadas con vacaciones aprobadas; no equivalen necesariamente a días naturales gozados.`);
    if (anos === 0) alertas.push('Todavía no se cumple un año en este contrato. No se calculan vacaciones truncas ni anticipadas.');
  }
  if (c.horas_semanales < 24) alertas.push('Jornada semanal reducida: verifica las condiciones de elegibilidad aplicables.');
  form.sustento = `Estimación contractual ${desde} al ${corte}. ${jornadas.length} jornadas registradas; ${ausencias} faltas/permisos sin goce. Base contractual y parámetros disponibles. Finanzas debe validar récord, pagos y conceptos computables.`;
  return { form, desde, alertas, vacacionesRegistradas, ausencias, jornadas: jornadas.length };
}

type CampoNumerico = 'base' | 'meses' | 'dias' | 'grati' | 'derecho' | 'tomado';
function vistaPrevia(tipo: TipoBeneficio, f: EntradaBeneficio, regimen: string) {
  const r = reglas(regimen);
  if (tipo === 'CTS') { const monto = red((f.base + f.grati / 6) * (f.meses / 12 + f.dias / 360) * r.factorCts); return { monto, bono: 0, total: monto, saldo: 0 }; }
  if (tipo === 'GRATIFICACION') { const monto = red(f.base * f.meses / 6 * r.factorGratificacion), bono = f.meses === 0 ? 0 : red(monto * f.tasa / 100); return { monto, bono, total: red(monto + bono), saldo: 0 }; }
  const saldo = f.derecho - f.tomado, monto = red(f.base * saldo / 30); return { monto, bono: 0, total: monto, saldo };
}

export function PlanillaBeneficios({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const permitido = usuarioActual.activo && usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas');
  const [personas, setPersonas] = useState<ColaboradorPlanilla[]>([]);
  const [contratos, setContratos] = useState<ContratoPlanilla[]>([]);
  const [historial, setHistorial] = useState<BeneficioGuardado[]>([]);
  const [fichas, setFichas] = useState<FilaFicha[]>([]);
  const [editor, setEditor] = useState(false);
  const { dialogos, solicitar, confirmar } = useDialogos();
  const [id, setId] = useState('');
  const [tipo, setTipo] = useState<TipoBeneficio>('CTS');
  const [corte, setCorte] = useState(hoy);
  const [form, setForm] = useState<EntradaBeneficio>(inicial);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [resultado, setResultado] = useState<ResultadoBeneficio | null>(null);
  const [revision, setRevision] = useState<BeneficioGuardado | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [preparando, setPreparando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const c = contratos.find(x => x.id === id);
  const nombre = (x: string) => personas.find(p => p.id === x)?.nombre_completo || 'Colaborador histórico';
  const maxCorte = c?.fecha_fin ? menor(c.fecha_fin, hoy()) : hoy();
  const bloqueado = cargando || preparando || ocupado;

  async function cargar() {
    setCargando(true); setError(''); setResultado(null); setDatos(null);
    try {
      const [p, b, fi] = await Promise.all([listarPlanillas(), listarBeneficios(), listarFichas().catch(() => [] as FilaFicha[])]);
      setPersonas(p.personal); setContratos(p.contratos); setHistorial(b); setFichas(fi);
      const seleccionado = p.contratos.find(x => x.id === id) || (p.contratos.length === 1 ? p.contratos[0] : undefined);
      if (seleccionado) { setId(seleccionado.id); setCorte(v => mayor(seleccionado.fecha_inicio, menor(v, menor(seleccionado.fecha_fin || hoy(), hoy())))); }
      else setId('');
    } catch (e) { setError(mensajeError(e)); }
    finally { setCargando(false); }
  }
  useEffect(() => { if (permitido) void cargar(); }, [usuarioActual.id, permitido]);

  useEffect(() => {
    setResultado(null); setDatos(null); setForm(inicial); setMensaje('');
    if (!permitido || cargando || !c || corte < c.fecha_inicio || corte > maxCorte || !regimenAdmite(c.regimen_laboral, tipo)) { setPreparando(false); return; }
    let vigente = true;
    setPreparando(true); setError('');
    preparar(c, tipo, corte, contratos, historial).then(d => {
      if (!vigente) return;
      setDatos(d);
      const salud = fichas.find(f => f.colaborador_id === c.colaborador_id)?.ficha?.seguro_salud;
      const sugerido = tipo === 'GRATIFICACION' && salud ? { ...d.form, tasa: salud === 'EPS' ? 6.75 : 9 } : d.form;
      setForm(revision && revision.contrato_id === c.id && revision.tipo === tipo && revision.corte === corte ? { ...revision.entradas, verificado: false } : sugerido);
    }).catch(e => { if (vigente) setError(mensajeError(e)); }).finally(() => { if (vigente) setPreparando(false); });
    return () => { vigente = false; };
  // El historial se refresca tras guardar sin invalidar el resultado mostrado.
  }, [id, tipo, corte, contratos, cargando, permitido, recarga, revision, fichas]);

  // Pago de gratificación (aparece en la boleta del mes de pago) o depósito de CTS en la cuenta del trabajador.
  async function registrarPago(b: BeneficioGuardado) {
    const ficha = fichas.find(f => f.colaborador_id === contratos.find(x => x.id === b.contrato_id)?.colaborador_id)?.ficha;
    const quien = nombre(contratos.find(x => x.id === b.contrato_id)?.colaborador_id || '');
    const v = await solicitar(b.tipo === 'CTS'
      ? { titulo: 'Registrar depósito de CTS', descripcion: `${quien} · ${soles(b.resultado.total)} · plazo: 15 de mayo y 15 de noviembre`, textoConfirmar: 'Registrar depósito', campos: [
          { nombre: 'fecha', etiqueta: 'Fecha de depósito', tipo: 'date', valor: hoy(), requerido: true },
          { nombre: 'banco', etiqueta: 'Banco depositario', valor: ficha?.banco_cts || '', requerido: true },
          { nombre: 'constancia', etiqueta: 'N.º de constancia u operación', requerido: true }] }
      : { titulo: 'Registrar pago de gratificación', descripcion: `${quien} · ${soles(b.resultado.total)} (incluye bonificación) · plazo: 15 de julio y 15 de diciembre`, textoConfirmar: 'Registrar pago', campos: [
          { nombre: 'fecha', etiqueta: 'Fecha de pago', tipo: 'date', valor: hoy(), requerido: true, ayuda: 'Aparecerá en la boleta del mes de esta fecha.' }] });
    if (!v) return;
    setOcupado(true); setError(''); setMensaje('');
    try { await registrarPagoBeneficio(b.id, v.fecha, v.banco || '', v.constancia || ''); setMensaje(b.tipo === 'CTS' ? 'Depósito de CTS registrado.' : 'Pago registrado: la gratificación aparecerá en la boleta del mes de pago.'); setHistorial(await listarBeneficios()); }
    catch (e) { setError(mensajeError(e)); }
    finally { setOcupado(false); }
  }

  function cambiar<K extends keyof EntradaBeneficio>(k: K, v: EntradaBeneficio[K]) {
    setForm(old => ({ ...old, [k]: v, ...(k === 'verificado' ? {} : { verificado: false }) }));
    setResultado(null);
  }
  const campos: [CampoNumerico, string][] = tipo === 'CTS' ? [['base', 'Base computable antes del sexto de gratificación (S/)'], ['meses', 'Meses computables completos'], ['dias', 'Días computables adicionales'], ['grati', 'Gratificación semestral percibida (S/)']] : tipo === 'GRATIFICACION' ? [['base', 'Remuneración computable (S/)'], ['meses', 'Meses calendario computables completos']] : [['base', 'Remuneración vacacional computable (S/)'], ['derecho', 'Días de derecho vacacional'], ['tomado', 'Días naturales gozados']];
  const valoresValidos = campos.every(([k]) => Number.isFinite(form[k]) && form[k] >= 0 && form[k] <= (k === 'meses' ? 6 : k === 'dias' ? 29 : k === 'derecho' || k === 'tomado' ? 365 : 10000000))
    && (tipo !== 'CTS' || (Number.isInteger(form.meses) && Number.isInteger(form.dias) && form.meses * 30 + form.dias <= 180))
    && (tipo !== 'GRATIFICACION' || (Number.isInteger(form.meses) && (form.meses === 0 || [9, 6.75].includes(form.tasa))))
    && (tipo !== 'VACACIONES' || form.tomado <= form.derecho);
  const previo = datos && valoresValidos && c ? vistaPrevia(tipo, form, c.regimen_laboral) : null;
  const listo = !!c && !!datos && !bloqueado && regimenAdmite(c.regimen_laboral, tipo) && corte >= c.fecha_inicio && corte <= maxCorte && valoresValidos && form.verificado && !!form.sustento.trim() && form.sustento.trim().length <= 300;

  async function generar() {
    if (!listo || !c) return;
    if (historial.some(b => b.contrato_id === c.id && b.tipo === tipo && b.corte === corte) && !(await confirmar({ titulo: 'Actualizar estimación', descripcion: 'Ya existe una estimación para este trabajador, beneficio y fecha de corte. ¿Deseas reemplazarla?', textoConfirmar: 'Actualizar' }))) return;
    setOcupado(true); setError(''); setMensaje(''); setResultado(null);
    try {
      // La RPC exige una tasa válida incluso cuando no hay meses computables.
      // En ese caso el bono es cero con cualquiera de las tasas; no se presume cobertura.
      const entrada = tipo === 'GRATIFICACION' && form.meses === 0 && !Number.isFinite(form.tasa) ? { ...form, tasa: 9 } : form;
      const r = await calcularBeneficio(c.id, tipo, corte, entrada, false, null);
      const guardado = await calcularBeneficio(c.id, tipo, corte, entrada, true, r.huella);
      setResultado(guardado); setForm(f => ({ ...f, verificado: false }));
      setMensaje('Estimación guardada. No implica aprobación ni pago.');
      try { setHistorial(await listarBeneficios()); } catch (e) { setError('La estimación fue guardada, pero no se pudo actualizar el historial: ' + mensajeError(e)); }
    } catch (e) { setError(mensajeError(e)); }
    finally { setOcupado(false); }
  }

  function campoNumero(k: CampoNumerico, titulo: string) {
    return <label key={k} className="text-sm">{titulo}<input className={campo} type="number" min="0" max={k === 'meses' ? 6 : k === 'dias' ? 29 : k === 'derecho' || k === 'tomado' ? 365 : 10000000} step={k === 'meses' || k === 'dias' ? '1' : '0.01'} disabled={bloqueado} value={Number.isFinite(form[k]) ? form[k] : ''} onChange={e => cambiar(k, e.target.value === '' ? NaN : Number(e.target.value))}/></label>;
  }

  if (!permitido) return <div className={panel}>Acceso no autorizado.</div>;
  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Beneficios sociales" descripcion="CTS, gratificaciones y vacaciones según el régimen del contrato. Calcula la estimación y, cuando se pague o deposite, regístralo: la gratificación pagada aparece en la boleta del mes."
      acciones={<><button className={secundario} disabled={bloqueado} onClick={() => { setRevision(null); void cargar(); }}>Actualizar</button><button className={boton} disabled={bloqueado || !contratos.length} onClick={() => { setRevision(null); setResultado(null); if (!id && contratos[0]) setId(contratos[0].id); setEditor(true); }}>+ Nueva estimación</button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Indicador etiqueta="CTS por depositar" valor={soles(historial.filter(b => b.tipo === 'CTS' && (b as BeneficioConPago).estado !== 'PAGADO').reduce((s, b) => s + Number(b.resultado.total), 0))} tono="dorado" detalle="Plazo: 15 de mayo y 15 de noviembre" />
        <Indicador etiqueta="Gratificaciones por pagar" valor={soles(historial.filter(b => b.tipo === 'GRATIFICACION' && (b as BeneficioConPago).estado !== 'PAGADO').reduce((s, b) => s + Number(b.resultado.total), 0))} tono="dorado" detalle="Plazo: 15 de julio y 15 de diciembre" />
        <Indicador etiqueta="Pagados o depositados" valor={historial.filter(b => (b as BeneficioConPago).estado === 'PAGADO').length} tono="verde" detalle={`de ${historial.length} estimaciones`} />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    <Modal abierto={editor} ancho="xl" titulo={revision ? 'Revisar estimación' : 'Nueva estimación'} descripcion="Elige el trabajador, el beneficio y la fecha de corte. Los datos se proponen desde el contrato y la asistencia." onCerrar={() => { setEditor(false); setRevision(null); }}>
      <div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium text-stone-700">Colaborador y contrato<select className={campo} value={id} disabled={cargando || ocupado} onChange={e => { const nuevo = contratos.find(x => x.id === e.target.value); setRevision(null); setId(e.target.value); if (nuevo) setCorte(mayor(nuevo.fecha_inicio, menor(hoy(), nuevo.fecha_fin || hoy()))); }}><option value="">Seleccionar</option>{contratos.map(x => <option value={x.id} key={x.id}>{nombre(x.colaborador_id)} · {x.fecha_inicio} · {NOMBRE_REGIMEN[(x.regimen_laboral in NOMBRE_REGIMEN ? x.regimen_laboral : 'OTRO') as RegimenLaboral]}</option>)}</select></label>
        <label className="text-sm font-medium text-stone-700">Beneficio<select className={campo} value={tipo} disabled={cargando || ocupado} onChange={e => { setRevision(null); setTipo(e.target.value as TipoBeneficio); }}>{Object.entries(nombres).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="text-sm font-medium text-stone-700">Fecha de corte<input className={campo} type="date" value={corte} min={c?.fecha_inicio} max={maxCorte} disabled={cargando || ocupado} onChange={e => { if (e.target.value) { setRevision(null); setCorte(e.target.value); } }}/></label>
      </div>
      {c && tipo === 'CTS' && ultimoCierreCTS(maxCorte) >= c.fecha_inicio && <button type="button" className={`${secundario} mt-3`} disabled={cargando || ocupado} onClick={() => { setRevision(null); setCorte(ultimoCierreCTS(maxCorte)); }}>Usar último cierre CTS</button>}
      {cargando || preparando ? <p className="mt-4 text-sm text-stone-500">Recuperando información y calculando...</p> : c && !regimenAdmite(c.regimen_laboral, tipo) ? <p className="mt-4 text-sm text-amber-800">{c.regimen_laboral === 'MICROEMPRESA' ? 'En la microempresa no corresponde CTS ni gratificación.' : 'Este régimen requiere cálculo especializado.'}</p> : c && (corte < c.fecha_inicio || corte > maxCorte) ? <p className="mt-4 text-sm text-amber-800">Selecciona un corte válido dentro del contrato y no posterior a hoy.</p> : null}
      {c && datos && !preparando && !cargando && <form className="mt-4 space-y-4" onSubmit={e => { e.preventDefault(); void generar(); }}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">{nombres[tipo]} · {nombre(c.colaborador_id)}</h4><button type="button" className={secundario} disabled={bloqueado} onClick={() => { setRevision(null); setRecarga(n => n + 1); }}>Recalcular desde registros</button></div>
        <p className="text-sm text-stone-500">Periodo de referencia: {datos.desde} al {corte} · {datos.jornadas} jornadas registradas</p>
        {revision && <p className="text-sm text-amber-800">Revisión de una estimación guardada. Puedes recuperar los datos actuales con Recalcular.</p>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {campos.map(([k, t]) => <div key={k} className="rounded-xl border border-stone-200 bg-stone-50 p-3"><p className="text-xs text-stone-500">{t}</p><strong className="mt-1 block">{Number.isFinite(form[k]) ? k === 'base' || k === 'grati' ? soles(form[k]) : form[k] : 'Pendiente de verificar'}</strong></div>)}
        </div>
        {datos.alertas.length > 0 && <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><strong>Datos que requieren revisión</strong><ul className="mt-1 list-disc pl-5">{datos.alertas.map(a => <li key={a}>{a}</li>)}</ul></div>}
        {campos.some(([k]) => !Number.isFinite(datos.form[k])) && <div className="grid gap-3 sm:grid-cols-2">{campos.filter(([k]) => !Number.isFinite(datos.form[k])).map(([k, t]) => campoNumero(k, t))}</div>}
        {tipo === 'GRATIFICACION' && <label className="block text-sm">Cobertura de salud<select className={campo} value={Number.isFinite(form.tasa) ? form.tasa : ''} disabled={bloqueado} onChange={e => cambiar('tasa', e.target.value === '' ? NaN : Number(e.target.value))}><option value="">Seleccionar cobertura real</option><option value={9}>EsSalud (9%)</option><option value={6.75}>EPS (6.75%)</option></select></label>}
        <details className="rounded-xl border border-stone-200 p-4"><summary className="cursor-pointer text-sm font-semibold">Ajustes excepcionales y sustento</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">{campos.map(([k, t]) => campoNumero(k, t))}</div><label className="mt-3 block text-sm">Sustento de base y periodo computable<textarea className={campo} rows={3} maxLength={300} required disabled={bloqueado} value={form.sustento} onChange={e => cambiar('sustento', e.target.value)}/></label></details>
        {previo && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4"><p className="text-sm text-emerald-800">{tipo === 'VACACIONES' ? `Saldo referencial: ${previo.saldo} días` : `Beneficio: ${soles(previo.monto)}${tipo === 'GRATIFICACION' ? ` · Bonificación: ${soles(previo.bono)}` : ''}`}</p><p className="mt-1 text-xs text-emerald-800">{tipo === 'VACACIONES' ? 'Valor referencial del saldo (no es pago adicional)' : 'Total estimado'}</p><strong className="text-2xl text-emerald-800">{soles(previo.total)}</strong></div>}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={form.verificado} disabled={bloqueado || !valoresValidos} onChange={e => cambiar('verificado', e.target.checked)}/>Confirmo elegibilidad, récord, remuneración computable y datos pendientes. Esta es una estimación, no una autorización de pago.</label>
        <button className={boton} disabled={!listo}>{ocupado ? 'Procesando...' : 'Generar y guardar estimación'}</button>
      </form>}
      {resultado && <div className="mt-4 rounded-xl border border-stone-200 p-4"><p className="text-sm text-stone-500">Resultado guardado por Supabase</p><strong className="text-xl">{soles(resultado.total)}</strong>{tipo === 'VACACIONES' && <p>{resultado.saldo_dias} días de saldo</p>}</div>}
      </div>
    </Modal>
    <section className={panel}><h3 className="mb-3 font-bold">Historial de estimaciones</h3><div className="overflow-x-auto rounded-2xl border border-stone-200"><table className="w-full text-left text-sm"><thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500"><tr>{['Colaborador', 'Beneficio', 'Corte', 'Total estimado / saldo', 'Estado', 'Acción'].map(t => <th className="p-3" key={t}>{t}</th>)}</tr></thead><tbody>{historial.map(b => <tr className="border-b border-stone-100" key={b.id}><td className="p-3">{nombre(contratos.find(x => x.id === b.contrato_id)?.colaborador_id || '')}</td><td className="p-3">{nombres[b.tipo]}</td><td className="p-3">{b.corte}</td><td className="p-3">{b.tipo === 'VACACIONES' ? `${b.resultado.saldo_dias} días · ` : ''}{soles(b.resultado.total)}</td><td className="p-3">{(b as BeneficioConPago).estado === 'PAGADO' ? <Etiqueta tono="verde">{b.tipo === 'CTS' ? 'Depositada' : 'Pagada'} {(b as BeneficioConPago).fecha_pago}</Etiqueta> : <Etiqueta tono="dorado">Estimado</Etiqueta>}</td><td className="flex flex-wrap gap-2 p-3">{(b as BeneficioConPago).estado !== 'PAGADO' && <button className={secundario} disabled={bloqueado} onClick={() => { setRevision(b); setId(b.contrato_id); setTipo(b.tipo); setCorte(b.corte); setRecarga(n => n + 1); setEditor(true); }}>Revisar</button>}{(b as BeneficioConPago).estado !== 'PAGADO' && b.tipo !== 'VACACIONES' && <button className={boton} disabled={bloqueado} onClick={() => void registrarPago(b)}>{b.tipo === 'CTS' ? 'Registrar depósito' : 'Registrar pago'}</button>}</td></tr>)}</tbody></table>{!historial.length && <p className="p-3 text-sm text-stone-500">No hay estimaciones guardadas.</p>}</div></section>
  </div>;
}
