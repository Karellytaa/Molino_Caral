import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  BookOpen,
  Building2,
  ClipboardList,
  Factory,
  Package,
  ReceiptText,
  ShoppingCart,
  Sprout,
  Truck,
  Users,
} from 'lucide-react';
import { ROLES_COMPROBANTES_VENTA } from '../lib/documentosVentaCompra';
import { desplazarFecha, fechaCalendarioPeru, tienePermisoPorRoles } from '../utils/erpRules';
import { PerfilUsuario } from '../types/erp';
import {
  cargarDashboardGerenciaGeneral,
  DashboardGerenciaGeneral,
  DashboardPeriodo,
} from '../lib/dashboard';

interface InicioERPProps {
  usuarioActual: PerfilUsuario;
  onIrAInterfaz: (codigo: string) => void;
}

const periodos = {
  ultimos30: 'Últimos 30 días', hoy: 'Hoy', semana: 'Esta semana', mes: 'Este mes', personalizado: 'Rango personalizado',
};
type PresetPeriodo = keyof typeof periodos;

const numeroFormato = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });
const monedaFormato = new Intl.NumberFormat('es-PE', {
  style: 'currency',
  currency: 'PEN',
  maximumFractionDigits: 2,
});

function periodoDesdePreset(preset: PresetPeriodo): DashboardPeriodo {
  const fin = fechaCalendarioPeru();
  if (preset === 'ultimos30') return { inicio: desplazarFecha(fin, -29), fin };
  if (preset === 'mes') return { inicio: `${fin.slice(0, 8)}01`, fin };
  if (preset === 'semana') {
    const dia = new Date(`${fin}T00:00:00Z`).getUTCDay();
    return { inicio: desplazarFecha(fin, dia === 0 ? -6 : 1 - dia), fin };
  }
  return { inicio: fin, fin };
}

