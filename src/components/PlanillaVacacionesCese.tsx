import React, { useEffect, useMemo, useState } from 'react';
import type { PerfilUsuario } from '../types/erp';
import type { ColaboradorPlanilla, ContratoPlanilla } from '../types/planillas';
import type { BeneficioGuardado } from '../types/planillaAutomatica';
import type { CeseGuardado, EntradaCese, FilaFicha, GoceVacaciones, MotivoCese, ResultadoCese } from '../types/planillasExtra';
import { listarPlanillas } from '../lib/planillas';
import { listarBeneficios, obtenerParametrosMes } from '../lib/planillaAutomatica';
import { anularVacaciones, calcularCese, listarCeses, listarFichas, listarVacaciones, registrarVacaciones } from '../lib/planillasExtra';
import { EMPRESA, REGLAS_REGIMEN, type RegimenLaboral } from '../config/empresa';
import { abrirImpresion, boton, cabecera, campo, esc, fechaPe, hoy, mensajeError, nombreRegimen, panel, peligro, red, secundario, soles, tabla } from './planillaUi';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, FilaImporte, Indicador, Modal, Tarjeta, Vacio, useDialogos } from './planillaComponentes';

const MOTIVOS: [MotivoCese, string][] = [['RENUNCIA', 'Renuncia voluntaria'], ['DESPIDO_ARBITRARIO', 'Despido arbitrario (con indemnización)'], ['TERMINO_CONTRATO', 'Vencimiento del contrato'], ['MUTUO_DISENSO', 'Mutuo disenso'], ['FALTA_GRAVE', 'Despido por falta grave'], ['OTRO', 'Otro']];
const f = (s: string) => new Date(s + 'T00:00:00Z');
const iso = (d: Date) => d.toISOString().slice(0, 10);
const sumarAnos = (s: string, n: number) => { const d = f(s); d.setUTCFullYear(d.getUTCFullYear() + n); return iso(d); };
const reglas = (r: string) => REGLAS_REGIMEN[(r in REGLAS_REGIMEN ? r : 'OTRO') as RegimenLaboral];

// Meses completos y días restantes entre dos fechas (inclusive), contando meses de 30 días.
function mesesDias(desde: string, hasta: string) {
  if (desde > hasta) return { meses: 0, dias: 0 };
  const a = f(desde), b = f(hasta);
  let meses = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  let dias = b.getUTCDate() - a.getUTCDate() + 1;
  if (dias < 0) { meses -= 1; dias += 30; }
  if (dias >= 30) { meses += 1; dias -= 30; }
  return { meses: Math.max(0, meses), dias: Math.max(0, Math.min(29, dias)) };
}

// Periodos vacacionales: cada año cumplido genera el derecho; debe gozarse dentro del año siguiente.
function periodosVacaciones(c: ContratoPlanilla, goces: GoceVacaciones[], corte: string) {
  const dias = reglas(c.regimen_laboral).diasVacaciones;
  let gozados = goces.filter(g => g.contrato_id === c.id && !g.anulado).reduce((s, g) => s + g.dias, 0);
  const lista: { n: number; desde: string; ganado: string; vence: string; derecho: number; usado: number; estado: string }[] = [];
  for (let n = 1; n <= 40; n++) {
    const ganado = sumarAnos(c.fecha_inicio, n);
    if (ganado > corte) break;
    const usado = Math.min(dias, gozados); gozados -= usado;
    const vence = sumarAnos(ganado, 1);
    lista.push({ n, desde: sumarAnos(c.fecha_inicio, n - 1), ganado, vence, derecho: dias, usado, estado: usado >= dias ? 'Gozado' : vence < corte ? 'Vencido (pago de indemnización vacacional)' : 'Pendiente' });
  }
  return { lista, adelantados: gozados, dias };
}

