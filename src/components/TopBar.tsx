import React, { useEffect, useRef, useState } from 'react';
import { EMPRESA } from '../config/empresa';
import {
  Bell,
  BookOpen,
  CalendarClock,
  Check,
  ClipboardList,
  Factory,
  FileBarChart,
  Gauge,
  Home,
  Landmark,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Package,
  QrCode,
  ReceiptText,
  ShoppingCart,
  Sprout,
  Sun,
  Truck,
  Users,
} from 'lucide-react';
import { contarAlertasStock } from '../lib/inventario';
import { ROLES_COMPROBANTES_VENTA } from '../lib/documentosVentaCompra';
import { NotificacionHistorial, PerfilUsuario, RolCodigo } from '../types/erp';
import { formatearFechaPeru, ROLES_CON_NOTIFICACIONES, tienePermisoPorRoles } from '../utils/erpRules';

interface TopBarProps {
  usuarioActual: PerfilUsuario;
  interfazActiva: string;
  onCambiarInterfaz: (codigo: string) => void;
  avisosUsuario: NotificacionHistorial[];
  errorAvisos: string | null;
  cargandoAvisos: boolean;
  actualizandoAviso: boolean;
  onActualizarAvisos: () => Promise<void>;
  onMarcarAvisoLeido: (aviso: NotificacionHistorial) => void;
  onCerrarSesion: () => Promise<void>;
  temaOscuro: boolean;
  onCambiarTema: () => void;
  panelLateralAbierto: boolean;
  onCambiarPanelLateral: () => void;
}

const ETIQUETAS_ROL: Record<string, string> = {
  operario: 'Operario',
  gerente_operaciones: 'G. Operaciones',
  gerente_general: 'G. General',
  gerente_comercial: 'G. Comercial',
  gerente_finanzas: 'G. Finanzas',
  gerente_acopio: 'G. Acopio',
  gerente_ti: 'G. TI',
};

