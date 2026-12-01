import React, { useEffect, useState } from 'react';

import type { PerfilUsuario } from '../types/erp';

import type {
  PrevisualizacionPlanilla,
  ContratoPlanilla
} from '../types/planillas';

import { CAMPOS_PARAMETROS } from '../types/planillaAutomatica';
import type { ResumenConceptosMes } from '../types/planillasExtra';
import { conceptosDelMes } from '../lib/planillasExtra';
import { Alerta, AvisoFlotante, Encabezado, Etiqueta, Modal, Tarjeta, Vacio, useDialogos } from './planillaComponentes';
import { boton as btnP, campo as campoN, panel as panelN, secundario as secN } from './planillaUi';

import type {
  ConfiguracionMes,
  ParametrosMes,
  ClaveParametro,
  EntradaAuto,
  ResultadoAuto
} from '../types/planillaAutomatica';

import {
  listarBorradoresMensuales,
  listarPlanillas,
  listarAsistenciaMensual,
  listarLiquidaciones
} from '../lib/planillas';

import {
  obtenerParametrosMes,
  obtenerParametrosAnteriores,
  guardarParametrosMes,
  procesarAutomatico
} from '../lib/planillaAutomatica';

import { formatearSoles } from '../utils/erpRules';

// =====================================================
// ESTILOS
// =====================================================

const panel = panelN;
const campo = campoN;
const boton = btnP;
const secundario = secN;

// =====================================================
// FUNCIONES AUXILIARES
// =====================================================

const hoy = () =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Lima'
  }).format(new Date());

const actual = () => hoy().slice(0, 7);

const soles = (n: number) =>
  formatearSoles(Number(n));

const msg = (e: unknown) =>
  e instanceof Error
    ? e.message
    : 'No se pudo completar la operación.';

const defaults: Record<ClaveParametro, string> = {
  onp: '13',
  afp: '10',
  essalud: '9',
  seguro: '',
  Habitat: '',
  Integra: '',
  Prima: '',
  Profuturo: '',
  tope_seguro: '',
  minimo_essalud: '1230',
  asignacion: '123',
  // D.S. 015-2026-TR: RMV S/ 1,230 desde el 01/10/2026. UIT 2026: S/ 5,500.
  rmv: '1230',
  uit: '5500'
};

// =====================================================
// CAMPOS DE CÁLCULO
// =====================================================

const numericos = [
  ['dias', 'Días remunerables antes de faltas'],
  ['horas', 'Jornada diaria'],
  ['bonos', 'Bonificaciones'],
  ['familiar', 'Asignación familiar'],
  ['adicional_ordinario', 'Adicional para valor hora'],
  ['renta', 'Retención de quinta categoría'],
  ['otros', 'Otros descuentos'],
  ['aportes', 'Otros aportes']
] as const;

type Form = Record<
  typeof numericos[number][0],
  string
> & {
  modalidad: EntradaAuto['modalidad'] | '';
  verificado: boolean;
};

// Permite utilizar los datos del horario incorporados
// mediante la migración de marcación automática.

type ContratoConfigurado = ContratoPlanilla & {
  horario_minutos?: number | null;
  modalidad_afp?: 'FLUJO' | 'SALDO' | null;
};

// =====================================================
// COMPONENTE PRINCIPAL
// =====================================================

