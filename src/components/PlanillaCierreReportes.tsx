import React, { useEffect, useMemo, useState } from 'react';
import type { PerfilUsuario } from '../types/erp';
import type { ContratoPlanilla, DetalleBorradorPlanilla, LiquidacionPlanilla, PrevisualizacionPlanilla } from '../types/planillas';
import type { BeneficioGuardado } from '../types/planillaAutomatica';
import type { FilaFicha, PeriodoPlanilla, Prestador, ReciboHonorarios } from '../types/planillasExtra';
import { listarBorradoresMensuales, listarLiquidaciones, listarPlanillas } from '../lib/planillas';
import { listarBeneficios, obtenerParametrosMes } from '../lib/planillaAutomatica';
import { cerrarPeriodo, listarFichas, listarPrestadores, listarRecibos, marcarPagado, obtenerPeriodo, reabrirPeriodo } from '../lib/planillasExtra';
import { EMPRESA, REGLAS_REGIMEN, type RegimenLaboral } from '../config/empresa';
import { abrirImpresion, boton, cabecera, campo, descargarTexto, esc, fechaPe, hoy, mensajeError, mesActual, nombreMes, nombreRegimen, panel, red, secundario, soles, tabla } from './planillaUi';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Tarjeta, Vacio, useDialogos } from './planillaComponentes';

const reglas = (r: string) => REGLAS_REGIMEN[(r in REGLAS_REGIMEN ? r : 'OTRO') as RegimenLaboral];

// Provisión mensual de beneficios sociales según régimen (devengo de 1/12 o 1/6 por mes).
export function provisionMensual(c: ContratoPlanilla, familiar: number, bono = 0.09) {
  const r = reglas(c.regimen_laboral);
  const base = Number(c.sueldo_basico) + (c.asignacion_familiar ? familiar : 0);
  const gratiSemestral = base * r.factorGratificacion;
  const grati = red(gratiSemestral / 6 * (1 + bono));
  const cts = red((base + gratiSemestral / 6) / 12 * r.factorCts);
  const vacaciones = red(base / 12 * r.diasVacaciones / 30);
  return { grati, cts, vacaciones, total: red(grati + cts + vacaciones) };
}

