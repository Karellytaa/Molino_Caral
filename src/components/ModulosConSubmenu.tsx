// Módulos organizados con la barra de submenú (misma estructura que Planillas):
// Producción, Inventario, Acopio, Finanzas y Gobierno de TI.
import React from 'react';
import {
  Archive, Boxes, CalendarClock, Coins, Factory, FileText, FlaskConical, Gauge, Hourglass,
  Landmark, Lightbulb, ListChecks, PackageSearch, Route, ShieldCheck, ShoppingBag, Sprout, Target, Timer, Wallet, Wrench,
} from 'lucide-react';
import type { PerfilUsuario, RolCodigo } from '../types/erp';
import { filtrarSubmenu, SubmenuModulo, useVistaSubmenu, type GrupoSubmenu } from './SubmenuModulo';
import { Produccion } from './Produccion';
import { ParadasMaquina } from './ParadasMaquina';
import { Inventario } from './Inventario';
import { ControlStock } from './ControlStock';
import { Acopio } from './Acopio';
import { FinanzasCobranza } from './FinanzasCobranza';
import { MantenimientoPreventivo } from './MantenimientoPreventivo';
import { RepuestosCriticos } from './RepuestosCriticos';
import { PlanProduccion } from './PlanProduccion';
import { ControlCalidad } from './ControlCalidad';
import { Trazabilidad } from './Trazabilidad';
import { CostosLotes } from './CostosLotes';
import { CuentasPorPagar, OrdenesCompra } from './ComprasProveedores';
import { AntiguedadCartera } from './AntiguedadCartera';
import { TableroCobit } from './TableroCobit';
import { ActasReunion, InversionesTI } from './InversionesActas';
import { CalidadDatos, Respaldos } from './GestionDatos';

type Props = { usuarioActual: PerfilUsuario };
const OPERACION: RolCodigo[] = ['operario', 'gerente_operaciones', 'gerente_general'];
const GERENCIA_OPE: RolCodigo[] = ['gerente_operaciones', 'gerente_general'];

function Modulo<T extends string>({ usuarioActual, grupos, etiqueta, render }: Props & { grupos: GrupoSubmenu<T>[]; etiqueta: string; render: (v: T) => React.ReactNode }) {
  const visibles = filtrarSubmenu(grupos, usuarioActual.roles);
  const [vista, setVista] = useVistaSubmenu(visibles);
  if (!visibles.length) return <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center text-red-900">Tu rol no tiene secciones disponibles en este módulo.</div>;
  return <div className="space-y-5">
    <SubmenuModulo grupos={visibles} vista={vista} onCambiar={setVista} etiqueta={etiqueta} />
    <div key={vista}>{render(vista)}</div>
  </div>;
}

// ---------- Producción ----------
type VProd = 'lotes' | 'plan' | 'calidad' | 'trazabilidad' | 'preventivo' | 'repuestos' | 'paradas' | 'costos';
const G_PROD: GrupoSubmenu<VProd>[] = [
  { titulo: 'Producción', items: [
    { id: 'lotes', texto: 'Lotes de producción', ayuda: 'Registro, salidas y rendimiento', Icono: Factory },
    { id: 'plan', texto: 'Plan y capacidad', ayuda: 'Programado vs producido, metas', Icono: Target },
  ] },
  { titulo: 'Calidad', items: [
    { id: 'calidad', texto: 'Control de calidad', ayuda: 'Análisis de laboratorio por lote', Icono: FlaskConical },
    { id: 'trazabilidad', texto: 'Trazabilidad', ayuda: 'Del agricultor al cliente, ficha PDF', Icono: Route },
  ] },
  { titulo: 'Mantenimiento', items: [
    { id: 'preventivo', texto: 'Mantenimiento preventivo', ayuda: 'Plan, calendario y ejecución', Icono: CalendarClock },
    { id: 'repuestos', texto: 'Repuestos críticos', ayuda: 'Stock mínimo por máquina', Icono: Wrench },
    { id: 'paradas', texto: 'Paradas de máquina', ayuda: 'Fallas y tiempos detenidos', Icono: Timer },
  ] },
  { titulo: 'Costos', items: [
    { id: 'costos', texto: 'Costos por lote', ayuda: 'Costo por kg y margen', Icono: Coins, roles: GERENCIA_OPE },
  ] },
];
export function ProduccionModulo({ usuarioActual }: Props) {
  return <Modulo usuarioActual={usuarioActual} grupos={G_PROD} etiqueta="Secciones de producción" render={v =>
    v === 'lotes' ? <Produccion usuarioActual={usuarioActual} /> : v === 'plan' ? <PlanProduccion usuarioActual={usuarioActual} /> :
    v === 'calidad' ? <ControlCalidad usuarioActual={usuarioActual} /> : v === 'trazabilidad' ? <Trazabilidad usuarioActual={usuarioActual} /> :
    v === 'preventivo' ? <MantenimientoPreventivo usuarioActual={usuarioActual} /> : v === 'repuestos' ? <RepuestosCriticos usuarioActual={usuarioActual} /> :
    v === 'paradas' ? <ParadasMaquina usuario={usuarioActual} /> : <CostosLotes usuarioActual={usuarioActual} />} />;
}

