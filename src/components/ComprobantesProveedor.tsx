import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Ban, ExternalLink, FileText, Plus, RefreshCw, X } from 'lucide-react';
import { AgricultorCatalogo } from '../types/catalogos';
import { PerfilUsuario } from '../types/erp';
import { tienePermisoPorRoles } from '../utils/erpRules';
import { LoteCascara } from '../lib/acopio';
import {
  anularComprobanteProveedor,
  ComprobanteProveedor,
  listarComprobantesPorLote,
  obtenerUrlComprobanteProveedor,
  registrarComprobanteProveedor,
  TipoComprobanteProveedor,
} from '../lib/documentosVentaCompra';

interface ComprobantesProveedorProps {
  lote: LoteCascara;
  agricultores: AgricultorCatalogo[];
  usuarioActual: PerfilUsuario;
  onClose: () => void;
}

const TIPOS: Array<{ value: TipoComprobanteProveedor; label: string }> = [
  { value: 'FACTURA', label: 'Factura recibida' },
  { value: 'BOLETA', label: 'Boleta recibida' },
  { value: 'NOTA_CREDITO', label: 'Nota de crédito' },
  { value: 'NOTA_DEBITO', label: 'Nota de débito' },
  { value: 'GUIA_REMISION', label: 'Guía de remisión' },
  { value: 'OTRO', label: 'Otro' },
];

