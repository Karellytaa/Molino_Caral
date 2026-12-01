import { useRef, useState } from 'react';
import { Download, Upload, X } from 'lucide-react';
import { importarCatalogoERP } from '../lib/catalogos';
import {
  CatalogoImportable, FilaImportacionCatalogo, columnasImportacion, validarImportacionCatalogo,
} from '../utils/importacionCatalogos';
import { TablePagination, useTablePagination } from './useTablePagination';

const boton = 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-stone-300 px-3 text-sm font-semibold disabled:opacity-50';

export function ImportarCatalogoCSV({ inicial, onCerrar, onImportado }: {
  inicial: CatalogoImportable;
  onCerrar: () => void;
  onImportado: () => void;
}) {
  const [tipo, setTipo] = useState(inicial);
  const [filas, setFilas] = useState<FilaImportacionCatalogo[]>([]);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState<{ insertados: number; omitidos: number } | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const selector = useRef<HTMLInputElement>(null);
  const lectura = useRef(0);
  const pagina = useTablePagination(filas);
  const invalidas = filas.filter((fila) => fila.errores.length > 0).length;

  function restablecer() {
    lectura.current += 1;
    setFilas([]);
    setError('');
    setResultado(null);
    setLeyendo(false);
    if (selector.current) selector.current.value = '';
  }

  async function cargar(archivo: File) {
    const revision = ++lectura.current;
    setFilas([]);
    setError('');
    setResultado(null);
    setLeyendo(true);
    try {
      if (!archivo.name.toLowerCase().endsWith('.csv')) throw new Error('Selecciona un archivo .csv.');
      if (archivo.size > 1024 * 1024) throw new Error('El archivo supera 1 MB.');
      const bytes = await archivo.arrayBuffer();
      let texto: string;
      try {
        texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        texto = new TextDecoder('windows-1252').decode(bytes);
      }
      if (revision === lectura.current) setFilas(validarImportacionCatalogo(tipo, texto));
    } catch (err) {
      if (revision === lectura.current) setError(err instanceof Error ? err.message : 'No se pudo leer el archivo.');
    } finally {
      if (revision === lectura.current) setLeyendo(false);
    }
  }

  function descargarPlantilla() {
    const contenido = columnasImportacion[tipo].join(',') + '\r\n';
    const url = URL.createObjectURL(new Blob(['\uFEFF', contenido], { type: 'text/csv;charset=utf-8' }));
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `plantilla-${tipo}.csv`;
    enlace.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importar() {
    if (!filas.length || invalidas || guardando || leyendo || resultado) return;
    setGuardando(true);
    setError('');
    try {
      setResultado(await importarCatalogoERP(tipo, filas.map((fila) => fila.datos)));
      onImportado();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo importar el archivo.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="titulo-importar-csv"
      className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <section className="max-h-[92vh] w-full max-w-4xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5">
        <header className="flex items-center justify-between gap-3">
          <h2 id="titulo-importar-csv" className="text-lg font-bold">Importar clientes o agricultores</h2>
          <button type="button" disabled={guardando} onClick={onCerrar} aria-label="Cerrar importación" className={boton}><X className="h-4 w-4" /></button>
        </header>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-sm font-semibold" htmlFor="catalogo-importacion">Catálogo de destino</label>
            <select id="catalogo-importacion" className="min-h-10 rounded-xl border border-stone-300 px-3 text-sm"
              value={tipo} disabled={guardando} onChange={(e) => { restablecer(); setTipo(e.target.value as CatalogoImportable); }}>
              <option value="clientes">Clientes</option>
              <option value="agricultores">Agricultores</option>
            </select>
          </div>
          <button type="button" className={boton} onClick={descargarPlantilla}><Download className="h-4 w-4" /> Descargar plantilla</button>
        </div>
        <label className="block text-sm font-semibold">
          Archivo CSV
          <input ref={selector} type="file" accept=".csv,text/csv" disabled={guardando} className="mt-1 block max-w-full text-sm"
            onChange={(e) => { const archivo = e.target.files?.[0]; if (archivo) void cargar(archivo); else restablecer(); }} />
        </label>
        <p className="text-sm text-stone-600">En Excel, conserva el documento como texto para mantener los ceros iniciales. Los documentos que ya existan se omitirán.</p>
        {leyendo && <p role="status">Validando archivo…</p>}
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {resultado && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          {resultado.insertados} registros importados · {resultado.omitidos} documentos existentes omitidos.
        </p>}
        {filas.length > 0 && <>
          <p className="text-sm font-semibold">{filas.length} filas · {invalidas} con errores</p>
          {invalidas > 0 && <p role="alert" className="text-sm text-red-800">Corrige las filas señaladas y vuelve a cargar el CSV.</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr>{['Línea', 'Documento', 'Nombre', tipo === 'clientes' ? 'Destino' : 'Zona', 'Teléfono',
                ...(tipo === 'clientes' ? ['Límite de crédito', 'Máximo de cuotas'] : []), 'Validación'].map((titulo) => (
                <th key={titulo} scope="col" className="border-b border-stone-200 p-2">{titulo}</th>
              ))}</tr></thead>
              <tbody className="divide-y divide-stone-200">{pagina.pageRows.map((fila) => (
                <tr key={fila.linea}>
                  <td className="p-2">{fila.linea}</td><td className="p-2">{fila.datos.documento}</td>
                  <td className="p-2">{fila.datos.nombre}</td><td className="p-2">{fila.datos.destino ?? fila.datos.zona}</td>
                  <td className="p-2">{fila.datos.telefono ?? '—'}</td>
                  {tipo === 'clientes' && <>
                    <td className="whitespace-nowrap p-2">{Number.isFinite(fila.datos.limite_credito) ? `S/ ${fila.datos.limite_credito?.toFixed(2)}` : '—'}</td>
                    <td className="p-2">{Number.isFinite(fila.datos.plazo_max_cuotas) ? fila.datos.plazo_max_cuotas : '—'}</td>
                  </>}
                  <td className={fila.errores.length ? 'p-2 text-red-800' : 'p-2 text-emerald-800'}>
                    {fila.errores.length ? fila.errores.join(' ') : 'Válida'}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <TablePagination page={pagina.page} totalPages={pagina.totalPages} totalRows={pagina.totalRows} onPageChange={pagina.setPage} />
        </>}
        <footer className="flex flex-wrap justify-end gap-2">
          <button type="button" className={boton} disabled={guardando} onClick={onCerrar}>Cerrar</button>
          <button type="button" disabled={leyendo || guardando || !filas.length || invalidas > 0 || Boolean(resultado)} onClick={() => void importar()}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-50">
            <Upload className="h-4 w-4" />{guardando ? 'Importando…' : 'Importar registros'}
          </button>
        </footer>
      </section>
    </div>
  );
}