const gruposEnlaces = [
  {
    titulo: 'Principal',
    enlaces: [
      {
        codigo: 'INICIO',
        etiqueta: 'Inicio',
        icono: Home,
        rolesPermitidos: ROLES_CON_NOTIFICACIONES,
      },
      {
        codigo: 'NOTIFICACIONES',
        etiqueta: 'Notificaciones',
        icono: Bell,
        rolesPermitidos: ROLES_CON_NOTIFICACIONES,
      },
    ],
  },
  {
    titulo: 'Operaciones',
    enlaces: [
      { codigo: 'CATALOGOS', etiqueta: 'Catálogos', icono: BookOpen, rolesPermitidos: ['gerente_operaciones', 'gerente_comercial', 'gerente_finanzas', 'gerente_general'] },
      { codigo: 'ACOPIO', etiqueta: 'Acopio', icono: Sprout, rolesPermitidos: ['operario', 'gerente_operaciones', 'gerente_general', 'gerente_acopio'] },
      { codigo: 'PRODUCCION', etiqueta: 'Producción', icono: Factory, rolesPermitidos: ['operario', 'gerente_operaciones', 'gerente_general'] },
      { codigo: 'INVENTARIO', etiqueta: 'Inventario', icono: Package, rolesPermitidos: ['operario', 'gerente_operaciones', 'gerente_comercial', 'gerente_general'] },
      { codigo: 'COMERCIALIZACION', etiqueta: 'Comercialización', icono: ShoppingCart, rolesPermitidos: ['gerente_operaciones', 'gerente_comercial', 'gerente_general'] },
      { codigo: 'COMPROBANTES_VENTA', etiqueta: 'Comprobantes de venta', icono: ReceiptText, rolesPermitidos: ROLES_COMPROBANTES_VENTA },
      { codigo: 'FINANZAS_COBRANZA', etiqueta: 'Finanzas y Cobranza', icono: Landmark, rolesPermitidos: ['gerente_comercial', 'gerente_finanzas', 'gerente_general', 'gerente_operaciones'] },
      { codigo: 'SUBPRODUCTOS_DESPACHOS', etiqueta: 'Subproductos y Despachos', icono: Truck, rolesPermitidos: ['operario', 'gerente_operaciones', 'gerente_finanzas', 'gerente_general'] },
    ],
  },
  {
    titulo: 'Activos',
    enlaces: [
      { codigo: 'ACTIVOS_TI', etiqueta: 'Registro de activos', icono: QrCode, rolesPermitidos: ['gerente_operaciones', 'gerente_comercial', 'gerente_finanzas', 'gerente_general', 'gerente_ti'] },
      { codigo: 'MANTENIMIENTOS', etiqueta: 'Gestión de mantenimientos', icono: CalendarClock, rolesPermitidos: ['gerente_operaciones', 'gerente_comercial', 'gerente_finanzas', 'gerente_general', 'gerente_ti'] },
    ],
  },
  {
    titulo: 'Recursos humanos',
    enlaces: [
      { codigo: 'PLANILLAS', etiqueta: 'Planillas', icono: ReceiptText, rolesPermitidos: ['gerente_finanzas', 'gerente_general'] },
    ],
  },
  {
    titulo: 'Gobierno de TI',
    enlaces: [
      { codigo: 'GOBIERNO_TI', etiqueta: 'Gobierno de TI (COBIT)', icono: Gauge, rolesPermitidos: ['gerente_general', 'gerente_operaciones', 'gerente_finanzas', 'gerente_comercial', 'gerente_acopio', 'gerente_ti'] },
    ],
  },
  {
    titulo: 'Administración',
    enlaces: [
      { codigo: 'IF-02', etiqueta: 'Usuarios y Roles', icono: Users, rolesPermitidos: ['gerente_general'] },
      { codigo: 'SEDES', etiqueta: 'Sedes', icono: MapPin, rolesPermitidos: ['gerente_general'] },
      { codigo: 'IF-03', etiqueta: 'Bitácora', icono: ClipboardList, rolesPermitidos: ['gerente_general'] },
      { codigo: 'REPORTES', etiqueta: 'Reportes', icono: FileBarChart, rolesPermitidos: ['gerente_general'] },
    ],
    rolesPermitidos: ['gerente_general'],
  },
];

