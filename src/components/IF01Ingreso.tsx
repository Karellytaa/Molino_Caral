// IF-01: Interfaz de Ingreso y selector rápido de los 8 colaboradores de Molino Caral
import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Shield,
  UserCheck,
} from 'lucide-react';
import { PerfilUsuario } from '../types/erp';
import { validarFormularioIngreso, filtrarInterfacesPorRoles } from '../utils/erpRules';
import { CATALOGO_INTERFACES } from '../data/seedData';
import { tieneSupabaseConfigurado } from '../lib/supabase';

interface IF01IngresoProps {
  usuarioActual: PerfilUsuario;
  usuariosDisponibles: PerfilUsuario[];
  onIniciarSesion: (email: string, password: string) => Promise<void>;
  onSeleccionarColaboradorDirecto: (usuario: PerfilUsuario) => Promise<void>;
  onIrAInterfaz: (codigo: string) => void;
}

const ETIQUETAS_ROL_COMPLETO: Record<string, string> = {
  operario: 'Operario de Planta / Garita',
  gerente_operaciones: 'Gerente de Operaciones',
  gerente_general: 'Gerente General',
  gerente_comercial: 'Gerente Comercial',
  gerente_finanzas: 'Gerente de Finanzas',
};

export const IF01Ingreso: React.FC<IF01IngresoProps> = ({
  usuarioActual,
  usuariosDisponibles,
  onIniciarSesion,
  onSeleccionarColaboradorDirecto,
  onIrAInterfaz,
}) => {
  const [email, setEmail] = useState(usuarioActual.email);
  const [password, setPassword] = useState('caral2026');
  const [cargando, setCargando] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);

  const interfacesPermitidasActual = filtrarInterfacesPorRoles(
    CATALOGO_INTERFACES,
    usuarioActual.roles
  );

  const manejarSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensajeExito(null);

    const errorValidacion = validarFormularioIngreso(email, password);
    if (errorValidacion) {
      setErrorMsg(errorValidacion);
      return;
    }

    setCargando(true);
    setErrorMsg(null);
    try {
      await onIniciarSesion(email, password);
      setMensajeExito('Sesión autenticada correctamente. Menú y permisos RLS actualizados.');
    } catch (err: any) {
      // Regla 17: No se borra ni email ni password escritos en el formulario si falla la red
      setErrorMsg(err?.message || 'Error al iniciar sesión. Verifica tu conexión.');
    } finally {
      setCargando(false);
    }
  };

  const manejarCambioRapido = async (colab: PerfilUsuario) => {
    setEmail(colab.email);
    setPassword('caral2026');
    setErrorMsg(null);
    setMensajeExito(null);
    setCargando(true);
    try {
      await onSeleccionarColaboradorDirecto(colab);
      setMensajeExito(
        `Sesión activa como ${colab.nombre_completo} (${colab.roles.join(' + ')}).`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo cambiar de colaborador.');
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Encabezado de la Interfaz IF-01 */}
      <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500 mb-1">
              <span className="font-mono font-semibold text-amber-800">IF-01</span>
              <span aria-hidden="true">·</span>
              <span>Seguridad y Autenticación</span>
              <span aria-hidden="true">·</span>
              <span>
                {tieneSupabaseConfigurado
                  ? 'Conectado a Supabase Auth'
                  : 'Modo Demostración Sincronizado con Esquema Supabase'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-stone-900">
              Ingreso al ERP Ligero Molino Caral
            </h1>
            <p className="text-sm text-stone-600 mt-1 max-w-2xl">
              Autenticación de los 8 colaboradores de Chongoyape. Los permisos de un usuario con
              varios roles se suman automáticamente (Regla 1) y se validan mediante Row Level
              Security (Regla 2).
            </p>
          </div>

          {/* Acciones directas según el rol actual */}
          <div className="flex flex-wrap items-center gap-2.5">
            {usuarioActual.roles.includes('gerente_general') ? (
              <>
                <button
                  type="button"
                  onClick={() => onIrAInterfaz('IF-02')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <span>Ir a IF-02 Usuarios y Roles</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onIrAInterfaz('IF-03')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <span>Ir a IF-03 Bitácora</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onIrAInterfaz('MAPA-ROLES')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <span>Ver mi Menú por Rol ({interfacesPermitidasActual.length} interfaces)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Grilla de 2 columnas: Formulario de Ingreso + Resumen de Sesión y Permisos Sumados */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Columna Izquierda: Formulario de Ingreso (5 cols) */}
        <section
          aria-labelledby="titulo-form-ingreso"
          className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 sm:p-6 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h2 id="titulo-form-ingreso" className="text-lg font-bold text-stone-900">
                  Credenciales de Colaborador
                </h2>
                <p className="text-xs text-stone-500">
                  Autenticación vía Supabase Auth (`signInWithPassword`)
                </p>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mb-4 p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm space-y-2"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-semibold">No se pudo completar el ingreso</p>
                    <p className="text-xs text-red-800 mt-0.5">{errorMsg}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={manejarSubmit}
                  className="min-h-[44px] w-full px-3 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Reintentar sin perder datos escritos (Regla 17)</span>
                </button>
              </div>
            )}

            {mensajeExito && (
              <div
                role="status"
                className="mb-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <span>{mensajeExito}</span>
              </div>
            )}

            <form onSubmit={manejarSubmit} noValidate className="space-y-4">
              <div>
                <label
                  htmlFor="input-email-ingreso"
                  className="block text-sm font-semibold text-stone-800 mb-1.5"
                >
                  Correo electrónico
                </label>
                <input
                  id="input-email-ingreso"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ejemplo@molinocaral.pe"
                  autoComplete="email"
                  className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-stone-300 bg-stone-50/60 text-stone-900 text-base focus:bg-white focus:border-amber-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="input-password-ingreso"
                  className="block text-sm font-semibold text-stone-800 mb-1.5"
                >
                  Contraseña
                </label>
                <input
                  id="input-password-ingreso"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-stone-300 bg-stone-50/60 text-stone-900 text-base focus:bg-white focus:border-amber-700 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={cargando}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {cargando ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Verificando credenciales y RLS...</span>
                  </>
                ) : (
                  <>
                    <UserCheck className="w-4 h-4" />
                    <span>Ingresar al Sistema</span>
                  </>
                )}
              </button>
            </form>
          </div>

          <div className="mt-6 pt-4 border-t border-stone-100 text-xs text-stone-500 space-y-1">
            <p className="font-semibold text-stone-700">Resiliencia de Planta (Regla 17):</p>
            <p>
              Si falla el internet en Chongoyape al guardar, el formulario conserva todo lo escrito
              en pantalla para reintentar en un toque.
            </p>
          </div>
        </section>

        {/* Columna Derecha: Estado de Sesión Activa y Permisos Sumados (7 cols) */}
        <section
          aria-labelledby="titulo-sesion-activa"
          className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl p-5 sm:p-6 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-stone-900 text-amber-400 flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="titulo-sesion-activa" className="text-lg font-bold text-stone-900">
                    Perfil Activo y Permisos RLS Sumados
                  </h2>
                  <p className="text-xs text-stone-500">
                    DNI <span className="font-mono tabular-nums">{usuarioActual.dni}</span> ·{' '}
                    {usuarioActual.cargo}
                  </p>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200/80 mb-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-xs text-stone-500 block">Colaborador en sesión</span>
                  <span className="font-bold text-stone-900 text-base">
                    {usuarioActual.nombre_completo}
                  </span>
                  <span className="block font-mono text-xs text-stone-600 mt-0.5">
                    {usuarioActual.email}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-stone-500 block">
                    Roles asignados (se suman en menú y RLS)
                  </span>
                  <div className="mt-1 space-y-1">
                    {usuarioActual.roles.map((r) => (
                      <div key={r} className="text-xs font-semibold text-amber-900">
                        • {ETIQUETAS_ROL_COMPLETO[r] || r}{' '}
                        <span className="font-mono text-stone-500">({r})</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <h3 className="text-sm font-bold text-stone-900 mb-2">
              Acceso en Etapa 1 según tus roles actuales:
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/50">
                <div className="text-xs font-mono font-semibold text-amber-800">IF-01</div>
                <div className="text-sm font-bold text-stone-900 mt-0.5">Ingreso</div>
                <div className="text-xs text-emerald-700 font-medium mt-1">
                  Habilitado (Todos los roles)
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/50">
                <div className="text-xs font-mono font-semibold text-amber-800">IF-02</div>
                <div className="text-sm font-bold text-stone-900 mt-0.5">Usuarios y Roles</div>
                <div
                  className={`text-xs font-medium mt-1 ${
                    usuarioActual.roles.includes('gerente_general')
                      ? 'text-emerald-700'
                      : 'text-red-700'
                  }`}
                >
                  {usuarioActual.roles.includes('gerente_general')
                    ? 'Habilitado (gerente_general)'
                    : 'Bloqueado por RLS (requiere gerente_general)'}
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-stone-200 bg-stone-50/50">
                <div className="text-xs font-mono font-semibold text-amber-800">IF-03</div>
                <div className="text-sm font-bold text-stone-900 mt-0.5">Bitácora</div>
                <div
                  className={`text-xs font-medium mt-1 ${
                    usuarioActual.roles.includes('gerente_general')
                      ? 'text-emerald-700'
                      : 'text-red-700'
                  }`}
                >
                  {usuarioActual.roles.includes('gerente_general')
                    ? 'Habilitado (gerente_general)'
                    : 'Bloqueado por RLS (requiere gerente_general)'}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
            <span>
              Total de interfaces del ERP visibles para este perfil:{' '}
              <strong className="font-mono text-stone-900">
                {interfacesPermitidasActual.length} de 34
              </strong>
            </span>
            <button
              type="button"
              onClick={() => onIrAInterfaz('MAPA-ROLES')}
              className="font-semibold text-amber-800 hover:underline"
            >
              Inspeccionar menú completo por rol →
            </button>
          </div>
        </section>
      </div>

      {/* Selector Rápido de los 8 Colaboradores del Molino Caral para probar cada rol */}
      <section
        aria-labelledby="titulo-colaboradores-prueba"
        className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6"
      >
        <div className="mb-4">
          <h2 id="titulo-colaboradores-prueba" className="text-lg font-bold text-stone-900">
            Probar Roles con los 8 Colaboradores del Molino Caral
          </h2>
          <p className="text-sm text-stone-600">
            Toca cualquier colaborador para cambiar de sesión inmediatamente y verificar cómo se
            adaptan el menú mobile-first, los avisos de la barra superior y las políticas RLS.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {usuariosDisponibles.map((colab) => {
            const esActivo = colab.id === usuarioActual.id;
            return (
              <button
                key={colab.id}
                type="button"
                disabled={!colab.activo || cargando}
                onClick={() => manejarCambioRapido(colab)}
                className={`min-h-[108px] p-4 rounded-xl border text-left transition-all flex flex-col justify-between cursor-pointer ${
                  esActivo
                    ? 'border-amber-700 bg-amber-50/50 ring-2 ring-amber-700/20'
                    : colab.activo
                    ? 'border-stone-200 bg-stone-50/40 hover:bg-stone-100/70 hover:border-stone-300'
                    : 'border-stone-200 bg-stone-100 opacity-60 cursor-not-allowed'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-stone-500 mb-1">
                    <span className="font-mono tabular-nums">DNI {colab.dni}</span>
                    <span>{esActivo ? 'En sesión' : colab.activo ? 'Activo' : 'Inactivo'}</span>
                  </div>
                  <div className="font-bold text-stone-900 text-sm leading-snug">
                    {colab.nombre_completo}
                  </div>
                  <div className="text-xs text-stone-600 mt-0.5">{colab.cargo}</div>
                </div>

                <div className="mt-3 pt-2 border-t border-stone-200/70 text-[11px] font-mono text-amber-900">
                  Roles: {colab.roles.join(' + ')}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
