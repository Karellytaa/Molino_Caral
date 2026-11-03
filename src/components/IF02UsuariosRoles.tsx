// IF-02: Gestión de Usuarios y Roles (Exclusivo gerente_general, RLS + RPC transaccional)
import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  UserPlus,
  X,
} from 'lucide-react';
import {
  FormularioUsuarioInput,
  PerfilUsuario,
  RolCodigo,
} from '../types/erp';
import {
  CATALOGO_INTERFACES,
  EQUIPOS_SEMILLA,
  PRESENTACIONES_SEMILLA,
  ROLES_SEMILLA,
  VARIEDADES_SEMILLA,
} from '../data/seedData';
import {
  filtrarInterfacesPorRoles,
  formatearFechaPeru,
  tienePermisoPorRoles,
  validarFormularioUsuario,
} from '../utils/erpRules';

interface IF02UsuariosRolesProps {
  usuarioActual: PerfilUsuario;
  usuarios: PerfilUsuario[];
  onGuardarUsuario: (input: FormularioUsuarioInput) => Promise<void>;
  onCambiarAGerenteGeneral: () => void;
  onIrABitacora: () => void;
}

const ETIQUETA_ROL: Record<RolCodigo, string> = {
  operario: 'Operario de Planta / Garita',
  gerente_operaciones: 'Gerente de Operaciones',
  gerente_general: 'Gerente General',
  gerente_comercial: 'Gerente Comercial',
  gerente_finanzas: 'Gerente de Finanzas',
};

