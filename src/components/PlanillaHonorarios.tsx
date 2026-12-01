import React, { useEffect, useMemo, useState } from 'react';
import type { PerfilUsuario } from '../types/erp';
import type { EmpresaConfiguracion, FilaFicha, Prestador, ReciboHonorarios } from '../types/planillasExtra';
import {
  anularRecibo, guardarPrestador, listarFichas, listarPrestadores, listarRecibos, obtenerEmpresa, pagarRecibo, pasarAPlanilla,
  registrarRecibo, urlRecibo,
} from '../lib/planillasExtra';
import { EMPRESA } from '../config/empresa';
import {
  abrirImpresion, boton, cabecera, campo, descargarTexto, esc, fechaPe, hoy, mensajeError, mesActual, nombreMes, panel, peligro, secundario, soles, tabla,
} from './planillaUi';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Indicador, Modal, Tarjeta, Vacio, useDialogos } from './planillaComponentes';

const prestadorVacio = { tipo_doc: 'DNI', numero_doc: '', nombre: '', servicio: '', area: '', banco: '', cuenta: '', suspension_numero: '', suspension_anio: '' };

export function PlanillaHonorarios({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const permitido = usuarioActual.activo && usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas');
  const [prestadores, setPrestadores] = useState<Prestador[]>([]);
  const [recibos, setRecibos] = useState<ReciboHonorarios[]>([]);
  const [fichas, setFichas] = useState<FilaFicha[]>([]);
  const [empresa, setEmpresa] = useState<EmpresaConfiguracion | null>(null);
  const [form, setForm] = useState<typeof prestadorVacio & { id?: string }>({ ...prestadorVacio });
  const [verForm, setVerForm] = useState(false);
  const [recibo, setRecibo] = useState({ prestador: '', serie: 'E001', numero: '', fecha: hoy(), concepto: '', monto: '' });
  const [archivo, setArchivo] = useState<File | null>(null);
  const [paso, setPaso] = useState<{ prestador: Prestador; colaborador: string; fecha: string } | null>(null);
  const [mes, setMes] = useState(mesActual());
  const [verRecibo, setVerRecibo] = useState(false);
  const { dialogos, solicitar } = useDialogos();
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  async function cargar() {
    setCargando(true); setError('');
    try {
      const [p, r, f, e] = await Promise.all([listarPrestadores(), listarRecibos(), listarFichas(), obtenerEmpresa()]);
      setPrestadores(p); setRecibos(r); setFichas(f); setEmpresa(e);
    } catch (e) { setError(mensajeError(e)); }
    finally { setCargando(false); }
  }
  useEffect(() => { if (permitido) void cargar(); }, [permitido]);

  const tasa = Number(empresa?.tasa_retencion_4ta ?? 8);
  const minimo = Number(empresa?.monto_minimo_retencion_4ta ?? 1500);
  const nombre = (id: string) => prestadores.find(p => p.id === id)?.nombre || '—';
  const delMes = useMemo(() => recibos.filter(r => r.fecha_emision.slice(0, 7) === mes && r.estado !== 'ANULADO'), [recibos, mes]);
  const totales = delMes.reduce((s, r) => ({ monto: s.monto + Number(r.monto), ret: s.ret + Number(r.retencion), neto: s.neto + Number(r.neto) }), { monto: 0, ret: 0, neto: 0 });
  const prestSel = prestadores.find(p => p.id === recibo.prestador);
  const montoNum = Number(recibo.monto) || 0;
  const conSuspension = !!prestSel?.suspension_numero && prestSel.suspension_anio === Number(recibo.fecha.slice(0, 4));
  const retPrevia = montoNum > minimo && !conSuspension ? Math.round(montoNum * tasa) / 100 : 0;

  async function accion(f: () => Promise<unknown>, ok: string) {
    setOcupado(true); setError(''); setMensaje('');
    try { await f(); setMensaje(ok); await cargar(); return true; }
    catch (e) { setError(mensajeError(e)); return false; }
    finally { setOcupado(false); }
  }

  function imprimirReporte() {
    const filas = delMes.map(r => { const p = prestadores.find(x => x.id === r.prestador_id); return `<tr><td>${esc(p?.tipo_doc)} ${esc(p?.numero_doc)}</td><td>${esc(p?.nombre)}</td><td>${esc(r.serie)}-${esc(r.numero)}</td><td>${fechaPe(r.fecha_emision)}</td><td class="num">${soles(r.monto)}</td><td class="num">${soles(r.retencion)}</td><td class="num">${soles(r.neto)}</td><td>${esc(r.estado)}</td></tr>`; }).join('');
    const ok = abrirImpresion(`Honorarios ${mes}`, `<h1>${esc(EMPRESA.razonSocial)}</h1><p>RUC ${EMPRESA.ruc}</p><h2>Reporte de recibos por honorarios y retenciones de cuarta categoría — ${esc(nombreMes(mes))}</h2>
      <table><thead><tr><th>Documento</th><th>Prestador</th><th>Recibo</th><th>Emisión</th><th>Monto</th><th>Retención ${tasa} %</th><th>Neto</th><th>Estado</th></tr></thead><tbody>${filas || '<tr><td colspan="8">Sin recibos</td></tr>'}</tbody>
      <tfoot><tr><th colspan="4">Totales</th><th class="num">${soles(totales.monto)}</th><th class="num">${soles(totales.ret)}</th><th class="num">${soles(totales.neto)}</th><th></th></tr></tfoot></table>
      <p style="margin-top:8px">La retención total del mes se declara y paga en la PLAME (formulario 0601). Los prestadores de servicios no tienen vínculo laboral.</p>`);
    if (!ok) setError('Permite las ventanas emergentes para imprimir el reporte.');
  }
  // Archivo referencial de prestadores de cuarta categoría para la PLAME (validar con el PDT antes de importar).
  function exportarPs4() {
    const ruc = EMPRESA.ruc;
    const lineas = delMes.map(r => { const p = prestadores.find(x => x.id === r.prestador_id); return [p?.tipo_doc === 'RUC' ? '06' : '01', p?.numero_doc, 'R', r.serie, r.numero, Number(r.monto).toFixed(2), fechaPe(r.fecha_emision), r.fecha_pago ? fechaPe(r.fecha_pago) : '', Number(r.retencion) > 0 ? '1' : '0', '', ''].join('|') + '|'; });
    descargarTexto(`0601${mes.replace('-', '')}${ruc}.4ta`, lineas.join('\r\n'));
  }

  if (!permitido) return <div className={panel}>Acceso no autorizado.</div>;
  const colaboradoresLibres = fichas.filter(f => f.activo && !prestadores.some(p => p.colaborador_id === f.colaborador_id));
  const etq = 'text-sm font-medium text-stone-700';
  const pendientes = recibos.filter(r => r.estado === 'PENDIENTE');
  async function guardarRecibo(e: React.FormEvent) {
    e.preventDefault();
    setOcupado(true); setError(''); setMensaje('');
    try {
      const r = await registrarRecibo(recibo.prestador, recibo.serie, recibo.numero, recibo.fecha, recibo.concepto, Number(recibo.monto), archivo, usuarioActual.id);
      setMensaje(`Recibo registrado. ${r.motivo}. Neto a pagar: ${soles(r.neto)}.`); setRecibo(x => ({ ...x, numero: '', concepto: '', monto: '' })); setArchivo(null); setVerRecibo(false); await cargar();
    } catch (e) { setError(mensajeError(e)); }
    finally { setOcupado(false); }
  }
  return <div className="space-y-5">
    {dialogos}
    <Encabezado titulo="Honorarios (cuarta categoría)" descripcion={<>Prestadores de servicios con recibo por honorarios: <strong>no tienen vínculo laboral</strong> (sin CTS, gratificación, vacaciones ni EsSalud). Se retiene el {tasa} % cuando el recibo supera {soles(minimo)}, salvo constancia de suspensión del año.</>}
      acciones={<><button className={secundario} onClick={() => { setForm({ ...prestadorVacio }); setVerForm(true); }}>+ Prestador</button><button className={boton} disabled={!prestadores.some(p => p.activo)} onClick={() => setVerRecibo(true)}>+ Registrar recibo</button></>}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador etiqueta="Prestadores activos" valor={prestadores.filter(p => p.activo).length} detalle={`${prestadores.filter(p => p.colaborador_id).length} ya pasaron a planilla`} />
        <Indicador etiqueta={`Recibos de ${nombreMes(mes)}`} valor={soles(totales.monto)} detalle={`${delMes.length} recibo(s)`} />
        <Indicador etiqueta="Retenciones a declarar" valor={soles(totales.ret)} tono="dorado" detalle="PLAME, formulario 0601" />
        <Indicador etiqueta="Pendientes de pago" valor={pendientes.length} tono={pendientes.length ? 'rojo' : 'verde'} detalle={soles(pendientes.reduce((s, r) => s + Number(r.neto), 0))} />
      </div>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />

    <Tarjeta titulo="Prestadores" descripcion="Cuando la empresa formalice a un prestador, usa “Pasar a planilla”.">
      {cargando ? <p className="text-sm text-stone-500">Cargando...</p> : !prestadores.length ? <Vacio titulo="Aún no hay prestadores" texto="Registra a las personas que trabajan con recibo por honorarios." accion={<button className={boton} onClick={() => { setForm({ ...prestadorVacio }); setVerForm(true); }}>+ Prestador</button>} /> :
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{prestadores.map(p => <div key={p.id} className={`rounded-2xl border p-4 ${p.colaborador_id ? 'border-emerald-200 bg-emerald-50/40' : 'border-stone-200'}`}>
        <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate font-semibold">{p.nombre}</p><p className="text-xs text-stone-500">{p.tipo_doc} {p.numero_doc}</p></div>
          {p.colaborador_id ? <Etiqueta tono="verde">En planilla</Etiqueta> : p.activo ? <Etiqueta tono="dorado">Honorarios</Etiqueta> : <Etiqueta>Inactivo</Etiqueta>}</div>
        <p className="mt-2 text-sm text-stone-700">{p.servicio}</p>
        {p.suspension_numero && <p className="mt-1 text-xs text-emerald-700">Suspensión de retenciones {p.suspension_anio}: {p.suspension_numero}</p>}
        {!p.colaborador_id && <div className="mt-3 flex gap-2">
          <button className={secundario + ' flex-1'} onClick={() => { setForm({ id: p.id, tipo_doc: p.tipo_doc, numero_doc: p.numero_doc, nombre: p.nombre, servicio: p.servicio, area: p.area || '', banco: p.banco || '', cuenta: p.cuenta || '', suspension_numero: p.suspension_numero || '', suspension_anio: p.suspension_anio ? String(p.suspension_anio) : '' }); setVerForm(true); }}>Editar</button>
          <button className={boton + ' flex-1'} onClick={() => setPaso({ prestador: p, colaborador: '', fecha: hoy() })}>Pasar a planilla</button></div>}
      </div>)}</div>}
    </Tarjeta>

    <Tarjeta titulo="Recibos por honorarios" acciones={<><label className="text-sm font-medium text-stone-700">Periodo<input className={campo} type="month" value={mes} onChange={e => e.target.value && setMes(e.target.value)} /></label>
      <div className="flex items-end gap-2"><button className={secundario} onClick={imprimirReporte}>Reporte (PDF)</button><button className={secundario} onClick={exportarPs4} title="Formato referencial">Archivo PLAME 4.ª</button></div></>}>
      {!recibos.filter(r => r.fecha_emision.slice(0, 7) === mes).length ? <Vacio titulo="Sin recibos en el periodo" /> :
      <div className="overflow-x-auto rounded-2xl border border-stone-200"><table className={tabla}>
        <thead className={cabecera}><tr>{['Prestador', 'Recibo', 'Monto', 'Retención', 'Neto', 'Estado', ''].map(t => <th key={t} className="px-4 py-3">{t}</th>)}</tr></thead>
        <tbody>{recibos.filter(r => r.fecha_emision.slice(0, 7) === mes).map(r => <tr key={r.id} className={'border-t border-stone-100 ' + (r.estado === 'ANULADO' ? 'text-stone-400' : '')}>
          <td className="px-4 py-3"><p className="font-medium">{nombre(r.prestador_id)}</p><p className="text-xs text-stone-500">{r.concepto}</p></td>
          <td className="px-4 py-3">{r.serie}-{r.numero}<p className="text-xs text-stone-500">{fechaPe(r.fecha_emision)}</p></td>
          <td className="px-4 py-3">{soles(r.monto)}</td><td className="px-4 py-3">{Number(r.retencion) ? soles(r.retencion) : <span className="text-stone-400">—</span>}</td><td className="px-4 py-3 font-semibold">{soles(r.neto)}</td>
          <td className="px-4 py-3">{r.estado === 'PAGADO' ? <Etiqueta tono="verde">Pagado {fechaPe(r.fecha_pago)}</Etiqueta> : r.estado === 'ANULADO' ? <Etiqueta>Anulado</Etiqueta> : <Etiqueta tono="dorado">Pendiente</Etiqueta>}</td>
          <td className="px-4 py-3"><div className="flex justify-end gap-1">
            {r.archivo_path && <button className={secundario} onClick={() => void urlRecibo(r.archivo_path!).then(u => window.open(u, '_blank')).catch(e => setError(mensajeError(e)))}>PDF</button>}
            {r.estado === 'PENDIENTE' && <><button className={boton} disabled={ocupado} onClick={async () => { const v = await solicitar({ titulo: 'Registrar pago', descripcion: `${nombre(r.prestador_id)} · ${r.serie}-${r.numero} · Neto ${soles(r.neto)}`, textoConfirmar: 'Registrar pago', campos: [{ nombre: 'fecha', etiqueta: 'Fecha de pago', tipo: 'date', valor: hoy(), requerido: true }, { nombre: 'medio', etiqueta: 'Medio de pago', tipo: 'select', opciones: [['Transferencia', 'Transferencia'], ['Efectivo', 'Efectivo'], ['Cheque', 'Cheque'], ['Yape / Plin', 'Yape / Plin']] }] }); if (v) void accion(() => pagarRecibo(r.id, v.fecha, v.medio), 'Pago registrado.'); }}>Pagar</button>
              <button className={peligro} disabled={ocupado} onClick={async () => { const v = await solicitar({ titulo: 'Anular recibo', descripcion: `${r.serie}-${r.numero} de ${nombre(r.prestador_id)}`, peligro: true, textoConfirmar: 'Anular', campos: [{ nombre: 'motivo', etiqueta: 'Motivo', tipo: 'textarea', requerido: true }] }); if (v) void accion(() => anularRecibo(r.id, v.motivo), 'Recibo anulado.'); }}>Anular</button></>}
          </div></td></tr>)}</tbody></table></div>}
    </Tarjeta>

    <Modal abierto={verForm} titulo={form.id ? 'Editar prestador' : 'Nuevo prestador'} onCerrar={() => setVerForm(false)}
      pie={<><button type="button" className={secundario} onClick={() => setVerForm(false)}>Cancelar</button><button form="form-prestador" className={boton} disabled={ocupado}>Guardar</button></>}>
      <form id="form-prestador" className="grid gap-3 sm:grid-cols-2" onSubmit={async e => { e.preventDefault(); const ok = await accion(() => guardarPrestador(form.id || null, { ...form, suspension_anio: form.suspension_numero ? form.suspension_anio : '' }), 'Prestador guardado.'); if (ok) setVerForm(false); }}>
        <label className={etq}>Tipo de documento<select className={campo} disabled={!!form.id} value={form.tipo_doc} onChange={e => setForm(f => ({ ...f, tipo_doc: e.target.value }))}><option>DNI</option><option>RUC</option></select></label>
        <label className={etq}>Número<input className={campo} required disabled={!!form.id} pattern={form.tipo_doc === 'DNI' ? '[0-9]{8}' : '(10|15|17)[0-9]{9}'} value={form.numero_doc} onChange={e => setForm(f => ({ ...f, numero_doc: e.target.value }))} placeholder={form.tipo_doc === 'DNI' ? '8 dígitos' : '11 dígitos (10...)'} /></label>
        <label className={'sm:col-span-2 ' + etq}>Nombre completo<input className={campo} required value={form.nombre} onChange={e => setForm(f => ({ ...f, nombre: e.target.value }))} /></label>
        <label className={etq}>Servicio que presta<input className={campo} required value={form.servicio} onChange={e => setForm(f => ({ ...f, servicio: e.target.value }))} placeholder="Asesoría contable..." /></label>
        <label className={etq}>Área<input className={campo} value={form.area} onChange={e => setForm(f => ({ ...f, area: e.target.value }))} /></label>
        <label className={etq}>Banco<input className={campo} value={form.banco} onChange={e => setForm(f => ({ ...f, banco: e.target.value }))} /></label>
        <label className={etq}>Cuenta<input className={campo} pattern="[0-9-]{6,30}" value={form.cuenta} onChange={e => setForm(f => ({ ...f, cuenta: e.target.value }))} /></label>
        <div className="rounded-2xl bg-stone-50 p-3 sm:col-span-2"><p className="text-sm font-semibold">Constancia de suspensión de retenciones (opcional)</p><p className="text-xs text-stone-500">Si la tiene para el año, no se le retiene el {tasa} %.</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2"><label className={etq}>N.º de constancia<input className={campo} value={form.suspension_numero} onChange={e => setForm(f => ({ ...f, suspension_numero: e.target.value }))} /></label>
            <label className={etq}>Año<input className={campo} type="number" min="2000" max="2100" required={!!form.suspension_numero} value={form.suspension_anio} onChange={e => setForm(f => ({ ...f, suspension_anio: e.target.value }))} /></label></div></div>
      </form>
    </Modal>

    <Modal abierto={verRecibo} titulo="Registrar recibo por honorarios" descripcion="La retención se calcula sola según el monto y la suspensión del prestador." onCerrar={() => setVerRecibo(false)}
      pie={<><button type="button" className={secundario} onClick={() => setVerRecibo(false)}>Cancelar</button><button form="form-recibo" className={boton} disabled={ocupado}>{ocupado ? 'Registrando...' : 'Registrar recibo'}</button></>}>
      <form id="form-recibo" className="grid gap-3 sm:grid-cols-2" onSubmit={guardarRecibo}>
        <label className={'sm:col-span-2 ' + etq}>Prestador<select className={campo} required value={recibo.prestador} onChange={e => setRecibo(r => ({ ...r, prestador: e.target.value }))}><option value="">Seleccionar</option>{prestadores.filter(p => p.activo).map(p => <option key={p.id} value={p.id}>{p.nombre} · {p.servicio}</option>)}</select></label>
        <label className={etq}>Serie<input className={campo} required pattern="[A-Za-z0-9]{4}" value={recibo.serie} onChange={e => setRecibo(r => ({ ...r, serie: e.target.value.toUpperCase() }))} /></label>
        <label className={etq}>Número<input className={campo} required pattern="[0-9]{1,8}" value={recibo.numero} onChange={e => setRecibo(r => ({ ...r, numero: e.target.value }))} /></label>
        <label className={etq}>Fecha de emisión<input className={campo} type="date" max={hoy()} required value={recibo.fecha} onChange={e => setRecibo(r => ({ ...r, fecha: e.target.value }))} /></label>
        <label className={etq}>Monto total (S/)<input className={campo} type="number" min="0.01" step="0.01" required value={recibo.monto} onChange={e => setRecibo(r => ({ ...r, monto: e.target.value }))} /></label>
        <label className={'sm:col-span-2 ' + etq}>Concepto<input className={campo} required maxLength={300} value={recibo.concepto} onChange={e => setRecibo(r => ({ ...r, concepto: e.target.value }))} /></label>
        <label className={'sm:col-span-2 ' + etq}>PDF del recibo (opcional)<input className={campo} type="file" accept="application/pdf,image/jpeg,image/png" onChange={e => setArchivo(e.target.files?.[0] || null)} /></label>
        {montoNum > 0 && <div className="grid grid-cols-3 gap-2 rounded-2xl bg-[#EAF3EC] p-3 text-center text-sm sm:col-span-2">
          <div><p className="text-xs text-stone-500">Monto</p><p className="font-bold">{soles(montoNum)}</p></div>
          <div><p className="text-xs text-stone-500">Retención</p><p className="font-bold">{soles(retPrevia)}</p></div>
          <div><p className="text-xs text-stone-500">Neto a pagar</p><p className="font-bold text-[#197348]">{soles(montoNum - retPrevia)}</p></div>
          <p className="col-span-3 text-xs text-stone-600">{conSuspension ? 'Tiene constancia de suspensión: no se retiene.' : montoNum <= minimo ? `Recibo no mayor a ${soles(minimo)}: no se retiene.` : `Se retiene el ${tasa} %.`}</p></div>}
      </form>
    </Modal>

    <Modal abierto={!!paso} titulo={paso ? `Pasar a planilla: ${paso.prestador.nombre}` : ''} descripcion="Formaliza al prestador como trabajador. Se crea su ficha con la fecha de ingreso y su cuenta bancaria." onCerrar={() => setPaso(null)}
      pie={<><button type="button" className={secundario} onClick={() => setPaso(null)}>Cancelar</button><button form="form-paso" className={boton} disabled={ocupado}>Confirmar</button></>}>
      {paso && <form id="form-paso" className="space-y-4" onSubmit={async e => { e.preventDefault(); const ok = await accion(() => pasarAPlanilla(paso.prestador.id, paso.colaborador, paso.fecha), `${paso.prestador.nombre} incorporado. Ahora regístrale su contrato en “Personal y contratos”.`); if (ok) setPaso(null); }}>
        <ol className="space-y-2 rounded-2xl bg-stone-50 p-4 text-sm text-stone-700">
          <li><strong>1.</strong> Crea su cuenta de colaborador en <strong>Usuarios y roles</strong> (si aún no existe).</li>
          <li><strong>2.</strong> Selecciónala aquí y confirma la fecha de ingreso.</li>
          <li><strong>3.</strong> Registra su contrato en <strong>Personal y contratos</strong> (pequeña empresa por defecto).</li>
        </ol>
        <label className={'block ' + etq}>Cuenta de colaborador<select className={campo} required value={paso.colaborador} onChange={e => setPaso(p => p && ({ ...p, colaborador: e.target.value }))}><option value="">Seleccionar</option>{colaboradoresLibres.map(f => <option key={f.colaborador_id} value={f.colaborador_id}>{f.nombre_completo} · DNI {f.dni}</option>)}</select></label>
        <label className={'block ' + etq}>Fecha de ingreso a planilla<input className={campo} type="date" required value={paso.fecha} onChange={e => setPaso(p => p && ({ ...p, fecha: e.target.value }))} /></label>
        <Alerta tono="info">Deben estar pagados o anulados sus recibos pendientes. El prestador quedará inactivo para nuevos recibos.</Alerta>
      </form>}
    </Modal>
  </div>;
}