// ---------- Inventario ----------
type VInv = 'existencias' | 'stock' | 'repuestos';
const G_INV: GrupoSubmenu<VInv>[] = [
  { titulo: 'Existencias', items: [{ id: 'existencias', texto: 'Existencias y ajustes', ayuda: 'Stock por estiba e historial', Icono: Boxes }] },
  { titulo: 'Control de stock', items: [{ id: 'stock', texto: 'Stock mínimo e insumos', ayuda: 'Alertas y reposición', Icono: PackageSearch }] },
  { titulo: 'Repuestos', items: [{ id: 'repuestos', texto: 'Repuestos críticos', ayuda: 'Por máquina', Icono: Wrench, roles: OPERACION }] },
];
export function InventarioModulo({ usuarioActual }: Props) {
  const puedeAjustar = usuarioActual.roles.some(r => r === 'gerente_general' || r === 'gerente_operaciones');
  return <Modulo usuarioActual={usuarioActual} grupos={G_INV} etiqueta="Secciones de inventario" render={v =>
    v === 'existencias' ? <Inventario usuarioActual={usuarioActual} mostrarControlStock={false} /> : v === 'stock' ? <ControlStock puedeGestionar={puedeAjustar} revision={0} /> : <RepuestosCriticos usuarioActual={usuarioActual} />} />;
}

// ---------- Acopio ----------
type VAco = 'recepciones' | 'comprobantes' | 'trazabilidad';
const G_ACO: GrupoSubmenu<VAco>[] = [
  { titulo: 'Recepción', items: [{ id: 'recepciones', texto: 'Lotes de cáscara', ayuda: 'Recepción, cotización y pago', Icono: Sprout }] },
  { titulo: 'Comprobantes', items: [{ id: 'comprobantes', texto: 'Comprobantes de proveedor', ayuda: 'Reporte por agricultor', Icono: FileText }] },
  { titulo: 'Trazabilidad', items: [{ id: 'trazabilidad', texto: 'Trazabilidad', ayuda: 'Destino de la cáscara', Icono: Route, roles: OPERACION }] },
];
export function AcopioModulo({ usuarioActual }: Props) {
  return <Modulo usuarioActual={usuarioActual} grupos={G_ACO} etiqueta="Secciones de acopio" render={v =>
    v === 'trazabilidad' ? <Trazabilidad usuarioActual={usuarioActual} /> : <Acopio usuarioActual={usuarioActual} seccion={v} />} />;
}

// ---------- Finanzas ----------
type VFin = 'cartera' | 'antiguedad' | 'ordenes' | 'pagar' | 'costos';
const FIN: RolCodigo[] = ['gerente_finanzas', 'gerente_general'];
const COBRANZA: RolCodigo[] = ['gerente_comercial', 'gerente_finanzas', 'gerente_general'];
const G_FIN: GrupoSubmenu<VFin>[] = [
  { titulo: 'Cobranza', items: [
    { id: 'cartera', texto: 'Cartera y cobros', ayuda: 'Cuotas, cobros y tickets', Icono: Wallet, roles: COBRANZA },
    { id: 'antiguedad', texto: 'Antigüedad y estados de cuenta', ayuda: '0-30, 31-60, 61-90, +90 días', Icono: Hourglass, roles: COBRANZA },
  ] },
  { titulo: 'Compras', items: [
    { id: 'ordenes', texto: 'Órdenes de compra', ayuda: 'Insumos, envases y repuestos', Icono: ShoppingBag, roles: ['gerente_operaciones', ...FIN] },
    { id: 'pagar', texto: 'Cuentas por pagar', ayuda: 'Pagos y vencimientos a proveedores', Icono: Landmark, roles: FIN },
  ] },
  { titulo: 'Rentabilidad', items: [
    { id: 'costos', texto: 'Costos por lote', ayuda: 'Costo por kg, margen y gastos', Icono: Coins, roles: FIN },
  ] },
];
export function FinanzasModulo({ usuarioActual }: Props) {
  return <Modulo usuarioActual={usuarioActual} grupos={G_FIN} etiqueta="Secciones de finanzas" render={v =>
    v === 'cartera' ? <FinanzasCobranza usuarioActual={usuarioActual} /> : v === 'antiguedad' ? <AntiguedadCartera usuarioActual={usuarioActual} /> :
    v === 'ordenes' ? <OrdenesCompra usuarioActual={usuarioActual} /> : v === 'pagar' ? <CuentasPorPagar usuarioActual={usuarioActual} /> : <CostosLotes usuarioActual={usuarioActual} />} />;
}

// ---------- Gobierno de TI (COBIT 2019) ----------
type VGob = 'tablero' | 'actas' | 'inversiones' | 'respaldos' | 'calidad';
const G_GOB: GrupoSubmenu<VGob>[] = [
  { titulo: 'Tablero', items: [{ id: 'tablero', texto: 'Tablero COBIT', ayuda: 'KPI, semáforo, escalamiento y capacidad', Icono: Gauge }] },
  { titulo: 'Dirección', items: [
    { id: 'actas', texto: 'Actas de reunión', ayuda: 'Acuerdos, responsables y plazos', Icono: ListChecks },
    { id: 'inversiones', texto: 'Inversiones de TI', ayuda: 'Caso de negocio y beneficio real (EDM02)', Icono: Lightbulb },
  ] },
  { titulo: 'Datos', items: [
    { id: 'respaldos', texto: 'Respaldos', ayuda: 'Exportación y pruebas de restauración', Icono: Archive },
    { id: 'calidad', texto: 'Calidad de datos', ayuda: 'Duplicados, incompletos, datos críticos', Icono: ShieldCheck },
  ] },
];
export function GobiernoTI({ usuarioActual }: Props) {
  return <Modulo usuarioActual={usuarioActual} grupos={G_GOB} etiqueta="Secciones de gobierno de TI" render={v =>
    v === 'tablero' ? <TableroCobit usuarioActual={usuarioActual} /> : v === 'actas' ? <ActasReunion usuarioActual={usuarioActual} /> :
    v === 'inversiones' ? <InversionesTI usuarioActual={usuarioActual} /> : v === 'respaldos' ? <Respaldos usuarioActual={usuarioActual} /> : <CalidadDatos usuarioActual={usuarioActual} />} />;
}