export const IF02UsuariosRoles: React.FC<IF02UsuariosRolesProps> = ({
  usuarioActual,
  usuarios,
  onGuardarUsuario,
  onCambiarAGerenteGeneral,
  onIrABitacora,
}) => {
  const [busqueda, setBusqueda] = useState('');
  const [filtroRol, setFiltroRol] = useState<string>('TODOS');
  const [modalAbierto, setModalAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorFormulario, setErrorFormulario] = useState<string | null>(null);
  const [exitoMensaje, setExitoMensaje] = useState<string | null>(null);

  const [formData, setFormData] = useState<FormularioUsuarioInput>({
    id: undefined,
    email: '',
    nombre_completo: '',
    dni: '',
    cargo: '',
    telefono: '',
    activo: true,
    roles: ['operario'],
  });

  const tieneAccesoRLS = tienePermisoPorRoles(usuarioActual.roles, ['gerente_general']);

  // Regla 2: Bloqueo real por Row Level Security cuando el usuario no es gerente_general
  if (!tieneAccesoRLS) {
    return (
      <div className="bg-white border border-red-200 rounded-2xl p-6 sm:p-8 max-w-2xl mx-auto my-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-800 flex items-center justify-center shrink-0">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-mono text-red-700 font-semibold">
              IF-02 · POLÍTICA RLS: pol_usuario_roles_write_gg
            </div>
            <h1 className="text-xl font-bold text-stone-900">
              Acceso Restringido a Gerencia General
            </h1>
          </div>
        </div>

        <p className="text-sm text-stone-600 leading-relaxed">
          Estás autenticado como <strong>{usuarioActual.nombre_completo}</strong> con los roles{' '}
          <span className="font-mono font-semibold text-stone-900">
            ({usuarioActual.roles.join(' + ')})
          </span>
          . Según las Reglas 1 y 2, solo el rol <span className="font-mono">gerente_general</span>{' '}
          puede administrar usuarios y asignar roles mediante el RPC{' '}
          <span className="font-mono">rpc_actualizar_usuario_y_roles</span>.
        </p>

        <div className="pt-2 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onCambiarAGerenteGeneral}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Cambiar sesión a Carlos Mendoza (Gerente General)
          </button>
        </div>
      </div>
    );
  }

  const usuariosFiltrados = usuarios.filter((u) => {
    if (filtroRol !== 'TODOS' && !u.roles.includes(filtroRol as RolCodigo)) {
      return false;
    }
    const q = busqueda.trim().toLowerCase();
    if (!q) return true;
    return (
      u.nombre_completo.toLowerCase().includes(q) ||
      u.dni.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.cargo.toLowerCase().includes(q)
    );
  });

  const abrirModalNuevo = () => {
    setErrorFormulario(null);
    setFormData({
      id: undefined,
      email: '',
      nombre_completo: '',
      dni: '',
      cargo: 'Operario de Planta',
      telefono: '',
      activo: true,
      roles: ['operario'],
    });
    setModalAbierto(true);
  };

  const abrirModalEditar = (u: PerfilUsuario) => {
    setErrorFormulario(null);
    setFormData({
      id: u.id,
      email: u.email,
      nombre_completo: u.nombre_completo,
      dni: u.dni,
      cargo: u.cargo,
      telefono: u.telefono,
      activo: u.activo,
      roles: [...u.roles],
    });
    setModalAbierto(true);
  };

  const alternarRolEnFormulario = (rol: RolCodigo) => {
    setFormData((prev) => {
      const existe = prev.roles.includes(rol);
      const nuevosRoles = existe
        ? prev.roles.filter((r) => r !== rol)
        : [...prev.roles, rol];
      return { ...prev, roles: nuevosRoles };
    });
  };

  const manejarGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    const errorVal = validarFormularioUsuario(formData);
    if (errorVal) {
      setErrorFormulario(errorVal);
      return;
    }

    setGuardando(true);
    setErrorFormulario(null);
    try {
      await onGuardarUsuario(formData);
      setModalAbierto(false);
      setExitoMensaje(
        formData.id
          ? `Roles y datos de ${formData.nombre_completo} actualizados. Se registró automáticamente en IF-03 Bitácora.`
          : `Colaborador ${formData.nombre_completo} registrado y auditado en IF-03 Bitácora.`
      );
    } catch (err: any) {
      // Regla 17: No cerramos el modal ni borramos los datos escritos para permitir reintento inmediato
      setErrorFormulario(
        err?.message || 'Error al guardar cambios en Supabase. Tus datos siguen en pantalla.'
      );
    } finally {
      setGuardando(false);
    }
  };

  const interfacesSumadasFormulario = filtrarInterfacesPorRoles(
    CATALOGO_INTERFACES,
    formData.roles
  );

  return (
    <div className="space-y-8">
      {/* Encabezado de IF-02 */}
      <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500 mb-1">
              <span className="font-mono font-semibold text-amber-800">IF-02</span>
              <span aria-hidden="true">·</span>
              <span>Exclusivo Gerente General</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">RPC: rpc_actualizar_usuario_y_roles</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-stone-900">
              Usuarios y Roles del Molino
            </h1>
            <p className="text-sm text-stone-600 mt-1 max-w-2xl">
              Administra los colaboradores de Chongoyape. Un usuario puede tener varios roles y sus
              permisos se suman en la base de datos (Reglas 1 y 2). Cada cambio queda registrado
              automáticamente en la Bitácora (Regla 15).
            </p>
          </div>

          <button
            type="button"
            onClick={abrirModalNuevo}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Nuevo Colaborador</span>
          </button>
        </div>

        {exitoMensaje && (
          <div
            role="status"
            className="mt-4 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-sm flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
              <span>{exitoMensaje}</span>
            </div>
            <button
              type="button"
              onClick={onIrABitacora}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900"
            >
              Ver registro en IF-03 Bitácora →
            </button>
          </div>
        )}

        {/* Controles de búsqueda y filtro por rol */}
        <div className="mt-5 pt-5 border-t border-stone-100 flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Buscar colaborador por nombre, DNI o correo"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre, DNI o cargo..."
              className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-stone-300 bg-stone-50/60 text-sm text-stone-900 focus:bg-white focus:border-amber-700 focus:outline-none"
            />
          </div>

          {/* Filtro interactivo por rol */}
          <div
            role="group"
            aria-label="Filtrar usuarios por rol"
            className="flex flex-wrap items-center gap-1.5 p-1 bg-stone-100 rounded-xl"
          >
            {[
              { id: 'TODOS', label: 'Todos' },
              { id: 'operario', label: 'Operario' },
              { id: 'gerente_operaciones', label: 'G. Operaciones' },
              { id: 'gerente_general', label: 'G. General' },
              { id: 'gerente_comercial', label: 'G. Comercial' },
              { id: 'gerente_finanzas', label: 'G. Finanzas' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFiltroRol(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filtroRol === tab.id
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Vista en Laptop/Escritorio: Tabla de alta densidad con números tabulares */}
      <div className="hidden md:block bg-white border border-stone-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200 text-xs font-semibold text-stone-600">
                <th className="py-3.5 px-4">Colaborador</th>
                <th className="py-3.5 px-4">DNI / Teléfono</th>
                <th className="py-3.5 px-4">Cargo</th>
                <th className="py-3.5 px-4">Roles Asignados (Permisos se suman)</th>
                <th className="py-3.5 px-4">Estado</th>
                <th className="py-3.5 px-4 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 text-sm">
              {usuariosFiltrados.map((u) => (
                <tr key={u.id} className="hover:bg-stone-50/80 transition-colors">
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-stone-900">{u.nombre_completo}</div>
                    <div className="text-xs font-mono text-stone-500">{u.email}</div>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-stone-700">
                    <div>DNI: {u.dni}</div>
                    <div className="text-stone-500">Tel: {u.telefono || '—'}</div>
                  </td>
                  <td className="py-3.5 px-4 text-stone-700">{u.cargo}</td>
                  <td className="py-3.5 px-4">
                    <div className="text-xs font-semibold text-amber-900">
                      {u.roles.map((r) => ETIQUETA_ROL[r] || r).join(' + ')}
                    </div>
                    <div className="text-[11px] font-mono text-stone-500 mt-0.5">
                      {u.roles.join(' · ')}
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span
                      className={`text-xs font-semibold ${
                        u.activo ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {u.activo ? 'Activo' : 'Inactivo'}
                    </span>
                    <div className="text-[11px] font-mono text-stone-400 tabular-nums">
                      Act: {formatearFechaPeru(u.actualizado_en, false)}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => abrirModalEditar(u)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-stone-300 hover:border-stone-900 bg-white text-stone-900 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Editar roles</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vista en Celular (<768px): Las tablas se vuelven tarjetas táctiles amplias */}
      <div className="md:hidden space-y-3">
        {usuariosFiltrados.map((u) => (
          <div
            key={u.id}
            className="bg-white border border-stone-200 rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-mono text-stone-500 tabular-nums">
                  DNI {u.dni} · {u.activo ? 'Activo' : 'Inactivo'}
                </div>
                <h3 className="text-base font-bold text-stone-900">{u.nombre_completo}</h3>
                <p className="text-xs text-stone-600">{u.cargo}</p>
              </div>
            </div>

            <div className="text-xs text-stone-700 bg-stone-50 p-3 rounded-xl border border-stone-200/70">
              <span className="text-stone-500 block mb-0.5">Roles asignados (se suman):</span>
              <span className="font-semibold text-amber-900">
                {u.roles.map((r) => ETIQUETA_ROL[r] || r).join(' + ')}
              </span>
            </div>

            <button
              type="button"
              onClick={() => abrirModalEditar(u)}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Edit3 className="w-4 h-4" />
              <span>Editar roles de {u.nombre_completo.split(' ')[0]}</span>
            </button>
          </div>
        ))}
      </div>

      {/* Catálogos Semilla Cargados en Etapa 1 (Requisito 1c) */}
      <section
        aria-labelledby="titulo-semilla-etapa1"
        className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div>
          <div className="text-xs font-mono text-amber-800 font-semibold">
            ETAPA 1 (c) · DATOS SEMILLA EN BASE DE DATOS
          </div>
          <h2 id="titulo-semilla-etapa1" className="text-lg font-bold text-stone-900">
            Resumen de Datos Semilla: Roles, Equipos, Presentaciones y Variedades
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-stone-50 border border-stone-200/80">
            <h3 className="text-sm font-bold text-stone-900 mb-2">
              5 Roles del Sistema (Regla 1)
            </h3>
            <ul className="space-y-1.5 text-xs text-stone-700">
              {ROLES_SEMILLA.map((r) => (
                <li key={r.codigo}>
                  <span className="font-mono font-semibold text-amber-900">{r.codigo}</span> —{' '}
                  {r.nombre}
                </li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-xl bg-stone-50 border border-stone-200/80">
            <h3 className="text-sm font-bold text-stone-900 mb-2">
              9 Equipos de Planta
            </h3>
            <ul className="space-y-1 text-xs text-stone-700 font-mono tabular-nums">
              {EQUIPOS_SEMILLA.map((eq) => (
                <li key={eq.codigo}>
                  {eq.orden_linea}. {eq.nombre}
                </li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-xl bg-stone-50 border border-stone-200/80">
            <h3 className="text-sm font-bold text-stone-900 mb-2">
              5 Presentaciones (Regla 6)
            </h3>
            <ul className="space-y-1.5 text-xs text-stone-700 font-mono tabular-nums">
              {PRESENTACIONES_SEMILLA.map((p) => (
                <li key={p.codigo} className="flex justify-between">
                  <span>{p.nombre}</span>
                  <span className="font-semibold text-stone-900">{p.kg} kg</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-xl bg-stone-50 border border-stone-200/80">
            <h3 className="text-sm font-bold text-stone-900 mb-2">
              4 Variedades de Ejemplo
            </h3>
            <ul className="space-y-1.5 text-xs text-stone-700">
              {VARIEDADES_SEMILLA.map((v) => (
                <li key={v.codigo}>
                  <strong className="text-stone-900">{v.nombre}:</strong> {v.descripcion}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Modal / Drawer para Crear o Editar Colaborador y sus Roles Sumados */}
      {modalAbierto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-usuario-titulo"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full max-w-xl rounded-t-3xl sm:rounded-2xl border border-stone-200 shadow-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-3 border-b border-stone-200 pb-3">
              <div>
                <span className="text-xs font-mono text-amber-800 font-semibold">
                  IF-02 · TRANSACCIÓN RPC
                </span>
                <h2 id="modal-usuario-titulo" className="text-lg font-bold text-stone-900">
                  {formData.id ? 'Editar Colaborador y Sumar Roles' : 'Registrar Nuevo Colaborador'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar formulario"
                onClick={() => setModalAbierto(false)}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-stone-100 hover:bg-stone-200 flex items-center justify-center text-stone-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {errorFormulario && (
              <div
                role="alert"
                className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm space-y-2"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">No se pudo guardar el registro</p>
                    <p className="text-xs text-red-800 mt-0.5">{errorFormulario}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={manejarGuardar}
                  className="min-h-[44px] w-full px-3 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Reintentar guardado (Tus datos no se borraron - Regla 17)</span>
                </button>
              </div>
            )}

            <form onSubmit={manejarGuardar} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="campo-nombre"
                    className="block text-xs font-semibold text-stone-700 mb-1"
                  >
                    Nombre completo *
                  </label>
                  <input
                    id="campo-nombre"
                    type="text"
                    value={formData.nombre_completo}
                    onChange={(e) =>
                      setFormData({ ...formData, nombre_completo: e.target.value })
                    }
                    placeholder="Ej. Segundo Cieza Coronel"
                    className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="campo-dni"
                    className="block text-xs font-semibold text-stone-700 mb-1"
                  >
                    DNI (8 dígitos) *
                  </label>
                  <input
                    id="campo-dni"
                    type="text"
                    maxLength={8}
                    value={formData.dni}
                    onChange={(e) =>
                      setFormData({ ...formData, dni: e.target.value.replace(/\D/g, '') })
                    }
                    placeholder="44901278"
                    className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 font-mono text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="campo-email"
                    className="block text-xs font-semibold text-stone-700 mb-1"
                  >
                    Correo institucional *
                  </label>
                  <input
                    id="campo-email"
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="usuario@molinocaral.pe"
                    className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="campo-telefono"
                    className="block text-xs font-semibold text-stone-700 mb-1"
                  >
                    Teléfono celular
                  </label>
                  <input
                    id="campo-telefono"
                    type="tel"
                    value={formData.telefono}
                    onChange={(e) => setFormData({ ...formData, telefono: e.target.value })}
                    placeholder="979000111"
                    className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 font-mono text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-center">
                <div>
                  <label
                    htmlFor="campo-cargo"
                    className="block text-xs font-semibold text-stone-700 mb-1"
                  >
                    Cargo en Molino Caral *
                  </label>
                  <input
                    id="campo-cargo"
                    type="text"
                    value={formData.cargo}
                    onChange={(e) => setFormData({ ...formData, cargo: e.target.value })}
                    placeholder="Ej. Jefe de Turno / Balanza"
                    className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
                  />
                </div>

                <div className="pt-4">
                  <label className="min-h-[46px] px-3.5 py-2 rounded-xl border border-stone-200 bg-stone-50 flex items-center justify-between cursor-pointer">
                    <span className="text-sm font-semibold text-stone-800">
                      Usuario Activo en Planta
                    </span>
                    <input
                      type="checkbox"
                      checked={formData.activo}
                      onChange={(e) =>
                        setFormData({ ...formData, activo: e.target.checked })
                      }
                      className="w-5 h-5 accent-amber-700"
                    />
                  </label>
                </div>
              </div>

              {/* Selección múltiple de roles cuyos permisos se suman (Regla 1) */}
              <div>
                <span className="block text-xs font-bold text-stone-800 mb-1.5">
                  Roles Asignados (Puedes marcar varios; sus permisos se suman — Regla 1) *
                </span>
                <div className="space-y-2">
                  {ROLES_SEMILLA.map((rol) => {
                    const marcado = formData.roles.includes(rol.codigo);
                    return (
                      <label
                        key={rol.codigo}
                        className={`min-h-[52px] p-3 rounded-xl border flex items-start gap-3 cursor-pointer transition-colors ${
                          marcado
                            ? 'border-amber-700 bg-amber-50/50'
                            : 'border-stone-200 bg-white hover:bg-stone-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={marcado}
                          onChange={() => alternarRolEnFormulario(rol.codigo)}
                          className="w-5 h-5 mt-0.5 accent-amber-700 shrink-0"
                        />
                        <div className="text-xs">
                          <div className="font-bold text-stone-900">
                            {rol.nombre}{' '}
                            <span className="font-mono font-normal text-stone-500">
                              ({rol.codigo})
                            </span>
                          </div>
                          <div className="text-stone-600 mt-0.5">{rol.descripcion}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-stone-100 text-xs text-stone-700">
                Con los <strong>{formData.roles.length}</strong> roles seleccionados, este
                colaborador tendrá acceso a{' '}
                <strong className="font-mono text-stone-900">
                  {interfacesSumadasFormulario.length} de las 34 interfaces
                </strong>{' '}
                del ERP.
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2 border-t border-stone-200">
                <button
                  type="button"
                  onClick={() => setModalAbierto(false)}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl border border-stone-300 text-stone-700 text-sm font-semibold hover:bg-stone-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="min-h-[48px] px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {guardando ? 'Ejecutando RPC...' : 'Guardar Usuario y Roles'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
