/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { TopBar } from './components/TopBar';
import { Catalogos } from './components/Catalogos';
import { Acopio } from './components/Acopio';
import { Produccion } from './components/Produccion';
import { Inventario } from './components/Inventario';
import { Comercializacion } from './components/Comercializacion';
import { FinanzasCobranza } from './components/FinanzasCobranza';
import { SubproductosDespachos } from './components/SubproductosDespachos';
import { Notificaciones } from './components/Notificaciones';
import { Reportes } from './components/Reportes';
import { InicioERP } from './components/InicioERP';
import { EncabezadoPagina } from './components/EncabezadoPagina';
import { IF01Ingreso } from './components/IF01Ingreso';
import { IF02UsuariosRoles } from './components/IF02UsuariosRoles';
import { IF03Bitacora } from './components/IF03Bitacora';
import { MapaInterfacesRol } from './components/MapaInterfacesRol';
import { SqlMigrationsModal } from './components/SqlMigrationsModal';
import {
  cerrarSesionERP,
  guardarUsuarioYRolesRPC,
  iniciarSesionERP,
  listarAvisosERP,
  listarBitacoraERP,
  listarUsuariosERP,
  marcarAvisoLeidoERP,
  obtenerPerfilSesionERP,
} from './lib/supabase';
import {
  AvisoSistema,
  EntradaBitacora,
  FormularioUsuarioInput,
  PerfilUsuario,
} from './types/erp';
import { filtrarAvisosParaUsuario, tienePermisoPorRoles } from './utils/erpRules';
import { RolCodigo } from './types/erp';

const permisosVista: Record<string, RolCodigo[]> = {
  CATALOGOS: ['gerente_operaciones', 'gerente_comercial', 'gerente_finanzas', 'gerente_general'],
  ACOPIO: ['operario', 'gerente_operaciones', 'gerente_general'],
  PRODUCCION: ['operario', 'gerente_operaciones', 'gerente_general'],
  INVENTARIO: ['operario', 'gerente_operaciones', 'gerente_comercial', 'gerente_general'],
  COMERCIALIZACION: ['gerente_operaciones', 'gerente_comercial', 'gerente_general'],
  FINANZAS_COBRANZA: ['gerente_comercial', 'gerente_finanzas', 'gerente_general'],
  SUBPRODUCTOS_DESPACHOS: ['operario', 'gerente_operaciones', 'gerente_finanzas', 'gerente_general'],
};

function VistaAccesoDenegado() {
  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center">
      <h2 className="text-xl font-bold text-red-900">Acceso no autorizado</h2>
      <p className="mt-2 text-sm text-red-800">
        Tu rol actual no tiene permisos para consultar este módulo.
      </p>
    </div>
  );
}

function puedeVerVista(interfaz: string, roles: RolCodigo[]): boolean {
  const requeridos = permisosVista[interfaz];
  return !requeridos || tienePermisoPorRoles(roles, requeridos);
}