export function PlanillaVacacionesCese({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const permitido = usuarioActual.activo && usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas');
  const [personas, setPersonas] = useState<ColaboradorPlanilla[]>([]);
  const [contratos, setContratos] = useState<ContratoPlanilla[]>([]);
  const [goces, setGoces] = useState<GoceVacaciones[]>([]);
  const [ceses, setCeses] = useState<CeseGuardado[]>([]);
  const [beneficios, setBeneficios] = useState<BeneficioGuardado[]>([]);
  const [fichas, setFichas] = useState<FilaFicha[]>([]);
  const [id, setId] = useState('');
  const [goce, setGoce] = useState({ desde: hoy(), hasta: hoy(), obs: '' });
  const [cese, setCese] = useState<{ fecha: string; motivo: MotivoCese; e: EntradaCese } | null>(null);
  const [resultado, setResultado] = useState<ResultadoCese | null>(null);
  const [verGoce, setVerGoce] = useState(false);
  const { dialogos, confirmar } = useDialogos();
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  async function cargar() {
    setCargando(true); setError('');
    try {
      const [p, g, cs, b, fi] = await Promise.all([listarPlanillas(), listarVacaciones(), listarCeses(), listarBeneficios(), listarFichas()]);
      setPersonas(p.personal); setContratos(p.contratos); setGoces(g); setCeses(cs); setBeneficios(b); setFichas(fi);
    } catch (e) { setError(mensajeError(e)); }
    finally { setCargando(false); }
  }
  useEffect(() => { if (permitido) void cargar(); }, [permitido]);

  const c = contratos.find(x => x.id === id);
  const nombre = (cid: string) => personas.find(p => p.id === contratos.find(x => x.id === cid)?.colaborador_id)?.nombre_completo || 'Colaborador';
  const vac = useMemo(() => c ? periodosVacaciones(c, goces, c.fecha_fin && c.fecha_fin < hoy() ? c.fecha_fin : hoy()) : null, [c, goces]);

  async function accion(fn: () => Promise<unknown>, ok: string) {
    setOcupado(true); setError(''); setMensaje('');
    try { await fn(); setMensaje(ok); await cargar(); return true; }
    catch (e) { setError(mensajeError(e)); return false; }
    finally { setOcupado(false); }
  }

  // Propuesta de liquidación a partir del contrato, la asistencia de vacaciones y los beneficios pagados.
  async function prepararCese() {
    if (!c) return;
    setError(''); setResultado(null);
    const fecha = c.fecha_fin && c.fecha_fin < hoy() ? c.fecha_fin : hoy();
    let familiar = 0;
    if (c.asignacion_familiar) { try { const p = await obtenerParametrosMes(fecha.slice(0, 7)); familiar = Number(p?.parametros.asignacion || 0); } catch { familiar = 0; } }
    setCese({ fecha, motivo: 'RENUNCIA', e: entradaSugerida(c, fecha, familiar) });
  }
  function entradaSugerida(ct: ContratoPlanilla, fecha: string, familiar: number): EntradaCese {
    const base = red(Number(ct.sueldo_basico) + familiar);
    const y = Number(fecha.slice(0, 4)), m = Number(fecha.slice(5, 7));
    // CTS: desde el último cierre (30/04 o 31/10).
    const corteCts = m >= 11 ? `${y}-11-01` : m >= 5 ? `${y}-05-01` : `${y - 1}-11-01`;
    const cts = mesesDias(ct.fecha_inicio > corteCts ? ct.fecha_inicio : corteCts, fecha);
    // Gratificación trunca: meses calendario completos del semestre.
    const inicioSem = m >= 7 ? `${y}-07-01` : `${y}-01-01`;
    const desdeG = ct.fecha_inicio > inicioSem ? ct.fecha_inicio : inicioSem;
    const g = mesesDias(desdeG, fecha);
    const mesesGrati = Math.min(6, g.meses);
    const ultimaGrati = beneficios.filter(b => b.contrato_id === ct.id && b.tipo === 'GRATIFICACION').sort((a, b) => b.corte.localeCompare(a.corte))[0];
    const servicio = mesesDias(ct.fecha_inicio, fecha);
    const per = periodosVacaciones(ct, goces, fecha);
    const pendientes = per.lista.filter(p => p.estado !== 'Gozado').reduce((s, p) => s + (p.derecho - p.usado), 0);
    const ultimoAniv = sumarAnos(ct.fecha_inicio, per.lista.length);
    const trunco = mesesDias(ultimoAniv, fecha);
    const ficha = fichas.find(x => x.colaborador_id === ct.colaborador_id)?.ficha;
    return {
      base, ultima_grati: ultimaGrati ? Number(ultimaGrati.resultado.monto) : 0, meses_cts: Math.min(6, cts.meses), dias_cts: cts.meses >= 6 ? 0 : cts.dias,
      meses_grati: mesesGrati, tasa_bono: ficha?.seguro_salud === 'EPS' ? 6.75 : 9, dias_vac_pendientes: Math.max(0, pendientes),
      meses_vac_truncos: Math.min(11, trunco.meses), dias_vac_truncos: trunco.dias, anos_servicio: Math.floor(servicio.meses / 12), meses_servicio: servicio.meses % 12,
      otros_ingresos: 0, otros_descuentos: 0, verificado: false,
      sustento: `Propuesta automática al ${fecha}: base contractual${familiar ? ' + asignación familiar' : ''}, ${per.lista.length} periodo(s) vacacional(es) cumplido(s).`,
    };
  }
  const cambiarE = <K extends keyof EntradaCese>(k: K, v: EntradaCese[K]) => { setCese(x => x && ({ ...x, e: { ...x.e, [k]: v, ...(k === 'verificado' ? {} : { verificado: false }) } })); setResultado(null); };

  async function calcular(guardar: boolean) {
    if (!c || !cese) return;
    setOcupado(true); setError(''); setMensaje('');
    try {
      const r = await calcularCese(c.id, cese.fecha, cese.motivo, cese.e, false, null);
      if (guardar) { const g = await calcularCese(c.id, cese.fecha, cese.motivo, cese.e, true, r.huella); setResultado(g); setMensaje('Liquidación guardada. Registra la fecha de fin del contrato en “Personal y contratos” si aún no lo hiciste.'); await cargar(); }
      else setResultado(r);
    } catch (e) { setError(mensajeError(e)); }
    finally { setOcupado(false); }
  }

  function imprimir(cs: { fecha: string; motivo: MotivoCese; e: EntradaCese; r: ResultadoCese }, ct: ContratoPlanilla) {
    const persona = fichas.find(x => x.colaborador_id === ct.colaborador_id);
    const fila = (k: string, v: number) => `<tr><td>${esc(k)}</td><td class="num">${soles(v)}</td></tr>`;
    const ok = abrirImpresion('Liquidación de beneficios sociales', `<h1>${esc(EMPRESA.razonSocial)}</h1><p>RUC ${EMPRESA.ruc} · ${esc(EMPRESA.domicilioFiscal)}</p>
      <h2>Liquidación de beneficios sociales</h2>
      <div class="grid"><p><b>Trabajador:</b> ${esc(persona?.nombre_completo || nombre(ct.id))}</p><p><b>DNI:</b> ${esc(persona?.dni || '')}</p>
      <p><b>Cargo:</b> ${esc(persona?.cargo || '')}</p><p><b>Régimen laboral:</b> ${esc(nombreRegimen(ct.regimen_laboral))}</p>
      <p><b>Fecha de ingreso:</b> ${fechaPe(persona?.ficha?.fecha_ingreso || ct.fecha_inicio)}</p><p><b>Fecha de cese:</b> ${fechaPe(cs.fecha)}</p>
      <p><b>Motivo:</b> ${esc(MOTIVOS.find(m => m[0] === cs.motivo)?.[1])}</p><p><b>Tiempo de servicios:</b> ${cs.e.anos_servicio} año(s) y ${cs.e.meses_servicio} mes(es)</p>
      <p><b>Remuneración computable:</b> ${soles(cs.e.base)}</p></div>
      <table><thead><tr><th>Concepto</th><th>Importe</th></tr></thead><tbody>
      ${fila(`CTS trunca (${cs.e.meses_cts} meses y ${cs.e.dias_cts} días)`, cs.r.cts)}${fila(`Gratificación trunca (${cs.e.meses_grati} meses)`, cs.r.gratificacion)}
      ${fila(`Bonificación extraordinaria (${cs.e.tasa_bono} %)`, cs.r.bonificacion)}${fila(`Vacaciones no gozadas (${cs.e.dias_vac_pendientes} días)`, cs.r.vacaciones_pendientes)}
      ${fila(`Vacaciones truncas (${cs.e.meses_vac_truncos} meses y ${cs.e.dias_vac_truncos} días)`, cs.r.vacaciones_truncas)}${cs.r.indemnizacion ? fila('Indemnización por despido arbitrario', cs.r.indemnizacion) : ''}
      ${cs.r.otros_ingresos ? fila('Otros ingresos', cs.r.otros_ingresos) : ''}${cs.r.otros_descuentos ? fila('Descuentos', -cs.r.otros_descuentos) : ''}
      </tbody><tfoot><tr><th>Total a pagar</th><th class="num">${soles(cs.r.total)}</th></tr></tfoot></table>
      <p style="margin-top:8px">Las vacaciones y la gratificación trunca están afectas a aportes y quinta categoría según corresponda; la CTS y la indemnización son inafectas. Plazo de pago: 48 horas desde el cese.</p>
      <div class="firmas"><div>Empleador</div><div>Trabajador<br>DNI ${esc(persona?.dni || '')}</div></div>`);
    if (!ok) setError('Permite las ventanas emergentes para imprimir.');
  }

  if (!permitido) return <div className={panel}>Acceso no autorizado.</div>;
  const ceseGuardado = ceses.find(x => x.contrato_id === id);
  const etq = 'text-sm font-medium text-stone-700';
  const saldo = vac ? vac.lista.reduce((s, p) => s + p.derecho - p.usado, 0) - vac.adelantados : 0;
  const motivoTexto = (m: MotivoCese) => MOTIVOS.find(x => x[0] === m)?.[1] || m;
  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Vacaciones y cese" descripcion="Control de vacaciones (30 días en régimen general; 15 días en micro y pequeña empresa) y liquidación de beneficios sociales al terminar el vínculo laboral.">
      <label className={'block max-w-xl ' + etq}>Trabajador<select className={campo} value={id} disabled={cargando} onChange={e => { setId(e.target.value); setCese(null); setResultado(null); }}><option value="">Selecciona un trabajador</option>{contratos.map(x => <option key={x.id} value={x.id}>{nombre(x.id)} · desde {fechaPe(x.fecha_inicio)} · {nombreRegimen(x.regimen_laboral)}</option>)}</select></label>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />
    {!c && !cargando && <Vacio titulo="Selecciona un trabajador" texto="Verás sus periodos vacacionales, los días gozados y podrás preparar su liquidación por cese." />}

    {c && vac && <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Tarjeta titulo={`Vacaciones · ${vac.dias} días por año`} descripcion={nombreRegimen(c.regimen_laboral)} acciones={<button className={boton} onClick={() => setVerGoce(true)}>+ Registrar vacaciones</button>}>
        <div className="grid gap-3 sm:grid-cols-4">
          <Indicador etiqueta="Periodos cumplidos" valor={vac.lista.length} />
          <Indicador etiqueta="Días ganados" valor={vac.lista.reduce((s, p) => s + p.derecho, 0)} />
          <Indicador etiqueta="Días gozados" valor={vac.lista.reduce((s, p) => s + p.usado, 0) + vac.adelantados} />
          <Indicador etiqueta="Saldo" valor={saldo} tono={saldo > 0 ? 'dorado' : 'verde'} detalle="Días pendientes" />
        </div>
        {vac.lista.some(p => p.estado.startsWith('Vencido')) && <div className="mt-4"><Alerta tono="aviso" titulo="Hay periodos vencidos sin gozar">Corresponde pagar la remuneración vacacional y una indemnización equivalente a una remuneración por no haber gozado el descanso (D.Leg. 713, art. 23).</Alerta></div>}
        <div className="mt-4">{!vac.lista.length ? <Vacio titulo="Aún no cumple un año de servicios" texto="El derecho a vacaciones se adquiere al completar el año y el récord." /> :
          <div className="space-y-2">{vac.lista.map(p => <div key={p.n} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 p-3">
            <div><p className="font-semibold">Periodo {p.n} <span className="text-sm font-normal text-stone-500">· {fechaPe(p.desde)} – {fechaPe(p.ganado)}</span></p><p className="text-xs text-stone-500">Gozar hasta {fechaPe(p.vence)}</p></div>
            <div className="flex items-center gap-3"><div className="w-32"><div className="h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-[#197348]" style={{ width: `${p.usado / p.derecho * 100}%` }} /></div><p className="mt-1 text-right text-xs text-stone-500">{p.usado} de {p.derecho} días</p></div>
              <Etiqueta tono={p.estado === 'Gozado' ? 'verde' : p.estado.startsWith('Vencido') ? 'rojo' : 'dorado'}>{p.estado.startsWith('Vencido') ? 'Vencido' : p.estado}</Etiqueta></div>
          </div>)}</div>}</div>
        {goces.some(g => g.contrato_id === c.id) && <><p className="mb-2 mt-5 text-sm font-bold">Vacaciones registradas</p>
          <div className="overflow-x-auto rounded-2xl border border-stone-200"><table className={tabla}><thead className={cabecera}><tr>{['Desde', 'Hasta', 'Días', 'Observación', ''].map(t => <th key={t} className="px-4 py-2">{t}</th>)}</tr></thead>
            <tbody>{goces.filter(g => g.contrato_id === c.id).map(g => <tr key={g.id} className={'border-t border-stone-100 ' + (g.anulado ? 'text-stone-400 line-through' : '')}><td className="px-4 py-2">{fechaPe(g.desde)}</td><td className="px-4 py-2">{fechaPe(g.hasta)}</td><td className="px-4 py-2">{g.dias}</td><td className="px-4 py-2">{g.observacion}</td>
              <td className="px-4 py-2 text-right">{!g.anulado && <button className={peligro} disabled={ocupado} onClick={async () => { if (await confirmar({ titulo: 'Anular vacaciones', descripcion: `Del ${fechaPe(g.desde)} al ${fechaPe(g.hasta)} (${g.dias} días).`, peligro: true, textoConfirmar: 'Anular' })) void accion(() => anularVacaciones(g.id), 'Registro anulado.'); }}>Anular</button>}</td></tr>)}</tbody></table></div></>}
      </Tarjeta>

      <Tarjeta titulo="Liquidación por cese" descripcion="CTS, gratificación y vacaciones truncas, más la indemnización si es despido arbitrario.">
        {ceseGuardado ? <div className="space-y-3"><div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
          <p className="text-xs font-semibold uppercase text-emerald-700">Liquidación guardada</p><p className="text-2xl font-bold text-emerald-900">{soles(ceseGuardado.resultado.total)}</p>
          <p className="text-sm text-stone-600">{motivoTexto(ceseGuardado.motivo)} · cese el {fechaPe(ceseGuardado.fecha_cese)}</p></div>
          <div className="flex flex-wrap gap-2"><button className={secundario} onClick={() => imprimir({ fecha: ceseGuardado.fecha_cese, motivo: ceseGuardado.motivo, e: ceseGuardado.entradas, r: ceseGuardado.resultado }, c)}>Imprimir liquidación</button><button className={boton} disabled={ocupado} onClick={() => void prepararCese()}>Recalcular</button></div></div>
        : <div className="space-y-3"><ul className="space-y-1 text-sm text-stone-600">
            <li>• CTS al {reglas(c.regimen_laboral).factorCts * 100} % · gratificación al {reglas(c.regimen_laboral).factorGratificacion * 100} %</li>
            <li>• Vacaciones de {reglas(c.regimen_laboral).diasVacaciones} días por año</li>
            <li>• Indemnización: {reglas(c.regimen_laboral).indemnizacionDiasPorAno} rem. diarias por año (tope {reglas(c.regimen_laboral).indemnizacionTopeDias})</li></ul>
          <button className={boton + ' w-full'} disabled={ocupado} onClick={() => void prepararCese()}>Preparar liquidación</button></div>}
      </Tarjeta>
    </div>}

    <Modal abierto={verGoce} ancho="md" titulo="Registrar vacaciones" descripcion={c ? nombre(c.id) : ''} onCerrar={() => setVerGoce(false)}
      pie={<><button type="button" className={secundario} onClick={() => setVerGoce(false)}>Cancelar</button><button form="form-goce" className={boton} disabled={ocupado}>Registrar</button></>}>
      {c && <form id="form-goce" className="grid gap-3 sm:grid-cols-2" onSubmit={async e => { e.preventDefault(); const ok = await accion(() => registrarVacaciones(c.id, goce.desde, goce.hasta, goce.obs), 'Vacaciones registradas.'); if (ok) setVerGoce(false); }}>
        <label className={etq}>Desde<input className={campo} type="date" required value={goce.desde} onChange={e => setGoce(g => ({ ...g, desde: e.target.value }))} /></label>
        <label className={etq}>Hasta<input className={campo} type="date" required min={goce.desde} value={goce.hasta} onChange={e => setGoce(g => ({ ...g, hasta: e.target.value }))} /></label>
        <p className="rounded-xl bg-[#EAF3EC] p-3 text-sm text-[#197348] sm:col-span-2">Días calendario: <strong>{Math.max(0, (Date.parse(goce.hasta) - Date.parse(goce.desde)) / 86400000 + 1)}</strong> · Saldo actual: {saldo} días</p>
        <label className={'sm:col-span-2 ' + etq}>Observación<input className={campo} value={goce.obs} onChange={e => setGoce(g => ({ ...g, obs: e.target.value }))} placeholder="Ej.: periodo 2025-2026" /></label>
      </form>}
    </Modal>

    <Modal abierto={!!cese && !!c} ancho="2xl" titulo={c ? `Liquidación por cese · ${nombre(c.id)}` : ''} descripcion={c ? `${nombreRegimen(c.regimen_laboral)} · ingreso ${fechaPe(c.fecha_inicio)}. Los datos se proponen solos; revísalos.` : ''} onCerrar={() => { setCese(null); setResultado(null); }}
      pie={<><button type="button" className={secundario} onClick={() => { setCese(null); setResultado(null); }}>Cerrar</button>
        {resultado && cese && c && <button type="button" className={secundario} onClick={() => imprimir({ ...cese, r: resultado }, c)}>Imprimir</button>}
        <button type="button" className={secundario} disabled={ocupado || !cese?.e.verificado} onClick={() => void calcular(false)}>Calcular</button>
        <button form="form-cese" className={boton} disabled={ocupado || !cese?.e.verificado}>Guardar liquidación</button></>}>
      {cese && c && <form id="form-cese" className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" onSubmit={e => { e.preventDefault(); void calcular(true); }}>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={etq}>Fecha de cese<input className={campo} type="date" required min={c.fecha_inicio} value={cese.fecha} onChange={e => { const v = e.target.value; setCese(x => x && ({ ...x, fecha: v, e: entradaSugerida(c, v, x.e.base - Number(c.sueldo_basico)) })); setResultado(null); }} /></label>
            <label className={etq}>Motivo<select className={campo} value={cese.motivo} onChange={e => { setCese(x => x && ({ ...x, motivo: e.target.value as MotivoCese })); setResultado(null); }}>{MOTIVOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          {([['Remuneración', [['base', 'Remuneración computable (S/)'], ['ultima_grati', 'Última gratificación percibida (S/)']]],
            ['CTS y gratificación truncas', [['meses_cts', 'Meses CTS'], ['dias_cts', 'Días CTS'], ['meses_grati', 'Meses gratificación']]],
            ['Vacaciones', [['dias_vac_pendientes', 'Días no gozados'], ['meses_vac_truncos', 'Meses truncos'], ['dias_vac_truncos', 'Días truncos']]],
            ['Tiempo de servicios y otros', [['anos_servicio', 'Años'], ['meses_servicio', 'Meses adicionales'], ['otros_ingresos', 'Otros ingresos (S/)'], ['otros_descuentos', 'Descuentos (S/)']]]] as [string, [keyof EntradaCese, string][]][]).map(([grupo, campos]) =>
            <fieldset key={grupo} className="rounded-2xl border border-stone-200 p-3"><legend className="px-1 text-sm font-bold text-[#197348]">{grupo}</legend>
              <div className="grid gap-3 sm:grid-cols-3">{campos.map(([k, t]) => <label key={k} className={etq}>{t}<input className={campo} type="number" min="0" step={['base', 'ultima_grati', 'otros_ingresos', 'otros_descuentos'].includes(k) ? '0.01' : '1'} value={String(cese.e[k])} onChange={e => cambiarE(k, Number(e.target.value) as never)} /></label>)}
                {grupo.startsWith('CTS') && <label className={etq}>Bonificación<select className={campo} value={cese.e.tasa_bono} onChange={e => cambiarE('tasa_bono', Number(e.target.value))}><option value={9}>EsSalud 9 %</option><option value={6.75}>EPS 6.75 %</option></select></label>}</div>
            </fieldset>)}
          <label className={'block ' + etq}>Sustento<textarea className={campo} rows={2} maxLength={500} required value={cese.e.sustento} onChange={e => cambiarE('sustento', e.target.value)} /></label>
          <label className="flex items-start gap-2 rounded-xl bg-stone-50 p-3 text-sm"><input type="checkbox" className="mt-0.5" checked={cese.e.verificado} onChange={e => cambiarE('verificado', e.target.checked)} />Confirmo que revisé el récord, la remuneración computable y los periodos.</label>
        </div>
        <div className="h-fit rounded-2xl border border-stone-200 bg-stone-50/60 p-4 lg:sticky lg:top-0">
          <p className="font-bold">Resultado</p>
          {!resultado ? <p className="mt-2 text-sm text-stone-500">Marca la confirmación y presiona <strong>Calcular</strong> para ver el detalle.</p> : <div className="mt-2">
            <FilaImporte etiqueta="CTS trunca" valor={soles(resultado.cts)} />
            <FilaImporte etiqueta="Gratificación trunca" valor={soles(resultado.gratificacion)} />
            <FilaImporte etiqueta="Bonificación extraordinaria" valor={soles(resultado.bonificacion)} />
            <FilaImporte etiqueta="Vacaciones no gozadas" valor={soles(resultado.vacaciones_pendientes)} />
            <FilaImporte etiqueta="Vacaciones truncas" valor={soles(resultado.vacaciones_truncas)} />
            {resultado.indemnizacion > 0 && <FilaImporte etiqueta="Indemnización" valor={soles(resultado.indemnizacion)} />}
            {resultado.otros_ingresos > 0 && <FilaImporte etiqueta="Otros ingresos" valor={soles(resultado.otros_ingresos)} />}
            {resultado.otros_descuentos > 0 && <FilaImporte etiqueta="Descuentos" valor={'− ' + soles(resultado.otros_descuentos)} negativo />}
            <div className="mt-3 rounded-xl bg-[#197348] p-3 text-white"><p className="text-xs">Total a pagar</p><p className="text-2xl font-bold">{soles(resultado.total)}</p></div>
            <p className="mt-2 text-xs text-stone-500">Plazo de pago: 48 horas desde el cese.</p></div>}
        </div>
      </form>}
    </Modal>
  </div>;
}
