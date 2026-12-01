// Componentes visuales compartidos del módulo de Planillas: ventanas emergentes (modales),
// diálogos de confirmación y de datos, avisos flotantes, tarjetas, estados vacíos y pasos.
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

const tamanos = { md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', '2xl': 'max-w-6xl' } as const;

export function Modal({ abierto, titulo, descripcion, onCerrar, children, pie, ancho = 'lg', encima = false }: {
  abierto: boolean; titulo: string; descripcion?: React.ReactNode; onCerrar: () => void;
  children: React.ReactNode; pie?: React.ReactNode; ancho?: keyof typeof tamanos; encima?: boolean;
}) {
  const caja = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!abierto) return;
    const anterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', tecla);
    // Enfoca el primer campo para escribir de inmediato.
    const t = window.setTimeout(() => {
      const primero = caja.current?.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled])');
      (primero || caja.current)?.focus();
    }, 30);
    return () => { document.body.style.overflow = anterior; window.removeEventListener('keydown', tecla); window.clearTimeout(t); };
  }, [abierto]);
  if (!abierto) return null;
  return <div className={`!m-0 fixed inset-0 ${encima ? 'z-[70]' : 'z-50'} flex items-end justify-center bg-stone-900/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4`} onMouseDown={e => { if (e.target === e.currentTarget) onCerrar(); }}>
    <div ref={caja} role="dialog" aria-modal="true" aria-label={titulo} tabIndex={-1}
      className={`flex max-h-[92vh] w-full ${tamanos[ancho]} flex-col overflow-hidden rounded-t-3xl border border-stone-200 bg-white shadow-2xl outline-none sm:rounded-3xl`}>
      <header className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
        <div><h2 className="text-lg font-bold text-stone-900">{titulo}</h2>{descripcion && <div className="mt-0.5 text-sm text-stone-500">{descripcion}</div>}</div>
        <button type="button" aria-label="Cerrar" className="rounded-full p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900" onClick={onCerrar}><X className="h-5 w-5" /></button>
      </header>
      <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      {pie && <footer className="flex flex-wrap justify-end gap-2 border-t border-stone-200 bg-stone-50/60 px-6 py-3">{pie}</footer>}
    </div>
  </div>;
}

