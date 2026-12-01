// Trazabilidad para exportación: agricultor → acopio → lote → calidad → pedido → despacho,
// con ficha imprimible en PDF por lote.
import React, { useEffect, useState } from 'react';
import { ArrowDown, FileDown, Search, Sprout, Factory, FlaskConical, ShoppingCart, Truck } from 'lucide-react';
import type { PerfilUsuario } from '../types/erp';
import { Alerta, Encabezado, Etiqueta, Modal, Tarjeta, Vacio } from './planillaComponentes';
import { abrirImpresion, cabecera, campo, esc, fechaPe, mensajeError, secundario, tabla } from './planillaUi';
import { buscarTrazabilidad, obtenerTrazabilidad, type ResultadoBusquedaTraza, type Trazabilidad as Traza } from '../lib/operaciones';
import { nombreTurno, tonoCalidad, textoCalidad } from './ControlCalidad';
import { EMPRESA } from '../config/empresa';

const kg = (n: number) => `${Number(n).toLocaleString('es-PE', { maximumFractionDigits: 2 })} kg`;

function fichaHtml(t: Traza) {
  const filas = (cab: string[], datos: (string | number)[][]) => `<table><tr>${cab.map(c => `<th>${esc(c)}</th>`).join('')}</tr>${datos.map(f => `<tr>${f.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cab.length}">Sin registros</td></tr>`}</table>`;
  const q = t.calidad[0];
  return `<h1>Ficha de trazabilidad · Lote ${esc(t.lote.codigo)}</h1><p>${esc(EMPRESA.razonSocial)} · RUC ${esc(EMPRESA.ruc)} · Emitida el ${fechaPe(new Date().toISOString())}</p>
  <h2>1. Lote de producción</h2><div class="grid"><p>Fecha: ${fechaPe(t.lote.fecha)} · Turno ${esc(nombreTurno(t.lote.turno))}</p><p>Variedad: ${esc(t.lote.variedad)}</p><p>Estado: ${esc(t.lote.estado)}</p><p>Merma: ${kg(t.lote.merma_kg)}</p></div>
  <h2>2. Origen: agricultores y acopio</h2>${filas(['Lote de cáscara', 'Fecha', 'Agricultor', 'Documento', 'Zona', 'Kg usados', 'Humedad', 'Impurezas'], t.origen.map(o => [o.lote_cascara, fechaPe(o.fecha), o.agricultor, o.documento, o.zona, kg(o.kg_consumidos), `${o.humedad} %`, `${o.impurezas} %`]))}
  <h2>3. Salidas de producción</h2>${filas(['Producto', 'Categoría', 'Sacos', 'Kg', 'Estiba'], t.salidas.map(s => [s.producto, s.categoria, s.sacos, kg(s.kg), s.estiba]))}
  <h2>4. Control de calidad</h2>${q ? `<p class="${q.resultado === 'RECHAZADO' ? 'aviso' : ''}">Resultado: <b>${esc(textoCalidad(q.resultado))}</b> · ${fechaPe(q.fecha)} ${q.motivo ? '· ' + esc(q.motivo) : ''}</p>` : '<p class="aviso">Sin análisis de laboratorio</p>'}
  ${filas(['Fecha', 'Humedad', 'Quebrado', 'Blancura', 'Impurezas', 'Cocción', 'Calibración', 'Resultado'], t.calidad.map(a => [fechaPe(a.fecha), `${a.humedad_pct} %`, `${a.quebrado_pct} %`, a.blancura, `${a.impurezas_pct} %`, a.coccion, a.calibracion_obtenida || '—', textoCalidad(a.resultado)]))}
  <h2>5. Destino: pedidos y despacho</h2>${filas(['Pedido', 'Fecha', 'Cliente', 'Documento', 'Destino', 'Calibración', 'Sacos', 'Kg', 'Estado', 'Salida garita'], t.destinos.map(d => [d.pedido, fechaPe(d.fecha), d.cliente, d.documento, d.destino, d.calibracion, d.sacos, kg(d.kg), d.estado, d.salida_garita ? fechaPe(d.salida_garita) : '—']))}
  <div class="firmas"><div>Jefe de producción</div><div>Control de calidad</div><div>Gerencia general</div></div>`;
}

