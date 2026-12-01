// Barra de submenú de un módulo: grupos con menús desplegables en escritorio y menú plegable en celular.
// Es la misma navegación que estrenó Planillas y ahora la comparten Producción, Inventario, Acopio,
// Finanzas, Gobierno de TI y Reportes.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Menu, X } from 'lucide-react';
import type { RolCodigo } from '../types/erp';

export interface ItemSubmenu<T extends string> {
  id: T; texto: string; ayuda: string; Icono: React.ComponentType<{ className?: string }>;
  /** Si se indica, solo lo ven estos roles. */
  roles?: RolCodigo[];
}
export interface GrupoSubmenu<T extends string> { titulo: string; items: ItemSubmenu<T>[] }

/** Deja solo los grupos e ítems que el usuario puede ver. */
export function filtrarSubmenu<T extends string>(grupos: GrupoSubmenu<T>[], roles: RolCodigo[]): GrupoSubmenu<T>[] {
  return grupos
    .map(g => ({ ...g, items: g.items.filter(i => !i.roles || i.roles.some(r => roles.includes(r))) }))
    .filter(g => g.items.length > 0);
}

export function SubmenuModulo<T extends string>({ grupos, vista, onCambiar, etiqueta }: {
  grupos: GrupoSubmenu<T>[]; vista: T; onCambiar: (id: T) => void; etiqueta: string;
}) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const [menuMovil, setMenuMovil] = useState(false);
  const barra = useRef<HTMLElement | null>(null);
  // Cierra el desplegable al hacer clic fuera o al presionar Escape.
  useEffect(() => {
    const fuera = (e: MouseEvent) => { if (barra.current && !barra.current.contains(e.target as Node)) setAbierto(null); };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAbierto(null); setMenuMovil(false); } };
    document.addEventListener('mousedown', fuera); document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
  }, []);
  const grupoActivo = grupos.find(g => g.items.some(i => i.id === vista));
  const itemActivo = grupoActivo?.items.find(i => i.id === vista);
  const ir = (id: T) => { onCambiar(id); setAbierto(null); setMenuMovil(false); };

  return <nav ref={barra} aria-label={etiqueta} className="relative z-30 min-w-0 rounded-2xl bg-[#0F472D] shadow-md">
    {/* Escritorio: barra horizontal con menús desplegables */}
    <ul className="hidden flex-wrap items-stretch gap-1 px-3 lg:flex">
      {grupos.map(g => {
        const activo = g === grupoActivo; const simple = g.items.length === 1; const desplegado = abierto === g.titulo;
        return <li key={g.titulo} className="relative" onMouseEnter={() => !simple && setAbierto(g.titulo)} onMouseLeave={() => setAbierto(a => a === g.titulo ? null : a)}>
          <button type="button" aria-haspopup={simple ? undefined : 'menu'} aria-expanded={simple ? undefined : desplegado}
            onClick={() => simple ? ir(g.items[0].id) : setAbierto(g.titulo)}
            className={`flex h-14 items-center gap-1.5 px-3 text-sm font-extrabold uppercase tracking-wide transition ${activo ? 'text-[#F4B82E]' : 'text-white hover:text-[#F4B82E]'}`}>
            <span className={`border-b-2 pb-0.5 ${activo ? 'border-[#F4B82E]' : 'border-transparent'}`}>{g.titulo}</span>
            {!simple && <ChevronDown className={`h-4 w-4 transition-transform ${desplegado ? 'rotate-180' : ''}`} />}
          </button>
          {!simple && desplegado && <div role="menu" className="absolute left-0 top-full w-72 pt-1">
            <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white py-2 shadow-xl">
              {g.items.map(({ id, texto, ayuda, Icono }) => <button key={id} type="button" role="menuitem" onClick={() => ir(id)}
                className={`flex w-full items-start gap-3 px-4 py-2.5 text-left transition ${vista === id ? 'bg-[#EAF3EC]' : 'hover:bg-stone-50'}`}>
                <Icono className="mt-0.5 h-4 w-4 shrink-0 text-[#197348]" />
                <span><span className={`block text-sm font-semibold ${vista === id ? 'text-[#197348]' : 'text-stone-800'}`}>{texto}</span><span className="block text-xs text-stone-500">{ayuda}</span></span>
              </button>)}
            </div>
          </div>}
        </li>;
      })}
    </ul>
    {/* Celular y tableta: botón que despliega todas las secciones */}
    <div className="lg:hidden">
      <button type="button" aria-expanded={menuMovil} onClick={() => setMenuMovil(m => !m)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-white">
        <span className="min-w-0"><span className="block text-[11px] font-bold uppercase tracking-wider text-[#F4B82E]">{grupoActivo?.titulo}</span><span className="block truncate font-bold">{itemActivo?.texto}</span></span>
        {menuMovil ? <X className="h-5 w-5 shrink-0" /> : <Menu className="h-5 w-5 shrink-0" />}
      </button>
      {menuMovil && <div className="space-y-3 border-t border-white/10 px-3 pb-3 pt-2">{grupos.map(g => <div key={g.titulo}>
        <p className="px-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#F4B82E]">{g.titulo}</p>
        {g.items.map(({ id, texto, Icono }) => <button key={id} type="button" onClick={() => ir(id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold ${vista === id ? 'bg-white text-[#197348]' : 'text-white hover:bg-white/10'}`}><Icono className="h-4 w-4 shrink-0" />{texto}</button>)}
      </div>)}</div>}
    </div>
  </nav>;
}

/** Hook de vista con submenú: arranca en la primera opción visible para el rol. */
export function useVistaSubmenu<T extends string>(grupos: GrupoSubmenu<T>[], inicial?: T) {
  const visibles = grupos.flatMap(g => g.items.map(i => i.id));
  const [vista, setVista] = useState<T>(inicial && visibles.includes(inicial) ? inicial : visibles[0]);
  const actual = visibles.includes(vista) ? vista : visibles[0];
  return [actual, setVista] as const;
}
