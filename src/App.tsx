/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { FileText, KeyRound, LayoutGrid, ShieldAlert, Users } from 'lucide-react';
import { TopBar } from './components/TopBar';
import { IF01Ingreso } from './components/IF01Ingreso';
import { IF02UsuariosRoles } from './components/IF02UsuariosRoles';
import { IF03Bitacora } from './components/IF03Bitacora';
import { MapaInterfacesRol } from './components/MapaInterfacesRol';
import { SqlMigrationsModal } from './components/SqlMigrationsModal';
import {
  configurarSimulacionFalloRed,
  guardarSesionActual,
  guardarUsuarioYRolesRPC,
  iniciarSesionERP,
  listarAvisosERP,
  listarBitacoraERP,
  listarUsuariosERP,
  marcarAvisoLeidoERP,
  obtenerSesionActual,
  obtenerSimulacionFalloRed,
} from './lib/supabase';
import { USUARIOS_SEMILLA } from './data/seedData';
import {
  AvisoSistema,
  EntradaBitacora,
  FormularioUsuarioInput,
  PerfilUsuario,
} from './types/erp';
import { filtrarAvisosParaUsuario } from './utils/erpRules';

export default function App() {
  const [usuarioActual, setUsuarioActual] = useState<PerfilUsuario>(
    () => obtenerSesionActual() || USUARIOS_SEMILLA[0]
  );
  const [usuarios, setUsuarios] = useState<PerfilUsuario[]>(USUARIOS_SEMILLA);
  const [bitacora, setBitacora] = useState<EntradaBitacora[]>([]);
  const [avisos, setAvisos] = useState<AvisoSistema[]>([]);
  const [interfazActiva, setInterfazActiva] = useState<string>('IF-01');
  const [modalSQLAbierto, setModalSQLAbierto] = useState<boolean>(false);
  const [simularFalloRed, setSimularFalloRed] = useState<boolean>(() =>
    obtenerSimulacionFalloRed()
  );

  // Cargar datos iniciales sincronizados
  const recargarDatos = async (actor: PerfilUsuario) => {
    try {
      const [listaUsr, listaAv] = await Promise.all([
        listarUsuariosERP(),
        listarAvisosERP(),
      ]);
      setUsuarios(listaUsr);
      setAvisos(listaAv);

      if (actor.roles.includes('gerente_general')) {
        const listaBit = await listarBitacoraERP(actor);
        setBitacora(listaBit);
      }
    } catch {
      // Conservar estado previo si ocurre un error transitorio
    }
  };

  useEffect(() => {
    recargarDatos(usuarioActual);
  }, [usuarioActual]);

  const manejarIniciarSesion = async (email: string, password: string) => {
    const autenticado = await iniciarSesionERP(email, password);
    setUsuarioActual(autenticado);
    await recargarDatos(autenticado);
  };

  const manejarSeleccionColaboradorDirecto = async (colab: PerfilUsuario) => {
    guardarSesionActual(colab);
    setUsuarioActual(colab);
    await recargarDatos(colab);
  };

  const manejarGuardarUsuario = async (input: FormularioUsuarioInput) => {
    const guardado = await guardarUsuarioYRolesRPC(input, usuarioActual);
    const listaActualizada = await listarUsuariosERP();
    setUsuarios(listaActualizada);

    if (guardado.id === usuarioActual.id) {
      setUsuarioActual(guardado);
    }
    if (usuarioActual.roles.includes('gerente_general')) {
      const listaBit = await listarBitacoraERP(usuarioActual);
      setBitacora(listaBit);
    }
  };

  const manejarMarcarAvisoLeido = async (avisoId: string) => {
    const actualizados = await marcarAvisoLeidoERP(avisoId);
    setAvisos(actualizados);
  };

  const manejarToggleSimularFalloRed = () => {
    const nuevoEstado = !simularFalloRed;
    setSimularFalloRed(nuevoEstado);
    configurarSimulacionFalloRed(nuevoEstado);
  };

  const cambiarAGerenteGeneral = () => {
    const gg =
      usuarios.find((u) => u.roles.includes('gerente_general') && u.activo) ||
      USUARIOS_SEMILLA[0];
    manejarSeleccionColaboradorDirecto(gg);
  };

  const avisosDelUsuarioActual = filtrarAvisosParaUsuario(
    avisos,
    usuarioActual.roles,
    usuarioActual.id
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDF7] text-stone-900 pb-20 md:pb-8">
      {/* Barra Superior con contador de Avisos (Regla 9) */}
      <TopBar
        usuarioActual={usuarioActual}
        interfazActiva={interfazActiva}
        onCambiarInterfaz={setInterfazActiva}
        avisosUsuario={avisosDelUsuarioActual}
        onMarcarAvisoLeido={manejarMarcarAvisoLeido}
        onAbrirModalSQL={() => setModalSQLAbierto(true)}
        simularFalloRed={simularFalloRed}
        onToggleSimularFalloRed={manejarToggleSimularFalloRed}
      />

      {/* Contenedor Principal */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {interfazActiva === 'IF-01' && (
          <IF01Ingreso
            usuarioActual={usuarioActual}
            usuariosDisponibles={usuarios}
            onIniciarSesion={manejarIniciarSesion}
            onSeleccionarColaboradorDirecto={manejarSeleccionColaboradorDirecto}
            onIrAInterfaz={setInterfazActiva}
          />
        )}

        {interfazActiva === 'IF-02' && (
          <IF02UsuariosRoles
            usuarioActual={usuarioActual}
            usuarios={usuarios}
            onGuardarUsuario={manejarGuardarUsuario}
            onCambiarAGerenteGeneral={cambiarAGerenteGeneral}
            onIrABitacora={() => setInterfazActiva('IF-03')}
          />
        )}

        {interfazActiva === 'IF-03' && (
          <IF03Bitacora
            usuarioActual={usuarioActual}
            registrosBitacora={bitacora}
            onCambiarAGerenteGeneral={cambiarAGerenteGeneral}
          />
        )}

        {interfazActiva === 'MAPA-ROLES' && (
          <MapaInterfacesRol
            usuarioActual={usuarioActual}
            onIrAInterfaz={setInterfazActiva}
          />
        )}
      </main>

      {/* Pie de página sobrio con resumen de supuestos técnicos de Etapa 1 */}
      <footer className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-6 pb-4 border-t border-stone-200/80 text-xs text-stone-500 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
        <div>
          ERP Ligero Molino Caral · Chongoyape, Lambayeque, Perú · Etapa 1 (IF-01, IF-02, IF-03)
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setModalSQLAbierto(true)}
            className="text-amber-800 font-semibold hover:underline"
          >
            Ver 6 Migraciones SQL y README
          </button>
        </div>
      </footer>

      {/* Barra de Navegación Inferior Táctil en Celular (<768px) — Altura compacta <= 15% viewport */}
      <nav
        aria-label="Navegación móvil Etapa 1"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-stone-200 grid grid-cols-4 items-center h-14 px-1"
      >
        <button
          type="button"
          onClick={() => setInterfazActiva('IF-01')}
          className={`min-h-[44px] flex flex-col items-center justify-center rounded-lg ${
            interfazActiva === 'IF-01' ? 'text-amber-800 font-bold' : 'text-stone-600'
          }`}
        >
          <KeyRound className="w-4 h-4" />
          <span className="text-[10px] mt-0.5">IF-01 Ingreso</span>
        </button>

        <button
          type="button"
          onClick={() => setInterfazActiva('IF-02')}
          className={`min-h-[44px] flex flex-col items-center justify-center rounded-lg ${
            interfazActiva === 'IF-02' ? 'text-amber-800 font-bold' : 'text-stone-600'
          }`}
        >
          <Users className="w-4 h-4" />
          <span className="text-[10px] mt-0.5">IF-02 Usuarios</span>
        </button>

        <button
          type="button"
          onClick={() => setInterfazActiva('IF-03')}
          className={`min-h-[44px] flex flex-col items-center justify-center rounded-lg ${
            interfazActiva === 'IF-03' ? 'text-amber-800 font-bold' : 'text-stone-600'
          }`}
        >
          <ShieldAlert className="w-4 h-4" />
          <span className="text-[10px] mt-0.5">IF-03 Bitácora</span>
        </button>

        <button
          type="button"
          onClick={() => setInterfazActiva('MAPA-ROLES')}
          className={`min-h-[44px] flex flex-col items-center justify-center rounded-lg ${
            interfazActiva === 'MAPA-ROLES' ? 'text-amber-800 font-bold' : 'text-stone-600'
          }`}
        >
          <LayoutGrid className="w-4 h-4" />
          <span className="text-[10px] mt-0.5">Menú (34 IF)</span>
        </button>
      </nav>

      {/* Modal con los 6 bloques numerados de SQL y el README */}
      <SqlMigrationsModal
        abierto={modalSQLAbierto}
        onCerrar={() => setModalSQLAbierto(false)}
      />
    </div>
  );
}
