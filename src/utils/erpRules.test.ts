import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularCostoLoteCascara,
  filtrarAvisosParaUsuario,
  filtrarBitacora,
  filtrarInterfacesPorRoles,
  formatearFechaPeru,
  tienePermisoPorRoles,
  validarFormularioIngreso,
  validarFormularioUsuario,
} from './erpRules';
import type { AvisoSistema, DefinicionInterfaz, EntradaBitacora } from '../types/erp';
import {
  calcularReversionProduccion,
  puedeVerDatosPrivadosPerfil,
  proyectarPerfilPublico,
  validarCobro,
  validarProteccionGerenteGeneral,
  validarRolGarita,
  validarAsignacionesTicket,
  validarSalidaTicket,
} from './criticalRules';

test('Regla 5: cálculo de fanegas (146 kg) y costo de lote de cáscara', () => {
  // 100 sacos de 73 kg = 7300 kg = 50 fanegas. A S/ 210 por fanega => S/ 10,500.00
  const resultado = calcularCostoLoteCascara(7300, 210);
  assert.equal(resultado.sacosEquivalentes, 100);
  assert.equal(resultado.fanegas, 50);
  assert.equal(resultado.costoTotalSoles, 10500);
});

test('Regla 1 y 2: permisos por roles se suman correctamente', () => {
  const interfacesPrueba: DefinicionInterfaz[] = [
    {
      codigo: 'IF-02',
      nombre: 'Usuarios y roles',
      modulo: 'Seguridad y Auditoría',
      rolesPermitidos: ['gerente_general'],
      etapa: 1,
      habilitadaEtapa1: true,
      descripcionCorta: 'Administración de usuarios',
    },
    {
      codigo: 'IF-09',
      nombre: 'Recepción de cáscara',
      modulo: 'Acopio y Costos',
      rolesPermitidos: ['operario', 'gerente_acopio'],
      etapa: 2,
      habilitadaEtapa1: false,
      descripcionCorta: 'Recepción en balanza',
    },
    {
      codigo: 'IF-10',
      nombre: 'Cotización por Fanega',
      modulo: 'Acopio y Costos',
      rolesPermitidos: ['gerente_general'],
      etapa: 2,
      habilitadaEtapa1: false,
      descripcionCorta: 'Precio por fanega',
    },
    {
      codigo: 'IF-14',
      nombre: 'Bandeja de aprobación',
      modulo: 'Producción y Rendimiento',
      rolesPermitidos: ['gerente_operaciones'],
      etapa: 2,
      habilitadaEtapa1: false,
      descripcionCorta: 'Aprobar lotes',
    },
  ];

  // Un jefe de turno con 'operario' + 'gerente_operaciones' suma ambos accesos, pero no ve IF-02
  const visiblesJefeTurno = filtrarInterfacesPorRoles(interfacesPrueba, [
    'operario',
    'gerente_operaciones',
  ]);
  assert.equal(visiblesJefeTurno.length, 2);
  assert.deepEqual(
    visiblesJefeTurno.map((i) => i.codigo),
    ['IF-09', 'IF-14']
  );

  // Un operario solo no tiene permiso para IF-02
  assert.equal(tienePermisoPorRoles(['operario'], ['gerente_general']), false);
  assert.equal(
    tienePermisoPorRoles(['operario', 'gerente_general'], ['gerente_general']),
    true
  );
  const interfacesAcopio = filtrarInterfacesPorRoles(interfacesPrueba, ['gerente_acopio']);
  assert.deepEqual(interfacesAcopio.map((i) => i.codigo), ['IF-09']);
});