// ---------- Diálogos de confirmación y de captura de datos (reemplazan a window.prompt / confirm) ----------
export interface CampoDialogo {
  nombre: string; etiqueta: string; tipo?: 'text' | 'date' | 'number' | 'textarea' | 'select';
  valor?: string; opciones?: [string, string][]; requerido?: boolean; ayuda?: string; min?: string; max?: string;
}
interface Peticion {
  titulo: string; descripcion?: React.ReactNode; campos?: CampoDialogo[]; textoConfirmar?: string; peligro?: boolean;
  resolver: (v: Record<string, string> | null) => void;
}
export function useDialogos() {
  const [peticion, setPeticion] = useState<Peticion | null>(null);
  const [valores, setValores] = useState<Record<string, string>>({});
  function solicitar(o: Omit<Peticion, 'resolver'>) {
    return new Promise<Record<string, string> | null>(resolver => {
      setValores(Object.fromEntries((o.campos || []).map(c => [c.nombre, c.valor ?? (c.tipo === 'select' ? c.opciones?.[0]?.[0] ?? '' : '')])));
      setPeticion({ ...o, resolver });
    });
  }
  const confirmar = (o: Omit<Peticion, 'resolver' | 'campos'>) => solicitar(o).then(v => v !== null);
  const cerrar = (v: Record<string, string> | null) => { peticion?.resolver(v); setPeticion(null); };
  const dialogos = peticion && <Modal abierto encima titulo={peticion.titulo} descripcion={peticion.descripcion} ancho="md" onCerrar={() => cerrar(null)}
    pie={<><button type="button" className={btnSecundario} onClick={() => cerrar(null)}>Cancelar</button>
      <button type="submit" form="form-dialogo" className={peticion.peligro ? btnPeligro : btnPrimario}>{peticion.textoConfirmar || 'Aceptar'}</button></>}>
    <form id="form-dialogo" className="space-y-3" onSubmit={e => { e.preventDefault(); cerrar(valores); }}>
      {!(peticion.campos || []).length && <p className="text-sm text-stone-600">¿Deseas continuar?</p>}
      {(peticion.campos || []).map(c => <label key={c.nombre} className="block text-sm font-medium text-stone-700">{c.etiqueta}
        {c.tipo === 'textarea' ? <textarea className={entrada} rows={3} required={c.requerido} value={valores[c.nombre] || ''} onChange={e => setValores(v => ({ ...v, [c.nombre]: e.target.value }))} />
          : c.tipo === 'select' ? <select className={entrada} value={valores[c.nombre] || ''} onChange={e => setValores(v => ({ ...v, [c.nombre]: e.target.value }))}>{c.opciones?.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
          : <input className={entrada} type={c.tipo || 'text'} min={c.min} max={c.max} required={c.requerido} value={valores[c.nombre] || ''} onChange={e => setValores(v => ({ ...v, [c.nombre]: e.target.value }))} />}
        {c.ayuda && <span className="mt-1 block text-xs font-normal text-stone-500">{c.ayuda}</span>}
      </label>)}
    </form>
  </Modal>;
  return { dialogos, solicitar, confirmar };
}

// ---------- Aviso flotante (se oculta solo) ----------
export function AvisoFlotante({ mensaje, onCerrar }: { mensaje: string; onCerrar: () => void }) {
  useEffect(() => { if (!mensaje) return; const t = window.setTimeout(onCerrar, 5000); return () => window.clearTimeout(t); }, [mensaje]);
  if (!mensaje) return null;
  return <div role="status" className="!m-0 fixed bottom-5 right-5 z-[60] flex max-w-sm items-start gap-3 rounded-2xl border border-emerald-200 bg-white p-4 text-sm text-stone-800 shadow-xl">
    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /><p className="flex-1">{mensaje}</p>
    <button type="button" aria-label="Cerrar aviso" className="text-stone-400 hover:text-stone-700" onClick={onCerrar}><X className="h-4 w-4" /></button>
  </div>;
}

export function Alerta({ tono = 'info', titulo, children, onCerrar }: { tono?: 'info' | 'aviso' | 'error' | 'exito'; titulo?: string; children?: React.ReactNode; onCerrar?: () => void }) {
  const estilos = { info: 'border-sky-200 bg-sky-50 text-sky-900', aviso: 'border-amber-200 bg-amber-50 text-amber-900', error: 'border-red-200 bg-red-50 text-red-800', exito: 'border-emerald-200 bg-emerald-50 text-emerald-900' }[tono];
  const Icono = tono === 'error' || tono === 'aviso' ? AlertTriangle : tono === 'exito' ? CheckCircle2 : Info;
  return <div role={tono === 'error' ? 'alert' : 'note'} className={`flex items-start gap-3 rounded-2xl border p-4 text-sm ${estilos}`}>
    <Icono className="mt-0.5 h-5 w-5 shrink-0" />
    <div className="flex-1">{titulo && <p className="font-semibold">{titulo}</p>}{children}</div>
    {onCerrar && <button type="button" aria-label="Cerrar" onClick={onCerrar} className="opacity-60 hover:opacity-100"><X className="h-4 w-4" /></button>}
  </div>;
}

export function Encabezado({ titulo, descripcion, acciones, children }: { titulo: string; descripcion?: React.ReactNode; acciones?: React.ReactNode; children?: React.ReactNode }) {
  return <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1"><h2 className="text-xl font-bold text-stone-900">{titulo}</h2>{descripcion && <p className="mt-1 max-w-3xl text-sm text-stone-500">{descripcion}</p>}</div>
      {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
    </div>
    {children && <div className="mt-4">{children}</div>}
  </section>;
}

export function Indicador({ etiqueta, valor, detalle, tono = 'neutro' }: { etiqueta: string; valor: React.ReactNode; detalle?: React.ReactNode; tono?: 'neutro' | 'verde' | 'dorado' | 'rojo' }) {
  const borde = { neutro: 'border-stone-200', verde: 'border-emerald-200 bg-emerald-50/60', dorado: 'border-amber-200 bg-amber-50/60', rojo: 'border-red-200 bg-red-50/60' }[tono];
  return <div className={`rounded-2xl border bg-white p-4 ${borde}`}>
    <p className="text-xs font-medium uppercase tracking-wide text-stone-500">{etiqueta}</p>
    <p className="mt-1 text-xl font-bold text-stone-900">{valor}</p>
    {detalle && <p className="mt-0.5 text-xs text-stone-500">{detalle}</p>}
  </div>;
}

export function Etiqueta({ tono = 'gris', children }: { tono?: 'gris' | 'verde' | 'dorado' | 'rojo' | 'azul'; children: React.ReactNode }) {
  const c = { gris: 'bg-stone-100 text-stone-700', verde: 'bg-emerald-100 text-emerald-800', dorado: 'bg-amber-100 text-amber-800', rojo: 'bg-red-100 text-red-700', azul: 'bg-sky-100 text-sky-800' }[tono];
  return <span className={`inline-flex max-w-full items-center truncate whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${c}`}>{children}</span>;
}

export function Vacio({ titulo, texto, accion }: { titulo: string; texto?: string; accion?: React.ReactNode }) {
  return <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 px-6 py-10 text-center">
    <p className="font-semibold text-stone-800">{titulo}</p>{texto && <p className="mt-1 max-w-md text-sm text-stone-500">{texto}</p>}{accion && <div className="mt-4">{accion}</div>}
  </div>;
}

export function Tarjeta({ titulo, descripcion, acciones, children, className = '' }: { titulo?: string; descripcion?: React.ReactNode; acciones?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <section className={`rounded-3xl border border-stone-200 bg-white p-5 shadow-sm ${className}`}>
    {(titulo || acciones) && <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div>{titulo && <h3 className="font-bold text-stone-900">{titulo}</h3>}{descripcion && <p className="text-sm text-stone-500">{descripcion}</p>}</div>{acciones && <div className="flex flex-wrap gap-2">{acciones}</div>}</div>}
    {children}
  </section>;
}

// Fila de resumen dentro de un modal o tarjeta: etiqueta a la izquierda, importe a la derecha.
export function FilaImporte({ etiqueta, valor, fuerte, negativo }: { etiqueta: React.ReactNode; valor: React.ReactNode; fuerte?: boolean; negativo?: boolean }) {
  return <div className={`flex items-center justify-between gap-3 py-1.5 text-sm ${fuerte ? 'border-t border-stone-200 pt-2 font-bold text-stone-900' : 'text-stone-700'}`}>
    <span>{etiqueta}</span><span className={negativo ? 'text-red-700' : ''}>{valor}</span>
  </div>;
}

export const entrada = 'mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-[#197348] focus:outline-none focus:ring-2 focus:ring-[#197348]/20 disabled:bg-stone-100';
export const btnPrimario = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#197348] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#145A38] disabled:cursor-not-allowed disabled:opacity-50';
export const btnSecundario = 'inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50';
export const btnPeligro = 'inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50';
export const btnTexto = 'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#197348] hover:bg-emerald-50 disabled:opacity-50';
export const btnTextoPeligro = 'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50';