export function PlanillaAutomatica({
  usuarioActual
}: {
  usuarioActual: PerfilUsuario;
}) {

  const permitido =
    usuarioActual.activo &&
    usuarioActual.roles.some(
      r =>
        r === 'gerente_general' ||
        r === 'gerente_finanzas'
    );

  // ===================================================
  // ESTADOS
  // ===================================================

  const [mes, setMes] = useState(actual);

  const [cfg, setCfg] =
    useState<ConfiguracionMes | null>(null);

  const [tasas, setTasas] =
    useState(defaults);

  const [fuente, setFuente] =
    useState('');

  const [confirmarCfg, setConfirmarCfg] =
    useState(false);

  const [editarCfg, setEditarCfg] =
    useState(false);

  const [filas, setFilas] =
    useState<PrevisualizacionPlanilla[]>([]);

  const [contratos, setContratos] =
    useState<ContratoConfigurado[]>([]);

  const [jornadas, setJornadas] =
    useState<Record<string, number[]>>({});

  const [estados, setEstados] =
    useState<Record<string, string>>({});

  const [anteriores, setAnteriores] =
    useState<Record<string, Partial<EntradaAuto>>>({});

  const [seleccion, setSeleccion] =
    useState('');

  const [form, setForm] =
    useState<Form | null>(null);

  const [resultado, setResultado] =
    useState<ResultadoAuto | null>(null);

  // Conceptos del mes (ingresos, descuentos, quinta y seguros) del trabajador seleccionado.
  const [conceptosSel, setConceptosSel] =
    useState<ResumenConceptosMes | null>(null);

  const [modalCfg, setModalCfg] =
    useState(false);

  const { dialogos, confirmar } = useDialogos();

  const [ocupado, setOcupado] =
    useState(false);

  const [cargando, setCargando] =
    useState(true);

  const [error, setError] =
    useState('');

  const [mensaje, setMensaje] =
    useState('');

  // ===================================================
  // CARGAR INFORMACIÓN AUTOMÁTICAMENTE
  // ===================================================

  async function cargar() {

    setCargando(true);
    setError('');
    setForm(null);
    setSeleccion('');
    setResultado(null);
    setCfg(null);
    setFilas([]);
    setConfirmarCfg(false);
    setEditarCfg(false);

    try {

      const [config, d, p, a] =
        await Promise.all([
          obtenerParametrosMes(mes),
          listarBorradoresMensuales(mes),
          listarPlanillas(),
          listarAsistenciaMensual(mes)
        ]);

      const liquidaciones =
        await listarLiquidaciones(
          d.borradores.map(x => x.id)
        );

      const referencia =
        config ||
        await obtenerParametrosAnteriores(mes);

      setCfg(config);

      setTasas(
        referencia
          ? Object.fromEntries(
              CAMPOS_PARAMETROS.map(([k]) => [
                k,
                String(referencia.parametros[k] ?? defaults[k])
              ])
            ) as typeof defaults
          : { ...defaults }
      );

      setFuente(config?.fuente || '');
      setEditarCfg(!config || config.parametros.rmv == null || config.parametros.uit == null);

      setFilas(d.fuentes);
      setContratos(p.contratos);

      // Recuperar jornadas programadas.

      const mapa: Record<string, number[]> = {};

      for (const jornada of a.asistencias) {

        if (
          jornada.tipo_dia === 'LABORABLE' &&
          jornada.minutos_programados > 0
        ) {

          (
            mapa[jornada.contrato_id] ??= []
          ).push(
            jornada.minutos_programados / 60
          );

        }

      }

      setJornadas(mapa);

      // Recuperar estados y cálculos anteriores.

      const nuevosEstados: Record<string, string> = {};

      const entradasAnteriores:
        Record<string, Partial<EntradaAuto>> = {};

      for (const fila of d.fuentes) {

        const borrador = d.borradores.find(
          x => x.contrato_id === fila.contrato_id
        );

        const liquidacion = liquidaciones.find(
          x => x.detalle_id === borrador?.id
        );

        if (!borrador) {

          nuevosEstados[fila.contrato_id] =
            'Por calcular';

          continue;

        }

        if (liquidacion) {

          const parametros =
            liquidacion.parametros as unknown as {
              entrada_auto?: Partial<EntradaAuto>;
              parametros_mes_actualizado_en?: string;
            };

          if (parametros.entrada_auto) {

            entradasAnteriores[fila.contrato_id] =
              parametros.entrada_auto;

          }

          if (
            borrador.fuente.huella !==
            fila.fuente.huella
          ) {

            nuevosEstados[fila.contrato_id] =
              'Actualizar datos';

          } else if (
            liquidacion.borrador_actualizado_en !==
            borrador.actualizado_en
          ) {

            nuevosEstados[fila.contrato_id] =
              'Pendiente de cálculo';

          } else if (
            parametros.parametros_mes_actualizado_en &&
            parametros.parametros_mes_actualizado_en !==
              config?.actualizado_en
          ) {

            nuevosEstados[fila.contrato_id] =
              'Actualizar tasas';

          } else {

            nuevosEstados[fila.contrato_id] =
              'Calculada provisional';

          }

        } else {

          nuevosEstados[fila.contrato_id] =
            borrador.fuente.huella === fila.fuente.huella
              ? 'Pendiente de cálculo'
              : 'Actualizar datos';

        }

      }

      setEstados(nuevosEstados);
      setAnteriores(entradasAnteriores);

    } catch (e) {

      setError(msg(e));

    } finally {

      setCargando(false);

    }

  }

  useEffect(() => {

    if (permitido && mes) {
      void cargar();
    }

  }, [mes, usuarioActual.id, permitido]);

  const f = filas.find(
    x => x.contrato_id === seleccion
  );

  // ===================================================
  // SELECCIONAR TRABAJADOR
  // ===================================================

  function abrir(x: PrevisualizacionPlanilla) {

    setSeleccion(x.contrato_id);
    setResultado(null);
    setConceptosSel(null);
    void conceptosDelMes(mes, x.contrato_id)
      .then(setConceptosSel)
      .catch(() => setConceptosSel(null));
    setMensaje('');
    setError('');

    const contrato = contratos.find(
      c => c.id === x.contrato_id
    );

    const anterior =
      anteriores[x.contrato_id];

    // CALCULAR DÍAS DEL PERIODO CONTRACTUAL

    const diasDelMes = new Date(
      Number(mes.slice(0, 4)),
      Number(mes.slice(5)),
      0
    ).getDate();

    const mesCompleto =
      x.fuente.inicio === `${mes}-01` &&
      x.fuente.dias_calendario === diasDelMes;

    const dias = mesCompleto
      ? 30
      : Math.min(30, x.fuente.dias_calendario);

    // RECUPERAR JORNADA LABORAL

    const horasRegistradas = [
      ...new Set(
        jornadas[x.contrato_id] || []
      )
    ];

    let horas = '';

    if (horasRegistradas.length === 1) {

      horas = String(
        Number(horasRegistradas[0].toFixed(4))
      );

    } else if (
      horasRegistradas.length === 0 &&
      contrato?.horario_minutos
    ) {

      horas = String(
        Number(
          (contrato.horario_minutos / 60)
            .toFixed(4)
        )
      );

    }

    // ASIGNACIÓN FAMILIAR

    const familiar =
      x.fuente.asignacion_familiar && cfg
        ? String(cfg.parametros.asignacion)
        : '0';

    // RECUPERAR MODALIDAD AFP

    let modalidad: Form['modalidad'] = '';

    if (x.fuente.regimen_pensionario === 'ONP') {

      modalidad = 'NO_APLICA';

    } else if (
      x.fuente.regimen_pensionario === 'AFP'
    ) {

      modalidad =
        contrato?.modalidad_afp ||
        (
          anterior?.modalidad === 'FLUJO' ||
          anterior?.modalidad === 'SALDO'
            ? anterior.modalidad
            : ''
        );

    }

    // COMPLETAR FORMULARIO AUTOMÁTICAMENTE

    setForm({

      dias: String(dias),

      horas,

      bonos: String(anterior?.bonos ?? 0),

      familiar,

      adicional_ordinario: String(
        anterior?.adicional_ordinario != null
          ? Math.max(
              0,
              anterior.adicional_ordinario -
              (anterior.familiar ?? 0) +
              Number(familiar)
            )
          : Number(familiar)
      ),

      renta: String(anterior?.renta ?? 0),

      otros: String(anterior?.otros ?? 0),

      aportes: String(anterior?.aportes ?? 0),

      modalidad,

      verificado: false

    });

  }

  // ===================================================
  // GUARDAR PARÁMETROS DEL MES
  // ===================================================

  async function guardarCfg(e: React.FormEvent) {

    e.preventDefault();

    if (
      !confirmarCfg ||
      ocupado ||
      !fuente.trim() ||
      CAMPOS_PARAMETROS.some(
        ([k]) =>
          !tasas[k].trim() ||
          !Number.isFinite(Number(tasas[k])) ||
          Number(tasas[k]) < 0
      )
    ) {
      return;
    }

    setOcupado(true);
    setError('');
    setMensaje('');

    try {

      const parametros = Object.fromEntries(
        CAMPOS_PARAMETROS.map(([k]) => [
          k,
          Number(tasas[k])
        ])
      ) as ParametrosMes;

      await guardarParametrosMes(
        mes,
        parametros,
        fuente
      );

      await cargar();

      setModalCfg(false);

      setMensaje(
        'Parámetros del periodo guardados correctamente.'
      );

    } catch (e) {

      setError(msg(e));

    } finally {

      setOcupado(false);

    }

  }

  // ===================================================
  // MODIFICACIONES EXCEPCIONALES
  // ===================================================

  function cambiar(
    k: keyof Form,
    v: string | boolean
  ) {

    setForm(old =>
      old
        ? {
            ...old,
            [k]: v,
            ...(k === 'verificado'
              ? {}
              : { verificado: false })
          }
        : null
    );

    setResultado(null);

  }

  // ===================================================
  // VALIDACIONES
  // ===================================================

  const jornadaVariable =
    seleccion !== '' &&
    new Set(jornadas[seleccion] || []).size > 1;

  const regimenCompatible =
    !!f &&
    (f.fuente.regimen_laboral === 'GENERAL' || f.fuente.regimen_laboral === 'PEQUENA_EMPRESA') &&
    (
      f.fuente.regimen_pensionario === 'AFP' ||
      f.fuente.regimen_pensionario === 'ONP'
    );

  const completo =
    !!form &&
    !!cfg &&
    !editarCfg &&
    !!form.modalidad &&
    form.verificado &&
    regimenCompatible &&
    !jornadaVariable &&
    Number(form.horas) > 0 &&
    Number(form.horas) <= 24 &&
    Number(form.dias) <= 30 &&
    numericos.every(
      ([k]) => /^\d+(\.\d{1,4})?$/.test(form[k])
    );

  // ===================================================
  // GENERACIÓN AUTOMÁTICA DE PLANILLA
  // ===================================================

  async function generarPlanilla() {

    if (
      !form ||
      !f ||
      !completo ||
      ocupado
    ) {
      return;
    }

    setOcupado(true);
    setError('');
    setMensaje('');
    setResultado(null);

    try {

      const entrada = {

        ...Object.fromEntries(
          numericos.map(([k]) => [
            k,
            Number(form[k])
          ])
        ),

        modalidad: form.modalidad,

        verificado: form.verificado

      } as EntradaAuto;

      // PASO 1: CALCULAR IMPORTES EN SUPABASE

      const calculo =
        await procesarAutomatico(
          mes,
          f.contrato_id,
          entrada,
          false,
          null
        );

      // Evitar reemplazos accidentales.

      if (
        calculo.existente &&
        !(await confirmar({
          titulo: 'Actualizar cálculo',
          descripcion: 'Ya existe un cálculo de este mes para el trabajador. ¿Deseas reemplazarlo?',
          textoConfirmar: 'Actualizar'
        }))
      ) {
        return;
      }

      // PASO 2: GUARDAR AUTOMÁTICAMENTE

      const guardado =
        await procesarAutomatico(
          mes,
          f.contrato_id,
          entrada,
          true,
          calculo.huella
        );

      // PASO 3: ACTUALIZAR INFORMACIÓN

      await cargar();

      setResultado(guardado);

      setMensaje(
        `Planilla provisional de ${f.nombre} ` +
        `generada correctamente.`
      );

    } catch (e) {

      setError(msg(e));

    } finally {

      setOcupado(false);

    }

  }

  // ===================================================
  // ACCESO
  // ===================================================

  if (!permitido) {

    return (
      <div className={panel}>
        Acceso no autorizado.
      </div>
    );

  }

  // ===================================================
  // INTERFAZ
  // ===================================================

  const tonoEstado = (e?: string): 'verde' | 'dorado' | 'rojo' | 'gris' => e === 'Calculada provisional' ? 'verde' : e?.startsWith('Actualizar') ? 'rojo' : e ? 'dorado' : 'gris';
  const chips: [string, string][] = cfg ? [
    ['ONP', `${cfg.parametros.onp} %`], ['AFP fondo', `${cfg.parametros.afp} %`], ['Prima AFP', `${cfg.parametros.seguro} %`], ['EsSalud', `${cfg.parametros.essalud} %`],
    ['RMV', cfg.parametros.rmv != null ? soles(cfg.parametros.rmv) : 'Falta'], ['UIT', cfg.parametros.uit != null ? soles(cfg.parametros.uit) : 'Falta'],
    ['Asignación familiar', soles(cfg.parametros.asignacion)], ['Tope asegurable AFP', soles(cfg.parametros.tope_seguro)],
  ] : [];
  const cerrarCalculo = () => { setSeleccion(''); setForm(null); setResultado(null); setConceptosSel(null); };

  return (

    <div className="space-y-5">

      <Encabezado
        titulo="Generar planilla"
        descripcion="Paso 2: confirma los parámetros del mes y calcula la planilla de cada trabajador. El cálculo usa la asistencia, el contrato y los ingresos y descuentos del mes."
        acciones={<>
          <label className="text-sm font-medium text-stone-700">Periodo
            <input className={campo} type="month" max={actual()} value={mes} disabled={ocupado || cargando}
              onChange={e => { if (e.target.value) { setMes(e.target.value); setMensaje(''); } }} />
          </label>
          <button className={secundario + ' self-end'} disabled={cargando || ocupado} onClick={() => void cargar()}>Actualizar</button>
        </>}
      />

      {error && <Alerta tono="error" onCerrar={() => setError('')}>{error}</Alerta>}
      <AvisoFlotante mensaje={mensaje} onCerrar={() => setMensaje('')} />

      <Tarjeta
        titulo="Parámetros del mes"
        descripcion={cfg && !editarCfg ? `Fuente: ${cfg.fuente}` : 'Tasas de aportes, RMV y UIT vigentes del periodo.'}
        acciones={cfg && !editarCfg ? <button className={secundario} disabled={ocupado || cargando} onClick={() => { setEditarCfg(true); setModalCfg(true); cerrarCalculo(); }}>Editar parámetros</button> : undefined}
      >
        {cargando ? <p className="text-sm text-stone-500">Cargando parámetros...</p>
          : cfg && !editarCfg ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{chips.map(([k, v]) => <div key={k} className="rounded-xl bg-stone-50 px-3 py-2"><p className="text-xs text-stone-500">{k}</p><p className="font-semibold text-stone-900">{v}</p></div>)}</div>
          : <Alerta tono="aviso" titulo="Configura los parámetros del mes">Antes de calcular, confirma las tasas de ONP/AFP, EsSalud, la RMV y la UIT. Los valores vienen precargados.
              <div className="mt-3"><button className={boton} onClick={() => setModalCfg(true)}>Configurar parámetros</button></div></Alerta>}
      </Tarjeta>

      <Modal abierto={modalCfg} ancho="xl" titulo={`Parámetros de ${mes}`} descripcion="Verifica los valores con las tasas vigentes (SBS para AFP; D.S. 015-2026-TR para la RMV)."
        onCerrar={() => { setModalCfg(false); if (cfg) setEditarCfg(false); }}>
          <form
            className="space-y-4"
            onSubmit={guardarCfg}
          >

            <p className="text-sm text-stone-500">
              Verifica los valores precargados con
              las tasas vigentes del periodo.
            </p>

            <div className="grid gap-3 sm:grid-cols-3">

              {CAMPOS_PARAMETROS.map(([k, titulo]) => (

                <label
                  key={k}
                  className="text-sm"
                >

                  {titulo}

                  <input
                    required
                    className={campo}
                    type="number"
                    min="0"
                    step="0.0001"
                    value={tasas[k]}
                    disabled={ocupado}
                    onChange={e => {

                      setTasas(old => ({
                        ...old,
                        [k]: e.target.value
                      }));

                      setConfirmarCfg(false);

                    }}
                  />

                </label>

              ))}

            </div>

            <label className="block text-sm">

              Fuente oficial consultada

              <input
                required
                maxLength={300}
                className={campo}
                value={fuente}
                disabled={ocupado}
                onChange={e => {

                  setFuente(e.target.value);
                  setConfirmarCfg(false);

                }}
              />

            </label>

            <label className="flex gap-2 text-sm">

              <input
                type="checkbox"
                checked={confirmarCfg}
                disabled={ocupado}
                onChange={e =>
                  setConfirmarCfg(e.target.checked)
                }
              />

              Confirmo la vigencia de los parámetros.

            </label>

            <button
              className={boton}
              disabled={
                ocupado ||
                !confirmarCfg ||
                !fuente.trim() ||
                CAMPOS_PARAMETROS.some(
                  ([k]) => !tasas[k].trim()
                )
              }
            >
              Guardar configuración
            </button>

          </form>
      </Modal>

      <Tarjeta titulo="Trabajadores del periodo" descripcion="Elige un trabajador para calcular o revisar su planilla.">
        {cargando ? <p className="text-sm text-stone-500">Cargando trabajadores...</p>
          : !filas.length ? <Vacio titulo="No hay contratos en este periodo" texto="Registra los contratos en Personal y contratos." />
          : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{filas.map(x => (
            <div key={x.contrato_id} className="flex min-w-0 flex-col rounded-2xl border border-stone-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0"><p className="truncate font-semibold">{x.nombre}</p>
                  <p className="text-xs text-stone-500">{soles(x.fuente.sueldo_basico)} · {x.fuente.regimen_pensionario}{x.fuente.afp ? ' ' + x.fuente.afp : ''}</p></div>
                <Etiqueta tono={tonoEstado(estados[x.contrato_id])}>{estados[x.contrato_id] || '—'}</Etiqueta>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-lg bg-stone-50 p-1.5"><p className="text-stone-500">Presentes</p><p className="font-bold">{x.fuente.presentes}</p></div>
                <div className="rounded-lg bg-stone-50 p-1.5"><p className="text-stone-500">Faltas</p><p className="font-bold">{x.fuente.ausentes}</p></div>
                <div className="rounded-lg bg-stone-50 p-1.5"><p className="text-stone-500">H. extra</p><p className="font-bold">{(x.fuente.minutos_extra_aprobados / 60).toFixed(1)}</p></div>
              </div>
              <button className={(estados[x.contrato_id] === 'Calculada provisional' ? secundario : boton) + ' mt-3 w-full'} disabled={ocupado || !cfg || editarCfg} onClick={() => abrir(x)}>
                {estados[x.contrato_id] === 'Calculada provisional' ? 'Recalcular' : 'Calcular planilla'}
              </button>
            </div>
          ))}</div>}
        {!cargando && (!cfg || editarCfg) && filas.length > 0 && <p className="mt-3 text-xs text-amber-700">Configura primero los parámetros del mes para habilitar el cálculo.</p>}
      </Tarjeta>

      <Modal abierto={!!(f && form && cfg) || !!resultado} ancho="2xl" titulo={resultado ? 'Planilla generada' : f ? `Planilla de ${f.nombre}` : ''}
        descripcion={f ? `${f.fuente.inicio} al ${f.fuente.fin}` : undefined} onCerrar={cerrarCalculo}>

      {/* INFORMACIÓN AUTOMÁTICA */}

      {f && form && cfg && !resultado && (

        <div>

          <p className="mb-3 text-sm font-bold text-[#197348]">Datos del periodo</p>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">

            {[
              [
                'Sueldo contractual',
                soles(f.fuente.sueldo_basico)
              ],
              [
                'Días remunerables sugeridos',
                form.dias
              ],
              [
                'Jornada diaria',
                form.horas
                  ? `${form.horas} horas`
                  : 'Sin configurar'
              ],
              [
                'Asistencias registradas',
                f.fuente.presentes
              ],
              [
                'Ausencias registradas',
                f.fuente.ausentes
              ],
              [
                'Horas trabajadas',
                (
                  f.fuente.minutos_trabajados / 60
                ).toFixed(2) + ' h'
              ],
              [
                'Horas extras aprobadas',
                (
                  f.fuente.minutos_extra_aprobados / 60
                ).toFixed(2) + ' h'
              ],
              [
                'Tardanzas',
                f.fuente.minutos_tardanza + ' min'
              ],
              [
                'Asignación familiar',
                soles(Number(form.familiar))
              ],
              [
                'Régimen pensionario',
                f.fuente.regimen_pensionario
              ],
              [
                'Modalidad AFP',
                form.modalidad === 'NO_APLICA'
                  ? 'No aplica'
                  : form.modalidad || 'Pendiente'
              ],
              [
                'Incidencias pendientes',
                f.fuente.pendientes
              ]

            ].map(([titulo, valor]) => (

              <div
                key={titulo}
                className="rounded-xl border border-stone-200 bg-stone-50 p-4"
              >

                <p className="text-xs text-stone-500">
                  {titulo}
                </p>

                <strong className="mt-1 block text-lg">
                  {valor}
                </strong>

              </div>

            ))}

          </div>

          {/* DATOS FALTANTES */}

          {!form.horas && !jornadaVariable && (

            <label className="mt-4 block text-sm">

              Configurar jornada diaria (horas)

              <input
                className={campo}
                type="number"
                min="0.01"
                max="24"
                step="0.0001"
                value={form.horas}
                disabled={ocupado}
                onChange={e =>
                  cambiar('horas', e.target.value)
                }
              />

            </label>

          )}

          {f.fuente.regimen_pensionario === 'AFP' &&
            !form.modalidad && (

            <label className="mt-4 block text-sm">

              Modalidad AFP pendiente

              <select
                className={campo}
                value={form.modalidad}
                disabled={ocupado}
                onChange={e =>
                  cambiar('modalidad', e.target.value)
                }
              >

                <option value="">
                  Seleccionar modalidad real
                </option>

                <option value="FLUJO">
                  Comisión sobre flujo
                </option>

                <option value="SALDO">
                  Comisión sobre saldo
                </option>

              </select>

            </label>

          )}

          {/* ALERTAS IMPORTANTES */}

          {!regimenCompatible && (

            <p className="mt-4 text-sm text-amber-700">
              Este régimen requiere revisión manual.
            </p>

          )}

          {jornadaVariable && (

            <p className="mt-4 text-sm text-amber-700">
              Se detectaron jornadas diferentes.
              Utiliza la revisión manual.
            </p>

          )}

          {f.fuente.fin >= hoy() && (

            <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
              Periodo en curso. El cálculo será
              una proyección provisional.
            </p>

          )}

          {conceptosSel && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
              <p className="font-semibold">Conceptos registrados del mes</p>
              <p>
                Ingresos: {soles(conceptosSel.ingresos)} · Descuentos: {soles(conceptosSel.descuentos)}
                {' '}(adelantos {soles(conceptosSel.adelantos)}, préstamos {soles(conceptosSel.prestamos)}, retención judicial {soles(conceptosSel.retencion_judicial)})
                {' '}· Quinta categoría: {soles(conceptosSel.quinta)} · Vida Ley y SCTR: {soles(conceptosSel.aportes_empleador)}
              </p>
              <button
                type="button"
                className="mt-2 rounded-xl bg-[#197348] px-3 py-1.5 text-xs font-semibold text-white"
                onClick={() =>
                  setForm(old => old ? {
                    ...old,
                    bonos: String(conceptosSel.ingresos),
                    otros: String(conceptosSel.descuentos),
                    renta: String(conceptosSel.quinta),
                    aportes: String(conceptosSel.aportes_empleador),
                    verificado: false
                  } : old)
                }
              >
                Usar conceptos del mes
              </button>
            </div>
          )}

          {/* CAMPOS EXCEPCIONALES */}

          <details className="mt-5 rounded-xl border border-stone-200 p-4">

            <summary className="cursor-pointer text-sm font-semibold">
              Ajustes adicionales
            </summary>

            <p className="mt-2 text-xs text-stone-500">
              Modifica estos valores únicamente
              cuando corresponda.
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">

              {numericos.map(([k, titulo]) => (

                <label
                  key={k}
                  className="text-sm"
                >

                  {titulo}

                  <input
                    className={campo}
                    type="number"
                    min="0"
                    step={
                      k === 'dias' || k === 'horas'
                        ? '0.0001'
                        : '0.01'
                    }
                    value={form[k]}
                    disabled={ocupado}
                    onChange={e =>
                      cambiar(k, e.target.value)
                    }
                  />

                </label>

              ))}

              {f.fuente.regimen_pensionario === 'AFP' && (

                <label className="text-sm">

                  Modalidad AFP

                  <select
                    className={campo}
                    value={form.modalidad}
                    disabled={ocupado}
                    onChange={e =>
                      cambiar('modalidad', e.target.value)
                    }
                  >

                    <option value="">
                      Seleccionar
                    </option>

                    <option value="FLUJO">
                      Flujo
                    </option>

                    <option value="SALDO">
                      Saldo
                    </option>

                  </select>

                </label>

              )}

            </div>

          </details>

          {/* RESUMEN DE CONCEPTOS ADICIONALES */}

          <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">

            <p>
              Bonificaciones: {soles(Number(form.bonos))}
            </p>

            <p>
              Quinta categoría: {soles(Number(form.renta))}
            </p>

            <p>
              Otros descuentos: {soles(Number(form.otros))}
            </p>

            <p>
              Otros aportes: {soles(Number(form.aportes))}
            </p>

            <p>
              Adicional para valor hora:
              {' '}{soles(Number(form.adicional_ordinario))}
            </p>

          </div>

          {/* CONFIRMACIÓN */}

          <label className="mt-5 flex items-start gap-2 text-sm">

            <input
              type="checkbox"
              checked={form.verificado}
              disabled={ocupado}
              onChange={e =>
                cambiar('verificado', e.target.checked)
              }
            />

            Confirmo los días, jornada, asistencia,
            bases afectas y conceptos adicionales,
            incluida quinta categoría. No hay
            excepciones que requieran revisión manual.

          </label>

          {/* BOTÓN PRINCIPAL */}

          <button
            type="button"
            className={`${boton} mt-4 w-full sm:w-auto`}
            disabled={!completo || ocupado}
            onClick={() => void generarPlanilla()}
          >

            {ocupado
              ? 'Procesando planilla...'
              : 'Generar planilla'}

          </button>

        </div>

      )}

      {/* RESULTADOS */}

      {resultado && (

        <div>

          <h3 className="text-lg font-bold">
            Planilla generada
          </h3>

          <p className="text-sm text-stone-500">
            Cálculo provisional. Pendiente de
            aprobación y pago.
          </p>

          <div className="my-5 grid gap-4 sm:grid-cols-3">

            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">

              <p className="text-sm text-emerald-700">
                Sueldo neto provisional
              </p>

              <h2 className="text-2xl font-bold text-emerald-800">
                {soles(resultado.neto)}
              </h2>

            </div>

            <div className="rounded-xl border border-stone-200 p-5">

              <p className="text-sm text-stone-500">
                Total de ingresos
              </p>

              <h2 className="text-2xl font-bold">
                {soles(
                  resultado.basico +
                  resultado.extra +
                  resultado.bonificaciones
                )}
              </h2>

            </div>

            <div className="rounded-xl border border-stone-200 p-5">

              <p className="text-sm text-stone-500">
                Costo empresarial parcial
              </p>

              <h2 className="text-2xl font-bold">
                {soles(resultado.costo)}
              </h2>

            </div>

          </div>

          <div className="grid gap-3 sm:grid-cols-3">

            {([
              ['Sueldo básico', resultado.basico],
              ['Horas extras', resultado.extra],
              ['Bonificaciones', resultado.bonificaciones],
              ['Descuento asistencia', resultado.descuento_asistencia],
              ['Pensión', resultado.pension],
              ['Seguro AFP', resultado.seguro],
              ['Comisión AFP', resultado.comision],
              ['Quinta categoría', resultado.quinta],
              ['Otros descuentos', resultado.otros],
              ['EsSalud', resultado.essalud],
              ['Otros aportes', resultado.otros_aportes]

            ] as [string, number][]).map(([titulo, valor]) => (

              <div
                key={titulo}
                className="rounded-xl border border-stone-200 p-4"
              >

                <p className="text-xs text-stone-500">
                  {titulo}
                </p>

                <strong className="text-lg">
                  {soles(valor)}
                </strong>

              </div>

            ))}

          </div>

          <button
            className={`${secundario} mt-4`}
            disabled={ocupado || cargando}
            onClick={cerrarCalculo}
          >
            Listo
          </button>

        </div>

      )}

      </Modal>

      {dialogos}

    </div>

  );

}