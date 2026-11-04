import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Bell, Check, RefreshCw, Search } from 'lucide-react';
import { listarAvisosERP, marcarAvisoLeidoERP } from '../lib/supabase';
import { AvisoSistema, PerfilUsuario } from '../types/erp';
import { formatearFechaPeru } from '../utils/erpRules';

interface NotificacionesProps {
  usuarioActual: PerfilUsuario;
}

type Filtro = 'TODAS' | 'NO_LEIDAS' | 'LEIDAS';

const categoria: Record<AvisoSistema['tipo'], string> = {
  venta_generada: 'Comercial',
  cuota_atrasada: 'Financiera',
  fecha_anejado: 'Operativa',
};

export const Notificaciones: React.FC<NotificacionesProps> = ({ usuarioActual }) => {
  const [avisos, setAvisos] = useState<AvisoSistema[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('TODAS');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = async () => {
    setCargando(true);
    setError(null);
    try {
      setAvisos(await listarAvisosERP());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las notificaciones.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => { void cargar(); }, []);

  const filtrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return avisos.filter((aviso) => {
      const estado = filtro === 'TODAS' || (filtro === 'LEIDAS' ? aviso.leido : !aviso.leido);
      const coincideTexto = !texto || `${aviso.titulo} ${aviso.mensaje} ${categoria[aviso.tipo]}`.toLowerCase().includes(texto);
      return estado && coincideTexto;
    });
  }, [avisos, busqueda, filtro]);

  const marcar = async (id: string) => {
    try {
      setAvisos(await marcarAvisoLeidoERP(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la notificación.');
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]"><Bell className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-stone-900">Centro de notificaciones</h2><p className="mt-1 text-sm text-stone-600">Consulta los avisos operativos, comerciales y financieros dirigidos a tu usuario o rol.</p></div></div>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row"><div className="relative flex-1"><Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" /><input value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Buscar notificación..." className="min-h-11 w-full rounded-xl border border-stone-300 bg-stone-50/60 pl-10 pr-3 text-sm text-stone-900 focus:border-amber-700 focus:bg-white focus:outline-none" /></div><select value={filtro} onChange={(event) => setFiltro(event.target.value as Filtro)} className="min-h-11 rounded-xl border border-stone-300 px-3 text-sm text-stone-900"><option value="TODAS">Todas</option><option value="NO_LEIDAS">No leídas</option><option value="LEIDAS">Leídas</option></select></div>
      </section>
      {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"><AlertCircle className="h-5 w-5 shrink-0" />{error}<button type="button" onClick={() => void cargar()} className="ml-auto font-semibold underline">Reintentar</button></div>}
      <section className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-stone-200 p-4"><div><h2 className="font-bold text-stone-900">Avisos disponibles</h2><p className="mt-1 text-xs text-stone-500">{filtrados.length} notificaciones visibles</p></div><button type="button" onClick={() => void cargar()} disabled={cargando} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />Actualizar</button></div>{cargando ? <p className="p-10 text-center text-sm text-stone-500">Cargando notificaciones reales...</p> : filtrados.length === 0 ? <p className="p-10 text-center text-sm text-stone-500">No hay notificaciones para los filtros seleccionados.</p> : <div className="divide-y divide-stone-200">{filtrados.map((aviso) => <article key={aviso.id} className={`p-5 ${aviso.leido ? '' : 'bg-amber-50/40'}`}><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-700">{categoria[aviso.tipo]}</span>{!aviso.leido && <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">Nueva</span>}</div><h3 className="mt-2 font-semibold text-stone-900">{aviso.titulo}</h3><p className="mt-1 text-sm leading-6 text-stone-600">{aviso.mensaje}</p><p className="mt-2 text-xs text-stone-500">{formatearFechaPeru(aviso.fecha)}</p></div>{!aviso.leido && <button type="button" onClick={() => void marcar(aviso.id)} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white"><Check className="h-4 w-4" />Marcar como leída</button>}</div></article>)}</div>}</section>
    </div>
  );
};