export function Trazabilidad({ usuarioActual }: { usuarioActual: PerfilUsuario }) {
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState<ResultadoBusquedaTraza[]>([]);
  const [traza, setTraza] = useState<Traza | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  const buscar = async (e?: React.FormEvent) => {
    e?.preventDefault(); setCargando(true); setError('');
    try { setResultados(await buscarTrazabilidad(texto)); } catch (e) { setError(mensajeError(e)); } finally { setCargando(false); }
  };
  useEffect(() => { void buscar(); }, []);
  const abrir = async (id: string) => { setError(''); try { setTraza(await obtenerTrazabilidad(id)); } catch (e) { setError(mensajeError(e)); } };
  const pdf = () => { if (traza && !abrirImpresion(`Trazabilidad ${traza.lote.codigo}`, fichaHtml(traza))) setError('El navegador bloqueó la ventana. Permite las ventanas emergentes para generar el PDF.'); };

  const Paso = ({ Icono, titulo, children }: { Icono: typeof Sprout; titulo: string; children: React.ReactNode }) => <div className="rounded-2xl border border-stone-200 p-4">
    <p className="mb-2 flex items-center gap-2 font-bold text-stone-900"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EAF3EC] text-[#197348]"><Icono className="h-4 w-4" /></span>{titulo}</p>{children}</div>;
  const Flecha = () => <div className="flex justify-center py-1 text-stone-300"><ArrowDown className="h-5 w-5" /></div>;

  return <div className="space-y-5">
    <Encabezado titulo="Trazabilidad del lote" descripcion={`Sigue el recorrido completo de un lote, desde el agricultor hasta el cliente, y genera la ficha en PDF que exigen los compradores. Consulta de ${usuarioActual.nombre_completo}.`}>
      <form onSubmit={buscar} className="flex flex-wrap gap-2"><label className="relative min-w-0 flex-1"><Search className="absolute left-3 top-3.5 h-4 w-4 text-stone-400" /><input className={`${campo} pl-9`} value={texto} onChange={e => setTexto(e.target.value)} placeholder="Código de lote, lote de cáscara, número de pedido o cliente" aria-label="Buscar" /></label>
        <button className={secundario} disabled={cargando}>Buscar</button></form>
    </Encabezado>
    {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
    <Tarjeta titulo="Lotes encontrados">
      {cargando ? <p className="py-8 text-sm text-stone-500">Buscando...</p> : !resultados.length ? <Vacio titulo="Sin resultados" texto="Prueba con otro código o el nombre del cliente." /> :
        <div className="overflow-x-auto"><table className={tabla}><thead className={cabecera}><tr><th className="px-3 py-2">Lote</th><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Estado</th><th className="px-3 py-2">Calidad</th><th className="px-3 py-2">Coincidencia</th><th className="px-3 py-2" /></tr></thead>
          <tbody className="divide-y divide-stone-100">{resultados.map(r => <tr key={r.lote_id}><td className="px-3 py-2 font-semibold">{r.codigo}</td><td className="px-3 py-2">{fechaPe(r.fecha)}</td><td className="px-3 py-2"><Etiqueta>{r.estado}</Etiqueta></td>
            <td className="px-3 py-2"><Etiqueta tono={tonoCalidad(r.calidad)}>{textoCalidad(r.calidad)}</Etiqueta></td><td className="px-3 py-2 text-stone-600">{r.coincidencia}</td>
            <td className="px-3 py-2 text-right"><button type="button" className={secundario} onClick={() => void abrir(r.lote_id)}>Ver recorrido</button></td></tr>)}</tbody></table></div>}
    </Tarjeta>

    <Modal abierto={!!traza} titulo={`Recorrido del lote ${traza?.lote.codigo || ''}`} descripcion={traza ? `${traza.lote.variedad} · ${fechaPe(traza.lote.fecha)} · turno ${nombreTurno(traza.lote.turno)}` : ''} ancho="xl" onCerrar={() => setTraza(null)}
      pie={<button type="button" className="inline-flex items-center gap-2 rounded-xl bg-[#197348] px-4 py-2 text-sm font-semibold text-white hover:bg-[#145A38]" onClick={pdf}><FileDown className="h-4 w-4" />Ficha en PDF</button>}>
      {traza && <div>
        <Paso Icono={Sprout} titulo="Agricultores y acopio">{traza.origen.length ? traza.origen.map((o, i) => <p key={i} className="text-sm">{o.agricultor} <span className="text-stone-500">({o.documento}, {o.zona})</span> · lote {o.lote_cascara} del {fechaPe(o.fecha)} · {kg(o.kg_consumidos)} · humedad {o.humedad} %</p>) : <p className="text-sm text-stone-500">Sin consumos de cáscara registrados.</p>}</Paso>
        <Flecha />
        <Paso Icono={Factory} titulo="Producción">{traza.salidas.map((s, i) => <p key={i} className="text-sm">{s.producto} · {s.sacos} sacos · {kg(s.kg)} · estiba {s.estiba}</p>)}<p className="mt-1 text-xs text-stone-500">Estado {traza.lote.estado} · merma {kg(traza.lote.merma_kg)} · {traza.lote.horas_operacion} h de operación</p></Paso>
        <Flecha />
        <Paso Icono={FlaskConical} titulo="Calidad">{traza.calidad.length ? <><Etiqueta tono={tonoCalidad(traza.calidad[0].resultado)}>{textoCalidad(traza.calidad[0].resultado)}</Etiqueta><p className="mt-1 text-sm">Humedad {traza.calidad[0].humedad_pct} % · quebrado {traza.calidad[0].quebrado_pct} % · blancura {traza.calidad[0].blancura} · cocción {traza.calidad[0].coccion.toLowerCase()}{traza.calidad[0].motivo ? ` · ${traza.calidad[0].motivo}` : ''}</p></> : <Alerta tono="aviso">El lote no tiene análisis de laboratorio.</Alerta>}</Paso>
        <Flecha />
        <Paso Icono={ShoppingCart} titulo="Pedidos">{traza.destinos.length ? traza.destinos.map((d, i) => <p key={i} className="text-sm">{d.pedido} · {d.cliente} ({d.destino}) · {d.calibracion} · {d.sacos} sacos · {kg(d.kg)} · <Etiqueta>{d.estado}</Etiqueta></p>) : <p className="text-sm text-stone-500">Aún no se ha vendido.</p>}</Paso>
        <Flecha />
        <Paso Icono={Truck} titulo="Despacho">{traza.destinos.filter(d => d.salida_garita).length ? traza.destinos.filter(d => d.salida_garita).map((d, i) => <p key={i} className="text-sm">{d.pedido} salió por garita el {fechaPe(d.salida_garita)}</p>) : <p className="text-sm text-stone-500">Sin salidas por garita.</p>}</Paso>
      </div>}
    </Modal>
  </div>;
}
