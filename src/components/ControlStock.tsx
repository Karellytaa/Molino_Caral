import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { listarCatalogosERP } from '../lib/catalogos';
import { ControlStockItem, guardarPoliticaStock, listarControlStock, registrarMovimientoInsumo } from '../lib/inventario';
import { ProveedorCatalogo } from '../types/catalogos';
import { TablePagination, useTablePagination } from './useTablePagination';

const campo = 'mt-1 block min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm';
const boton = 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-stone-300 px-3 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50';
const formato = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });

interface EditorStock {
  item: ControlStockItem;
  operacion: 'minimo' | 'movimiento';
  cantidad: string;
  sacos: boolean;
  proveedor: string;
  motivo: string;
  salida: boolean;
}

export function ControlStock({ puedeGestionar, revision }: { puedeGestionar: boolean; revision: number }) {
  const [filas, setFilas] = useState<ControlStockItem[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorCatalogo[]>([]);
  const [errorProveedores, setErrorProveedores] = useState(false);
  const [filtro, setFiltro] = useState<'alertas' | 'existencias'>('alertas');
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [errorEditor, setErrorEditor] = useState('');
  const [editor, setEditor] = useState<EditorStock | null>(null);
  const ultimaCarga = useRef(0);

  async function cargar() {
    const carga = ++ultimaCarga.current;
    setCargando(true);
    setError('');
    try {
      const datos = await listarControlStock();
      if (carga === ultimaCarga.current) setFilas(datos);
    } catch (err) {
      if (carga === ultimaCarga.current) setError(err instanceof Error ? err.message : 'No se pudo consultar el stock.');
    } finally {
      if (carga === ultimaCarga.current) setCargando(false);
    }
  }

  useEffect(() => {
    void cargar();
    return () => { ultimaCarga.current += 1; };
  }, [revision]);

  useEffect(() => {
    if (!puedeGestionar) return;
    let vigente = true;
    listarCatalogosERP(['proveedores']).then((datos) => {
      if (vigente) setProveedores(datos.proveedores ?? []);
    }).catch(() => { if (vigente) setErrorProveedores(true); });
    return () => { vigente = false; };
  }, [puedeGestionar]);

  const alertas = filas.filter((item) => item.bajo_minimo).length;
  const configuradas = filas.some((item) => item.minimo !== null);
  const filtradas = useMemo(() => {
    const consulta = busqueda.trim().toLowerCase();
    return filas.filter((item) =>
      (filtro === 'existencias' || item.bajo_minimo)
      && [item.codigo, item.nombre, item.categoria].some((valor) => valor.toLowerCase().includes(consulta))
    );
  }, [filas, filtro, busqueda]);
  const pagina = useTablePagination(filtradas);

  function abrir(item: ControlStockItem, operacion: EditorStock['operacion']) {
    setMensaje('');
    setErrorEditor('');
    setEditor({
      item, operacion, cantidad: operacion === 'minimo' ? String(item.minimo ?? '') : '',
      sacos: item.origen === 'producto' && item.unidad === 'sacos',
      proveedor: item.proveedor_id ?? '', motivo: '', salida: false,
    });
  }

  async function guardar(event: React.FormEvent) {
    event.preventDefault();
    if (!editor || guardando || !puedeGestionar) return;
    const valor = Number(editor.cantidad);
    setGuardando(true);
    setErrorEditor('');
    try {
      if (editor.operacion === 'minimo') {
        await guardarPoliticaStock(editor.item, editor.cantidad === '' ? null : valor, editor.sacos, editor.proveedor || null);
        setMensaje('Configuración de stock guardada.');
      } else {
        await registrarMovimientoInsumo(editor.item.id, editor.salida ? -valor : valor, editor.motivo);
        setMensaje('Movimiento de insumo registrado.');
      }
      setEditor(null);
      await cargar();
    } catch (err) {
      setErrorEditor(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section id="control-stock" className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900"><AlertTriangle className="h-5 w-5 text-amber-700" /> Alertas de stock mínimo</h2>
          <p className="mt-1 text-sm text-stone-600">La alerta se activa al llegar al mínimo y se despeja cuando la existencia lo supera.</p>
        </div>
        <button type="button" className={boton} disabled={cargando} onClick={() => void cargar()}><RefreshCw className="h-4 w-4" /> Actualizar</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={boton} aria-pressed={filtro === 'alertas'} onClick={() => setFiltro('alertas')}>Alertas activas{!cargando && !error ? ` (${alertas})` : ''}</button>
        <button type="button" className={boton} aria-pressed={filtro === 'existencias'} onClick={() => setFiltro('existencias')}>Todas las existencias</button>
        <input type="search" aria-label="Buscar existencias" placeholder="Buscar por código, nombre o categoría"
          className="min-h-10 w-full rounded-xl border border-stone-300 px-3 text-sm sm:w-72"
          value={busqueda} onChange={(event) => setBusqueda(event.target.value)} />
      </div>

      {mensaje && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{mensaje}</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">No se pudieron consultar las alertas. {error}</p>}
      {cargando ? <p role="status" className="text-sm text-stone-500">Consultando existencias…</p>
        : !error && (filtradas.length ? <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-stone-200 text-xs text-stone-600">
                <tr>{['Existencia', 'Disponible', 'Mínimo', 'Proveedor', 'Estado', ...(puedeGestionar ? ['Acciones'] : [])].map((texto) => (
                  <th scope="col" key={texto} className="whitespace-nowrap p-3">{texto}</th>
                ))}</tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {pagina.pageRows.map((item) => (
                  <tr key={`${item.origen}:${item.id}`}>
                    <th scope="row" className="p-3 font-semibold">{item.nombre}<span className="block text-xs font-normal text-stone-500">{item.codigo} · {item.categoria.replaceAll('_', ' ')}</span></th>
                    <td className="whitespace-nowrap p-3">{formato.format(item.disponible)} {item.unidad}</td>
                    <td className="whitespace-nowrap p-3">{item.minimo === null ? 'Sin definir' : `${formato.format(item.minimo)} ${item.unidad}`}</td>
                    <td className="p-3">{item.proveedor ?? '—'}</td>
                    <td className="whitespace-nowrap p-3">
                      {item.bajo_minimo ? <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">{item.disponible <= 0 ? 'Agotado' : 'Reponer'}</span>
                        : item.minimo === null ? 'Sin alerta configurada' : 'Disponible'}
                    </td>
                    {puedeGestionar && <td className="p-3"><div className="flex gap-2 whitespace-nowrap">
                      <button type="button" className={boton} onClick={() => abrir(item, 'minimo')}>Configurar mínimo</button>
                      {item.origen === 'insumo' && <button type="button" className={boton} onClick={() => abrir(item, 'movimiento')}>Registrar movimiento</button>}
                    </div></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination page={pagina.page} totalPages={pagina.totalPages} totalRows={pagina.totalRows} onPageChange={pagina.setPage} />
        </> : <p className="text-sm text-stone-600">{!busqueda && filtro === 'alertas'
          ? configuradas ? 'No hay alertas activas.' : 'Todavía no hay mínimos configurados. Consulta todas las existencias para ver los artículos.'
          : 'No hay coincidencias.'}</p>)}

      {editor && puedeGestionar && (
        <div role="dialog" aria-modal="true" aria-labelledby="editor-stock" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <form onSubmit={guardar} className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-5">
            <h3 id="editor-stock" className="font-bold text-stone-900">{editor.operacion === 'minimo' ? 'Configurar mínimo' : 'Registrar movimiento'} · {editor.item.nombre}</h3>
            {errorEditor && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{errorEditor}</p>}
            <fieldset disabled={guardando} className="space-y-3">
              {editor.operacion === 'minimo' ? <>
                {editor.item.origen === 'producto' && <label className="block text-sm font-semibold">Unidad de la alerta
                  <select className={campo} value={editor.sacos ? 'sacos' : 'kg'}
                    onChange={(event) => setEditor({ ...editor, sacos: event.target.value === 'sacos', cantidad: '' })}>
                    <option value="kg">Kilogramos</option><option value="sacos">Sacos</option>
                  </select>
                </label>}
                <label className="block text-sm font-semibold">Stock mínimo ({editor.sacos ? 'sacos' : editor.item.origen === 'producto' ? 'kg' : editor.item.unidad})
                  <input className={campo} type="number" min="0" max="999999999999.99" step={editor.sacos ? '1' : '0.01'}
                    value={editor.cantidad} placeholder="Vacío para desactivar la alerta"
                    onChange={(event) => setEditor({ ...editor, cantidad: event.target.value })} />
                </label>
                {errorProveedores && <p role="status" className="text-sm text-amber-800">No se pudo cargar el maestro de proveedores.</p>}
                <label className="block text-sm font-semibold">Proveedor preferido
                  <select className={campo} value={editor.proveedor}
                    onChange={(event) => setEditor({ ...editor, proveedor: event.target.value })}>
                    <option value="">Sin asignar</option>
                    {proveedores.filter((p) => p.activo || p.id === editor.proveedor).map((p) => (
                      <option key={p.id} value={p.id}>{p.nombre}{!p.activo ? ' (inactivo)' : ''}</option>
                    ))}
                    {editor.proveedor && !proveedores.some((p) => p.id === editor.proveedor) && <option value={editor.proveedor}>Proveedor actual</option>}
                  </select>
                </label>
              </> : <>
                <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={editor.salida}
                  onChange={(event) => setEditor({ ...editor, salida: event.target.checked })} /> Registrar salida (descontar del stock)</label>
                <label className="block text-sm font-semibold">Cantidad ({editor.item.unidad})
                  <input className={campo} type="number" min="0.01" max="999999999999.99" step="0.01" required value={editor.cantidad}
                    onChange={(event) => setEditor({ ...editor, cantidad: event.target.value })} />
                </label>
                <label className="block text-sm font-semibold">Motivo
                  <input className={campo} required minLength={5} value={editor.motivo}
                    onChange={(event) => setEditor({ ...editor, motivo: event.target.value })} />
                </label>
              </>}
            </fieldset>
            <div className="flex justify-end gap-2">
              <button type="button" className={boton} disabled={guardando} onClick={() => setEditor(null)}>Cancelar</button>
              <button type="submit" disabled={guardando} className="min-h-10 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50">{guardando ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