function fechaTexto(fecha: string): string {
  return new Intl.DateTimeFormat('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${fecha}T00:00:00`));
}

function maximo(values: number[]): number {
  return Math.max(...values, 1);
}

function TarjetaIndicador({
  etiqueta,
  valor,
  detalle,
  icono: Icono,
  color,
}: {
  etiqueta: string;
  valor: string;
  detalle: string;
  icono: React.ElementType;
  color: string;
}) {
  return (
    <article className="relative overflow-hidden rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className={`mb-4 flex h-10 w-10 items-center justify-center rounded-xl ${color}`}>
        <Icono className="h-5 w-5" />
      </div>
      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{etiqueta}</p>
      <p className="mt-2 text-2xl font-extrabold tracking-tight text-stone-900">{valor}</p>
      <p className="mt-1 text-xs text-stone-500">{detalle}</p>
    </article>
  );
}

function PanelGrafico({
  titulo,
  descripcion,
  children,
}: {
  titulo: string;
  descripcion: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="mb-5">
        <h2 className="text-base font-bold text-stone-900">{titulo}</h2>
        <p className="mt-1 text-xs text-stone-500">{descripcion}</p>
      </div>
      {children}
    </section>
  );
}

function SinRegistros() {
  return <p className="py-12 text-center text-sm text-stone-500">Sin registros para este periodo.</p>;
}

export const InicioERP: React.FC<InicioERPProps> = ({ usuarioActual, onIrAInterfaz }) => {
  const [preset, setPreset] = useState<PresetPeriodo>('ultimos30');
  const [periodo, setPeriodo] = useState<DashboardPeriodo>(() => periodoDesdePreset('ultimos30'));
  const [dashboard, setDashboard] = useState<DashboardGerenciaGeneral | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = async () => {
    if (!periodo.inicio || !periodo.fin || periodo.inicio > periodo.fin) {
      setDashboard(null);
      setCargando(false);
      setError('Selecciona un rango de fechas válido.');
      return;
    }
    setCargando(true);
    setError(null);
    try {
      setDashboard(await cargarDashboardGerenciaGeneral(periodo));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el panel gerencial.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, [periodo.inicio, periodo.fin]);

  const fechaActual = fechaTexto(fechaCalendarioPeru()).toUpperCase();
  const accesos = [
    ...(tienePermisoPorRoles(usuarioActual.roles, ROLES_COMPROBANTES_VENTA)
      ? [{ codigo: 'COMPROBANTES_VENTA', titulo: 'Comprobantes de venta', descripcion: 'Consulta y reimpresión.', icono: ReceiptText }] : []),
    ...(usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_finanzas')
      ? [{ codigo: 'PLANILLAS', titulo: 'Planillas', descripcion: 'Configuración laboral y contratos.', icono: Banknote }] : []),
    { codigo: 'CATALOGOS', titulo: 'Catálogos', descripcion: 'Maestros del molino.', icono: BookOpen },
    ...(usuarioActual.roles.includes('gerente_general')
      ? [
          { codigo: 'IF-02', titulo: 'Usuarios y roles', descripcion: 'Colaboradores y permisos.', icono: Users },
          { codigo: 'IF-03', titulo: 'Bitácora', descripcion: 'Historial de actividades.', icono: ClipboardList },
        ]
      : []),
  ];

  const produccionMax = maximo(
    dashboard?.produccion.flatMap((item) => [item.kgCascara, item.kgPilado]) || []
  );
  const ventasMax = maximo(dashboard?.ventas.map((item) => item.soles) || []);
  const inventarioMax = maximo(dashboard?.inventario.map((item) => item.kg) || []);
  const comparacionMax = maximo(
    dashboard ? [dashboard.comparacion.recibidosKg, dashboard.comparacion.producidoKg] : []
  );
  const rendimientoMax = maximo(dashboard?.rendimientoLotes.map((item) => item.rendimiento) || []);
  const resumenPeriodo = useMemo(
    () => `${periodo.inicio} al ${periodo.fin}`,
    [periodo.inicio, periodo.fin]
  );

  return (
    <section className="space-y-6">
      <div className="inicio-bienvenida relative overflow-hidden rounded-[1.25rem] border border-[#a8dfbd] bg-gradient-to-r from-[#fff0e3] via-[#fffdf7] to-[#c9f8d8] px-6 py-7 shadow-sm sm:px-10 sm:py-9">
        <div className="pointer-events-none absolute inset-0 opacity-30 [background-image:radial-gradient(#197348_0.8px,transparent_0.8px)] [background-size:18px_18px]" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-bold tracking-[0.1em] text-[#197348]">{fechaActual}</p>
            <h1 className="mt-3 text-4xl font-extrabold tracking-[-0.04em] text-[#171719] sm:text-5xl">
              Hola, {usuarioActual.nombre_completo || usuarioActual.email}
            </h1>
            <p className="mt-2 max-w-3xl text-base text-[#647080]">
              Así marcha Molino Caral hoy. Consulta el estado de las operaciones, producción,
              inventario y resultados comerciales.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onIrAInterfaz('CATALOGOS')}
            className="relative inline-flex min-h-[58px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[#e85d04] px-6 py-3 text-base font-bold text-white shadow-sm transition-colors hover:bg-[#c94d00] focus:outline-none focus:ring-2 focus:ring-[#e85d04] focus:ring-offset-2"
          >
            <Building2 className="h-5 w-5" />
            Ver Catálogos
          </button>
        </div>
      </div>

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-sm font-bold text-stone-900">Periodo de análisis</h2>
            <p className="mt-1 text-xs text-stone-500">{resumenPeriodo}</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {(Object.keys(periodos) as PresetPeriodo[]).map((opcion) => (
              <button
                key={opcion}
                type="button"
                onClick={() => {
                  setPreset(opcion);
                  if (opcion !== 'personalizado') setPeriodo(periodoDesdePreset(opcion));
                }}
                className={`min-h-10 rounded-lg px-3 text-xs font-semibold transition-colors ${
                  preset === opcion
                    ? 'selected-control bg-amber-400'
                    : 'bg-stone-50 text-stone-600 hover:bg-stone-100'
                }`}
              >
                {periodos[opcion]}
              </button>
            ))}
            {preset === 'personalizado' && (
              <>
                <label className="text-xs font-semibold text-stone-600">
                  Desde
                  <input
                    type="date"
                    value={periodo.inicio}
                    max={periodo.fin}
                    onChange={(event) => setPeriodo((actual) => ({ ...actual, inicio: event.target.value }))}
                    className="mt-1 block min-h-10 rounded-lg border border-stone-300 px-2 text-sm text-stone-900"
                  />
                </label>
                <label className="text-xs font-semibold text-stone-600">
                  Hasta
                  <input
                    type="date"
                    value={periodo.fin}
                    min={periodo.inicio}
                    onChange={(event) => setPeriodo((actual) => ({ ...actual, fin: event.target.value }))}
                    className="mt-1 block min-h-10 rounded-lg border border-stone-300 px-2 text-sm text-stone-900"
                  />
                </label>
              </>
            )}
          </div>
        </div>
      </section>

      {cargando && <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-500">Cargando indicadores reales...</div>}
      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-900">
          <p className="font-semibold">No se pudo cargar el dashboard.</p>
          <p className="mt-1">{error}</p>
          <button type="button" onClick={() => void cargar()} className="mt-3 font-semibold underline">
            Reintentar
          </button>
        </div>
      )}

      {!cargando && !error && dashboard && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <TarjetaIndicador etiqueta="Arroz cáscara recibido" valor={`${numeroFormato.format(dashboard.recibidosKg)} kg`} detalle="Recepciones del periodo" icono={Sprout} color="bg-[#eaf3ec] text-[#197348]" />
            <TarjetaIndicador etiqueta="Arroz pilado producido" valor={`${numeroFormato.format(dashboard.producidoKg)} kg`} detalle="Lotes aprobados" icono={Factory} color="bg-[#fff4d6] text-[#9a6b00]" />
            <TarjetaIndicador etiqueta="Rendimiento de producción" valor={`${numeroFormato.format(dashboard.rendimiento)} %`} detalle={`${numeroFormato.format(dashboard.procesadoKg)} kg procesados`} icono={Package} color="bg-[#eaf3ec] text-[#197348]" />
            <TarjetaIndicador etiqueta="Stock disponible" valor={`${numeroFormato.format(dashboard.stockKg)} kg`} detalle={`${numeroFormato.format(dashboard.stockSacos)} sacos · corte actual`} icono={Package} color="bg-[#eaf3ec] text-[#197348]" />
            <TarjetaIndicador etiqueta="Ventas del periodo" valor={monedaFormato.format(dashboard.ventasSoles)} detalle="Pedidos no anulados" icono={ShoppingCart} color="bg-[#fff0e3] text-[#c45108]" />
            <TarjetaIndicador etiqueta="Cuentas por cobrar" valor={monedaFormato.format(dashboard.cuentasPendientesSoles)} detalle={`${dashboard.cuotasVencidas} cuotas vencidas`} icono={Banknote} color="bg-[#fde9e7] text-[#b83228]" />
            <TarjetaIndicador etiqueta="Pedidos pendientes" valor={String(dashboard.pedidosPendientes)} detalle="Registrados u orden de despacho" icono={Truck} color="bg-[#fff4d6] text-[#9a6b00]" />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <PanelGrafico titulo="Evolución de producción" descripcion="Kilogramos procesados y pilados por periodo.">
              {dashboard.produccion.length === 0 ? <SinRegistros /> : (
                <div className="space-y-3">
                  {dashboard.produccion.map((item) => (
                    <div key={item.periodo} className="grid grid-cols-[4.5rem_1fr] items-center gap-3">
                      <span className="text-xs font-mono text-stone-500">{item.periodo}</span>
                      <div className="space-y-1">
                        <div className="h-3 rounded-full bg-[#d7e8dc]"><div className="h-3 rounded-full bg-[#197348]" style={{ width: `${(item.kgCascara / produccionMax) * 100}%` }} /></div>
                        <div className="h-3 rounded-full bg-[#fff0e3]"><div className="h-3 rounded-full bg-[#e85d04]" style={{ width: `${(item.kgPilado / produccionMax) * 100}%` }} /></div>
                      </div>
                    </div>
                  ))}
                  <div className="flex gap-4 pt-2 text-xs text-stone-500"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[#197348]" />Cáscara procesada</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[#e85d04]" />Arroz pilado</span></div>
                </div>
              )}
            </PanelGrafico>

            <PanelGrafico titulo="Rendimiento por lote" descripcion="Lotes aprobados y porcentaje de arroz pilado obtenido.">
              {dashboard.rendimientoLotes.length === 0 ? <SinRegistros /> : (
                <div className="space-y-3">
                  {dashboard.rendimientoLotes.map((item) => (
                    <div key={item.codigoLote} className="grid grid-cols-[5.5rem_1fr_3.5rem] items-center gap-2">
                      <span className="truncate text-xs font-mono text-stone-600">{item.codigoLote}</span>
                      <div className="h-4 rounded-full bg-stone-100"><div className="h-4 rounded-full bg-[#197348]" style={{ width: `${Math.min((item.rendimiento / rendimientoMax) * 100, 100)}%` }} /></div>
                      <span className="text-right text-xs font-bold text-stone-900">{numeroFormato.format(item.rendimiento)}%</span>
                    </div>
                  ))}
                </div>
              )}
            </PanelGrafico>

            <PanelGrafico titulo="Cáscara recibida vs. arroz pilado obtenido" descripcion="Comparación de etapas distintas; no representa merma.">
              {dashboard.comparacion.recibidosKg === 0 && dashboard.comparacion.producidoKg === 0 ? <SinRegistros /> : (
                <div className="flex h-48 items-end justify-center gap-12">
                {[
                  { etiqueta: 'Recibido', valor: dashboard.comparacion.recibidosKg, color: 'bg-[#197348]' },
                  { etiqueta: 'Pilado', valor: dashboard.comparacion.producidoKg, color: 'bg-[#e85d04]' },
                ].map((item) => (
                  <div key={item.etiqueta} className="flex h-full flex-col items-center justify-end gap-2">
                    <span className="text-xs font-bold text-stone-700">{numeroFormato.format(item.valor)} kg</span>
                    <div className={`w-16 rounded-t-xl ${item.color}`} style={{ height: `${Math.max((item.valor / comparacionMax) * 75, item.valor ? 5 : 0)}%` }} />
                    <span className="text-xs text-stone-500">{item.etiqueta}</span>
                  </div>
                ))}
                </div>
              )}
            </PanelGrafico>

            <PanelGrafico titulo="Evolución de ventas" descripcion="Importe de pedidos válidos por periodo.">
              {dashboard.ventas.length === 0 ? <SinRegistros /> : (
                <div className="space-y-3">
                  {dashboard.ventas.map((item) => (
                    <div key={item.periodo} className="grid grid-cols-[4.5rem_1fr_5rem] items-center gap-2">
                      <span className="text-xs font-mono text-stone-500">{item.periodo}</span>
                      <div className="h-4 rounded-full bg-[#fff0e3]"><div className="h-4 rounded-full bg-[#e85d04]" style={{ width: `${(item.soles / ventasMax) * 100}%` }} /></div>
                      <span className="text-right text-xs font-semibold text-stone-700">{monedaFormato.format(item.soles)}</span>
                    </div>
                  ))}
                </div>
              )}
            </PanelGrafico>

            <PanelGrafico titulo="Distribución del inventario" descripcion="Stock disponible actual por producto terminado y subproducto.">
              {dashboard.inventario.length === 0 ? <SinRegistros /> : (
                <div className="space-y-3">
                  {dashboard.inventario.map((item) => (
                    <div key={item.producto} className="grid grid-cols-[8rem_1fr_5rem] items-center gap-2">
                      <span className="truncate text-xs text-stone-600">{item.producto}</span>
                      <div className="h-4 rounded-full bg-[#eaf3ec]"><div className="h-4 rounded-full bg-[#197348]" style={{ width: `${(item.kg / inventarioMax) * 100}%` }} /></div>
                      <span className="text-right text-xs font-semibold text-stone-700">{numeroFormato.format(item.kg)} kg</span>
                    </div>
                  ))}
                </div>
              )}
            </PanelGrafico>
          </div>
        </>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {accesos.map(({ codigo, titulo, descripcion, icono: Icono }) => (
          <button key={codigo} type="button" onClick={() => onIrAInterfaz(codigo)} className="group rounded-2xl border border-stone-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#197348] hover:shadow-md">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ec] text-[#197348]"><Icono className="h-5 w-5" /></span>
            <h2 className="mt-4 text-base font-bold text-stone-900">{titulo}</h2>
            <p className="mt-1 text-sm leading-relaxed text-stone-600">{descripcion}</p>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#197348]">Abrir <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" /></span>
          </button>
        ))}
      </div>
    </section>
  );
};
