import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  crearTecnicoIncidentApp,
  obtenerCuentaColaboradorIncidentApp,
  listarEmpresasIncidentApp,
  listarSucursalesIncidentApp,
  listarTecnicosIncidentApp,
} from '../lib/supabase';
import {
  CuentaColaboradorIncidentApp,
  EmpresaIncidentApp,
  FormularioTecnicoIncidentApp,
  FormularioUsuarioInput,
  PerfilUsuario,
  RolCodigo,
  RolIncidentApp,
  SucursalIncidentApp,
  TecnicoIncidentApp,
} from '../types/erp';
import {
  ROLES_SEMILLA,
} from '../data/seedData';
import {
  formatearFechaPeru,
  tienePermisoPorRoles,
  validarFormularioUsuario,
} from '../utils/erpRules';
import { TablePagination, useTablePagination } from './useTablePagination';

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

interface UsuarioTablaIF02 extends PerfilUsuario {
  tecnicoMovil: TecnicoIncidentApp | null;
  soloMovil: boolean;
}

export const IF02UsuariosRoles: React.FC<IF02UsuariosRolesProps> = ({
  usuarioActual,
  usuarios,
  onGuardarUsuario,
  onCambiarAGerenteGeneral,
  onIrABitacora,
}) => {
  const [busqueda, setBusqueda] = useState('');
  const [filtroRol, setFiltroRol] = useState<string>('TODOS');
  const [tecnicos, setTecnicos] = useState<TecnicoIncidentApp[]>([]);
  const [cargandoTecnicos, setCargandoTecnicos] = useState(false);
  const [errorTecnicos, setErrorTecnicos] = useState<string | null>(null);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorFormulario, setErrorFormulario] = useState<string | null>(null);
  const [exitoMensaje, setExitoMensaje] = useState<string | null>(null);
  const [exitoConBitacora, setExitoConBitacora] = useState(true);
  const [cargandoCatalogosIncidentApp, setCargandoCatalogosIncidentApp] = useState(false);
  const [errorCatalogosIncidentApp, setErrorCatalogosIncidentApp] = useState<string | null>(null);
  const [empresasIncidentApp, setEmpresasIncidentApp] = useState<EmpresaIncidentApp[]>([]);
  const [sucursalesIncidentApp, setSucursalesIncidentApp] = useState<SucursalIncidentApp[]>([]);
  const [cuentaMovilInicial, setCuentaMovilInicial] = useState<CuentaColaboradorIncidentApp | null>(null);
  const [modalTecnicoAbierto, setModalTecnicoAbierto] = useState(false);
  const [guardandoTecnico, setGuardandoTecnico] = useState(false);
  const [errorTecnico, setErrorTecnico] = useState<string | null>(null);
  const [formTecnico, setFormTecnico] = useState<FormularioTecnicoIncidentApp>({
    nombre: '',
    correo: '',
    password: '',
    empresa_id: '',
    sucursal_id: '',
    activo: true,
  });

  const [formData, setFormData] = useState<FormularioUsuarioInput>({
    id: undefined,
    email: '',
    nombre_completo: '',
    dni: '',
    cargo: '',
    telefono: '',
    activo: true,
    roles: ['operario'],
    incidentapp_activo: true,
    puede_gestionar_incidentes: false,
  });

  const tieneAccesoRLS = tienePermisoPorRoles(usuarioActual.roles, ['gerente_general']);
  const esAdminGlobalMovil = cuentaMovilInicial?.rol === 'ADMIN_GLOBAL';

  const cargarTecnicos = useCallback(async () => {
    setCargandoTecnicos(true);
    setErrorTecnicos(null);
    try {
      setTecnicos(await listarTecnicosIncidentApp());
    } catch (error) {
      setErrorTecnicos(
        error instanceof Error ? error.message : 'No se pudieron cargar los técnicos móviles.'
      );
    } finally {
      setCargandoTecnicos(false);
    }
  }, []);

  useEffect(() => {
    if (tieneAccesoRLS) void cargarTecnicos();
  }, [cargarTecnicos, tieneAccesoRLS]);

  const filasUsuarios = useMemo<UsuarioTablaIF02[]>(() => {
    const tecnicosPorId = new Map(tecnicos.map((tecnico) => [tecnico.id, tecnico]));
    const idsERP = new Set(usuarios.map((usuario) => usuario.id));
    const filasERP = usuarios.map((usuario) => ({
      ...usuario,
      tecnicoMovil: tecnicosPorId.get(usuario.id) || null,
      soloMovil: false,
    }));
    const filasTecnicosMoviles = tecnicos
      .filter((tecnico) => !idsERP.has(tecnico.id))
      .map((tecnico) => ({
        id: tecnico.id,
        email: tecnico.correo,
        nombre_completo: tecnico.nombre,
        dni: '',
        cargo: 'Técnico móvil',
        telefono: '',
        activo: tecnico.activo,
        roles: [],
        creado_en: tecnico.creado_en,
        actualizado_en: tecnico.actualizado_en,
        tecnicoMovil: tecnico,
        soloMovil: true,
      }));
    return [...filasERP, ...filasTecnicosMoviles];
  }, [tecnicos, usuarios]);

  const usuariosFiltrados = useMemo(() => filasUsuarios.filter((u) => {
    if (filtroRol === 'TECNICO' && !u.tecnicoMovil) return false;
    if (filtroRol !== 'TODOS' && filtroRol !== 'TECNICO'
        && (u.soloMovil || !u.roles.includes(filtroRol as RolCodigo))) {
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
  }), [busqueda, filtroRol, filasUsuarios]);
  const paginaUsuarios = useTablePagination(usuariosFiltrados);

  if (!tieneAccesoRLS) {
    return (
      <div className="bg-white border border-red-200 rounded-2xl p-6 sm:p-8 max-w-2xl mx-auto my-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-800 flex items-center justify-center shrink-0">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-stone-900">
              Acceso restringido
            </h1>
          </div>
        </div>

        <p className="text-sm text-stone-600 leading-relaxed">
          Esta sección está disponible únicamente para usuarios con permisos de administración.
          Tu cuenta actual no tiene autorización para gestionar colaboradores y roles.
        </p>

        <div className="pt-2 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onCambiarAGerenteGeneral}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Volver al inicio
          </button>
        </div>
      </div>
    );
  }

  const abrirModalNuevo = async () => {
    setErrorFormulario(null);
    setErrorCatalogosIncidentApp(null);
    setCuentaMovilInicial(null);
    const nuevoFormulario: FormularioUsuarioInput = {
      id: undefined,
      email: '',
      nombre_completo: '',
      dni: '',
      cargo: 'Operario de Planta',
      telefono: '',
      activo: true,
      roles: ['operario'],
      incidentapp_activo: true,
      puede_gestionar_incidentes: false,
      rol_incidentapp: 'EMPLEADO',
      empresa_id: '',
      sucursal_id: '',
    };
    setFormData(nuevoFormulario);
    setModalAbierto(true);
    setCargandoCatalogosIncidentApp(true);
    try {
      const [empresas, sucursales] = await Promise.all([
        listarEmpresasIncidentApp(),
        listarSucursalesIncidentApp(),
      ]);
      setEmpresasIncidentApp(empresas);
      setSucursalesIncidentApp(sucursales);
      const empresaId = empresas[0]?.id || '';
      setFormData((actual) => ({
        ...actual,
        empresa_id: empresaId,
        sucursal_id: sucursales.find((sucursal) => sucursal.empresa_id === empresaId)?.id || '',
      }));
      if (empresas.length === 0 || !sucursales.some((sucursal) => sucursal.empresa_id === empresaId)) {
        setErrorCatalogosIncidentApp(
          'No hay empresas o sucursales móviles disponibles para tu cuenta. Verifica tu rol administrador de IncidentApp y las migraciones 13 y 14.'
        );
      }
    } catch (error) {
      setErrorCatalogosIncidentApp(
        error instanceof Error ? error.message : 'No se pudieron cargar las empresas y sucursales móviles.'
      );
    } finally {
      setCargandoCatalogosIncidentApp(false);
    }
  };

  const abrirModalEditar = async (u: UsuarioTablaIF02) => {
    setErrorFormulario(null);
    setErrorCatalogosIncidentApp(null);
    setFormData({
      id: u.id,
      email: u.email,
      nombre_completo: u.nombre_completo,
      dni: u.dni,
      cargo: u.cargo,
      telefono: u.telefono,
      activo: u.activo,
      roles: [...u.roles],
      incidentapp_activo: undefined,
      puede_gestionar_incidentes: false,
      password: '',
    });
    setModalAbierto(true);
    setCargandoCatalogosIncidentApp(true);
    setCuentaMovilInicial(null);
    try {
      if (u.tecnicoMovil) {
        setCuentaMovilInicial({
          id: u.tecnicoMovil.id,
          empresa_id: u.tecnicoMovil.empresa_id,
          sucursal_id: u.tecnicoMovil.sucursal_id,
          rol: 'TECNICO',
          activo: u.tecnicoMovil.activo,
          puede_gestionar_incidentes: false,
        });
        setEmpresasIncidentApp([]);
        setSucursalesIncidentApp([]);
        setFormData((actual) => ({
          ...actual,
          incidentapp_activo: undefined,
          puede_gestionar_incidentes: false,
          rol_incidentapp: undefined,
          empresa_id: undefined,
          sucursal_id: undefined,
        }));
        return;
      }

      const cuentaMovil = await obtenerCuentaColaboradorIncidentApp(u.id);
      setCuentaMovilInicial(cuentaMovil);
      if (cuentaMovil?.rol === 'ADMIN_GLOBAL') {
        setEmpresasIncidentApp([]);
        setSucursalesIncidentApp([]);
        setFormData((actual) => ({
          ...actual,
          incidentapp_activo: cuentaMovil.activo,
          puede_gestionar_incidentes: cuentaMovil.puede_gestionar_incidentes,
          rol_incidentapp: 'ADMIN_GLOBAL',
          empresa_id: '',
          sucursal_id: '',
        }));
        return;
      }

      const [empresas, sucursales] = await Promise.all([
        listarEmpresasIncidentApp(),
        listarSucursalesIncidentApp(),
      ]);
      setEmpresasIncidentApp(empresas);
      setSucursalesIncidentApp(sucursales);
      const empresaId = cuentaMovil?.empresa_id || empresas[0]?.id || '';
      setFormData((actual) => ({
        ...actual,
        incidentapp_activo: cuentaMovil?.activo ?? false,
        puede_gestionar_incidentes: cuentaMovil?.puede_gestionar_incidentes ?? false,
        rol_incidentapp: cuentaMovil?.rol && cuentaMovil.rol !== 'TECNICO'
          ? cuentaMovil.rol
          : 'EMPLEADO',
        empresa_id: empresaId,
        sucursal_id: cuentaMovil?.sucursal_id
          || sucursales.find((sucursal) => sucursal.empresa_id === empresaId)?.id
          || '',
      }));
      if (empresas.length === 0 || !sucursales.some((sucursal) => sucursal.empresa_id === empresaId)) {
        setErrorCatalogosIncidentApp(
          'No hay empresas o sucursales móviles disponibles para gestionar el acceso.'
        );
      }
    } catch (error) {
      setCuentaMovilInicial(null);
      setErrorCatalogosIncidentApp(
        error instanceof Error ? error.message : 'No se pudo consultar la cuenta de IncidentApp.'
      );
    } finally {
      setCargandoCatalogosIncidentApp(false);
    }
  };

  const abrirModalTecnico = async () => {
    setErrorTecnico(null);
    setErrorCatalogosIncidentApp(null);
    setFormTecnico({
      nombre: '',
      correo: '',
      password: '',
      empresa_id: '',
      sucursal_id: '',
      activo: true,
    });
    setModalTecnicoAbierto(true);
    setCargandoCatalogosIncidentApp(true);
    try {
      const [empresas, sucursales] = await Promise.all([
        listarEmpresasIncidentApp(),
        listarSucursalesIncidentApp(),
      ]);
      setEmpresasIncidentApp(empresas);
      setSucursalesIncidentApp(sucursales);
      const empresaId = empresas[0]?.id || '';
      setFormTecnico((actual) => ({
        ...actual,
        empresa_id: empresaId,
        sucursal_id: sucursales.find((sucursal) => sucursal.empresa_id === empresaId)?.id || '',
      }));
      if (empresas.length === 0 || !sucursales.some((sucursal) => sucursal.empresa_id === empresaId)) {
        setErrorCatalogosIncidentApp(
          'No hay empresas o sucursales móviles disponibles para tu cuenta. Verifica tu rol administrador de IncidentApp y las migraciones 13 y 14.'
        );
      }
    } catch (error) {
      setErrorCatalogosIncidentApp(
        error instanceof Error ? error.message : 'No se pudieron cargar las empresas y sucursales móviles.'
      );
    } finally {
      setCargandoCatalogosIncidentApp(false);
    }
  };

  const manejarCrearTecnico = async (e: React.FormEvent) => {
    e.preventDefault();
    const nombre = formTecnico.nombre.trim();
    const correo = formTecnico.correo.trim();
    if (nombre.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
      setErrorTecnico('Ingresa un nombre de al menos 3 caracteres y un correo válido.');
      return;
    }
    if (formTecnico.password && (formTecnico.password.length < 8 || formTecnico.password.length > 128)) {
      setErrorTecnico('La contraseña debe tener entre 8 y 128 caracteres.');
      return;
    }
    if (!formTecnico.empresa_id || !formTecnico.sucursal_id) {
      setErrorTecnico('Selecciona una empresa y una sucursal activa.');
      return;
    }
    if (cargandoCatalogosIncidentApp || errorCatalogosIncidentApp) {
      setErrorTecnico(errorCatalogosIncidentApp || 'Espera a que se carguen las empresas y sucursales.');
      return;
    }

    setGuardandoTecnico(true);
    setErrorTecnico(null);
    try {
      await crearTecnicoIncidentApp(formTecnico);
      await cargarTecnicos();
      setModalTecnicoAbierto(false);
      setExitoConBitacora(false);
      setExitoMensaje(`Usuario móvil de ${nombre} creado con el rol Técnico. No se creó un perfil ERP.`);
    } catch (error) {
      setErrorTecnico(error instanceof Error ? error.message : 'No se pudo crear el usuario técnico móvil.');
    } finally {
      setGuardandoTecnico(false);
    }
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
    if (!esAdminGlobalMovil && (!formData.id || formData.incidentapp_activo !== undefined) && (
      !formData.rol_incidentapp || !formData.empresa_id || !formData.sucursal_id
    )) {
      setErrorFormulario('Selecciona el rol móvil, la empresa y la sucursal del colaborador.');
      return;
    }
    if (!esAdminGlobalMovil && (!formData.id || formData.incidentapp_activo !== undefined) && (
      cargandoCatalogosIncidentApp || errorCatalogosIncidentApp
    )) {
      setErrorFormulario(errorCatalogosIncidentApp || 'Espera a que se carguen las empresas y sucursales móviles.');
      return;
    }
    const errorVal = validarFormularioUsuario(formData);
    if (errorVal) {
      setErrorFormulario(errorVal);
      return;
    }

    setGuardando(true);
    setErrorFormulario(null);
    try {
      const accesoMovilModificado = formData.id
        && formData.incidentapp_activo !== undefined
        && (
          formData.incidentapp_activo !== (cuentaMovilInicial?.activo ?? false)
          || (formData.puede_gestionar_incidentes ?? false)
            !== (cuentaMovilInicial?.puede_gestionar_incidentes ?? false)
          || Boolean(cuentaMovilInicial && (
            formData.rol_incidentapp !== cuentaMovilInicial.rol
            || (formData.empresa_id || '') !== (cuentaMovilInicial.empresa_id || '')
            || (formData.sucursal_id || '') !== (cuentaMovilInicial.sucursal_id || '')
          ))
        );
      await onGuardarUsuario({
        ...formData,
        incidentapp_gestionar: Boolean(accesoMovilModificado),
      });
      setModalAbierto(false);
      setExitoConBitacora(true);
      setExitoMensaje(
        formData.id
        ? `Datos, roles y acceso móvil de ${formData.nombre_completo} actualizados correctamente.`
          : `Colaborador ${formData.nombre_completo} y su usuario de IncidentApp registrados correctamente.`
      );
    } catch (err: any) {
      // Conservamos los datos escritos mientras mostramos el error.
      setErrorFormulario(
        err?.message || 'Error al guardar cambios en Supabase. Tus datos siguen en pantalla.'
      );
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-stone-900">
              Usuarios y Roles del Molino
            </h1>
            <p className="text-sm text-stone-600 mt-1 max-w-2xl">
              Administra colaboradores, asigna roles y controla el estado de sus cuentas.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void abrirModalNuevo()}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Nuevo Colaborador</span>
          </button>
        </div>

        <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-emerald-950">Usuario solo para la app móvil</h2>
            <p className="text-xs text-emerald-900 mt-1">
              Esta opción registra únicamente técnicos móviles; no crea un colaborador ni roles ERP.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void abrirModalTecnico()}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#197348] hover:bg-[#145A38] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            Nuevo usuario móvil (Técnico)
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
            {exitoConBitacora && <button
              type="button"
              onClick={onIrABitacora}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900"
            >
              Ver historial de actividades →
            </button>}
          </div>
        )}

        {errorTecnicos && (
          <div role="alert" className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm">
            {errorTecnicos}
          </div>
        )}

        {cargandoTecnicos && (
          <div role="status" className="mt-4 text-xs text-stone-500">
            Cargando técnicos móviles...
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
              { id: 'TECNICO', label: 'Técnico' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFiltroRol(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filtroRol === tab.id
                    ? 'selected-control bg-white text-stone-900 shadow-xs'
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
                <th className="py-3.5 px-4">Roles ERP / móvil</th>
                <th className="py-3.5 px-4">Estado</th>
                <th className="py-3.5 px-4 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 text-sm">
              {paginaUsuarios.pageRows.map((u) => (
                <tr key={u.id} className="hover:bg-stone-50/80 transition-colors">
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-stone-900">{u.nombre_completo}</div>
                    <div className="text-xs font-mono text-stone-500">{u.email}</div>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-stone-700">
                    <div>DNI: {u.dni || '—'}</div>
                    <div className="text-stone-500">Tel: {u.telefono || '—'}</div>
                  </td>
                  <td className="py-3.5 px-4 text-stone-700">{u.cargo}</td>
                  <td className="py-3.5 px-4">
                    {u.roles.length > 0 ? (
                      <>
                        <div className="text-xs font-semibold text-amber-900">
                          {u.roles.map((r) => ETIQUETA_ROL[r] || r).join(' + ')}
                        </div>
                        <div className="text-[11px] font-mono text-stone-500 mt-0.5">
                          {u.roles.join(' · ')}
                        </div>
                      </>
                    ) : null}
                    {u.tecnicoMovil && (
                      <div className={u.roles.length > 0 ? 'mt-1' : ''}>
                        <div className="text-xs font-semibold text-emerald-800">Técnico móvil</div>
                        <div className="text-[11px] font-mono text-stone-500 mt-0.5">TECNICO</div>
                      </div>
                    )}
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
                    {u.soloMovil ? (
                      <span className="text-xs text-stone-500">Solo usuario móvil</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void abrirModalEditar(u)}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-stone-300 hover:border-stone-900 bg-white text-stone-900 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Editar roles</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <TablePagination page={paginaUsuarios.page} totalPages={paginaUsuarios.totalPages} totalRows={paginaUsuarios.totalRows} onPageChange={paginaUsuarios.setPage} />
      </div>

      {/* Vista en Celular (<768px): Las tablas se vuelven tarjetas táctiles amplias */}
      <div className="md:hidden space-y-3">
        {paginaUsuarios.pageRows.map((u) => (
          <div
            key={u.id}
            className="bg-white border border-stone-200 rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-mono text-stone-500 tabular-nums">
                  DNI {u.dni || '—'} · {u.activo ? 'Activo' : 'Inactivo'}
                </div>
                <h3 className="text-base font-bold text-stone-900">{u.nombre_completo}</h3>
                <p className="text-xs font-mono text-stone-500">{u.email}</p>
                <p className="text-xs text-stone-600">{u.cargo}</p>
              </div>
            </div>

            <div className="text-xs text-stone-700 bg-stone-50 p-3 rounded-xl border border-stone-200/70">
              <span className="text-stone-500 block mb-0.5">Roles ERP / móvil:</span>
              {u.roles.length > 0 && (
                <span className="font-semibold text-amber-900 block">
                  {u.roles.map((r) => ETIQUETA_ROL[r] || r).join(' + ')}
                </span>
              )}
              {u.tecnicoMovil && (
                <span className="font-semibold text-emerald-800 block">
                  Técnico móvil (TECNICO)
                </span>
              )}
            </div>

            {u.soloMovil ? (
              <p className="text-xs text-stone-500 text-center">
                Cuenta técnica móvil independiente; no tiene perfil ERP.
              </p>
            ) : (
              <button
                type="button"
                onClick={() => void abrirModalEditar(u)}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Edit3 className="w-4 h-4" />
                <span>Editar roles de {u.nombre_completo.split(' ')[0]}</span>
              </button>
            )}
          </div>
        ))}
        <TablePagination page={paginaUsuarios.page} totalPages={paginaUsuarios.totalPages} totalRows={paginaUsuarios.totalRows} onPageChange={paginaUsuarios.setPage} />
      </div>

      {/* Modal / Drawer para Crear o Editar Colaborador y sus Roles Sumados */}
      {modalAbierto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-usuario-titulo"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full max-w-5xl rounded-t-3xl sm:rounded-2xl border border-stone-200 shadow-2xl max-h-[96vh] overflow-y-auto p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-stone-200 pb-3">
              <div>
                <span className="text-xs font-mono text-amber-800 font-semibold">
                  Gestión de colaborador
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
              </div>
            )}

            <form onSubmit={manejarGuardar} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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

                {!formData.id && (
                  <div>
                    <label
                      htmlFor="campo-password"
                      className="block text-xs font-semibold text-stone-700 mb-1"
                    >
                      Contraseña inicial *
                    </label>
                    <input
                      id="campo-password"
                      type="password"
                      minLength={8}
                      autoComplete="new-password"
                      value={formData.password || ''}
                      onChange={(e) =>
                        setFormData({ ...formData, password: e.target.value })
                      }
                      placeholder="Mínimo 8 caracteres"
                      className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
                    />
                    <p className="text-[11px] text-stone-500 mt-1">
                      Entrégala al colaborador por un canal seguro.
                    </p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
                <div>
                  <label
                    htmlFor="campo-cargo"
                    className="block text-xs font-semibold text-stone-700 mb-1"
                  >
                    Cargo en Molino Caral (puesto de trabajo) *
                  </label>
                  <input
                    id="campo-cargo"
                    type="text"
                    value={formData.cargo}
                    onChange={(e) => setFormData({ ...formData, cargo: e.target.value })}
                    placeholder="Ej. Jefe de Turno / Balanza"
                    className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
                  />
                  <p className="text-[11px] text-stone-500 mt-1">
                    Escribe su puesto, por ejemplo “Operario de Planta”, “Técnico de Mantenimiento” o “Jefe de Turno”. No es un rol de acceso.
                  </p>
                </div>

                <div>
                  <span className="block text-xs font-semibold text-stone-700 mb-1">
                    Estado de acceso
                  </span>
                  <label className="min-h-[46px] px-3.5 py-2 rounded-xl border border-stone-200 bg-stone-50 flex items-center justify-between cursor-pointer">
                    <span>
                      <span className="text-sm font-semibold text-stone-800 block">
                        Usuario activo en ERP
                      </span>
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
                  <p className="text-[11px] text-stone-500 mt-1">
                    Este estado controla únicamente el acceso al ERP.
                  </p>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-3 mb-2">
                  <span className="block text-xs font-bold text-stone-800">
                    Roles asignados *
                  </span>
                  <span className="text-[11px] text-stone-500">
                    Selecciona uno o varios
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {ROLES_SEMILLA.map((rol) => {
                    const marcado = formData.roles.includes(rol.codigo);
                    return (
                      <label
                        key={rol.codigo}
                        className={`group min-h-[64px] p-3 rounded-2xl border flex items-center gap-3 cursor-pointer transition-all ${
                          marcado
                            ? 'selected-control border-[#f4b82e] bg-[#fff7df] shadow-sm'
                            : 'border-stone-200 bg-white hover:border-[#79a98a] hover:bg-[#f5faf6]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={marcado}
                          onChange={() => alternarRolEnFormulario(rol.codigo)}
                          className="sr-only"
                        />
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                            marcado
                              ? 'bg-[#f4b82e] text-[#26342c]'
                              : 'bg-[#eaf3ec] text-[#197348] group-hover:bg-[#dceee2]'
                          }`}
                        >
                          {marcado ? (
                            <ShieldCheck className="w-4 h-4" />
                          ) : (
                            <ShieldAlert className="w-4 h-4" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="selected-control-text block text-sm font-bold text-stone-900 leading-tight">
                            {rol.nombre}
                          </span>
                          <span
                            className={`block text-[10px] font-semibold uppercase tracking-wide mt-1 ${
                              marcado
                                ? 'selected-control-text text-[#9a6b00]'
                                : 'text-stone-500'
                            }`}
                          >
                            {marcado ? 'Rol asignado' : 'Disponible'}
                          </span>
                        </span>
                        <span
                          aria-hidden="true"
                          className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 ${
                            marcado
                              ? 'border-[#f4b82e] bg-[#f4b82e] text-[#26342c]'
                              : 'border-[#9ab9a4] bg-transparent'
                          }`}
                        >
                          {marcado && <span className="text-xs font-black">✓</span>}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                {cuentaMovilInicial?.rol === 'TECNICO' ? (
                  <div>
                    <h3 className="text-sm font-bold text-emerald-950">Acceso a la app móvil</h3>
                    <p className="text-xs text-emerald-900 mt-1">
                      Esta cuenta conserva el rol Técnico móvil. Desde este formulario solo se editan los datos y roles del ERP.
                    </p>
                    <p className="text-xs font-semibold text-emerald-900 mt-2">
                      Estado móvil: {cuentaMovilInicial.activo ? 'Activo' : 'Inactivo'}
                    </p>
                  </div>
                ) : (
                  <>
                  <div>
                    <h3 className="text-sm font-bold text-emerald-950">Acceso a la app móvil</h3>
                    <p className="text-xs text-emerald-900 mt-1">
                      Usa el mismo correo y contraseña de la cuenta ERP. La contraseña no se almacena de nuevo; este estado es independiente del acceso ERP.
                    </p>
                  </div>
                  <label className="min-h-[46px] px-3.5 py-2 rounded-xl border border-emerald-200 bg-white flex items-center justify-between cursor-pointer">
                    <span className="text-sm font-semibold text-stone-800">
                      Cuenta activa en app móvil
                    </span>
                    <input
                      type="checkbox"
                      checked={formData.incidentapp_activo ?? false}
                      disabled={
                        cargandoCatalogosIncidentApp
                        || formData.incidentapp_activo === undefined
                      }
                      onChange={(e) => setFormData({
                        ...formData,
                        incidentapp_activo: e.target.checked,
                      })}
                      className="w-5 h-5 accent-emerald-700"
                    />
                  </label>
                  <label className="block rounded-xl border border-emerald-200 bg-white px-3.5 py-3 cursor-pointer">
                    <span className="flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold text-stone-800">
                        Puede gestionar incidentes
                      </span>
                      <input
                        type="checkbox"
                        checked={formData.puede_gestionar_incidentes ?? false}
                        onChange={(e) => setFormData({
                          ...formData,
                          puede_gestionar_incidentes: e.target.checked,
                        })}
                        className="w-5 h-5 accent-emerald-700"
                      />
                    </span>
                    <span className="block mt-1 text-xs text-stone-600">
                      Autoriza al colaborador a asignar, reasignar y supervisar incidentes dentro de las áreas que tiene autorizadas.
                    </span>
                  </label>
                  {cargandoCatalogosIncidentApp ? (
                    <div role="status" className="py-2 flex items-center gap-2 text-sm text-stone-600">
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Cargando empresas y sucursales...
                    </div>
                  ) : esAdminGlobalMovil ? (
                    <div className="rounded-xl border border-emerald-200 bg-white px-3.5 py-3">
                      <label htmlFor="campo-rol-movil" className="block text-xs font-semibold text-stone-700 mb-1">
                        Rol móvil
                      </label>
                      <select
                        id="campo-rol-movil"
                        disabled
                        value="ADMIN_GLOBAL"
                        className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 bg-stone-100 text-sm"
                      >
                        <option value="ADMIN_GLOBAL">Administrador global</option>
                      </select>
                      <p className="mt-2 text-xs text-stone-600">
                        Se conserva el acceso global existente. Este rol no se cambia desde el formulario de colaboradores.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label htmlFor="campo-rol-movil" className="block text-xs font-semibold text-stone-700 mb-1">
                          Rol móvil
                        </label>
                        <select
                          id="campo-rol-movil"
                          value={formData.rol_incidentapp || 'EMPLEADO'}
                          onChange={(e) => setFormData({
                            ...formData,
                            rol_incidentapp: e.target.value as Exclude<RolIncidentApp, 'TECNICO'>,
                          })}
                          className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm disabled:bg-stone-100"
                        >
                          <option value="EMPLEADO">Empleado</option>
                          <option value="ADMIN_EMPRESA">Administrador de empresa</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="campo-empresa-movil" className="block text-xs font-semibold text-stone-700 mb-1">
                          Empresa
                        </label>
                        <select
                          id="campo-empresa-movil"
                          disabled={empresasIncidentApp.length === 0}
                          value={formData.empresa_id || ''}
                          onChange={(e) => {
                            const empresaId = e.target.value;
                            setFormData({
                              ...formData,
                              empresa_id: empresaId,
                              sucursal_id: sucursalesIncidentApp.find((sucursal) => sucursal.empresa_id === empresaId)?.id || '',
                            });
                          }}
                          className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm disabled:bg-stone-100"
                        >
                          {empresasIncidentApp.map((empresa) => (
                            <option key={empresa.id} value={empresa.id}>{empresa.nombre}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="campo-sucursal-movil" className="block text-xs font-semibold text-stone-700 mb-1">
                          Sucursal
                        </label>
                        <select
                          id="campo-sucursal-movil"
                          disabled={!formData.empresa_id || !sucursalesIncidentApp.some((sucursal) => sucursal.empresa_id === formData.empresa_id)}
                          value={formData.sucursal_id || ''}
                          onChange={(e) => setFormData({ ...formData, sucursal_id: e.target.value })}
                          className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm disabled:bg-stone-100"
                        >
                          {sucursalesIncidentApp
                            .filter((sucursal) => sucursal.empresa_id === formData.empresa_id)
                            .map((sucursal) => (
                              <option key={sucursal.id} value={sucursal.id}>{sucursal.nombre}</option>
                            ))}
                        </select>
                      </div>
                    </div>
                  )}
                  {errorCatalogosIncidentApp && (
                    <p role="alert" className="text-xs text-red-800">
                      {errorCatalogosIncidentApp}
                    </p>
                  )}
                  {empresasIncidentApp.length > 0 && sucursalesIncidentApp.length === 0 && (
                    <p className="text-xs text-red-800">
                      La empresa no tiene sucursales activas disponibles para asignar el usuario móvil.
                    </p>
                  )}
                  </>
                )}
                </section>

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
                  disabled={
                    guardando ||
                    Boolean(formData.id && cargandoCatalogosIncidentApp) ||
                    (!esAdminGlobalMovil && !formData.id && (
                      cargandoCatalogosIncidentApp ||
                      Boolean(errorCatalogosIncidentApp) ||
                      empresasIncidentApp.length === 0 ||
                      !sucursalesIncidentApp.some((sucursal) => sucursal.empresa_id === formData.empresa_id)
                    )) ||
                    (!esAdminGlobalMovil && (!formData.id || formData.incidentapp_activo !== undefined) && (
                      Boolean(errorCatalogosIncidentApp) ||
                      !formData.empresa_id ||
                      !formData.sucursal_id ||
                      !sucursalesIncidentApp.some((sucursal) =>
                        sucursal.id === formData.sucursal_id
                        && sucursal.empresa_id === formData.empresa_id
                      )
                    ))
                  }
                  className="min-h-[48px] px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {guardando
                      ? 'Guardando...'
                      : formData.id
                        ? 'Guardar cambios'
                        : 'Registrar colaborador'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalTecnicoAbierto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-tecnico-titulo"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full max-w-3xl rounded-t-3xl sm:rounded-2xl border border-stone-200 shadow-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-3 border-b border-stone-200 pb-3">
              <div>
                <span className="text-xs font-mono text-emerald-800 font-semibold">Solo IncidentApp</span>
                <h2 id="modal-tecnico-titulo" className="text-lg font-bold text-stone-900">
                  Registrar técnico móvil
                </h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar formulario"
                onClick={() => setModalTecnicoAbierto(false)}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-stone-100 hover:bg-stone-200 flex items-center justify-center text-stone-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-stone-600">
              Este formulario crea únicamente un usuario de IncidentApp con rol Técnico. No agrega un colaborador ni roles al ERP.
            </p>

            {errorCatalogosIncidentApp && (
              <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm">
                {errorCatalogosIncidentApp}
              </div>
            )}
            {errorTecnico && (
              <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm">
                {errorTecnico}
              </div>
            )}

            {cargandoCatalogosIncidentApp ? (
              <div role="status" className="py-8 flex items-center justify-center gap-2 text-sm text-stone-600">
                <RefreshCw className="w-4 h-4 animate-spin" />
                Cargando empresas y sucursales...
              </div>
            ) : (
              <form onSubmit={manejarCrearTecnico} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="tecnico-nombre" className="block text-xs font-semibold text-stone-700 mb-1">
                      Nombre completo *
                    </label>
                    <input
                      id="tecnico-nombre"
                      required
                      minLength={3}
                      maxLength={150}
                      value={formTecnico.nombre}
                      onChange={(e) => setFormTecnico({ ...formTecnico, nombre: e.target.value })}
                      className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="tecnico-correo" className="block text-xs font-semibold text-stone-700 mb-1">
                      Correo *
                    </label>
                    <input
                      id="tecnico-correo"
                      type="email"
                      required
                      maxLength={150}
                      value={formTecnico.correo}
                      onChange={(e) => setFormTecnico({ ...formTecnico, correo: e.target.value })}
                      className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="tecnico-password" className="block text-xs font-semibold text-stone-700 mb-1">
                      Contraseña inicial (si es una cuenta nueva)
                    </label>
                    <input
                      id="tecnico-password"
                      type="password"
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      value={formTecnico.password || ''}
                      onChange={(e) => setFormTecnico({ ...formTecnico, password: e.target.value })}
                      className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 text-sm"
                    />
                    <p className="text-[11px] text-stone-500 mt-1">
                      Si el correo ya tiene cuenta en Supabase, déjala vacía para vincularla.
                    </p>
                  </div>
                  <div>
                    <label htmlFor="tecnico-empresa" className="block text-xs font-semibold text-stone-700 mb-1">
                      Empresa *
                    </label>
                    <select
                      id="tecnico-empresa"
                      required
                      value={formTecnico.empresa_id}
                      onChange={(e) => {
                        const empresaId = e.target.value;
                        setFormTecnico({
                          ...formTecnico,
                          empresa_id: empresaId,
                          sucursal_id: sucursalesIncidentApp.find((sucursal) => sucursal.empresa_id === empresaId)?.id || '',
                        });
                      }}
                      className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm"
                    >
                      {empresasIncidentApp.map((empresa) => (
                        <option key={empresa.id} value={empresa.id}>{empresa.nombre}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="tecnico-sucursal" className="block text-xs font-semibold text-stone-700 mb-1">
                      Sucursal *
                    </label>
                    <select
                      id="tecnico-sucursal"
                      required
                      disabled={!formTecnico.empresa_id || !sucursalesIncidentApp.some((sucursal) => sucursal.empresa_id === formTecnico.empresa_id)}
                      value={formTecnico.sucursal_id}
                      onChange={(e) => setFormTecnico({ ...formTecnico, sucursal_id: e.target.value })}
                      className="w-full min-h-[46px] px-3 py-2 rounded-xl border border-stone-300 bg-white text-sm disabled:bg-stone-100"
                    >
                      {sucursalesIncidentApp
                        .filter((sucursal) => sucursal.empresa_id === formTecnico.empresa_id)
                        .map((sucursal) => (
                          <option key={sucursal.id} value={sucursal.id}>{sucursal.nombre}</option>
                        ))}
                    </select>
                  </div>
                </div>

                <label className="min-h-[46px] px-3.5 py-2 rounded-xl border border-stone-200 bg-stone-50 flex items-center justify-between cursor-pointer">
                  <span className="text-sm font-semibold text-stone-800">Técnico móvil activo</span>
                  <input
                    type="checkbox"
                    checked={formTecnico.activo}
                    onChange={(e) => setFormTecnico({ ...formTecnico, activo: e.target.checked })}
                    className="w-5 h-5 accent-emerald-700"
                  />
                </label>

                <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2 border-t border-stone-200">
                  <button
                    type="button"
                    onClick={() => setModalTecnicoAbierto(false)}
                    className="min-h-[48px] px-4 py-2.5 rounded-xl border border-stone-300 text-stone-700 text-sm font-semibold hover:bg-stone-100"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={
                      guardandoTecnico ||
                      cargandoCatalogosIncidentApp ||
                      Boolean(errorCatalogosIncidentApp) ||
                      empresasIncidentApp.length === 0 ||
                      !sucursalesIncidentApp.some((sucursal) => sucursal.empresa_id === formTecnico.empresa_id)
                    }
                    className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#197348] hover:bg-[#145A38] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {guardandoTecnico && <RefreshCw className="w-4 h-4 animate-spin" />}
                    {guardandoTecnico ? 'Creando técnico...' : 'Crear solo usuario móvil'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

    </div>
  );
};
