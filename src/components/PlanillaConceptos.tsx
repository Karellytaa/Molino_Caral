import React, { useEffect, useMemo, useState } from 'react';
import type { PerfilUsuario } from '../types/erp';
import type { ColaboradorPlanilla, ContratoPlanilla } from '../types/planillas';
import type { ConceptoMes, Prestamo, RetencionJudicial, ResumenConceptosMes, TipoConcepto } from '../types/planillasExtra';
import { listarPlanillas } from '../lib/planillas';
import { obtenerParametrosMes } from '../lib/planillaAutomatica';
import {
  anularConcepto, anularPrestamo, conceptosDelMes, cuotasPrestamos, finalizarRetencion, listarConceptos, listarPrestamos,
  listarRetenciones, registrarConcepto, registrarPrestamo, registrarRetencion,
} from '../lib/planillasExtra';
import { boton, cabecera, campo, fechaPe, hoy, mensajeError, mesActual, nombreMes, nombreRegimen, panel, peligro, red, secundario, soles, tabla } from './planillaUi';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, FilaImporte, Indicador, Modal, Tarjeta, Vacio, useDialogos } from './planillaComponentes';

const TIPOS: { id: TipoConcepto; nombre: string; ayuda: string }[] = [
  { id: 'FERIADO_TRABAJADO', nombre: 'Feriado trabajado', ayuda: 'Sin descanso sustitutorio: remuneración del día + sobretasa del 100 % (2 × valor día por cada feriado).' },
  { id: 'DESCANSO_TRABAJADO', nombre: 'Descanso semanal trabajado', ayuda: 'Sin descanso sustitutorio: sobretasa del 100 % (2 × valor día).' },
  { id: 'NOCTURNO', nombre: 'Trabajo nocturno', ayuda: 'Jornada entre 10 p. m. y 6 a. m.: la remuneración no puede ser menor a la RMV + 35 %. En MYPE, quien percibe la RMV no tiene esa sobretasa.' },
  { id: 'BONO_OTRO', nombre: 'Otra bonificación', ayuda: 'Bonificación remunerativa afecta a aportes.' },
  { id: 'SUBSIDIO_INCAPACIDAD', nombre: 'Subsidio por incapacidad (EsSalud)', ayuda: 'Desde el día 21 de descanso médico en el año. Lo adelanta el empleador y pide el reembolso a EsSalud. Es informativo.' },
  { id: 'SUBSIDIO_MATERNIDAD', nombre: 'Subsidio por maternidad (EsSalud)', ayuda: '98 días. Lo adelanta el empleador y pide el reembolso a EsSalud. Es informativo.' },
  { id: 'ADELANTO', nombre: 'Adelanto de sueldo', ayuda: 'Se descuenta en este mes.' },
  { id: 'DESCUENTO_OTRO', nombre: 'Otro descuento autorizado', ayuda: 'Solo descuentos autorizados por ley o por escrito por el trabajador.' },
];
const nombreTipo = (t: string) => t === 'PRESTAMO_CUOTA' ? 'Cuota de préstamo' : TIPOS.find(x => x.id === t)?.nombre || t;