test('IF-01 e IF-02: validaciones de formularios rechazan datos inválidos', () => {
  assert.notEqual(validarFormularioIngreso('', '123456'), null);
  assert.notEqual(validarFormularioIngreso('correo-invalido', '123456'), null);
  assert.equal(validarFormularioIngreso('cmendoza@molinocaral.pe', 'caral2026'), null);

  // Un gerente debe tener rol ERP incluso si ya tiene un área asignada.
  const errGerenteSinRol = validarFormularioUsuario({
    nombre_completo: 'Juan Pérez',
    dni: '45891234',
    email: 'jperez@molinocaral.pe',
    cargo: 'Gerente de área',
    tipo_colaborador: 'GERENTE',
    areas_codigos: ['OPERACIONES'],
    telefono: '979112233',
    activo: true,
    roles: [],
    puede_gestionar_incidentes: true,
  });
  assert.notEqual(errGerenteSinRol, null);

  const empleadoSinRol = validarFormularioUsuario({
    nombre_completo: 'Juan Pérez',
    dni: '45891234',
    email: 'jperez@molinocaral.pe',
    password: 'caral2026',
    cargo: 'Empleado',
    tipo_colaborador: 'EMPLEADO',
    areas_codigos: ['OPERACIONES'],
    telefono: '979112233',
    activo: true,
    roles: [],
    puede_gestionar_incidentes: false,
  });
  assert.equal(empleadoSinRol, null);

  // DNI de menos de 8 dígitos debe fallar
  const errDni = validarFormularioUsuario({
    nombre_completo: 'Juan Pérez',
    dni: '1234',
    email: 'jperez@molinocaral.pe',
    cargo: 'Operario',
    tipo_colaborador: 'EMPLEADO',
    areas_codigos: ['OPERACIONES'],
    telefono: '979112233',
    activo: true,
    roles: ['operario'],
  });
  assert.notEqual(errDni, null);

  // Usuario válido pasa
  const ok = validarFormularioUsuario({
    nombre_completo: 'Juan Pérez',
    dni: '45891234',
    email: 'jperez@molinocaral.pe',
    password: 'caral2026',
    cargo: 'Operario',
    tipo_colaborador: 'EMPLEADO',
    areas_codigos: ['OPERACIONES'],
    telefono: '979112233',
    activo: true,
    roles: ['operario'],
  });
  assert.equal(ok, null);

  const empleadoConVariasAreas = validarFormularioUsuario({
    nombre_completo: 'Juan Pérez',
    dni: '45891234',
    email: 'jperez@molinocaral.pe',
    password: 'caral2026',
    cargo: 'Empleado',
    tipo_colaborador: 'EMPLEADO',
    areas_codigos: ['OPERACIONES', 'TI'],
    telefono: '979112233',
    activo: true,
    roles: ['operario'],
    puede_gestionar_incidentes: false,
  });
  assert.notEqual(empleadoConVariasAreas, null);

  const gerenteConAreas = validarFormularioUsuario({
    nombre_completo: 'Ana Pérez',
    dni: '45891235',
    email: 'aperez@molinocaral.pe',
    password: 'caral2026',
    cargo: 'Gerente de área',
    tipo_colaborador: 'GERENTE',
    areas_codigos: ['COMERCIAL', 'FINANZAS'],
    telefono: '979112233',
    activo: true,
    roles: ['gerente_comercial'],
    puede_gestionar_incidentes: true,
  });
  assert.equal(gerenteConAreas, null);
});

test('Regla 9 y 15: filtrado de avisos por rol y filtrado de bitácora', () => {
  const avisos: AvisoSistema[] = [
    {
      id: 'av-1',
      tipo: 'venta_generada',
      titulo: 'Pedido PED-2026-014 generado',
      mensaje: 'Venta por S/ 14,500.00',
      destinatario_rol: 'gerente_finanzas',
      canal: 'app',
      leido: false,
      fecha: '2026-11-01T15:00:00Z',
    },
    {
      id: 'av-2',
      tipo: 'fecha_anejado',
      titulo: 'Lote LP-2026-008 cumplió añejado',
      mensaje: 'Listo para despacho',
      destinatario_rol: 'gerente_general',
      canal: 'app',
      leido: false,
      fecha: '2026-11-01T16:00:00Z',
    },
  ];

  assert.equal(filtrarAvisosParaUsuario(avisos, ['gerente_finanzas']).length, 1);
  assert.equal(
    filtrarAvisosParaUsuario(avisos, ['gerente_finanzas', 'gerente_general']).length,
    2
  );

  const bitacora: EntradaBitacora[] = [
    {
      id: 1,
      usuario_id: 'u-1',
      usuario_nombre: 'Carlos Mendoza',
      accion: 'UPDATE',
      tabla: 'usuario_roles',
      registro_id: 'usr-02',
      fecha: '2026-11-01T15:30:00Z',
      valor_anterior: { roles: ['operario'] },
      valor_nuevo: { roles: ['operario', 'gerente_operaciones'] },
    },
  ];

  assert.equal(
    filtrarBitacora(bitacora, { tabla: 'usuario_roles', accion: 'TODAS', busqueda: '' })
      .length,
    1
  );
  assert.equal(
    filtrarBitacora(bitacora, { tabla: 'pedidos', accion: 'TODAS', busqueda: '' }).length,
    0
  );
  assert.match(formatearFechaPeru('2026-11-01T15:30:00Z', false), /^\d{2}\/\d{2}\/\d{4}$/);
});

