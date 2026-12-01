import React, { useEffect, useState } from 'react';
import { decidirParadaMaquina, listarParadasMaquina, ParadaMaquina as RegistroParada, registrarParadaMaquina } from '../lib/produccion';
import { PerfilUsuario } from '../types/erp';
import { formatearFechaPeru, tienePermisoPorRoles } from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';

const sinParadas: RegistroParada[] = [];
const inicial = { equipo_id: '', inicio: '', fin: '', causa: '' };
const boton = 'min-h-10 rounded-xl border border-stone-300 px-4 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50';
const control = 'mt-1 block min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm';

export function ParadasMaquina({ usuario, onVolver }: { usuario: PerfilUsuario; onVolver?: () => void }) {
  const [datos, setDatos] = useState<Awaited<ReturnType<typeof listarParadasMaquina>> | null>(null);
  const [form, setForm] = useState(inicial);
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const puedeDecidir = tienePermisoPorRoles(usuario.roles, ['gerente_operaciones']);
  const puedeRegistrar = puedeDecidir || tienePermisoPorRoles(usuario.roles, ['operario']);
  const pagina = useTablePagination(datos?.paradas ?? sinParadas);

  async function operar(accion?: () => Promise<void>) {
    setOcupado(true);
    setError('');
    try {
      await accion?.();
      setDatos(await listarParadasMaquina());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la operación.');
    } finally {
      setOcupado(false);
    }
  }

  useEffect(() => { void operar(); }, []);

  function guardar(event: React.FormEvent) {
    event.preventDefault();
    if (ocupado || !puedeRegistrar) return;
    if (!form.causa.trim() || (form.fin && form.fin < form.inicio)) {
      setError('Indica una causa y verifica que el fin sea posterior o igual al inicio.');
      return;
    }
    void operar(async () => {
      await registrarParadaMaquina({
        equipo_id: form.equipo_id,
        inicio: form.inicio + ':00-05:00',
        fin: form.fin ? form.fin + ':00-05:00' : null,
        causa: form.causa.trim(),
      }, usuario.id);
      setForm(inicial);
      setEditando(false);
    });
  }

  return (
    <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Paradas de máquina</h2>
        <div className="flex flex-wrap gap-2">
          {onVolver && <button type="button" className={boton} disabled={ocupado} onClick={onVolver}>Volver a Producción</button>}
          <button type="button" className={boton} disabled={ocupado} onClick={() => void operar()}>Actualizar</button>
          {puedeRegistrar && !editando && <button type="button" className={boton} disabled={ocupado} onClick={() => setEditando(true)}>Registrar parada</button>}
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {editando && puedeRegistrar && (
        <form onSubmit={guardar} className="space-y-3 rounded-xl border border-stone-200 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label>Equipo<select required className={control} value={form.equipo_id} onChange={(event) => setForm({ ...form, equipo_id: event.target.value })}>
              <option value="">Selecciona un equipo</option>
              {datos?.equipos.filter((equipo) => equipo.activo).map((equipo) => <option key={equipo.id} value={equipo.id}>{equipo.codigo} · {equipo.nombre}</option>)}
            </select></label>
            <label>Inicio<input required type="datetime-local" className={control} value={form.inicio} onChange={(event) => setForm({ ...form, inicio: event.target.value })} /></label>
            <label>Fin (opcional)<input type="datetime-local" className={control} min={form.inicio} value={form.fin} onChange={(event) => setForm({ ...form, fin: event.target.value })} /></label>
          </div>
          <label className="block">Causa<textarea required className={control} value={form.causa} onChange={(event) => setForm({ ...form, causa: event.target.value })} /></label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={ocupado} className={boton}>Guardar parada</button>
            <button type="button" disabled={ocupado} className={boton} onClick={() => { setEditando(false); setForm(inicial); }}>Cancelar</button>
          </div>
        </form>
      )}
      {ocupado && !datos && <p role="status">Cargando paradas…</p>}
      {datos && datos.paradas.length === 0 && <p className="text-sm text-stone-600">Todavía no se han registrado paradas.</p>}
      {pagina.pageRows.length > 0 && <>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200"><tr>
              {['Equipo', 'Inicio', 'Fin', 'Causa', 'Estado', ...(puedeDecidir ? ['Acciones'] : [])].map((titulo) => <th key={titulo} scope="col" className="p-3">{titulo}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-stone-200">
              {pagina.pageRows.map((parada) => <tr key={parada.id}>
                <td className="p-3">{datos?.equipos.find((equipo) => equipo.id === parada.equipo_id)?.nombre ?? 'Equipo'}</td>
                <td className="p-3">{formatearFechaPeru(parada.inicio)}</td>
                <td className="p-3">{formatearFechaPeru(parada.fin ?? '')}</td>
                <td className="p-3">{parada.causa}</td>
                <td className="p-3">{parada.estado}</td>
                {puedeDecidir && <td className="p-3">{parada.estado === 'PENDIENTE' && <div className="flex gap-2">
                  <button type="button" className={boton} disabled={ocupado} onClick={() => void operar(() => decidirParadaMaquina(parada.id, 'APROBADO', usuario.id))}>Aprobar</button>
                  <button type="button" className={boton} disabled={ocupado} onClick={() => void operar(() => decidirParadaMaquina(parada.id, 'RECHAZADO', usuario.id))}>Rechazar</button>
                </div>}</td>}
              </tr>)}
            </tbody>
          </table>
        </div>
        <TablePagination page={pagina.page} totalPages={pagina.totalPages} totalRows={pagina.totalRows} onPageChange={pagina.setPage} />
      </>}
    </section>
  );
}