export function PlanillaCierreReportes({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const permitido = usuarioActual.activo && usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas');
  const esGerenteGeneral = usuarioActual.roles.includes('gerente_general');
  const [mes, setMes] = useState(mesActual());
  const [fuentes, setFuentes] = useState<PrevisualizacionPlanilla[]>([]);
  const [borradores, setBorradores] = useState<DetalleBorradorPlanilla[]>([]);
  const [liquidaciones, setLiquidaciones] = useState<LiquidacionPlanilla[]>([]);
  const [contratos, setContratos] = useState<ContratoPlanilla[]>([]);
  const [fichas, setFichas] = useState<FilaFicha[]>([]);
  const [periodo, setPeriodo] = useState<PeriodoPlanilla | null>(null);
  const [recibos, setRecibos] = useState<ReciboHonorarios[]>([]);
  const [prestadores, setPrestadores] = useState<Prestador[]>([]);
  const [beneficios, setBeneficios] = useState<BeneficioGuardado[]>([]);
  const [familiar, setFamiliar] = useState(0);
  const { dialogos, solicitar, confirmar } = useDialogos();
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  async function cargar() {
    setCargando(true); setError('');
    try {
      const [d, p, fi, pe, re, pr, be, cfg] = await Promise.all([listarBorradoresMensuales(mes), listarPlanillas(), listarFichas(), obtenerPeriodo(mes), listarRecibos(), listarPrestadores(), listarBeneficios(), obtenerParametrosMes(mes)]);
      setFuentes(d.fuentes); setBorradores(d.borradores); setLiquidaciones(await listarLiquidaciones(d.borradores.map(b => b.id)));
      setContratos(p.contratos); setFichas(fi); setPeriodo(pe); setRecibos(re); setPrestadores(pr); setBeneficios(be);
      setFamiliar(Number(cfg?.parametros.asignacion || 0));
    } catch (e) { setError(mensajeError(e)); }
    finally { setCargando(false); }
  }
  useEffect(() => { if (permitido) void cargar(); }, [mes, permitido]);

  const filas = useMemo(() => fuentes.map(f => {
    const b = borradores.find(x => x.contrato_id === f.contrato_id);
    const l = b ? liquidaciones.find(x => x.detalle_id === b.id) : undefined;
    const c = contratos.find(x => x.id === f.contrato_id);
    const ficha = fichas.find(x => x.colaborador_id === f.colaborador_id);
    const prov = c ? provisionMensual(c, familiar, ficha?.ficha?.seguro_salud === 'EPS' ? 0.0675 : 0.09) : { grati: 0, cts: 0, vacaciones: 0, total: 0 };
    return { f, b, l, c, ficha, prov };
  }), [fuentes, borradores, liquidaciones, contratos, fichas, familiar]);

  const t = filas.reduce((s, x) => {
    const r = x.l?.resultado;
    return { ingresos: s.ingresos + (r?.ingresos || 0), descuentos: s.descuentos + (r ? r.descuento_asistencia + r.descuentos_legales : 0), neto: s.neto + (r?.neto || 0),
      essalud: s.essalud + (r?.essalud || 0), otros: s.otros + (r?.otros_aportes || 0), costo: s.costo + (r?.costo || 0), prov: s.prov + x.prov.total,
      extra: s.extra + x.f.fuente.minutos_extra_aprobados, ausentes: s.ausentes + x.f.fuente.ausentes, tardanza: s.tardanza + x.f.fuente.minutos_tardanza };
  }, { ingresos: 0, descuentos: 0, neto: 0, essalud: 0, otros: 0, costo: 0, prov: 0, extra: 0, ausentes: 0, tardanza: 0 });
  const recibosMes = recibos.filter(r => r.fecha_emision.slice(0, 7) === mes && r.estado !== 'ANULADO');
  const honorarios = recibosMes.reduce((s, r) => ({ monto: s.monto + Number(r.monto), ret: s.ret + Number(r.retencion) }), { monto: 0, ret: 0 });
  const prestadoresMes = new Set(recibosMes.map(r => r.prestador_id)).size;
  const sinLiquidar = filas.filter(x => !x.l).length;
  const estado = periodo?.estado || 'SIN GENERAR';

  async function accion(f: () => Promise<unknown>, ok: string) {
    setOcupado(true); setError(''); setMensaje('');
    try { await f(); setMensaje(ok); await cargar(); }
    catch (e) { setError(mensajeError(e)); }
    finally { setOcupado(false); }
  }

  function imprimirResumen() {
    const cuerpo = filas.map(x => { const r = x.l?.resultado; return `<tr><td>${esc(x.ficha?.dni)}</td><td>${esc(x.f.nombre)}</td><td>${esc(nombreRegimen(x.f.fuente.regimen_laboral))}</td><td>${esc(x.f.fuente.regimen_pensionario)} ${esc(x.f.fuente.afp || '')}</td>
      <td class="num">${r ? soles(r.ingresos) : '—'}</td><td class="num">${r ? soles(r.descuento_asistencia + r.descuentos_legales) : '—'}</td><td class="num">${r ? soles(r.neto) : '—'}</td><td class="num">${r ? soles(r.essalud) : '—'}</td><td class="num">${r ? soles(r.otros_aportes) : '—'}</td><td class="num">${soles(x.prov.total)}</td><td class="num">${r ? soles(r.costo + x.prov.total) : '—'}</td></tr>`; }).join('');
    const ok = abrirImpresion(`Planilla ${mes}`, `<h1>${esc(EMPRESA.razonSocial)}</h1><p>RUC ${EMPRESA.ruc} · ${esc(EMPRESA.domicilioFiscal)}</p>
      <h2>Resumen de la planilla de remuneraciones — ${esc(nombreMes(mes))} · Estado: ${esc(estado)}</h2>
      <table><thead><tr><th>DNI</th><th>Trabajador</th><th>Régimen</th><th>Pensión</th><th>Ingresos</th><th>Descuentos</th><th>Neto</th><th>EsSalud</th><th>Vida Ley/SCTR</th><th>Provisiones</th><th>Costo total</th></tr></thead><tbody>${cuerpo}</tbody>
      <tfoot><tr><th colspan="4">Totales (${filas.length} trabajadores)</th><th class="num">${soles(t.ingresos)}</th><th class="num">${soles(t.descuentos)}</th><th class="num">${soles(t.neto)}</th><th class="num">${soles(t.essalud)}</th><th class="num">${soles(t.otros)}</th><th class="num">${soles(t.prov)}</th><th class="num">${soles(t.costo + t.prov)}</th></tr></tfoot></table>
      <h2>Prestadores de servicios (cuarta categoría)</h2><p>${prestadoresMes} prestador(es) · Recibos por honorarios: ${soles(honorarios.monto)} · Retenciones del 8 %: ${soles(honorarios.ret)}</p>
      <p style="margin-top:8px">Provisiones: CTS, gratificación (con bonificación extraordinaria) y vacaciones devengadas en el mes según el régimen laboral de cada contrato.</p>
      <div class="firmas"><div>Elaborado por</div><div>Gerencia General</div></div>`);
    if (!ok) setError('Permite las ventanas emergentes para imprimir.');
  }

  // Archivo .rem de la PLAME (referencial): tipo doc | número | código de concepto | devengado | pagado |
  function exportarPlame() {
    const lineas: string[] = [];
    filas.forEach(x => {
      if (!x.l || !x.b) return;
      const r = x.l.resultado; const dni = x.ficha?.dni || '';
      const familiarAuto = Number((x.l.parametros as unknown as { entrada_auto?: { familiar?: number } }).entrada_auto?.familiar || 0);
      const add = (codigo: string, monto: number) => { if (monto > 0) lineas.push(['01', dni, codigo, monto.toFixed(2), monto.toFixed(2)].join('|') + '|'); };
      add('0121', Number(x.b.ingreso_basico)); add('0105', Number(x.b.ingreso_extra)); add('0201', familiarAuto);
      add('0909', Math.max(0, Number(x.b.bonificaciones) - familiarAuto));
      const grati = beneficios.filter(b => b.contrato_id === x.f.contrato_id && b.tipo === 'GRATIFICACION' && String((b as BeneficioGuardado & { mes_boleta?: string }).mes_boleta || '').slice(0, 7) === mes);
      add('0406', grati.reduce((s, b) => s + Number(b.resultado.monto), 0)); add('0312', grati.reduce((s, b) => s + Number(b.resultado.bonificacion), 0));
      add(x.f.fuente.regimen_pensionario === 'ONP' ? '0607' : '0608', r.pension); add('0606', r.seguro); add('0601', r.comision);
      add('0605', r.quinta_categoria); add('0706', r.otros_descuentos); add('0804', r.essalud);
    });
    descargarTexto(`0601${mes.replace('-', '')}${EMPRESA.ruc}.rem`, lineas.join('\r\n'));
  }
  // Planilla de aportes para AFPnet (CSV referencial).
  function exportarAfpnet() {
    const enc = 'secuencia,cuspp,tipo_doc,numero_doc,trabajador,relacion_laboral,inicio_rl,cese_rl,excepcion,remuneracion_asegurable,afp';
    const lineas = filas.filter(x => x.f.fuente.regimen_pensionario === 'AFP' && x.l).map((x, i) => {
      const inicio = x.c && x.c.fecha_inicio.slice(0, 7) === mes ? 'S' : 'N';
      const cese = x.c?.fecha_fin && x.c.fecha_fin.slice(0, 7) === mes ? 'S' : 'N';
      return [i + 1, x.ficha?.ficha?.cuspp || '', '0', x.ficha?.dni || '', `"${(x.f.nombre || '').replace(/"/g, "'")}"`, 'S', inicio, cese, '', Number(x.l!.parametros.base_pension).toFixed(2), x.f.fuente.afp || ''].join(',');
    });
    descargarTexto(`AFPnet_${mes}.csv`, [enc, ...lineas].join('\r\n'), 'text/csv');
  }

  if (!permitido) return <div className={panel}>Acceso no autorizado.</div>;
  const listos = filas.length - sinLiquidar;
  const pasos = [
    { t: 'Planilla calculada', ok: filas.length > 0 && sinLiquidar === 0, d: `${listos} de ${filas.length} trabajadores` },
    { t: 'Planilla cerrada', ok: estado === 'CERRADO' || estado === 'PAGADO', d: periodo?.cerrado_en ? fechaPe(periodo.cerrado_en) : 'Bloquea los cambios del mes' },
    { t: 'Pago registrado', ok: estado === 'PAGADO', d: periodo?.fecha_pago ? fechaPe(periodo.fecha_pago) : 'Fecha de abono' },
  ];
  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Cierre y reportes" descripcion="Paso 4: revisa el resumen del mes, cierra la planilla para bloquear cambios, registra el pago y descarga los reportes."
      acciones={<label className="text-sm font-medium text-stone-700">Periodo<input className={campo} type="month" value={mes} onChange={e => e.target.value && setMes(e.target.value)} /></label>}>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <ol className="grid gap-2 sm:grid-cols-3">{pasos.map((p, i) => <li key={p.t} className={`flex items-center gap-3 rounded-2xl border p-3 ${p.ok ? 'border-emerald-200 bg-emerald-50/60' : 'border-stone-200'}`}>
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${p.ok ? 'bg-[#197348] text-white' : 'bg-stone-100 text-stone-500'}`}>{p.ok ? '✓' : i + 1}</span>
          <span><span className="block text-sm font-semibold">{p.t}</span><span className="block text-xs text-stone-500">{p.d}</span></span></li>)}</ol>
        <div className="flex flex-wrap gap-2">
          {estado === 'BORRADOR' && <button className={boton} disabled={ocupado || sinLiquidar > 0} title={sinLiquidar ? 'Primero calcula la planilla de todos' : ''} onClick={async () => { if (await confirmar({ titulo: `Cerrar la planilla de ${nombreMes(mes)}`, descripcion: 'Después de cerrar ya no se podrán modificar asistencias, ingresos, descuentos ni cálculos de este mes. Solo Gerencia General puede reabrirla.', textoConfirmar: 'Cerrar planilla' })) void accion(() => cerrarPeriodo(mes), 'Planilla cerrada.'); }}>Cerrar planilla</button>}
          {estado === 'CERRADO' && <button className={boton} disabled={ocupado} onClick={async () => { const v = await solicitar({ titulo: 'Registrar pago de la planilla', descripcion: `Neto total: ${soles(t.neto)}`, textoConfirmar: 'Registrar pago', campos: [{ nombre: 'fecha', etiqueta: 'Fecha de pago', tipo: 'date', valor: hoy(), requerido: true }] }); if (v) void accion(() => marcarPagado(mes, v.fecha), 'Planilla registrada como pagada.'); }}>Registrar pago</button>}
          {estado === 'CERRADO' && esGerenteGeneral && <button className={secundario} disabled={ocupado} onClick={async () => { const v = await solicitar({ titulo: 'Reabrir planilla', descripcion: 'Se podrá volver a modificar el mes. Queda registrado en la bitácora.', peligro: true, textoConfirmar: 'Reabrir', campos: [{ nombre: 'motivo', etiqueta: 'Motivo de la reapertura', tipo: 'textarea', requerido: true }] }); if (v) void accion(() => reabrirPeriodo(mes, v.motivo), 'Planilla reabierta.'); }}>Reabrir</button>}
          {estado === 'PAGADO' && <Etiqueta tono="verde">Planilla pagada</Etiqueta>}
          {estado === 'SIN GENERAR' && <Etiqueta tono="dorado">Aún no hay planilla generada</Etiqueta>}
        </div>
      </div>
      {estado === 'BORRADOR' && sinLiquidar > 0 && <div className="mt-3"><Alerta tono="aviso">{sinLiquidar} trabajador(es) aún sin planilla calculada. Usa <strong>Generar planilla</strong> o <strong>Descuentos y boletas</strong>.</Alerta></div>}
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Indicador etiqueta="Neto a pagar" valor={soles(t.neto)} tono="verde" detalle={`${filas.length} trabajador(es) en planilla`} />
      <Indicador etiqueta="Costo laboral total" valor={soles(t.costo + t.prov)} detalle={`Incluye provisiones ${soles(t.prov)}`} />
      <Indicador etiqueta="EsSalud" valor={soles(t.essalud)} detalle={`Vida Ley y SCTR ${soles(t.otros)}`} />
      <Indicador etiqueta="Honorarios (4.ª cat.)" valor={soles(honorarios.monto)} tono="dorado" detalle={`${prestadoresMes} prestador(es) · retención ${soles(honorarios.ret)}`} />
      <Indicador etiqueta="Horas extra aprobadas" valor={`${(t.extra / 60).toFixed(1)} h`} />
      <Indicador etiqueta="Faltas" valor={`${t.ausentes} día(s)`} />
      <Indicador etiqueta="Tardanzas" valor={`${(t.tardanza / 60).toFixed(1)} h`} />
      <Indicador etiqueta="Descuentos al trabajador" valor={soles(t.descuentos)} />
    </div>

    <Tarjeta titulo={`Planilla de ${nombreMes(mes)}`} descripcion="Provisiones: CTS, gratificación (con bonificación) y vacaciones que se devengan cada mes según el régimen."
      acciones={<><button className={secundario} disabled={cargando} onClick={imprimirResumen}>Imprimir resumen</button><button className={secundario} disabled={cargando} onClick={exportarPlame} title="Formato referencial">PLAME (.rem)</button><button className={secundario} disabled={cargando} onClick={exportarAfpnet} title="Formato referencial">AFPnet (CSV)</button></>}>
      {cargando ? <p className="text-sm text-stone-500">Cargando...</p> : !filas.length ? <Vacio titulo="No hay contratos vigentes en el mes" /> : <div className="overflow-x-auto rounded-2xl border border-stone-200"><table className={tabla}>
        <thead className={cabecera}><tr>{['Trabajador', 'Ingresos', 'Descuentos', 'Neto', 'EsSalud', 'Seguros', 'Provisiones', 'Costo total'].map(h => <th key={h} className="px-3 py-3">{h}</th>)}</tr></thead>
        <tbody>{filas.map(x => { const r = x.l?.resultado; return <tr key={x.f.contrato_id} className="border-t border-stone-100">
          <td className="px-3 py-3"><p className="font-semibold">{x.f.nombre}</p><p className="text-xs text-stone-500">{nombreRegimen(x.f.fuente.regimen_laboral)} · DNI {x.ficha?.dni || '—'}</p></td>
          {r ? <><td className="px-3 py-3">{soles(r.ingresos)}</td><td className="px-3 py-3 text-amber-800">− {soles(r.descuento_asistencia + r.descuentos_legales)}</td><td className="px-3 py-3 font-bold">{soles(r.neto)}</td><td className="px-3 py-3">{soles(r.essalud)}</td><td className="px-3 py-3">{soles(r.otros_aportes)}</td></>
            : <td colSpan={5} className="px-3 py-3"><Etiqueta tono="dorado">Sin calcular</Etiqueta></td>}
          <td className="px-3 py-3" title={`CTS ${soles(x.prov.cts)} · Gratificación ${soles(x.prov.grati)} · Vacaciones ${soles(x.prov.vacaciones)}`}>{soles(x.prov.total)}</td>
          <td className="px-3 py-3 font-semibold">{r ? soles(r.costo + x.prov.total) : '—'}</td></tr>; })}</tbody>
        <tfoot className="bg-stone-50 font-semibold"><tr><td className="px-3 py-3">Totales</td><td className="px-3 py-3">{soles(t.ingresos)}</td><td className="px-3 py-3">− {soles(t.descuentos)}</td><td className="px-3 py-3">{soles(t.neto)}</td><td className="px-3 py-3">{soles(t.essalud)}</td><td className="px-3 py-3">{soles(t.otros)}</td><td className="px-3 py-3">{soles(t.prov)}</td><td className="px-3 py-3">{soles(t.costo + t.prov)}</td></tr></tfoot>
      </table></div>}
      <p className="mt-3 text-xs text-stone-500">Los archivos de PLAME y AFPnet son referenciales: valida su estructura con el PDT PLAME y AFPnet antes de usarlos.</p>
    </Tarjeta>

    <Tarjeta titulo="Trabajadores en planilla frente a prestadores por honorarios" descripcion="Según la consulta pública de SUNAT, la empresa declara prestadores de servicios y no registra trabajadores en planilla. Este módulo permite gestionar su incorporación formal como pequeña empresa (REMYPE).">
      <div className="flex h-8 w-full overflow-hidden rounded-full bg-stone-100 text-xs font-semibold text-white">
        {filas.length + prestadoresMes > 0 ? <><div className="flex items-center justify-center bg-[#197348]" style={{ width: `${filas.length / (filas.length + prestadoresMes) * 100}%` }}>{filas.length ? `${filas.length} en planilla` : ''}</div>
          <div className="flex items-center justify-center bg-[#F4B82E] text-stone-900" style={{ width: `${prestadoresMes / (filas.length + prestadoresMes) * 100}%` }}>{prestadoresMes ? `${prestadoresMes} por honorarios` : ''}</div></> : <div className="flex w-full items-center justify-center text-stone-500">Sin datos en el mes</div>}
      </div>
      <p className="mt-2 text-xs text-stone-500">Prestadores activos: {prestadores.filter(p => p.activo).length} · Incorporados a planilla: {prestadores.filter(p => p.colaborador_id).length}</p>
    </Tarjeta>
  </div>;
}