test('RF-07: los datos privados solo son visibles para el propio usuario o Gerencia General', () => {
  const perfil = {
    id: 'perfil-2',
    email: 'privado@molino.pe',
    dni: '12345678',
    telefono: '999999999',
    nombre_completo: 'Colaborador',
    cargo: 'Operario',
    activo: true,
  };
  assert.equal(puedeVerDatosPrivadosPerfil('perfil-1', ['operario'], perfil.id), false);
  assert.equal(puedeVerDatosPrivadosPerfil('perfil-1', ['gerente_general'], perfil.id), true);
  assert.deepEqual(Object.keys(proyectarPerfilPublico(perfil)).sort(), [
    'activo',
    'cargo',
    'id',
    'nombre_completo',
  ]);
});

test('RF-30: la reversión suma consumos una sola vez y solo parte de PENDIENTE', () => {
  assert.equal(calcularReversionProduccion('PENDIENTE', [100, 25.5]), 125.5);
  assert.equal(calcularReversionProduccion('RECHAZADO', [100, 25.5]), 0);
});

test('RF-06: protege la propia cuenta y al último Gerente General activo', () => {
  assert.notEqual(
    validarProteccionGerenteGeneral({
      actorId: 'gg-1',
      objetivoId: 'gg-1',
      objetivoEsGerente: true,
      objetivoActivo: true,
      gerentesActivosRestantes: 1,
      nuevoActivo: false,
      nuevoEsGerente: true,
    }),
    null
  );
  assert.notEqual(
    validarProteccionGerenteGeneral({
      actorId: 'gg-2',
      objetivoId: 'gg-1',
      objetivoEsGerente: true,
      objetivoActivo: true,
      gerentesActivosRestantes: 0,
      nuevoActivo: true,
      nuevoEsGerente: false,
    }),
    null
  );
});

test('RF-46: un pedido anulado o un cobro fuera de saldo es rechazado', () => {
  assert.notEqual(validarCobro('ANULADO', 100, 50, 'REC-1'), null);
  assert.notEqual(validarCobro('REGISTRADO', 100, 101, 'REC-1'), null);
  assert.equal(validarCobro('REGISTRADO', 100, 100, 'REC-1'), null);
});

test('RF-54: un ticket no puede salir sin pago, dos veces ni por su cajero', () => {
  assert.notEqual(validarRolGarita(['gerente_finanzas']), null);
  assert.equal(validarRolGarita(['operario']), null);
  assert.notEqual(
    validarSalidaTicket({ pagado: false, salida_validada: false, cajero_id: 'caja-1' }, 'garita-1'),
    null
  );
  assert.notEqual(
    validarSalidaTicket({ pagado: true, salida_validada: true, cajero_id: 'caja-1' }, 'garita-1'),
    null
  );
  assert.notEqual(
    validarSalidaTicket({ pagado: true, salida_validada: false, cajero_id: 'caja-1' }, 'caja-1'),
    null
  );
  assert.equal(
    validarSalidaTicket({ pagado: true, salida_validada: false, cajero_id: 'caja-1' }, 'garita-1'),
    null
  );
});

test('RF-50: las asignaciones de un ticket cubren exactamente uno o varios lotes', () => {
  assert.equal(
    validarAsignacionesTicket(30, [
      { kg: 10, kgDisponible: 20 },
      { kg: 20, kgDisponible: 30 },
    ]),
    null
  );
  assert.notEqual(
    validarAsignacionesTicket(30, [{ kg: 31, kgDisponible: 30 }]),
    null
  );
  assert.notEqual(
    validarAsignacionesTicket(30, [{ kg: 10, kgDisponible: 30 }]),
    null
  );
});
