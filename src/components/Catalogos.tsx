import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Database, Edit3, Plus, RefreshCw, Search, X } from 'lucide-react';
import { listarCatalogosERP, guardarVariedadERP } from '../lib/catalogos';
import {
  CatalogoCodigo,
  VariedadCatalogoInput,
} from '../types/catalogos';
import { CatalogosERP } from '../lib/catalogos';
import { PerfilUsuario } from '../types/erp';
import { tienePermisoPorRoles } from '../utils/erpRules';

interface CatalogosProps {
  usuarioActual: PerfilUsuario;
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

const PAGE_SIZE = 10;

function mostrarValor(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

function validarVariedad(input: VariedadCatalogoInput): string | null {
  if (!input.codigo.trim()) return 'El código es obligatorio.';
  if (input.codigo.trim().length > 20) return 'El código no puede superar 20 caracteres.';
  if (!input.nombre.trim()) return 'El nombre es obligatorio.';
  if (input.nombre.trim().length > 120) return 'El nombre no puede superar 120 caracteres.';
  if (input.descripcion.length > 500) return 'La descripción no puede superar 500 caracteres.';
  return null;
}

export const Catalogos: React.FC<CatalogosProps> = ({ usuarioActual }) => {
  const [datos, setDatos] = useState<CatalogosERP | null>(null);
  const [catalogoActivo, setCatalogoActivo] = useState<CatalogoCodigo>('variedades');
  const [busqueda, setBusqueda] = useState('');
  const [soloActivos, setSoloActivos] = useState(true);
  const [pagina, setPagina] = useState(1);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [variedadId, setVariedadId] = useState<string | undefined>();
  const [formulario, setFormulario] = useState<VariedadCatalogoInput>({
    codigo: '',
    nombre: '',
    descripcion: '',
    activo: true,
  });

  const puedeEscribirVariedades = tienePermisoPorRoles(usuarioActual.roles, [
    'gerente_general',
    'gerente_operaciones',
  ]);
  const configuracion = CONFIGURACIONES.find((item) => item.codigo === catalogoActivo)!;

  const cargarCatalogos = async () => {
    setCargando(true);
    setError(null);
    try {
      setDatos(await listarCatalogosERP());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los catálogos.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargarCatalogos();
  }, []);

  useEffect(() => {
    setPagina(1);
    setBusqueda('');
  }, [catalogoActivo]);

  const registros = useMemo<CatalogoRegistro[]>(() => {
    if (!datos) return [];
    const consulta = busqueda.trim().toLowerCase();
    return (datos[catalogoActivo] as unknown as CatalogoRegistro[]).filter((registro) => {
      if (soloActivos && configuracion.tieneEstado && registro.activo === false) return false;
      if (!consulta) return true;
      return Object.values(registro).some((value) =>
        mostrarValor(value).toLowerCase().includes(consulta)
      );
    });
  }, [busqueda, catalogoActivo, configuracion.tieneEstado, datos, soloActivos]);

  const totalPaginas = Math.max(1, Math.ceil(registros.length / PAGE_SIZE));
  const registrosPagina = registros.slice((pagina - 1) * PAGE_SIZE, pagina * PAGE_SIZE);

  const abrirNuevo = () => {
    setVariedadId(undefined);
    setFormulario({ codigo: '', nombre: '', descripcion: '', activo: true });
    setError(null);
    setMensaje(null);
    setModalAbierto(true);
  };

  const abrirEdicion = (registro: Record<string, unknown>) => {
    setVariedadId(String(registro.id));
    setFormulario({
      codigo: String(registro.codigo || ''),
      nombre: String(registro.nombre || ''),
      descripcion: String(registro.descripcion || ''),
      activo: registro.activo !== false,
    });
    setError(null);
    setMensaje(null);
    setModalAbierto(true);
  };

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault();
    const errorValidacion = validarVariedad(formulario);
    if (errorValidacion) {
      setError(errorValidacion);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await guardarVariedadERP(formulario, variedadId, usuarioActual);
      setModalAbierto(false);
      setMensaje(variedadId ? 'Variedad actualizada correctamente.' : 'Variedad registrada correctamente.');
      await cargarCatalogos();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la variedad.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6">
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

        {catalogoActivo !== 'variedades' && (
          <div className="mt-4 rounded-xl border border-[#c9ded0] bg-[#eaf3ec] p-3 text-xs text-[#496052]">
            Este catálogo está disponible en modo consulta porque las políticas actuales de Supabase
            no habilitan escritura para este registro.
          </div>
        )}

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
      </section>

      <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-stone-200">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-stone-900">{configuracion.nombre}</h2>
              <p className="text-sm text-stone-600 mt-1">{configuracion.descripcion}</p>
            </div>
            {catalogoActivo === 'variedades' && puedeEscribirVariedades && (
              <button
                type="button"
                onClick={abrirNuevo}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Nueva variedad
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
                  setPagina(1);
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
                    setPagina(1);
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
        ) : error && !datos ? (
          <div className="p-12 text-center">
            <p className="text-sm text-red-700">No se pudo cargar este módulo.</p>
            <button type="button" onClick={() => void cargarCatalogos()} className="mt-3 text-sm font-semibold text-amber-800 hover:underline">
              Reintentar
            </button>
          </div>
        ) : registrosPagina.length === 0 ? (
          <div className="p-12 text-center text-sm text-stone-500">No hay registros que coincidan con la búsqueda.</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-stone-50 border-b border-stone-200 text-xs font-semibold text-stone-600">
                  <tr>
                    {configuracion.campos.map((campo) => <th key={campo.key} className="px-5 py-3.5">{campo.label}</th>)}
                    {configuracion.tieneEstado && <th className="px-5 py-3.5">Estado</th>}
                    {catalogoActivo === 'variedades' && puedeEscribirVariedades && <th className="px-5 py-3.5 text-right">Acción</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {registrosPagina.map((registro) => (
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
                      {catalogoActivo === 'variedades' && puedeEscribirVariedades && (
                        <td className="px-5 py-3.5 text-right">
                          <button type="button" onClick={() => abrirEdicion(registro)} className="min-h-[36px] px-3 rounded-lg border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-100 inline-flex items-center gap-1.5">
                            <Edit3 className="w-3.5 h-3.5" /> Editar
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3.5 border-t border-stone-200 flex items-center justify-between text-xs text-stone-500">
              <span>{registros.length} registro(s)</span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={pagina <= 1} onClick={() => setPagina((value) => value - 1)} className="px-3 py-1.5 rounded-lg border border-stone-300 disabled:opacity-40">Anterior</button>
                <span>Página {pagina} de {totalPaginas}</span>
                <button type="button" disabled={pagina >= totalPaginas} onClick={() => setPagina((value) => value + 1)} className="px-3 py-1.5 rounded-lg border border-stone-300 disabled:opacity-40">Siguiente</button>
              </div>
            </div>
          </>
        )}
      </section>

      {catalogoActivo !== 'variedades' && (
        <p className="text-xs text-stone-500">
          Este catálogo es de solo lectura según las políticas RLS instaladas en Supabase. No se muestran
          botones de escritura para evitar operaciones que la base de datos rechazará.
        </p>
      )}

      {modalAbierto && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={guardar} className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-stone-200">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="font-bold text-stone-900">{variedadId ? 'Editar variedad' : 'Nueva variedad'}</h2>
              <button type="button" onClick={() => setModalAbierto(false)} className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-stone-100 flex items-center justify-center">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <label className="block text-sm font-semibold text-stone-700">
                Código
                <input value={formulario.codigo} onChange={(event) => setFormulario((value) => ({ ...value, codigo: event.target.value }))} maxLength={20} className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-stone-300 text-sm font-mono" />
              </label>
              <label className="block text-sm font-semibold text-stone-700">
                Nombre
                <input value={formulario.nombre} onChange={(event) => setFormulario((value) => ({ ...value, nombre: event.target.value }))} maxLength={120} className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-stone-300 text-sm" />
              </label>
              <label className="block text-sm font-semibold text-stone-700">
                Descripción
                <textarea value={formulario.descripcion} onChange={(event) => setFormulario((value) => ({ ...value, descripcion: event.target.value }))} maxLength={500} rows={3} className="mt-1 w-full px-3 py-2 rounded-xl border border-stone-300 text-sm" />
              </label>
              <label className="inline-flex items-center gap-2 text-sm font-semibold text-stone-700">
                <input type="checkbox" checked={formulario.activo} onChange={(event) => setFormulario((value) => ({ ...value, activo: event.target.checked }))} className="accent-amber-700" />
                Registro activo
              </label>
            </div>
            <div className="px-5 py-4 border-t border-stone-200 flex justify-end gap-3">
              <button type="button" onClick={() => setModalAbierto(false)} className="min-h-[44px] px-4 rounded-xl border border-stone-300 text-sm font-semibold">Cancelar</button>
              <button type="submit" disabled={guardando} className="min-h-[44px] px-5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold disabled:opacity-50">
                {guardando ? 'Guardando...' : 'Guardar variedad'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
