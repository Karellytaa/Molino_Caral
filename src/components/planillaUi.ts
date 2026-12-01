// Estilos y utilidades compartidas por las pantallas de planillas.
import { formatearSoles } from '../utils/erpRules';
import { NOMBRE_REGIMEN, type RegimenLaboral } from '../config/empresa';

export const panel = 'rounded-3xl border border-stone-200 bg-white p-5 shadow-sm';
export const campo = 'mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-[#197348] focus:outline-none focus:ring-2 focus:ring-[#197348]/20 disabled:bg-stone-100';
export const boton = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#197348] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#145A38] disabled:cursor-not-allowed disabled:opacity-50';
export const secundario = 'inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50';
export const peligro = 'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50';
export const tabla = 'w-full text-left text-sm';
export const cabecera = 'bg-stone-50 text-xs uppercase tracking-wide text-stone-500';
export const etiquetaCampo = 'block text-sm font-medium text-stone-700';

export const hoy = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(new Date());
export const mesActual = () => hoy().slice(0, 7);
export const soles = (n: number | string | null | undefined) => formatearSoles(Number(n || 0));
export const red = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const mensajeError = (e: unknown) => (e instanceof Error ? e.message : 'No se pudo completar la operación.');
export const fechaPe = (d: string | null | undefined) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—');
export const nombreRegimen = (r: string) => NOMBRE_REGIMEN[(r in NOMBRE_REGIMEN ? r : 'OTRO') as RegimenLaboral];
export const nombreMes = (mes: string) =>
  new Date(`${mes}-01T12:00:00`).toLocaleDateString('es-PE', { month: 'long', year: 'numeric' });

// Abre una ventana con HTML imprimible (boletas, liquidaciones, resúmenes).
export function abrirImpresion(titulo: string, cuerpo: string): boolean {
  const v = window.open('', '_blank');
  if (!v) return false;
  v.document.open();
  v.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${titulo}</title><style>
    body{font-family:Arial,Helvetica,sans-serif;color:#26342C;margin:24px;font-size:12px}
    h1{font-size:16px;margin:0}h2{font-size:14px;margin:16px 0 6px}p{margin:2px 0}
    table{width:100%;border-collapse:collapse;margin-top:6px}th,td{border:1px solid #C9DED0;padding:4px 6px;text-align:left}
    th{background:#EAF3EC}.num{text-align:right}.aviso{color:#9a3412;font-weight:bold}.firmas{display:flex;gap:40px;margin-top:48px}
    .firmas div{flex:1;border-top:1px solid #26342C;text-align:center;padding-top:4px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:2px 24px}
    @media print{button{display:none}}</style></head><body>${cuerpo}<p style="margin-top:16px"><button onclick="window.print()">Imprimir</button></p></body></html>`);
  v.document.close();
  return true;
}
export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export function descargarTexto(nombre: string, contenido: string, tipo = 'text/plain') {
  const blob = new Blob([contenido], { type: `${tipo};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
