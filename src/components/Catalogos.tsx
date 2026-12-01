import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Database, Edit3, Plus, RefreshCw, Search, X } from 'lucide-react';
import { CatalogosERP, guardarRegistroCatalogo, listarCatalogosERP, puedeGestionarCatalogo } from '../lib/catalogos';
import { CatalogoCodigo } from '../types/catalogos';
import { PerfilUsuario } from '../types/erp';
import { ImportarCatalogoCSV } from './ImportarCatalogoCSV';
import { ROLES_IMPORTACION_CATALOGOS } from '../utils/importacionCatalogos';
import { tienePermisoPorRoles } from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';

interface CatalogosProps {
  usuarioActual: PerfilUsuario;
  soloCatalogo?: CatalogoCodigo;
}

interface CampoTabla {
  key: string;
  label: string;
}

interface ConfiguracionCatalogo {
  codigo: CatalogoCodigo;
  nombre: string;
  descripcion: string;
  campos: CampoTabla[];
  tieneEstado: boolean;
}

type CatalogoRegistro = Record<string, unknown>;

const CONFIGURACIONES: ConfiguracionCatalogo[] = [
  {
    codigo: 'clientes',
    nombre: 'Clientes',
    descripcion: 'Clientes comerciales, crédito y estado de pago.',
    campos: [
      { key: 'nombre', label: 'Nombre' },
      { key: 'documento', label: 'Documento' },
      { key: 'destino', label: 'Destino' },
      { key: 'estado_pago', label: 'Estado de pago' },
      { key: 'limite_credito', label: 'Límite crédito' },
    ],
    tieneEstado: true,
  },
  {
    codigo: 'agricultores',
    nombre: 'Agricultores',
    descripcion: 'Proveedores de arroz cáscara.',
    campos: [
      { key: 'nombre', label: 'Nombre' },
      { key: 'documento', label: 'Documento' },
      { key: 'zona', label: 'Zona' },
      { key: 'telefono', label: 'Teléfono' },
    ],
    tieneEstado: true,
  },
  {
    codigo: 'proveedores',
    nombre: 'Proveedores',
    descripcion: 'Proveedores de envases, insumos y otros suministros.',
    campos: [
      { key: 'nombre', label: 'Nombre o razón social' },
      { key: 'documento', label: 'RUC o DNI' },
      { key: 'rubro', label: 'Rubro' },
      { key: 'contacto', label: 'Contacto' },
      { key: 'telefono', label: 'Teléfono' },
      { key: 'correo', label: 'Correo' },
    ],
    tieneEstado: true,
  },
  {
    codigo: 'insumos_inventario',
    nombre: 'Insumos',
    descripcion: 'Envases y demás suministros con existencias propias.',
    campos: [
      { key: 'codigo', label: 'Código' },
      { key: 'nombre', label: 'Nombre' },
      { key: 'categoria', label: 'Categoría' },
      { key: 'unidad', label: 'Unidad de medida' },
    ],
    tieneEstado: true,
  },
  {
    codigo: 'variedades',
    nombre: 'Variedades',
    descripcion: 'Variedades de arroz disponibles para acopio y producción.',
    campos: [
      { key: 'codigo', label: 'Código' },
      { key: 'nombre', label: 'Nombre' },
      { key: 'descripcion', label: 'Descripción' },
    ],
    tieneEstado: true,
  },
  {
    codigo: 'productos',
    nombre: 'Productos',
    descripcion: 'Arroz pilado, subproductos y cáscara.',
    campos: [
      { key: 'codigo', label: 'Código' },
      { key: 'nombre', label: 'Nombre' },
      { key: 'categoria', label: 'Categoría' },
    ],
    tieneEstado: true,
  },
  {
    codigo: 'presentaciones',
    nombre: 'Presentaciones',
    descripcion: 'Formatos de venta expresados en kilogramos.',
    campos: [
      { key: 'codigo', label: 'Código' },
      { key: 'nombre', label: 'Nombre' },
      { key: 'kg', label: 'Kilogramos' },
    ],
    tieneEstado: true,
  },
  {
    codigo: 'equipos',
    nombre: 'Equipos',
    descripcion: 'Equipos de la línea de planta y su orden operativo.',
    campos: [
      { key: 'codigo', label: 'Código' },
      { key: 'nombre', label: 'Nombre' },
      { key: 'orden_linea', label: 'Orden de línea' },
    ],
    tieneEstado: true,
  },
  {
    codigo: 'estibas',
    nombre: 'Estibas',
    descripcion: 'Ubicaciones y capacidad de almacenamiento.',
    campos: [
      { key: 'codigo', label: 'Código' },
      { key: 'ubicacion', label: 'Ubicación' },
      { key: 'capacidad_max_kg', label: 'Capacidad (kg)' },
    ],
    tieneEstado: true,
  },
  {
    codigo: 'roles',
    nombre: 'Roles',
    descripcion: 'Roles disponibles para control de acceso.',
    campos: [
      { key: 'codigo', label: 'Código' },
      { key: 'nombre', label: 'Nombre' },
      { key: 'descripcion', label: 'Descripción' },
    ],
    tieneEstado: false,
  },
];

