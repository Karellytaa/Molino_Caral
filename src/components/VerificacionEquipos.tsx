import { useEffect, useState } from 'react';
import { listarCatalogosERP } from '../lib/catalogos';
import type { ActivoTI } from '../lib/activosTI';
import type { EquipoCatalogo } from '../types/catalogos';
import type { SucursalIncidentApp } from '../types/erp';

interface Props {
  activos: ActivoTI[];
  sucursales: SucursalIncidentApp[];
  onRegistrar: (equipo: EquipoCatalogo, sede: SucursalIncidentApp) => void;
}

function normalizar(valor: string): string {
  return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ').trim();
}

function coincide(equipo: EquipoCatalogo, activo: ActivoTI): boolean {
  if (normalizar(equipo.codigo) === normalizar(activo.codigo_qr)) return true;
  const clave = normalizar(equipo.codigo.replace(/^EQ-\d+-/i, ''));
  const catalogo = normalizar(equipo.nombre);
  const registrado = normalizar(activo.nombre.replace(/^m[aá]quina\s+/i, ''));
  return registrado === catalogo
    || Boolean(clave && (registrado === clave || registrado.startsWith(clave + ' ')))
    || Boolean(registrado && catalogo.startsWith(registrado + ' '));
}

export function VerificacionEquipos({ activos, sucursales, onRegistrar }: Props) {
  const [equipos, setEquipos] = useState<EquipoCatalogo[]>([]);
  const [sedeId, setSedeId] = useState(sucursales.length === 1 ? sucursales[0].id : '');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const sede = sucursales.find((item) => item.id === sedeId);
  const activosSede = activos.filter((item) => item.sucursal_id === sedeId);

  useEffect(() => {
    let vigente = true;
    listarCatalogosERP(['equipos']).then(({ equipos }) => {
      if (vigente) setEquipos((equipos ?? []).filter((item) => item.activo).sort((a, b) => a.orden_linea - b.orden_linea));
    }).catch((err: unknown) => {
      if (vigente) setError(err instanceof Error ? err.message : 'No se pudo consultar el catálogo de equipos.');
    }).finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, []);

  return (
    <section className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5">
      <h2 className="font-bold">Verificar equipos de planta</h2>
      <p className="text-sm text-stone-600">Compara el catálogo de equipos con los activos de la sede. Revisa el nombre y la serie antes de registrar una máquina.</p>
      <label className="block text-sm font-semibold" htmlFor="sede-verificacion-equipo">Sede</label>
      <select id="sede-verificacion-equipo" value={sedeId} onChange={(e) => setSedeId(e.target.value)}
        className="min-h-11 w-full max-w-sm rounded-xl border border-stone-300 px-3 text-sm">
        <option value="">Selecciona una sede</option>
        {sucursales.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}
      </select>
      {cargando && <p role="status" className="text-sm">Consultando equipos…</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {!cargando && !error && sede && (equipos.length === 0
        ? <p className="text-sm">No hay equipos activos en el catálogo.</p>
        : <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200"><tr>
              <th scope="col" className="p-3">Equipo del catálogo</th>
              <th scope="col" className="p-3">Activos coincidentes en la sede</th>
              <th scope="col" className="p-3">Acción</th>
            </tr></thead>
            <tbody className="divide-y divide-stone-200">{equipos.map((equipo) => {
              const candidatos = activosSede.filter((activo) => coincide(equipo, activo));
              return <tr key={equipo.id}>
                <th scope="row" className="p-3">{equipo.nombre}<span className="block font-mono text-xs font-normal">{equipo.codigo}</span></th>
                <td className="p-3">{candidatos.length ? <ul className="space-y-1">
                  {candidatos.map((activo) => <li key={activo.id}>
                    {activo.nombre} · QR {activo.codigo_qr}{activo.numero_serie && ` · Serie ${activo.numero_serie}`}
                  </li>)}
                </ul> : 'Sin coincidencias por código o nombre'}</td>
                <td className="p-3">{candidatos.length > 1 ? 'Revisar coincidencias' : candidatos.length === 0 && (
                  <button type="button" onClick={() => onRegistrar(equipo, sede)}
                    className="min-h-9 whitespace-nowrap rounded-lg border border-stone-300 px-2 text-xs font-semibold">Registrar maquinaria</button>
                )}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>)}
    </section>
  );
}