export default function App() {
  const [usuarioActual, setUsuarioActual] = useState<PerfilUsuario | null>(null);
  const [sesionCargada, setSesionCargada] = useState(false);
  const [usuarios, setUsuarios] = useState<PerfilUsuario[]>([]);
  const [bitacora, setBitacora] = useState<EntradaBitacora[]>([]);
  const [avisos, setAvisos] = useState<AvisoSistema[]>([]);
  const [interfazActiva, setInterfazActiva] = useState<string>('CATALOGOS');
  const [modalSQLAbierto, setModalSQLAbierto] = useState<boolean>(false);
  const [temaOscuro, setTemaOscuro] = useState<boolean>(() =>
    window.localStorage.getItem('molino-caral-tema') === 'oscuro'
  );
  const [panelLateralAbierto, setPanelLateralAbierto] = useState(true);

  useEffect(() => {
    document.documentElement.dataset.theme = temaOscuro ? 'dark' : 'light';
    window.localStorage.setItem('molino-caral-tema', temaOscuro ? 'oscuro' : 'claro');
  }, [temaOscuro]);

  useEffect(() => {
    obtenerPerfilSesionERP()
      .then((perfil) => {
        setUsuarioActual(perfil);
        if (perfil) {
          setInterfazActiva(
            'INICIO'
          );
        }
      })
      .finally(() => setSesionCargada(true));
  }, []);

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
    if (usuarioActual) {
      void recargarDatos(usuarioActual);
    }
  }, [usuarioActual]);

  const manejarIniciarSesion = async (
    email: string,
    password: string,
    recordar: boolean
  ) => {
    const autenticado = await iniciarSesionERP(email, password, recordar);
    setUsuarioActual(autenticado);
    setInterfazActiva(
      'INICIO'
    );
    await recargarDatos(autenticado);
  };

  const manejarGuardarUsuario = async (input: FormularioUsuarioInput) => {
    if (!usuarioActual) {
      throw new Error('Debes iniciar sesión para administrar usuarios.');
    }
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

  const manejarCerrarSesion = async () => {
    await cerrarSesionERP();
    setUsuarioActual(null);
    setUsuarios([]);
    setBitacora([]);
    setAvisos([]);
    setInterfazActiva('CATALOGOS');
  };

  const cambiarAGerenteGeneral = () => {
    setInterfazActiva('INICIO');
  };

  if (!sesionCargada) {
    return <div className="min-h-screen bg-[#FFFDF7]" />;
  }

  if (!usuarioActual) {
    return (
      <div className="min-h-screen bg-[#FFFDF7] px-4">
        <IF01Ingreso onIniciarSesion={manejarIniciarSesion} />
      </div>
    );
  }

  const avisosDelUsuarioActual = filtrarAvisosParaUsuario(
    avisos,
    usuarioActual.roles,
    usuarioActual.id
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDF7] text-stone-900 pb-8">
      {/* Barra Superior con contador de Avisos (Regla 9) */}
      <TopBar
        usuarioActual={usuarioActual}
        interfazActiva={interfazActiva}
        onCambiarInterfaz={setInterfazActiva}
        avisosUsuario={avisosDelUsuarioActual}
        onMarcarAvisoLeido={manejarMarcarAvisoLeido}
        onCerrarSesion={manejarCerrarSesion}
        temaOscuro={temaOscuro}
        onCambiarTema={() => setTemaOscuro((actual) => !actual)}
        panelLateralAbierto={panelLateralAbierto}
        onCambiarPanelLateral={() => setPanelLateralAbierto((actual) => !actual)}
      />

      {/* Contenedor Principal */}
      <main
        className={`flex-1 w-full mx-auto px-4 sm:px-6 py-6 transition-[padding] duration-200 ${
          panelLateralAbierto ? 'lg:pl-[19rem]' : ''
        }`}
      >
        <EncabezadoPagina
          interfazActiva={interfazActiva}
        />

        {interfazActiva === 'INICIO' && (
          <InicioERP usuarioActual={usuarioActual} onIrAInterfaz={setInterfazActiva} />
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

        {interfazActiva === 'CATALOGOS' && (puedeVerVista('CATALOGOS', usuarioActual.roles) ? <Catalogos usuarioActual={usuarioActual} /> : <VistaAccesoDenegado />)}
        {interfazActiva === 'ACOPIO' && (puedeVerVista('ACOPIO', usuarioActual.roles) ? <Acopio usuarioActual={usuarioActual} /> : <VistaAccesoDenegado />)}
        {interfazActiva === 'PRODUCCION' && (puedeVerVista('PRODUCCION', usuarioActual.roles) ? <Produccion usuarioActual={usuarioActual} /> : <VistaAccesoDenegado />)}
        {interfazActiva === 'INVENTARIO' && (puedeVerVista('INVENTARIO', usuarioActual.roles) ? <Inventario usuarioActual={usuarioActual} /> : <VistaAccesoDenegado />)}
        {interfazActiva === 'COMERCIALIZACION' && (puedeVerVista('COMERCIALIZACION', usuarioActual.roles) ? <Comercializacion usuarioActual={usuarioActual} /> : <VistaAccesoDenegado />)}
        {interfazActiva === 'FINANZAS_COBRANZA' && (puedeVerVista('FINANZAS_COBRANZA', usuarioActual.roles) ? <FinanzasCobranza usuarioActual={usuarioActual} /> : <VistaAccesoDenegado />)}
        {interfazActiva === 'SUBPRODUCTOS_DESPACHOS' && (puedeVerVista('SUBPRODUCTOS_DESPACHOS', usuarioActual.roles) ? <SubproductosDespachos usuarioActual={usuarioActual} /> : <VistaAccesoDenegado />)}
        {interfazActiva === 'NOTIFICACIONES' && <Notificaciones usuarioActual={usuarioActual} />}
        {interfazActiva === 'REPORTES' && <Reportes usuarioActual={usuarioActual} />}

        {!['INICIO', 'IF-02', 'IF-03', 'MAPA-ROLES', 'CATALOGOS', 'ACOPIO', 'PRODUCCION', 'INVENTARIO', 'COMERCIALIZACION', 'FINANZAS_COBRANZA', 'SUBPRODUCTOS_DESPACHOS', 'NOTIFICACIONES', 'REPORTES'].includes(interfazActiva) && (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
            <h2 className="text-xl font-bold text-stone-900">Módulo en preparación</h2>
            <p className="mt-2 text-sm text-stone-600">
              Esta sección se habilitará con sus operaciones y datos reales de Supabase.
            </p>
          </div>
        )}
      </main>

      {/* Pie de página sobrio con resumen de supuestos técnicos de Etapa 1 */}
      <footer className="box-border w-full max-w-7xl min-w-0 mx-auto border-t border-stone-200/80 px-4 pt-5 pb-4 text-xs text-stone-500">
        <div className="flex min-w-0 flex-col items-center justify-between gap-3 text-center sm:flex-row sm:items-center sm:text-left">
          <p className="min-w-0 max-w-full break-words">
          ERP Ligero Molino Caral · Chongoyape, Lambayeque, Perú · Etapa 1
          </p>
          <button
            type="button"
            onClick={() => setModalSQLAbierto(true)}
            className="shrink-0 whitespace-nowrap font-semibold text-amber-800 hover:underline"
          >
            Ver migraciones SQL y README
          </button>
        </div>
      </footer>

      {/* Modal con los 6 bloques numerados de SQL y el README */}
      <SqlMigrationsModal
        abierto={modalSQLAbierto}
        onCerrar={() => setModalSQLAbierto(false)}
      />
    </div>
  );
}