function mostrarValor(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

interface CampoFormulario extends CampoTabla {
  opcional?: boolean;
  maxLength?: number;
  tipo?: 'text' | 'email';
  pattern?: string;
  min?: number;
  max?: number;
  step?: number;
  opciones?: string[];
  inicial?: string;
}

const nombre: CampoFormulario = { key: 'nombre', label: 'Nombre', maxLength: 120 };
const codigo: CampoFormulario = { key: 'codigo', label: 'Código', maxLength: 20 };
const documento: CampoFormulario = { key: 'documento', label: 'Documento', maxLength: 20 };
const telefono: CampoFormulario = { key: 'telefono', label: 'Teléfono', maxLength: 20, opcional: true };

const camposEdicion: Record<CatalogoCodigo, CampoFormulario[]> = {
  clientes: [
    nombre, documento, { key: 'destino', label: 'Destino' }, telefono,
    { key: 'limite_credito', label: 'Límite de crédito (S/)', min: 0, max: 9999999999.99, step: 0.01, inicial: '0' },
    { key: 'plazo_max_cuotas', label: 'Máximo de cuotas', min: 1, max: 2147483647, step: 1, inicial: '1' },
    { key: 'estado_pago', label: 'Estado de pago', opciones: ['AL_DIA', 'EN_ATRASO'], inicial: 'AL_DIA' },
  ],
  agricultores: [nombre, documento, { key: 'zona', label: 'Zona', inicial: 'Chongoyape' }, telefono],
  proveedores: [
    { ...nombre, label: 'Nombre o razón social' },
    { ...documento, label: 'RUC (11 dígitos) o DNI (8 dígitos)', maxLength: 11, pattern: '[0-9]{8}|[0-9]{11}' },
    { key: 'rubro', label: 'Rubro', maxLength: 120 },
    { key: 'contacto', label: 'Contacto', opcional: true, maxLength: 120 },
    telefono, { key: 'correo', label: 'Correo', tipo: 'email', opcional: true },
  ],
  insumos_inventario: [
    { ...codigo, maxLength: 30 }, nombre,
    { key: 'categoria', label: 'Categoría (p. ej. Envases)', maxLength: 60 },
    { key: 'unidad', label: 'Unidad de medida (p. ej. unidades, kg o litros)', maxLength: 20 },
  ],
  variedades: [codigo, nombre, { key: 'descripcion', label: 'Descripción', maxLength: 500, opcional: true }],
  productos: [{ ...codigo, maxLength: 30 }, nombre, { key: 'categoria', label: 'Categoría', opciones: ['ARROZ_PILADO', 'SUBPRODUCTO', 'CASCARA'] }],
  presentaciones: [codigo, nombre, { key: 'kg', label: 'Kilogramos', min: 0.01, max: 9999.99, step: 0.01 }],
  equipos: [{ ...codigo, maxLength: 30 }, nombre, { key: 'orden_linea', label: 'Orden de línea', min: 1, max: 2147483647, step: 1, inicial: '1' }],
  estibas: [codigo, { key: 'ubicacion', label: 'Ubicación' }, { key: 'capacidad_max_kg', label: 'Capacidad (kg)', min: 0, max: 9999999999.99, step: 0.01, inicial: '50000', opcional: true }],
  roles: [],
};

export const Catalogos: React.FC<CatalogosProps> = ({ usuarioActual, soloCatalogo }) => {
  const [datos, setDatos] = useState<Partial<CatalogosERP> | null>(null);
  const [catalogoActivo, setCatalogoActivo] = useState<CatalogoCodigo>(soloCatalogo ?? 'variedades');
  const [busqueda, setBusqueda] = useState('');
  const [soloActivos, setSoloActivos] = useState(true);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorFormulario, setErrorFormulario] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [importarCSV, setImportarCSV] = useState(false);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [registroId, setRegistroId] = useState<string>();
  const [formulario, setFormulario] = useState<Record<string, string>>({});
  const [registroActivo, setRegistroActivo] = useState(true);

  const ultimaCarga = useRef(0);
  const puedeImportar = tienePermisoPorRoles(usuarioActual.roles, ROLES_IMPORTACION_CATALOGOS);
  const puedeEditar = puedeGestionarCatalogo(catalogoActivo, usuarioActual.roles);
  const configuracion = CONFIGURACIONES.find((item) => item.codigo === catalogoActivo)!;
  const campos = camposEdicion[catalogoActivo];
  const campoFijo = (key: string) =>
    Boolean(registroId) && (
      (catalogoActivo === 'productos' && (key === 'codigo' || key === 'categoria'))
      || (catalogoActivo === 'insumos_inventario' && (key === 'codigo' || key === 'unidad'))
    );

  const cargarCatalogos = async () => {
    const carga = ++ultimaCarga.current;
    setCargando(true);
    setError(null);
    try {
      const nuevosDatos = await listarCatalogosERP([catalogoActivo]);
      if (carga === ultimaCarga.current) setDatos(nuevosDatos);
    } catch (err) {
      if (carga === ultimaCarga.current) setError(err instanceof Error ? err.message : 'No se pudieron cargar los catálogos.');
    } finally {
      if (carga === ultimaCarga.current) setCargando(false);
    }
  };

  useEffect(() => {
    void cargarCatalogos();
    return () => { ultimaCarga.current += 1; };
  }, [catalogoActivo]);

  useEffect(() => {
    setBusqueda('');
    setMensaje(null);
  }, [catalogoActivo]);

  const registros = useMemo<CatalogoRegistro[]>(() => {
    if (!datos) return [];
    const consulta = busqueda.trim().toLowerCase();
    return ((datos[catalogoActivo] ?? []) as unknown as CatalogoRegistro[]).filter((registro) => {
      if (soloActivos && configuracion.tieneEstado && registro.activo === false) return false;
      if (!consulta) return true;
      return Object.values(registro).some((value) =>
        mostrarValor(value).toLowerCase().includes(consulta)
      );
    });
  }, [busqueda, catalogoActivo, configuracion.tieneEstado, datos, soloActivos]);

  const { pageRows, page, totalPages, totalRows, setPage } = useTablePagination(registros);

  const abrirFormulario = (registro?: CatalogoRegistro) => {
    setRegistroId(registro ? String(registro.id) : undefined);
    setFormulario(Object.fromEntries(campos.map((campo) => [
      campo.key,
      registro ? String(registro[campo.key] ?? '') : campo.inicial ?? '',
    ])));
    setRegistroActivo(registro?.activo !== false);
    setErrorFormulario(null);
    setMensaje(null);
    setModalAbierto(true);
  };

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault();
    if (guardando || !puedeEditar) return;

    const payload: Record<string, string | number | boolean | null> = { activo: registroActivo };
    for (const campo of campos) {
      if (campoFijo(campo.key)) continue;
      const valor = formulario[campo.key].trim();
      if (!valor && !campo.opcional) {
        setErrorFormulario(`Completa el campo «${campo.label}».`);
        return;
      }
      if (campo.key === 'codigo') {
        payload[campo.key] = valor.toUpperCase();
      } else {
        payload[campo.key] = valor === '' ? null : campo.step !== undefined ? Number(valor) : valor;
      }
    }

    setGuardando(true);
    setErrorFormulario(null);
    try {
      await guardarRegistroCatalogo(catalogoActivo, payload, registroId, usuarioActual);
      setModalAbierto(false);
      setBusqueda('');
      setPage(1);
      if (!registroActivo) setSoloActivos(false);
      setMensaje(registroId ? 'Cambios guardados.' : 'Registro creado correctamente.');
      await cargarCatalogos();
    } catch (err) {
      setErrorFormulario(err instanceof Error ? err.message : 'No se pudo guardar el registro.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-6">
      {!soloCatalogo && <section className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-stone-500 mb-1">
              <Database className="w-4 h-4 text-amber-800" />
              <span className="font-mono font-semibold text-amber-800">CATÁLOGOS</span>
              <span>·</span>
              <span>Datos reales de Supabase</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-stone-900">
              Catálogos y Maestros
            </h1>
            <p className="text-sm text-stone-600 mt-1 max-w-3xl">
              Consulta los registros existentes en la base de datos. Las acciones de escritura se
              muestran únicamente cuando están permitidas por las políticas RLS instaladas.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {puedeImportar && <button type="button" onClick={() => setImportarCSV(true)}
              className="min-h-11 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white">Importar CSV</button>}
          <button
            type="button"
            onClick={() => void cargarCatalogos()}
            disabled={cargando}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-stone-300 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${cargando ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
          </div>
        </div>

        <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
          {CONFIGURACIONES.map((item) => (
            <button
              key={item.codigo}
              type="button"
              onClick={() => setCatalogoActivo(item.codigo)}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                catalogoActivo === item.codigo
                  ? 'selected-control bg-amber-400 text-stone-950'
                  : 'bg-stone-50 text-stone-600 hover:bg-stone-100'
              }`}
            >
              {item.nombre}
            </button>
          ))}
        </div>
      </section>}

      <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-stone-200">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-stone-900">{configuracion.nombre}</h2>
              <p className="text-sm text-stone-600 mt-1">{configuracion.descripcion}</p>
            </div>
            {puedeEditar && !error && !cargando && (
              <button
                type="button"
                onClick={() => abrirFormulario()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Registrar
              </button>
            )}
          </div>

          <div className="mt-5 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={busqueda}
                onChange={(event) => {
                  setBusqueda(event.target.value);
                }}
                placeholder={`Buscar en ${configuracion.nombre.toLowerCase()}...`}
                className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-stone-300 bg-stone-50/60 text-sm text-stone-900 focus:bg-white focus:border-amber-700 focus:outline-none"
              />
            </div>
            {configuracion.tieneEstado && (
              <label className="min-h-[44px] px-3.5 rounded-xl border border-stone-300 inline-flex items-center gap-2 text-sm text-stone-700">
                <input
                  type="checkbox"
                  checked={soloActivos}
                  onChange={(event) => {
                    setSoloActivos(event.target.checked);
                  }}
                  className="accent-amber-700"
                />
                Solo activos
              </label>
            )}
          </div>
          {mensaje && (
            <div className="mt-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {mensaje}
            </div>
          )}
          {error && (
            <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {cargando ? (
          <div className="p-12 text-center text-sm text-stone-500">Cargando datos reales de Supabase...</div>
        ) : error ? (
          <div className="p-12 text-center">
            <p className="text-sm text-red-700">No se pudo cargar este módulo.</p>
            <button type="button" onClick={() => void cargarCatalogos()} className="mt-3 text-sm font-semibold text-amber-800 hover:underline">
              Reintentar
            </button>
          </div>
        ) : pageRows.length === 0 ? (
          <div className="p-12 text-center text-sm text-stone-500">No hay registros que coincidan con la búsqueda.</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-stone-50 border-b border-stone-200 text-xs font-semibold text-stone-600">
                  <tr>
                    {configuracion.campos.map((campo) => <th key={campo.key} className="px-5 py-3.5">{campo.label}</th>)}
                    {configuracion.tieneEstado && <th className="px-5 py-3.5">Estado</th>}
                    {puedeEditar && <th className="px-5 py-3.5 text-right">Acción</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {pageRows.map((registro) => (
                    <tr key={String(registro.id)} className="hover:bg-stone-50/70">
                      {configuracion.campos.map((campo) => (
                        <td key={campo.key} className="px-5 py-3.5 text-stone-700 max-w-xs">
                          <span className={campo.key === 'codigo' ? 'font-mono text-xs' : ''}>
                            {mostrarValor(registro[campo.key])}
                          </span>
                        </td>
                      ))}
                      {configuracion.tieneEstado && (
                        <td className="px-5 py-3.5">
                          <span className={registro.activo ? 'text-emerald-700 font-semibold' : 'text-stone-500'}>
                            {registro.activo ? 'Activo' : 'Inactivo'}
                          </span>
                        </td>
                      )}
                      {puedeEditar && !error && !cargando && (
                        <td className="px-5 py-3.5 text-right">
                          <button type="button" onClick={() => abrirFormulario(registro)} className="min-h-[36px] px-3 rounded-lg border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-100 inline-flex items-center gap-1.5">
                            <Edit3 className="w-3.5 h-3.5" /> Editar
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination page={page} totalPages={totalPages} totalRows={totalRows} onPageChange={setPage} />
          </>
        )}
      </section>

      {importarCSV && puedeImportar && (
        <ImportarCatalogoCSV inicial={catalogoActivo === 'agricultores' ? 'agricultores' : 'clientes'}
          onCerrar={() => setImportarCSV(false)} onImportado={() => void cargarCatalogos()} />
      )}
      {modalAbierto && puedeEditar && (
        <div role="dialog" aria-modal="true" aria-labelledby="titulo-registro-catalogo" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={guardar} className="max-h-[94vh] overflow-y-auto w-full max-w-lg bg-white rounded-2xl shadow-xl border border-stone-200">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 id="titulo-registro-catalogo" className="font-bold text-stone-900">{registroId ? 'Editar registro' : 'Registrar'} · {configuracion.nombre}</h2>
              <button type="button" onClick={() => setModalAbierto(false)} disabled={guardando} aria-label="Cerrar formulario" className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-stone-100 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {errorFormulario && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{errorFormulario}</p>}
              {campos.map((campo) => {
                const control = {
                  value: formulario[campo.key],
                  onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
                    setFormulario((actual) => ({ ...actual, [campo.key]: event.target.value })),
                  className: 'mt-1 w-full min-h-11 rounded-xl border border-stone-300 px-3 text-sm',
                  disabled: guardando || campoFijo(campo.key),
                  required: !campo.opcional,
                };

                return (
                  <label key={campo.key} className="block text-sm font-semibold text-stone-700">
                    {campo.label}{campo.opcional && ' (opcional)'}
                    {campo.opciones ? (
                      <select {...control}>
                        <option value="">Selecciona una opción</option>
                        {campo.opciones.map((opcion) => <option key={opcion} value={opcion}>{opcion.replaceAll('_', ' ')}</option>)}
                      </select>
                    ) : campo.key === 'descripcion' ? (
                      <textarea {...control} rows={3} maxLength={campo.maxLength} />
                    ) : (
                      <input {...control} type={campo.step === undefined ? campo.tipo ?? 'text' : 'number'} pattern={campo.pattern}
                        min={campo.min} max={campo.max} step={campo.step} maxLength={campo.maxLength} />
                    )}
                  </label>
                );
              })}
              <label className="inline-flex items-center gap-2 text-sm font-semibold text-stone-700">
                <input type="checkbox" checked={registroActivo} disabled={guardando} onChange={(event) => setRegistroActivo(event.target.checked)} className="accent-amber-700" />
                Registro activo
              </label>
            </div>
            <div className="px-5 py-4 border-t border-stone-200 flex justify-end gap-3">
              <button type="button" onClick={() => setModalAbierto(false)} disabled={guardando} className="min-h-[44px] px-4 rounded-xl border border-stone-300 text-sm font-semibold">Cancelar</button>
              <button type="submit" disabled={guardando} className="min-h-[44px] px-5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold disabled:opacity-50">
                {guardando ? 'Guardando...' : registroId ? 'Guardar cambios' : 'Registrar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