function hoyLima(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function monto(comprobante: ComprobanteProveedor): string {
  const importe = Number(comprobante.importe_total).toLocaleString('es-PE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return comprobante.moneda === 'PEN' ? `S/ ${importe}` : `${comprobante.moneda} ${importe}`;
}

const inicialHoy = hoyLima();

export const ComprobantesProveedor: React.FC<ComprobantesProveedorProps> = ({
  lote,
  agricultores,
  usuarioActual,
  onClose,
}) => {
  const [registros, setRegistros] = useState<ComprobanteProveedor[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [proveedorId, setProveedorId] = useState(lote.agricultor_id || '');
  const proveedorInicial = agricultores.find((item) => item.id === lote.agricultor_id);
  const [proveedorNombre, setProveedorNombre] = useState(proveedorInicial?.nombre || '');
  const [proveedorDocumento, setProveedorDocumento] = useState(proveedorInicial?.documento || '');
  const [tipo, setTipo] = useState<TipoComprobanteProveedor>('FACTURA');
  const [serie, setSerie] = useState('');
  const [numero, setNumero] = useState('');
  const [fechaEmision, setFechaEmision] = useState(inicialHoy);
  const [moneda, setMoneda] = useState('PEN');
  const [importe, setImporte] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [documentoOrigenId, setDocumentoOrigenId] = useState('');
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [anulandoId, setAnulandoId] = useState<string | null>(null);
  const puedeRegistrar = tienePermisoPorRoles(usuarioActual.roles, [
    'operario',
    'gerente_general',
    'gerente_acopio',
  ]);

  const cargarRegistros = async () => {
    setCargando(true);
    setError(null);
    try {
      const datos = await listarComprobantesPorLote(lote.id);
      setRegistros(datos.map((item) => ({ ...item, codigo_lote: lote.codigo_lote })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los comprobantes del proveedor.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargarRegistros();
  }, [lote.id]);

  const documentosActivos = useMemo(
    () => registros.filter((registro) => registro.estado === 'REGISTRADO'),
    [registros]
  );
  const formularioValido =
    Boolean(proveedorNombre.trim() && tipo && serie.trim() && numero.trim() && fechaEmision && archivo) &&
    Number.isFinite(Number(importe)) &&
    Number(importe) > 0;

  const cambiarProveedor = (id: string) => {
    setProveedorId(id);
    const agricultor = agricultores.find((item) => item.id === id);
    setProveedorNombre(agricultor?.nombre || '');
    setProveedorDocumento(agricultor?.documento || '');
  };

  const registrar = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!archivo) {
      setError('Adjunta el archivo recibido del proveedor.');
      return;
    }
    setGuardando(true);
    setError(null);
    setMensaje(null);
    try {
      await registrarComprobanteProveedor({
        loteId: lote.id,
        agricultorId: proveedorId || null,
        proveedorNombre,
        proveedorDocumento: proveedorDocumento || null,
        tipo,
        serie,
        numero,
        fechaEmision,
        moneda,
        importeTotal: Number(importe),
        observaciones: observaciones || null,
        archivo,
        documentoOrigenId: documentoOrigenId || null,
      }, usuarioActual.id);
      setSerie('');
      setNumero('');
      setImporte('');
      setObservaciones('');
      setArchivo(null);
      setDocumentoOrigenId('');
      const input = document.getElementById(`archivo-proveedor-${lote.id}`) as HTMLInputElement | null;
      if (input) input.value = '';
      setMensaje('Comprobante recibido del proveedor registrado correctamente.');
      await cargarRegistros();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el comprobante del proveedor.');
    } finally {
      setGuardando(false);
    }
  };

  const anular = async (registro: ComprobanteProveedor) => {
    if (!motivoAnulacion.trim()) {
      setError('Indica el motivo de anulación.');
      return;
    }
    setAnulandoId(registro.id);
    setError(null);
    try {
      await anularComprobanteProveedor(registro.id, motivoAnulacion.trim());
      setMotivoAnulacion('');
      setMensaje('Comprobante anulado; el registro original se conserva en el historial.');
      await cargarRegistros();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo anular el comprobante.');
    } finally {
      setAnulandoId(null);
    }
  };

  const abrirArchivo = async (registro: ComprobanteProveedor) => {
    setError(null);
    try {
      const url = await obtenerUrlComprobanteProveedor(registro.archivo_path);
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir el archivo del comprobante.');
    }
  };

  return (
    <>
      <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
        <section className="max-h-[94vh] w-full max-w-5xl space-y-4 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
          <header className="flex items-start justify-between border-b border-stone-200 pb-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Acopio · {lote.codigo_lote}</p>
              <h2 className="text-lg font-bold text-stone-900">Comprobantes de proveedor</h2>
              <p className="mt-1 text-xs font-semibold text-amber-900">Registro de documentos recibidos del proveedor; no es un comprobante emitido por el molino.</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Cerrar comprobantes del proveedor" className="rounded-lg p-2 text-stone-600 hover:bg-stone-100"><X className="h-5 w-5" /></button>
          </header>

          {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
          {mensaje && <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{mensaje}</p>}

          {puedeRegistrar && (
            <form onSubmit={registrar} className="space-y-3 rounded-xl border border-stone-200 bg-[#FFFDF7] p-4">
              <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Plus className="h-4 w-4 text-[#197348]" />Registrar documento recibido</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="text-xs font-semibold text-stone-700">Proveedor registrado
                  <select value={proveedorId} onChange={(event) => cambiarProveedor(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm">
                    <option value="">Otro proveedor</option>
                    {agricultores.map((item) => <option key={item.id} value={item.id}>{item.nombre} · {item.documento}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-stone-700">Nombre del proveedor
                  <input required value={proveedorNombre} disabled={Boolean(proveedorId)} onChange={(event) => setProveedorNombre(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm disabled:bg-stone-100" />
                </label>
                <label className="text-xs font-semibold text-stone-700">RUC o DNI
                  <input value={proveedorDocumento} disabled={Boolean(proveedorId)} inputMode="numeric" maxLength={11} onChange={(event) => setProveedorDocumento(event.target.value.replace(/\D/g, ''))} placeholder="11 dígitos RUC / 8 DNI" className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm disabled:bg-stone-100" />
                </label>
                <label className="text-xs font-semibold text-stone-700">Tipo
                  <select value={tipo} onChange={(event) => setTipo(event.target.value as TipoComprobanteProveedor)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm">
                    {TIPOS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-stone-700">Serie
                  <input required maxLength={20} pattern="[A-Za-z0-9-]{1,20}" value={serie} onChange={(event) => setSerie(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm" />
                </label>
                <label className="text-xs font-semibold text-stone-700">Número
                  <input required maxLength={30} pattern="[A-Za-z0-9-]{1,30}" value={numero} onChange={(event) => setNumero(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm" />
                </label>
                <label className="text-xs font-semibold text-stone-700">Fecha del documento
                  <input required type="date" value={fechaEmision} onChange={(event) => setFechaEmision(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm" />
                </label>
                <label className="text-xs font-semibold text-stone-700">Moneda
                  <select value={moneda} onChange={(event) => setMoneda(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm">
                    <option value="PEN">PEN · Soles</option><option value="USD">USD · Dólares</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-stone-700">Importe total
                  <input required type="number" min="0.01" step="0.01" value={importe} onChange={(event) => setImporte(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm" />
                </label>
                {(tipo === 'NOTA_CREDITO' || tipo === 'NOTA_DEBITO') && (
                  <label className="text-xs font-semibold text-stone-700">Comprobante original (opcional)
                    <select value={documentoOrigenId} onChange={(event) => setDocumentoOrigenId(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-stone-300 px-2 text-sm">
                      <option value="">Sin referencia</option>
                      {documentosActivos.map((item) => <option key={item.id} value={item.id}>{item.tipo} {item.serie}-{item.numero}</option>)}
                    </select>
                  </label>
                )}
                <label className="text-xs font-semibold text-stone-700 sm:col-span-2">Archivo (PDF, JPG o PNG; máximo 10 MB)
                  <input id={`archivo-proveedor-${lote.id}`} required type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => setArchivo(event.target.files?.[0] || null)} className="mt-1 block min-h-10 w-full rounded-lg border border-stone-300 bg-white px-2 py-2 text-xs" />
                </label>
                <label className="text-xs font-semibold text-stone-700 sm:col-span-3">Observaciones
                  <textarea rows={2} value={observaciones} onChange={(event) => setObservaciones(event.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </label>
              </div>
              <button type="submit" disabled={guardando || !formularioValido} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#197348] px-4 text-sm font-semibold text-white disabled:opacity-50">
                <FileText className="h-4 w-4" />{guardando ? 'Registrando...' : 'Registrar comprobante recibido'}
              </button>
            </form>
          )}

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-semibold text-stone-900">Historial del lote</h3>
              <button type="button" onClick={() => void cargarRegistros()} disabled={cargando} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 disabled:opacity-50">
                <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Actualizar
              </button>
            </div>
            {cargando ? <p className="p-6 text-center text-sm text-stone-500">Cargando comprobantes...</p> : registros.length === 0 ? <p className="rounded-xl bg-stone-50 p-5 text-center text-sm text-stone-500">No hay comprobantes registrados para este lote.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1050px] text-left text-sm">
                  <thead className="bg-stone-50 text-xs font-semibold text-stone-600">
                    <tr><th className="px-3 py-2.5">Fecha</th><th className="px-3 py-2.5">Proveedor</th><th className="px-3 py-2.5">Tipo / número</th><th className="px-3 py-2.5">Importe</th><th className="px-3 py-2.5">Estado</th><th className="px-3 py-2.5">Archivo</th><th className="px-3 py-2.5">Anulación</th></tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200">
                    {registros.map((registro) => (
                      <tr key={registro.id}>
                        <td className="px-3 py-3">{registro.fecha_emision}</td>
                        <td className="px-3 py-3">{registro.proveedor_nombre}<span className="block text-xs text-stone-500">{registro.proveedor_documento || 'Sin documento'}</span></td>
                        <td className="px-3 py-3">{registro.tipo}<span className="block font-mono text-xs">{registro.serie}-{registro.numero}</span></td>
                        <td className="px-3 py-3 font-semibold">{monto(registro)}</td>
                        <td className="px-3 py-3">{registro.estado}</td>
                        <td className="px-3 py-3">
                          <button type="button" onClick={() => void abrirArchivo(registro)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-stone-300 px-2 text-xs font-semibold text-stone-700">
                            <ExternalLink className="h-3.5 w-3.5" />Ver archivo
                          </button>
                        </td>
                        <td className="px-3 py-3">
                          {registro.estado === 'REGISTRADO' && puedeRegistrar ? (
                            <div className="flex min-w-48 items-center gap-1">
                              <input aria-label="Motivo de anulación" value={anulandoId === registro.id ? motivoAnulacion : ''} onFocus={() => setAnulandoId(registro.id)} onChange={(event) => { setAnulandoId(registro.id); setMotivoAnulacion(event.target.value); }} placeholder="Motivo" className="min-h-8 w-28 rounded-lg border border-stone-300 px-2 text-xs" />
                              <button type="button" onClick={() => void anular(registro)} disabled={anulandoId !== registro.id || guardando} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-red-200 px-2 text-xs font-semibold text-red-700 disabled:opacity-50">
                                <Ban className="h-3.5 w-3.5" />Anular
                              </button>
                            </div>
                          ) : registro.motivo_anulacion ? <span className="text-xs text-stone-500">{registro.motivo_anulacion}</span> : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <div className="flex justify-end border-t border-stone-200 pt-3">
            <button type="button" onClick={onClose} className="min-h-10 rounded-lg border border-stone-300 px-4 text-sm font-semibold text-stone-700">Cerrar</button>
          </div>
        </section>
      </div>
    </>
  );
};
