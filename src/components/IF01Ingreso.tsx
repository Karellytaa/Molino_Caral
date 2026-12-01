import React, { useState } from 'react';
import { EMPRESA } from '../config/empresa';
import { AlertCircle, Eye, EyeOff, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { configurarRecordarSesion, solicitarRecuperacionContrasena } from '../lib/supabase';
import { validarFormularioIngreso } from '../utils/erpRules';

interface IF01IngresoProps {
  onIniciarSesion: (email: string, password: string, recordar: boolean) => Promise<void>;
}

export const IF01Ingreso: React.FC<IF01IngresoProps> = ({ onIniciarSesion }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [recordarSesion, setRecordarSesion] = useState(true);
  const [modoRecuperacion, setModoRecuperacion] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);

  const manejarSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    setMensaje(null);

    if (modoRecuperacion) {
      if (!email.trim() || !email.includes('@')) {
        setErrorMsg('Ingresa un correo electrónico válido para recuperar tu contraseña.');
        return;
      }
      setCargando(true);
      try {
        await solicitarRecuperacionContrasena(email);
        setMensaje('Si el correo está registrado, recibirás un enlace para restablecer tu contraseña.');
      } catch (error) {
        setErrorMsg(error instanceof Error ? error.message : 'No se pudo solicitar la recuperación.');
      } finally {
        setCargando(false);
      }
      return;
    }

    const errorValidacion = validarFormularioIngreso(email, password);
    if (errorValidacion) {
      setErrorMsg(errorValidacion);
      return;
    }

    setCargando(true);
    try {
      configurarRecordarSesion(recordarSesion);
      await onIniciarSesion(email, password, recordarSesion);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'No se pudo iniciar sesión.');
    } finally {
      setCargando(false);
    }
  };

  return (
    <main className="min-h-[calc(100vh-7rem)] flex items-center justify-center py-8 sm:py-12">
      <section className="w-full max-w-5xl grid lg:grid-cols-[1.05fr_0.95fr] bg-white border border-stone-200 rounded-3xl shadow-sm overflow-hidden">
        <div className="hidden lg:flex flex-col justify-between p-10 bg-[#197348] text-white">
          <div>
            <div className="inline-flex items-center gap-3">
              <img src="/logo-caral.png" alt="Logo de Molino Caral" className="h-12 w-12 rounded-2xl object-contain" />
              <div>
                <p className="text-xl font-extrabold tracking-tight">{EMPRESA.nombreComercial}</p>
                <p className="text-xs text-[#d9f0df]">{EMPRESA.razonSocial}</p>
                <p className="text-xs text-[#d9f0df]">RUC {EMPRESA.ruc}</p>
                <p className="text-xs text-[#d9f0df]">Chongoyape · Lambayeque</p>
              </div>
            </div>
            <div className="mt-24 max-w-md">
              <p className="text-sm font-mono text-[#f4b82e]">PLATAFORMA OPERATIVA</p>
              <h1 className="mt-3 text-4xl font-extrabold leading-tight">
                ERP Ligero Molino Caral
              </h1>
              <p className="mt-4 text-sm leading-6 text-[#eaf3ec]">
                Gestiona acopio, producción, inventario, comercial y auditoría con información
                protegida por Supabase y permisos por rol.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#d9f0df]">
            <ShieldCheck className="w-4 h-4 text-[#f4b82e]" />
            Autenticación segura y control de acceso por roles
          </div>
        </div>

        <div className="p-6 sm:p-10">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <img src="/logo-caral.png" alt="Logo de Molino Caral" className="h-11 w-11 rounded-xl object-contain" />
            <div>
              <p className="font-extrabold text-stone-900">{EMPRESA.nombreComercial}</p>
              <p className="text-xs text-stone-500">{EMPRESA.razonSocial} · RUC {EMPRESA.ruc}</p>
              <p className="text-xs text-stone-500">ERP Ligero · Chongoyape</p>
            </div>
          </div>

          <div className="mb-7">
            <h2 className="text-2xl sm:text-3xl font-bold text-stone-900">
              {modoRecuperacion ? 'Recuperar contraseña' : 'Acceso al sistema'}
            </h2>
            <p className="text-sm text-stone-600 mt-2">
              {modoRecuperacion
                ? 'Te enviaremos instrucciones al correo registrado en Supabase Auth.'
                : 'Ingresa con las credenciales de tu cuenta corporativa.'}
            </p>
          </div>

          {errorMsg && (
            <div role="alert" className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {mensaje && (
            <div role="status" className="mb-5 p-3.5 rounded-xl bg-[#eaf3ec] border border-[#b8d7c1] text-[#197348] text-sm">
              {mensaje}
            </div>
          )}

          <form onSubmit={manejarSubmit} noValidate className="space-y-5">
            <label className="block text-sm font-semibold text-stone-700">
              Correo electrónico
              <div className="relative mt-1.5">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  placeholder="nombre@molinocaral.pe"
                  className="w-full min-h-[48px] pl-10 pr-3 rounded-xl border border-stone-300 text-stone-900 focus:border-[#197348] focus:outline-none"
                  required
                />
              </div>
            </label>

            {!modoRecuperacion && (
              <label className="block text-sm font-semibold text-stone-700">
                Contraseña
                <div className="relative mt-1.5">
                  <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
                  <input
                    type={mostrarPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="current-password"
                    className="w-full min-h-[48px] pl-10 pr-11 rounded-xl border border-stone-300 text-stone-900 focus:border-[#197348] focus:outline-none"
                    required
                  />
                  <button
                    type="button"
                    aria-label={mostrarPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    onClick={() => setMostrarPassword((value) => !value)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] rounded-lg text-stone-500 hover:bg-stone-100 flex items-center justify-center"
                  >
                    {mostrarPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
            )}

            {!modoRecuperacion && (
              <label className="flex items-center gap-2 text-sm text-stone-600">
                <input
                  type="checkbox"
                  checked={recordarSesion}
                  onChange={(event) => setRecordarSesion(event.target.checked)}
                  className="accent-[#197348]"
                />
                Mantener la sesión iniciada en este dispositivo
              </label>
            )}

            <button
              type="submit"
              disabled={cargando}
              className="w-full min-h-[50px] rounded-xl bg-[#197348] hover:bg-[#145a38] text-white font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {cargando ? 'Procesando...' : modoRecuperacion ? 'Enviar enlace de recuperación' : 'Iniciar sesión'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setModoRecuperacion((value) => !value);
              setErrorMsg(null);
              setMensaje(null);
            }}
            className="w-full mt-5 text-sm font-semibold text-[#197348] hover:underline"
          >
            {modoRecuperacion ? 'Volver al inicio de sesión' : '¿Olvidaste tu contraseña?'}
          </button>

          <p className="mt-8 text-center text-xs text-stone-500">
            El acceso se valida contra tu proyecto existente de Supabase. No se utilizan usuarios
            de demostración.
          </p>
        </div>
      </section>
    </main>
  );
};