export const TopBar: React.FC<TopBarProps> = ({
  usuarioActual,
  interfazActiva,
  onCambiarInterfaz,
  avisosUsuario,
  errorAvisos,
  cargandoAvisos,
  actualizandoAviso,
  onActualizarAvisos,
  onMarcarAvisoLeido,
  onCerrarSesion,
  temaOscuro,
  onCambiarTema,
  panelLateralAbierto,
  onCambiarPanelLateral,
}) => {
  const [avisosAbierto, setAvisosAbierto] = useState(false);
  const [alertasStock, setAlertasStock] = useState<number | null>(null);
  const avisosRef = useRef<HTMLDivElement | null>(null);
  const puedeVerStock = tienePermisoPorRoles(usuarioActual.roles, [
    'operario', 'gerente_operaciones', 'gerente_comercial', 'gerente_general',
  ]);

  useEffect(() => {
    if (!puedeVerStock) return;
    let activo = true;
    const consultar = () => {
      if (document.hidden) return;
      void contarAlertasStock().then((cantidad) => {
        if (activo) setAlertasStock(cantidad);
      }).catch(() => {
        if (activo) setAlertasStock(null);
      });
    };
    consultar();
    const intervalo = window.setInterval(consultar, 60_000);
    document.addEventListener('visibilitychange', consultar);
    return () => {
      activo = false;
      window.clearInterval(intervalo);
      document.removeEventListener('visibilitychange', consultar);
    };
  }, [puedeVerStock, usuarioActual.id, interfazActiva]);

  useEffect(() => {
    if (!avisosAbierto) return;
    const cerrarAlInteractuarFuera = (event: MouseEvent) => {
      if (avisosRef.current && !avisosRef.current.contains(event.target as Node)) {
        setAvisosAbierto(false);
      }
    };
    const cerrarConEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAvisosAbierto(false);
    };
    document.addEventListener('mousedown', cerrarAlInteractuarFuera);
    document.addEventListener('keydown', cerrarConEscape);
    return () => {
      document.removeEventListener('mousedown', cerrarAlInteractuarFuera);
      document.removeEventListener('keydown', cerrarConEscape);
    };
  }, [avisosAbierto]);

  const noLeidos = avisosUsuario.filter((aviso) => !aviso.leido);
  const roles = usuarioActual.roles.map((rol) => ETIQUETAS_ROL[rol] || rol).join(' + ');
  const gruposVisibles = gruposEnlaces
    .map((grupo) => ({
      ...grupo,
      enlaces: grupo.enlaces.filter(
        (enlace) =>
          !enlace.rolesPermitidos ||
          tienePermisoPorRoles(usuarioActual.roles, enlace.rolesPermitidos as RolCodigo[])
      ),
    }))
    .filter(
      (grupo) =>
        (!grupo.rolesPermitidos ||
          grupo.rolesPermitidos.some((rol) =>
            usuarioActual.roles.includes(rol as PerfilUsuario['roles'][number])
          )) &&
        grupo.enlaces.length > 0
    );
  const iniciales = usuarioActual.nombre_completo
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0])
    .join('')
    .toUpperCase();

  const navegar = (codigo: string) => {
    setAvisosAbierto(false);
    onCambiarInterfaz(codigo);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[#d7e2da] bg-[#fffdf7] text-[#26342c] shadow-sm">
      <div className="mx-auto flex min-h-[88px] w-full max-w-[1650px] items-center gap-3 px-4 sm:px-8 lg:gap-6">
        <button
          type="button"
          aria-label={panelLateralAbierto ? 'Ocultar panel lateral' : 'Mostrar panel lateral'}
          aria-expanded={panelLateralAbierto}
          onClick={onCambiarPanelLateral}
          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[#197348] hover:bg-[#eaf3ec]"
        >
          <Menu className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => navegar('INICIO')}
          className="flex shrink-0 items-center gap-3"
        >
          <img src="/logo-caral.png" alt="Logo de Molino Caral" className="h-10 w-10 rounded-lg object-contain" />
          <span className="hidden whitespace-nowrap text-xl font-extrabold tracking-tight sm:inline">
            {EMPRESA.nombreComercial}
          </span>
        </button>

        <div ref={avisosRef} className="relative ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label={temaOscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            onClick={onCambiarTema}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-[#26342c] hover:bg-[#eaf3ec]"
          >
            {temaOscuro ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>

          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-[#197348] bg-[#eaf3ec] text-sm font-bold text-[#197348]">
              {iniciales}
            </span>
            <div className="min-w-0 leading-tight">
              <p className="max-w-48 truncate text-sm font-bold" title={usuarioActual.nombre_completo}>
                {usuarioActual.nombre_completo || usuarioActual.email}
              </p>
              <span className="inline-flex max-w-40 truncate rounded-full border border-[#8ac29a] bg-[#eaf3ec] px-2 py-0.5 text-[11px] font-semibold text-[#197348]">
                {roles}
              </span>
            </div>
          </div>

          <button
            type="button"
            aria-label={`Avisos del sistema (${noLeidos.length} sin leer)`}
            aria-expanded={avisosAbierto}
            onClick={() => {
              if (!avisosAbierto) void onActualizarAvisos();
              setAvisosAbierto(!avisosAbierto);
            }}
            className="relative flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg bg-[#eaf3ec] px-2 text-[#197348] transition-colors hover:bg-[#d7e8dc]"
          >
            <Bell className="h-4 w-4 text-[#f4b82e]" />
            <span className="font-mono text-xs font-semibold tabular-nums">{noLeidos.length}</span>
          </button>

          <button
            type="button"
            onClick={() => void onCerrarSesion()}
            className="hidden min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-[#197348] hover:bg-[#eaf3ec] sm:flex"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden 2xl:inline">Cerrar sesión</span>
          </button>

          {avisosAbierto && (
            <div
              role="dialog"
              aria-label="Bandeja de avisos del sistema"
              className="absolute right-0 top-14 z-50 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-[#c9ded0] bg-[#fffdf7] text-[#26342c] shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-[#c9ded0] bg-[#eaf3ec] px-4 py-3">
                <div>
                  <h3 className="text-sm font-bold">Notificaciones recientes</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setAvisosAbierto(false)}
                  className="min-h-9 px-2 text-xs font-semibold text-[#496052] hover:text-[#197348]"
                >
                  Cerrar
                </button>
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-[#e3eee6]">
                {errorAvisos && <p role="alert" className="p-3 text-xs text-red-800">{errorAvisos}</p>}
                {cargandoAvisos && <p role="status" className="p-3 text-xs">Actualizando notificaciones…</p>}
                {!cargandoAvisos && !errorAvisos && avisosUsuario.length === 0 && (
                  <p className="p-6 text-center text-sm text-[#496052]">No tienes notificaciones.</p>
                )}
                {avisosUsuario.slice(0, 10).map((aviso) => (
                    <div key={`${aviso.origen}:${aviso.id}`} className="p-3.5">
                      <div className="mb-1 flex items-center justify-between gap-2 text-xs text-[#496052]">
                        <span className="font-mono font-medium text-[#9a6b00]">{aviso.origen === 'ERP' ? 'ERP' : 'Aplicación móvil'}</span>
                        <span className="font-mono tabular-nums">{formatearFechaPeru(aviso.fecha)}</span>
                      </div>
                      <p className="mb-1 text-sm font-semibold">{aviso.titulo}</p>
                      <p className="mb-2 text-xs leading-relaxed text-[#496052]">{aviso.mensaje}</p>
                      {!aviso.leido ? (
                        <button
                          type="button"
                          disabled={actualizandoAviso}
                          onClick={() => onMarcarAvisoLeido(aviso)}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#197348] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#145a38]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Marcar como leído
                        </button>
                      ) : (
                        <span className="text-xs text-[#496052]">Leído</span>
                      )}
                    </div>
                ))}
              </div>
              <div className="border-t border-[#c9ded0] px-4 py-2">
                <button type="button" onClick={() => { setAvisosAbierto(false); navegar('NOTIFICACIONES'); }}
                  className="min-h-9 text-sm font-semibold text-[#197348] hover:underline">
                  Ver todas las notificaciones
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      <aside
        aria-label="Panel lateral de navegación"
        className={`fixed left-0 top-[88px] z-20 h-[calc(100vh-88px)] w-64 overflow-y-auto overscroll-contain border-r border-[#d7e2da] bg-[#fffdf7] px-4 py-6 shadow-lg transition-transform duration-200 ${
          panelLateralAbierto ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <p className="mb-4 px-3 text-xs font-semibold uppercase tracking-[0.12em] text-[#496052]">
          Módulos del sistema
        </p>
        <nav aria-label="Navegación principal" className="space-y-5">
          {gruposVisibles.map((grupo) => (
            <div key={grupo.titulo} className="space-y-1">
              <p className="px-3 text-[11px] font-bold uppercase tracking-[0.12em] text-[#496052]">
                {grupo.titulo}
              </p>
              {grupo.enlaces.map((enlace) => (
                <button
                  key={enlace.codigo}
                  type="button"
                  onClick={() => navegar(enlace.codigo)}
                  className={`menu-item flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors ${
                    interfazActiva === enlace.codigo
                      ? 'menu-item-active font-bold text-[#c45108]'
                      : 'text-[#496052] hover:bg-[#eaf3ec] hover:text-[#197348]'
                  }`}
                >
                  <enlace.icono className="h-[18px] w-[18px] shrink-0" strokeWidth={2} />
                  <span>{enlace.etiqueta}</span>
                  {enlace.codigo === 'INVENTARIO' && alertasStock !== null && alertasStock > 0 && (
                    <span className="ml-auto rounded-full bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900"
                      aria-label={`${alertasStock} alertas de stock`} title="Alertas de stock">{alertasStock}</span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>
    </header>
  );
};
