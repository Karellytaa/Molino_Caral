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
      rolesPermitidos: ['operario'],
      etapa: 2,
      habilitadaEtapa1: false,
      descripcionCorta: 'Recepción en balanza',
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
});

test('IF-01 e IF-02: validaciones de formularios rechazan datos inválidos', () => {
  assert.notEqual(validarFormularioIngreso('', '123456'), null);
  assert.notEqual(validarFormularioIngreso('correo-invalido', '123456'), null);
  assert.equal(validarFormularioIngreso('cmendoza@molinocaral.pe', 'caral2026'), null);

  // Usuario sin roles debe fallar (Regla 1)
  const errSinRol = validarFormularioUsuario({
    nombre_completo: 'Juan Pérez',
    dni: '45891234',
    email: 'jperez@molinocaral.pe',
    cargo: 'Operario',
    telefono: '979112233',
    activo: true,
    roles: [],
  });
  assert.notEqual(errSinRol, null);

  // DNI de menos de 8 dígitos debe fallar
  const errDni = validarFormularioUsuario({
    nombre_completo: 'Juan Pérez',
    dni: '1234',
    email: 'jperez@molinocaral.pe',
    cargo: 'Operario',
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
    cargo: 'Operario',
    telefono: '979112233',
    activo: true,
    roles: ['operario'],
  });
  assert.equal(ok, null);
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