export function PlanillaConceptos({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const permitido = usuarioActual.activo && usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas');
  const [mes, setMes] = useState(mesActual());
  const [personas, setPersonas] = useState<ColaboradorPlanilla[]>([]);
  const [contratos, setContratos] = useState<ContratoPlanilla[]>([]);
  const [conceptos, setConceptos] = useState<ConceptoMes[]>([]);
  const [prestamos, setPrestamos] = useState<Prestamo[]>([]);
  const [cuotas, setCuotas] = useState<ConceptoMes[]>([]);
  const [retenciones, setRetenciones] = useState<RetencionJudicial[]>([]);
  const [rmv, setRmv] = useState<number | null>(null);
  const [resumen, setResumen] = useState<{ id: string; r: ResumenConceptosMes } | null>(null);
  const [nuevo, setNuevo] = useState({ contrato: '', tipo: 'FERIADO_TRABAJADO' as TipoConcepto, cantidad: '1', monto: '', detalle: '' });
  const [prest, setPrest] = useState({ contrato: '', monto: '', cuotas: '3', inicio: mesActual(), motivo: '' });
  const [ret, setRet] = useState({ contrato: '', beneficiario: '', expediente: '', tipo: 'PORCENTAJE', valor: '', desde: hoy() });
  const [modal, setModal] = useState<'' | 'concepto' | 'prestamo' | 'retencion'>('');
  const { dialogos, solicitar } = useDialogos();
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  const finMes = useMemo(() => { const [y, m] = mes.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }, [mes]);
  const vigentes = contratos.filter(c => c.fecha_inicio <= finMes && (!c.fecha_fin || c.fecha_fin >= `${mes}-01`));
  const nombre = (contratoId: string) => { const c = contratos.find(x => x.id === contratoId); return personas.find(p => p.id === c?.colaborador_id)?.nombre_completo || 'Colaborador'; };

  async function cargar() {
    setCargando(true); setError(''); setResumen(null);
    try {
      const [p, cs, pr, cu, rj, cfg] = await Promise.all([listarPlanillas(), listarConceptos(mes), listarPrestamos(), cuotasPrestamos(), listarRetenciones(), obtenerParametrosMes(mes)]);
      setPersonas(p.personal); setContratos(p.contratos); setConceptos(cs); setPrestamos(pr); setCuotas(cu); setRetenciones(rj);
      const v = cfg ? Number((cfg.parametros as Record<string, number>).rmv) : NaN; setRmv(Number.isFinite(v) ? v : null);
    } catch (e) { setError(mensajeError(e)); }
    finally { setCargando(false); }
  }
  useEffect(() => { if (permitido) void cargar(); }, [mes, permitido]);

  // Sugerencia de monto según el tipo y la cantidad de días.
  const contratoNuevo = contratos.find(c => c.id === nuevo.contrato);
  const valorDia = contratoNuevo ? Number(contratoNuevo.sueldo_basico) / 30 : 0;
  const cant = Number(nuevo.cantidad) || 0;
  const sugerido = !contratoNuevo ? null
    : nuevo.tipo === 'FERIADO_TRABAJADO' || nuevo.tipo === 'DESCANSO_TRABAJADO' ? red(valorDia * 2 * cant)
    : nuevo.tipo === 'SUBSIDIO_INCAPACIDAD' || nuevo.tipo === 'SUBSIDIO_MATERNIDAD' ? red(valorDia * cant)
    : nuevo.tipo === 'NOCTURNO' && rmv ? red(Math.max(0, rmv * 1.35 - Number(contratoNuevo.sueldo_basico)) * Math.min(cant, 30) / 30)
    : null;

  async function accion(f: () => Promise<unknown>, ok: string) {
    setOcupado(true); setError(''); setMensaje('');
    try { await f(); setMensaje(ok); await cargar(); return true; }
    catch (e) { setError(mensajeError(e)); return false; }
    finally { setOcupado(false); }
  }
  async function verResumen(id: string) {
    setOcupado(true); setError('');
    try { setResumen({ id, r: await conceptosDelMes(mes, id) }); }
    catch (e) { setError(mensajeError(e)); }
    finally { setOcupado(false); }
  }
  const saldoPrestamo = (p: Prestamo) => {
    const pagadas = cuotas.filter(c => c.prestamo_id === p.id && !c.anulado && c.mes.slice(0, 7) < mesActual()).reduce((s, c) => s + Number(c.monto), 0);
    return p.estado === 'ANULADO' ? 0 : red(Number(p.monto_total) - pagadas);
  };
  async function pedirMotivo(titulo: string, descripcion: string) {
    const r = await solicitar({ titulo, descripcion, peligro: true, textoConfirmar: 'Anular', campos: [{ nombre: 'motivo', etiqueta: 'Motivo', tipo: 'textarea', requerido: true }] });
    return r?.motivo || null;
  }

  if (!permitido) return <div className={panel}>Acceso no autorizado.</div>;
  const ayuda = TIPOS.find(t => t.id === nuevo.tipo)?.ayuda;
  const activos = conceptos.filter(c => !c.anulado);
  const totalIng = activos.filter(c => c.naturaleza === 'INGRESO').reduce((s, c) => s + Number(c.monto), 0);
  const totalDesc = activos.filter(c => c.naturaleza === 'DESCUENTO').reduce((s, c) => s + Number(c.monto), 0);
  const retVigentes = retenciones.filter(r => r.activo);
  const conDias = ['FERIADO_TRABAJADO', 'DESCANSO_TRABAJADO', 'NOCTURNO', 'SUBSIDIO_INCAPACIDAD', 'SUBSIDIO_MATERNIDAD'].includes(nuevo.tipo);
  const etq = 'text-sm font-medium text-stone-700';
  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Ingresos y descuentos del mes" descripcion={<>Paso 1 de la planilla: registra lo que cambia este mes. Luego, en <strong>Generar planilla</strong>, usa el botón “Usar conceptos del mes”.</>}
      acciones={<><label className="text-sm font-medium text-stone-700">Periodo<input className={campo} type="month" value={mes} onChange={e => e.target.value && setMes(e.target.value)} /></label></>}>
      <div className="flex flex-wrap gap-2">
        <button className={boton} disabled={!vigentes.length} onClick={() => { setNuevo(n => ({ ...n, contrato: n.contrato || vigentes[0]?.id || '', monto: '', detalle: '' })); setModal('concepto'); }}>+ Nuevo ingreso o descuento</button>
        <button className={secundario} disabled={!vigentes.length} onClick={() => { setPrest(p => ({ ...p, contrato: p.contrato || vigentes[0]?.id || '' })); setModal('prestamo'); }}>Nuevo préstamo</button>
        <button className={secundario} disabled={!vigentes.length} onClick={() => { setRet(r => ({ ...r, contrato: r.contrato || vigentes[0]?.id || '' })); setModal('retencion'); }}>Retención judicial</button>
      </div>
    </Encabezado>
    {rmv === null && !cargando && <Alerta tono="aviso" titulo="Faltan la RMV y la UIT del mes">Configúralas en <strong>Generar planilla → Parámetros del mes</strong> (RMV S/ 1,230 desde el 01/10/2026; UIT 2026 S/ 5,500). Sin la UIT no se calcula la quinta categoría.</Alerta>}
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Indicador etiqueta="Ingresos adicionales" valor={soles(totalIng)} tono="verde" detalle="Feriados, nocturno, bonos" />
      <Indicador etiqueta="Descuentos del mes" valor={soles(totalDesc)} tono="dorado" detalle="Adelantos, cuotas y otros" />
      <Indicador etiqueta="Préstamos activos" valor={prestamos.filter(p => p.estado === 'ACTIVO').length} detalle={`Saldo ${soles(prestamos.reduce((s, p) => s + saldoPrestamo(p), 0))}`} />
      <Indicador etiqueta="Retenciones judiciales" valor={retVigentes.length} detalle="Vigentes" />
    </div>

    <Tarjeta titulo="Resumen por trabajador" descripcion="Lo que se cargará en la planilla de cada trabajador. Abre el detalle para ver la quinta categoría y los seguros.">
      {!vigentes.length ? <Vacio titulo="No hay contratos vigentes en el periodo" /> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{vigentes.map(c => {
        const delT = activos.filter(x => x.contrato_id === c.id);
        const ing = delT.filter(x => x.naturaleza === 'INGRESO').reduce((s, x) => s + Number(x.monto), 0);
        const des = delT.filter(x => x.naturaleza === 'DESCUENTO').reduce((s, x) => s + Number(x.monto), 0);
        return <div key={c.id} className="rounded-2xl border border-stone-200 p-4">
          <div className="flex items-start justify-between gap-2"><div><p className="font-semibold">{nombre(c.id)}</p><p className="text-xs text-stone-500">{nombreRegimen(c.regimen_laboral)} · {soles(c.sueldo_basico)}</p></div>
            {retenciones.some(r => r.activo && r.contrato_id === c.id) && <Etiqueta tono="rojo">Ret. judicial</Etiqueta>}</div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm"><div className="rounded-xl bg-emerald-50 p-2"><p className="text-xs text-emerald-700">Ingresos</p><p className="font-bold text-emerald-800">+ {soles(ing)}</p></div>
            <div className="rounded-xl bg-amber-50 p-2"><p className="text-xs text-amber-700">Descuentos</p><p className="font-bold text-amber-800">− {soles(des)}</p></div></div>
          <button className={secundario + ' mt-3 w-full'} disabled={ocupado} onClick={() => void verResumen(c.id)}>Ver detalle y quinta categoría</button>
        </div>;
      })}</div>}
    </Tarjeta>

    <Tarjeta titulo={`Movimientos de ${nombreMes(mes)}`}>
      {cargando ? <p className="text-sm text-stone-500">Cargando...</p> : !conceptos.length ? <Vacio titulo="Sin movimientos en el periodo" texto="Registra feriados trabajados, adelantos, subsidios u otros conceptos con “Nuevo ingreso o descuento”." /> :
      <div className="overflow-x-auto rounded-2xl border border-stone-200"><table className={tabla}>
        <thead className={cabecera}><tr>{['Trabajador', 'Concepto', 'Detalle', 'Monto', ''].map(t => <th key={t} className="px-4 py-3">{t}</th>)}</tr></thead>
        <tbody>{conceptos.map(c => <tr key={c.id} className={'border-t border-stone-100 ' + (c.anulado ? 'text-stone-400' : '')}>
          <td className="px-4 py-3 font-medium">{nombre(c.contrato_id)}</td>
          <td className="px-4 py-3"><div className="flex flex-wrap items-center gap-2">{nombreTipo(c.tipo)}{c.anulado ? <Etiqueta>Anulado</Etiqueta> : <Etiqueta tono={c.naturaleza === 'INGRESO' ? 'verde' : c.naturaleza === 'DESCUENTO' ? 'dorado' : 'azul'}>{c.naturaleza === 'INGRESO' ? 'Ingreso' : c.naturaleza === 'DESCUENTO' ? 'Descuento' : 'Informativo'}</Etiqueta>}</div></td>
          <td className="px-4 py-3 text-stone-600">{c.detalle}</td>
          <td className={`px-4 py-3 font-semibold ${c.naturaleza === 'DESCUENTO' ? 'text-amber-800' : c.naturaleza === 'INGRESO' ? 'text-emerald-800' : ''}`}>{c.naturaleza === 'DESCUENTO' ? '− ' : c.naturaleza === 'INGRESO' ? '+ ' : ''}{soles(c.monto)}</td>
          <td className="px-4 py-3 text-right">{!c.anulado && !c.prestamo_id && <button className={peligro} disabled={ocupado} onClick={async () => { const m = await pedirMotivo('Anular movimiento', `${nombreTipo(c.tipo)} de ${nombre(c.contrato_id)} por ${soles(c.monto)}.`); if (m) void accion(() => anularConcepto(c.id, m), 'Movimiento anulado.'); }}>Anular</button>}</td>
        </tr>)}</tbody></table></div>}
    </Tarjeta>

    <div className="grid gap-5 xl:grid-cols-2">
      <Tarjeta titulo="Préstamos al trabajador" descripcion="Se descuentan en cuotas mensuales automáticas." acciones={<button className={secundario} disabled={!vigentes.length} onClick={() => setModal('prestamo')}>+ Préstamo</button>}>
        {!prestamos.length ? <Vacio titulo="Sin préstamos registrados" /> : <div className="space-y-2">{prestamos.map(p => { const saldo = saldoPrestamo(p); const pct = p.estado === 'ANULADO' ? 0 : Math.round((1 - saldo / Number(p.monto_total)) * 100); return <div key={p.id} className="rounded-2xl border border-stone-200 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold">{nombre(p.contrato_id)}</p><p className="text-xs text-stone-500">{p.motivo} · {p.cuotas} cuotas desde {p.mes_inicio.slice(0, 7)}</p></div>
            <div className="text-right"><p className="font-bold">{p.estado === 'ANULADO' ? <Etiqueta>Anulado</Etiqueta> : soles(saldo)}</p><p className="text-xs text-stone-500">de {soles(p.monto_total)}</p></div></div>
          {p.estado === 'ACTIVO' && <><div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-[#197348]" style={{ width: `${pct}%` }} /></div>
            <div className="mt-2 flex justify-between text-xs text-stone-500"><span>{pct} % pagado</span><button className={peligro} disabled={ocupado} onClick={async () => { const m = await pedirMotivo('Anular préstamo', 'Se anularán las cuotas de los meses que aún no se cierran.'); if (m) void accion(() => anularPrestamo(p.id, m), 'Préstamo anulado.'); }}>Anular</button></div></>}
        </div>; })}</div>}
      </Tarjeta>
      <Tarjeta titulo="Retención judicial por alimentos" descripcion="Se descuenta cada mes mientras esté vigente." acciones={<button className={secundario} disabled={!vigentes.length} onClick={() => setModal('retencion')}>+ Retención</button>}>
        {!retenciones.length ? <Vacio titulo="Sin retenciones registradas" /> : <div className="space-y-2">{retenciones.map(r => <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 p-3">
          <div><p className="font-semibold">{nombre(r.contrato_id)} <span className="font-normal text-stone-500">→ {r.beneficiario}</span></p><p className="text-xs text-stone-500">Exp. {r.expediente} · {fechaPe(r.desde)} – {r.hasta ? fechaPe(r.hasta) : 'vigente'}</p></div>
          <div className="flex items-center gap-2"><Etiqueta tono={r.activo ? 'rojo' : 'gris'}>{r.tipo === 'PORCENTAJE' ? `${r.valor} %` : soles(r.valor)}</Etiqueta>{r.activo && <button className={peligro} disabled={ocupado} onClick={async () => { const v = await solicitar({ titulo: 'Finalizar retención', descripcion: `${r.beneficiario} · Exp. ${r.expediente}`, textoConfirmar: 'Finalizar', campos: [{ nombre: 'hasta', etiqueta: 'Fecha de fin', tipo: 'date', valor: hoy(), requerido: true }] }); if (v) void accion(() => finalizarRetencion(r.id, v.hasta), 'Retención finalizada.'); }}>Finalizar</button>}</div>
        </div>)}</div>}
      </Tarjeta>
    </div>

    <Modal abierto={modal === 'concepto'} titulo="Nuevo ingreso o descuento" descripcion={`Periodo ${nombreMes(mes)}`} onCerrar={() => setModal('')}
      pie={<><button type="button" className={secundario} onClick={() => setModal('')}>Cancelar</button><button form="form-concepto" className={boton} disabled={ocupado || !nuevo.contrato}>Registrar</button></>}>
      <form id="form-concepto" className="space-y-4" onSubmit={async e => { e.preventDefault(); const ok = await accion(() => registrarConcepto(nuevo.contrato, mes, nuevo.tipo, Number(nuevo.monto), nuevo.detalle || `${nombreTipo(nuevo.tipo)}${conDias ? ` (${nuevo.cantidad} día/s)` : ''}`), 'Movimiento registrado.'); if (ok) { setNuevo(n => ({ ...n, monto: '', detalle: '' })); setModal(''); } }}>
        <label className={'block ' + etq}>Trabajador<select className={campo} required value={nuevo.contrato} onChange={e => setNuevo(n => ({ ...n, contrato: e.target.value }))}><option value="">Seleccionar</option>{vigentes.map(c => <option key={c.id} value={c.id}>{nombre(c.id)} · {nombreRegimen(c.regimen_laboral)}</option>)}</select></label>
        <div><p className={etq}>Tipo de movimiento</p><div className="mt-1 grid gap-2 sm:grid-cols-2">{TIPOS.map(t => <button type="button" key={t.id} onClick={() => setNuevo(n => ({ ...n, tipo: t.id }))}
          className={`rounded-xl border px-3 py-2 text-left text-sm transition ${nuevo.tipo === t.id ? 'border-[#197348] bg-[#EAF3EC] font-semibold text-[#197348]' : 'border-stone-200 hover:border-stone-300'}`}>{t.nombre}</button>)}</div>
          {ayuda && <p className="mt-2 rounded-xl bg-stone-50 p-3 text-xs text-stone-600">{ayuda}</p>}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          {conDias && <label className={etq}>{nuevo.tipo === 'NOCTURNO' ? 'Días con jornada nocturna' : 'Número de días'}<input className={campo} type="number" min="1" max="98" value={nuevo.cantidad} onChange={e => setNuevo(n => ({ ...n, cantidad: e.target.value }))} /></label>}
          <label className={etq}>Monto (S/)<input className={campo} type="number" min="0.01" step="0.01" required value={nuevo.monto} onChange={e => setNuevo(n => ({ ...n, monto: e.target.value }))} />
            {sugerido !== null && <button type="button" className="mt-1 text-xs font-semibold text-[#197348] underline" onClick={() => setNuevo(n => ({ ...n, monto: String(sugerido) }))}>Usar monto sugerido: {soles(sugerido)}</button>}</label>
        </div>
        <label className={'block ' + etq}>Detalle (opcional)<input className={campo} maxLength={300} value={nuevo.detalle} onChange={e => setNuevo(n => ({ ...n, detalle: e.target.value }))} placeholder="Ej.: feriado 8 de diciembre" /></label>
      </form>
    </Modal>

    <Modal abierto={modal === 'prestamo'} titulo="Nuevo préstamo" descripcion="Se programan las cuotas mensuales y se descuentan solas en cada planilla." onCerrar={() => setModal('')}
      pie={<><button type="button" className={secundario} onClick={() => setModal('')}>Cancelar</button><button form="form-prestamo" className={boton} disabled={ocupado}>Registrar préstamo</button></>}>
      <form id="form-prestamo" className="grid gap-3 sm:grid-cols-2" onSubmit={async e => { e.preventDefault(); const ok = await accion(() => registrarPrestamo(prest.contrato, hoy(), Number(prest.monto), Number(prest.cuotas), prest.inicio, prest.motivo), 'Préstamo registrado y cuotas programadas.'); if (ok) setModal(''); }}>
        <label className={'sm:col-span-2 ' + etq}>Trabajador<select className={campo} required value={prest.contrato} onChange={e => setPrest(p => ({ ...p, contrato: e.target.value }))}><option value="">Seleccionar</option>{vigentes.map(c => <option key={c.id} value={c.id}>{nombre(c.id)}</option>)}</select></label>
        <label className={etq}>Monto (S/)<input className={campo} type="number" min="1" step="0.01" required value={prest.monto} onChange={e => setPrest(p => ({ ...p, monto: e.target.value }))} /></label>
        <label className={etq}>Número de cuotas<input className={campo} type="number" min="1" max="36" required value={prest.cuotas} onChange={e => setPrest(p => ({ ...p, cuotas: e.target.value }))} /></label>
        <label className={etq}>Primer descuento<input className={campo} type="month" required value={prest.inicio} onChange={e => setPrest(p => ({ ...p, inicio: e.target.value }))} /></label>
        <div className="flex items-end"><p className="w-full rounded-xl bg-[#EAF3EC] p-3 text-sm text-[#197348]">Cuota mensual: <strong>{soles(Number(prest.monto) / Math.max(1, Number(prest.cuotas) || 1))}</strong></p></div>
        <label className={'sm:col-span-2 ' + etq}>Motivo<input className={campo} required maxLength={300} value={prest.motivo} onChange={e => setPrest(p => ({ ...p, motivo: e.target.value }))} /></label>
      </form>
    </Modal>

    <Modal abierto={modal === 'retencion'} titulo="Retención judicial por alimentos" descripcion="El porcentaje se aplica sobre la remuneración menos aportes de ley y quinta categoría (estimado; verifica con la resolución judicial)." onCerrar={() => setModal('')}
      pie={<><button type="button" className={secundario} onClick={() => setModal('')}>Cancelar</button><button form="form-retencion" className={boton} disabled={ocupado}>Registrar retención</button></>}>
      <form id="form-retencion" className="grid gap-3 sm:grid-cols-2" onSubmit={async e => { e.preventDefault(); const ok = await accion(() => registrarRetencion(ret.contrato, ret.beneficiario, ret.expediente, ret.tipo, Number(ret.valor), ret.desde), 'Retención registrada.'); if (ok) setModal(''); }}>
        <label className={'sm:col-span-2 ' + etq}>Trabajador<select className={campo} required value={ret.contrato} onChange={e => setRet(r => ({ ...r, contrato: e.target.value }))}><option value="">Seleccionar</option>{vigentes.map(c => <option key={c.id} value={c.id}>{nombre(c.id)}</option>)}</select></label>
        <label className={etq}>Beneficiario<input className={campo} required value={ret.beneficiario} onChange={e => setRet(r => ({ ...r, beneficiario: e.target.value }))} /></label>
        <label className={etq}>N.º de expediente<input className={campo} required value={ret.expediente} onChange={e => setRet(r => ({ ...r, expediente: e.target.value }))} /></label>
        <label className={etq}>Tipo<select className={campo} value={ret.tipo} onChange={e => setRet(r => ({ ...r, tipo: e.target.value }))}><option value="PORCENTAJE">Porcentaje del neto</option><option value="MONTO">Monto fijo</option></select></label>
        <label className={etq}>{ret.tipo === 'PORCENTAJE' ? 'Porcentaje (máx. 60 %)' : 'Monto (S/)'}<input className={campo} type="number" min="0.01" max={ret.tipo === 'PORCENTAJE' ? 60 : undefined} step="0.01" required value={ret.valor} onChange={e => setRet(r => ({ ...r, valor: e.target.value }))} /></label>
        <label className={etq}>Desde<input className={campo} type="date" required value={ret.desde} onChange={e => setRet(r => ({ ...r, desde: e.target.value }))} /></label>
      </form>
    </Modal>

    <Modal abierto={!!resumen} ancho="lg" titulo={resumen ? `Detalle de ${nombre(resumen.id)}` : ''} descripcion={`Lo que se cargará en la planilla de ${nombreMes(mes)}`} onCerrar={() => setResumen(null)}
      pie={<button className={boton} onClick={() => setResumen(null)}>Entendido</button>}>
      {resumen && <div className="grid gap-5 sm:grid-cols-2">
        <div><p className="mb-1 text-xs font-bold uppercase tracking-wide text-emerald-700">Se suma</p>
          <FilaImporte etiqueta="Ingresos adicionales" valor={soles(resumen.r.ingresos)} />
          <FilaImporte etiqueta="Subsidios EsSalud (informativo)" valor={soles(resumen.r.subsidios)} />
          <p className="mb-1 mt-4 text-xs font-bold uppercase tracking-wide text-amber-700">Se descuenta</p>
          <FilaImporte etiqueta="Adelantos" valor={soles(resumen.r.adelantos)} />
          <FilaImporte etiqueta="Cuotas de préstamo" valor={soles(resumen.r.prestamos)} />
          <FilaImporte etiqueta="Retención judicial" valor={soles(resumen.r.retencion_judicial)} />
          <FilaImporte etiqueta="Otros descuentos" valor={soles(resumen.r.otros_descuentos)} />
          <FilaImporte etiqueta="Quinta categoría" valor={soles(resumen.r.quinta)} />
          <FilaImporte etiqueta="Total descuentos" valor={soles(resumen.r.descuentos + resumen.r.quinta)} fuerte />
          <p className="mb-1 mt-4 text-xs font-bold uppercase tracking-wide text-stone-500">Paga el empleador</p>
          <FilaImporte etiqueta="Vida Ley" valor={soles(resumen.r.aportes_detalle?.vida_ley)} />
          <FilaImporte etiqueta="SCTR" valor={soles(resumen.r.aportes_detalle?.sctr)} /></div>
        <div className="rounded-2xl bg-stone-50 p-4"><p className="font-bold">Renta de quinta categoría</p>
          {'aviso' in (resumen.r.quinta_detalle || {}) ? <p className="mt-2 text-sm text-amber-700">{String(resumen.r.quinta_detalle.aviso)}</p> : <div className="mt-2">
            <FilaImporte etiqueta="Remuneraciones ya pagadas en el año" valor={soles(resumen.r.quinta_detalle.remuneraciones_previas)} />
            <FilaImporte etiqueta="Proyección hasta diciembre" valor={soles(resumen.r.quinta_detalle.proyeccion_restante)} />
            <FilaImporte etiqueta="Gratificaciones (julio y diciembre)" valor={soles(resumen.r.quinta_detalle.gratificaciones)} />
            <FilaImporte etiqueta="Renta bruta anual" valor={soles(resumen.r.quinta_detalle.renta_bruta_anual)} fuerte />
            <FilaImporte etiqueta="Menos 7 UIT" valor={'− ' + soles(resumen.r.quinta_detalle.deduccion_7_uit)} />
            <FilaImporte etiqueta="Renta neta" valor={soles(resumen.r.quinta_detalle.renta_neta)} fuerte />
            <FilaImporte etiqueta="Impuesto anual (8 % a 30 %)" valor={soles(resumen.r.quinta_detalle.impuesto_anual)} />
            <FilaImporte etiqueta="Retenido en meses anteriores" valor={soles(resumen.r.quinta_detalle.retenido_previo)} />
            <FilaImporte etiqueta="Retención de este mes" valor={soles(resumen.r.quinta_detalle.retencion_mes)} fuerte />
            {Number(resumen.r.quinta_detalle.renta_neta) === 0 && <p className="mt-2 text-xs text-stone-500">La renta anual no supera las 7 UIT: no corresponde retención.</p>}</div>}
        </div>
      </div>}
    </Modal>
  </div>;
}
