import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { estadosMantenimiento } from './mantenimientos';
import type { EstadoMantenimiento, Mantenimiento } from './mantenimientos';
import {
  agruparRegistros, compararSlaMantenimientos, resumirMantenimientos,
} from './indicadoresMantenimiento';

const VERDE: [number, number, number] = [25, 115, 72];
const TEXTO: [number, number, number] = [38, 52, 44];
const BORDE: [number, number, number] = [201, 222, 208];
const FONDO: [number, number, number] = [246, 250, 247];
const COLORES_ESTADO: Record<EstadoMantenimiento, [number, number, number]> = {
  PENDIENTE: [245, 158, 11],
  PROGRAMADO: [37, 99, 235],
  EN_CURSO: [124, 58, 237],
  FINALIZADO: VERDE,
  CANCELADO: [120, 113, 108],
};
const numero = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 });
const estados: EstadoMantenimiento[] = ['PENDIENTE', 'PROGRAMADO', 'EN_CURSO', 'FINALIZADO', 'CANCELADO'];
const margen = 12;

export interface ExportarReporteMantenimientosPdfInput {
  registros: Mantenimiento[];
  encabezados: string[];
  filas: string[][];
  desde: string;
  hasta: string;
  estado: EstadoMantenimiento | '';
}

function encabezado(doc: jsPDF, desde: string, hasta: string, estado: EstadoMantenimiento | '') {
  const ancho = doc.internal.pageSize.getWidth();
  doc.setFillColor(...FONDO);
  doc.rect(0, 0, ancho, 25, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...VERDE);
  doc.text('Reporte de mantenimientos', margen, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...TEXTO);
  doc.text(`Registrados: ${desde} al ${hasta} · Estado: ${estado ? estadosMantenimiento[estado] : 'Todos'}`, margen, 17);
  doc.setDrawColor(...BORDE);
  doc.setLineWidth(0.35);
  doc.line(margen, 24, ancho - margen, 24);
}

function panel(doc: jsPDF, x: number, y: number, ancho: number, alto: number, titulo: string, descripcion: string) {
  doc.setDrawColor(...BORDE);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, ancho, alto, 2, 2, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...TEXTO);
  doc.text(titulo, x + 4, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(100, 116, 108);
  doc.text(descripcion, x + 4, y + 11);
}

function tarjetasResumen(
  doc: jsPDF,
  registros: Mantenimiento[],
  y: number
) {
  const resumen = resumirMantenimientos(registros);
  const cumplimiento = resumen.evaluados
    ? `${numero.format(resumen.dentroSla / resumen.evaluados * 100)} %`
    : '—';
  const duracionPromedio = resumen.medidos
    ? `${numero.format(resumen.minutos / resumen.medidos)} min`
    : '—';
  const tarjetas = [
    { titulo: 'Registrados', valor: numero.format(registros.length), color: [234, 243, 236] as [number, number, number] },
    { titulo: 'Pendientes', valor: numero.format(resumen.estados.PENDIENTE), color: [255, 247, 237] as [number, number, number] },
    { titulo: 'Vencidos', valor: numero.format(resumen.vencidos), color: [254, 226, 226] as [number, number, number] },
    { titulo: 'Finalizados', valor: numero.format(resumen.estados.FINALIZADO), color: [219, 234, 254] as [number, number, number] },
    { titulo: 'Cumplimiento SLA', valor: cumplimiento, color: [220, 252, 231] as [number, number, number] },
    { titulo: 'Duración real promedio', valor: duracionPromedio, color: [237, 233, 254] as [number, number, number] },
  ];
  const anchoPagina = doc.internal.pageSize.getWidth();
  const anchoContenido = anchoPagina - margen * 2;
  const espacio = 2;
  const anchoTarjeta = (anchoContenido - espacio * (tarjetas.length - 1)) / tarjetas.length;

  tarjetas.forEach((tarjeta, indice) => {
    const x = margen + indice * (anchoTarjeta + espacio);
    doc.setFillColor(...tarjeta.color);
    doc.roundedRect(x, y, anchoTarjeta, 21, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(...TEXTO);
    doc.text(tarjeta.titulo, x + 3, y + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(tarjeta.valor, x + 3, y + 15);
  });
  return resumen;
}

function dibujarActividad(
  doc: jsPDF,
  grupos: ReturnType<typeof agruparRegistros>,
  x: number,
  y: number,
  ancho: number,
  alto: number
) {
  panel(doc, x, y, ancho, alto, 'Evolución de registros', 'Mantenimientos agrupados por fecha de registro.');
  const maximo = Math.max(1, ...grupos.map((grupo) => grupo.total));
  const baseY = y + alto - 13;
  const areaX = x + 6;
  const areaAncho = ancho - 12;
  const espacio = areaAncho / Math.max(grupos.length, 1);
  const altoBarra = alto - 34;
  doc.setDrawColor(...BORDE);
  doc.line(areaX, baseY, areaX + areaAncho, baseY);
  grupos.forEach((grupo, indice) => {
    const centro = areaX + espacio * (indice + 0.5);
    const barraAlto = grupo.total / maximo * altoBarra;
    doc.setFillColor(...VERDE);
    if (barraAlto > 0) doc.rect(centro - Math.min(3, espacio * 0.3), baseY - barraAlto, Math.min(6, espacio * 0.6), barraAlto, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(...TEXTO);
    doc.text(String(grupo.total), centro, baseY - barraAlto - 2, { align: 'center' });
    const etiqueta = `${grupo.inicio.slice(8, 10)}/${grupo.inicio.slice(5, 7)}`;
    doc.text(etiqueta, centro, baseY + 5, { align: 'center' });
  });
}

function dibujarEstados(
  doc: jsPDF,
  resumen: ReturnType<typeof resumirMantenimientos>,
  x: number,
  y: number,
  ancho: number,
  alto: number
) {
  panel(doc, x, y, ancho, alto, 'Distribución por estado', 'Estado actual de los trabajos del periodo.');
  const maximo = Math.max(1, ...estados.map((estado) => resumen.estados[estado]));
  const etiquetaX = x + 4;
  const barraX = x + 47;
  const barraAncho = ancho - 60;
  const primeraY = y + 21;
  const altoFila = 8.2;
  estados.forEach((estado, indice) => {
    const filaY = primeraY + indice * altoFila;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(...TEXTO);
    const etiquetaCorta: Record<EstadoMantenimiento, string> = {
      PENDIENTE: 'Pendiente', PROGRAMADO: 'Programado', EN_CURSO: 'En curso',
      FINALIZADO: 'Finalizado', CANCELADO: 'Cancelado',
    };
    doc.text(etiquetaCorta[estado], etiquetaX, filaY + 2.5);
    doc.setFillColor(238, 242, 239);
    doc.roundedRect(barraX, filaY, barraAncho, 3.5, 1, 1, 'F');
    const anchoLleno = barraAncho * resumen.estados[estado] / maximo;
    if (anchoLleno > 0) {
      doc.setFillColor(...COLORES_ESTADO[estado]);
      doc.roundedRect(barraX, filaY, anchoLleno, 3.5, 1, 1, 'F');
    }
    doc.setFont('helvetica', 'bold');
    doc.text(String(resumen.estados[estado]), x + ancho - 4, filaY + 2.5, { align: 'right' });
  });
}

function dibujarCumplimiento(
  doc: jsPDF,
  resumen: ReturnType<typeof resumirMantenimientos>,
  y: number
) {
  const ancho = doc.internal.pageSize.getWidth() - margen * 2;
  panel(doc, margen, y, ancho, 40, 'Cumplimiento del SLA', 'Duración real de trabajos finalizados frente al SLA previsto.');
  if (!resumen.evaluados) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 108);
    doc.text('No hay cierres con duración real y SLA previsto para evaluar.', margen + 5, y + 25);
    return;
  }
  const barraX = margen + 5;
  const barraY = y + 20;
  const barraAncho = ancho - 10;
  const dentro = resumen.dentroSla / resumen.evaluados;
  doc.setFillColor(225, 231, 227);
  doc.roundedRect(barraX, barraY, barraAncho, 5, 1.5, 1.5, 'F');
  if (dentro > 0) {
    doc.setFillColor(...VERDE);
    doc.roundedRect(barraX, barraY, barraAncho * dentro, 5, 1.5, 1.5, 'F');
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...TEXTO);
  doc.text(`Dentro del SLA: ${resumen.dentroSla} (${numero.format(dentro * 100)} %)`, barraX, y + 33);
  doc.text(`Fuera del SLA: ${resumen.evaluados - resumen.dentroSla} (${numero.format((1 - dentro) * 100)} %)`, barraX + barraAncho, y + 33, { align: 'right' });
}

function dibujarCargaTecnicos(
  doc: jsPDF,
  tecnicos: ReturnType<typeof resumirMantenimientos>['tecnicos'],
  desde: string,
  hasta: string,
  estado: EstadoMantenimiento | '',
  paginaInicial: boolean
) {
  const anchoPagina = doc.internal.pageSize.getWidth();
  const ancho = anchoPagina - margen * 2;
  const porPagina = 14;
  const grupos = tecnicos.length ? Array.from({ length: Math.ceil(tecnicos.length / porPagina) }, (_, indice) =>
    tecnicos.slice(indice * porPagina, (indice + 1) * porPagina)
  ) : [[]];
  const maximo = Math.max(1, ...tecnicos.map(([, tecnico]) => tecnico.activos + tecnico.finalizados));

  grupos.forEach((grupo, indice) => {
    const paginaNueva = paginaInicial || indice > 0;
    if (paginaNueva) {
      doc.addPage('a4', 'landscape');
      encabezado(doc, desde, hasta, estado);
    }
    const y = paginaNueva ? 33 : 80;
    const alto = Math.max(38, 21 + grupo.length * 6.2);
    panel(doc, margen, y, ancho, alto, 'Carga por técnico', 'Trabajos programados o en curso y trabajos finalizados.');
    if (!grupo.length) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 108);
      doc.text('Aún no hay trabajos asignados o finalizados en el periodo.', margen + 5, y + 25);
      return;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(...TEXTO);
    doc.setFillColor(37, 99, 235);
    doc.rect(margen + 5, y + 14, 2.5, 2.5, 'F');
    doc.text('Activos', margen + 9, y + 16.2);
    doc.setFillColor(...VERDE);
    doc.rect(margen + 29, y + 14, 2.5, 2.5, 'F');
    doc.text('Finalizados', margen + 33, y + 16.2);

    grupo.forEach(([id, tecnico], fila) => {
      const filaY = y + 23 + fila * 6.2;
      const barraX = margen + 45;
      const barraAncho = ancho - 85;
      const total = tecnico.activos + tecnico.finalizados;
      const anchoTotal = barraAncho * total / maximo;
      const anchoActivos = total ? anchoTotal * tecnico.activos / total : 0;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(...TEXTO);
      doc.text(doc.splitTextToSize(tecnico.nombre || id, 39)[0], margen + 4, filaY + 2.5);
      doc.setFillColor(238, 242, 239);
      doc.roundedRect(barraX, filaY, barraAncho, 3.3, 1, 1, 'F');
      if (anchoActivos > 0) {
        doc.setFillColor(37, 99, 235);
        doc.roundedRect(barraX, filaY, anchoActivos, 3.3, 1, 1, 'F');
      }
      if (anchoTotal - anchoActivos > 0) {
        doc.setFillColor(...VERDE);
        doc.rect(barraX + anchoActivos, filaY, anchoTotal - anchoActivos, 3.3, 'F');
      }
      doc.text(`${tecnico.activos} activos · ${tecnico.finalizados} finalizados`, margen + ancho - 4, filaY + 2.5, { align: 'right' });
    });
  });
  return grupos.length;
}

function dibujarComparacionSla(
  doc: jsPDF,
  registros: Mantenimiento[],
  desde: string,
  hasta: string,
  estado: EstadoMantenimiento | ''
) {
  const comparaciones = compararSlaMantenimientos(registros);
  const anchoPagina = doc.internal.pageSize.getWidth();
  const ancho = anchoPagina - margen * 2;
  const porPagina = 13;
  const paginas = comparaciones.length
    ? Array.from({ length: Math.ceil(comparaciones.length / porPagina) }, (_, indice) =>
      comparaciones.slice(indice * porPagina, (indice + 1) * porPagina)
    )
    : [[]];
  const maximo = Math.max(1, ...comparaciones.flatMap((item) => [item.previsto, item.real]));

  paginas.forEach((items, indice) => {
    doc.addPage('a4', 'landscape');
    encabezado(doc, desde, hasta, estado);
    const y = 32;
    const alto = items.length ? 23 + items.length * 9.5 : 57;
    panel(doc, margen, y, ancho, alto, 'Comparación de SLA previsto y real', 'Minutos previstos frente a la duración real de cada mantenimiento finalizado.');
    doc.setFillColor(245, 158, 11);
    doc.rect(margen + 5, y + 14, 2.5, 2.5, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(...TEXTO);
    doc.text('Previsto', margen + 9, y + 16.2);
    doc.setFillColor(...VERDE);
    doc.rect(margen + 30, y + 14, 2.5, 2.5, 'F');
    doc.text('Real', margen + 34, y + 16.2);

    if (!items.length) {
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 108);
      doc.text('No hay mantenimientos finalizados con SLA previsto para comparar en este periodo.', margen + 5, y + 32);
      return;
    }

    items.forEach((item, fila) => {
      const filaY = y + 21 + fila * 9.5;
      const barraX = margen + 68;
      const barraAncho = ancho - 98;
      const valorX = barraX + barraAncho + 3;
      doc.setFontSize(5.8);
      doc.setTextColor(...TEXTO);
      doc.setFont('helvetica', 'bold');
      doc.text(doc.splitTextToSize(item.activo, 60)[0], margen + 4, filaY + 2.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.2);
      doc.setTextColor(100, 116, 108);
      doc.text(item.fecha, margen + 4, filaY + 6.4);

      const barras = [
        { minutos: item.previsto, color: [245, 158, 11] as [number, number, number], offset: 0 },
        { minutos: item.real, color: VERDE, offset: 4 },
      ];
      barras.forEach((barra) => {
        const barraY = filaY + barra.offset;
        doc.setFillColor(238, 242, 239);
        doc.roundedRect(barraX, barraY, barraAncho, 2.5, 0.8, 0.8, 'F');
        const barraLlena = barraAncho * barra.minutos / maximo;
        if (barraLlena > 0) {
          doc.setFillColor(...barra.color);
          doc.roundedRect(barraX, barraY, barraLlena, 2.5, 0.8, 0.8, 'F');
        }
        doc.setTextColor(...TEXTO);
        doc.text(`${numero.format(barra.minutos)} min`, valorX, barraY + 2.2);
      });
    });
  });
  return paginas.length;
}

function pieDePagina(doc: jsPDF) {
  const total = doc.getNumberOfPages();
  const alto = doc.internal.pageSize.getHeight();
  const ancho = doc.internal.pageSize.getWidth();
  for (let pagina = 1; pagina <= total; pagina += 1) {
    doc.setPage(pagina);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 108);
    doc.text(`Reporte de mantenimientos · Página ${pagina} de ${total}`, ancho - margen, alto - 6, { align: 'right' });
  }
}

export function generarReporteMantenimientosPdf({
  registros,
  encabezados,
  filas,
  desde,
  hasta,
  estado,
}: ExportarReporteMantenimientosPdfInput): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const anchoPagina = doc.internal.pageSize.getWidth();
  const anchoContenido = anchoPagina - margen * 2;
  const resumen = resumirMantenimientos(registros);
  const actividad = agruparRegistros(registros, desde, hasta);

  doc.setProperties({
    title: 'Reporte de mantenimientos',
    subject: `Mantenimientos registrados entre ${desde} y ${hasta}`,
  });
  encabezado(doc, desde, hasta, estado);
  tarjetasResumen(doc, registros, 30);

  const anchoPanel = (anchoContenido - 5) / 2;
  const altoPanel = 70;
  const panelY = 57;
  dibujarActividad(doc, actividad, margen, panelY, anchoPanel, altoPanel);
  dibujarEstados(doc, resumen, margen + anchoPanel + 5, panelY, anchoPanel, altoPanel);

  doc.addPage('a4', 'landscape');
  encabezado(doc, desde, hasta, estado);
  dibujarCumplimiento(doc, resumen, 33);
  dibujarCargaTecnicos(doc, resumen.tecnicos, desde, hasta, estado, false);
  dibujarComparacionSla(doc, registros, desde, hasta, estado);

  doc.addPage('a4', 'landscape');
  encabezado(doc, desde, hasta, estado);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...TEXTO);
  doc.text('Detalle de mantenimientos', margen, 31);
  autoTable(doc, {
    head: [encabezados],
    body: filas,
    startY: 35,
    margin: { left: margen, right: margen, top: 30, bottom: 14 },
    theme: 'grid',
    headStyles: { fillColor: VERDE, textColor: 255, fontStyle: 'bold', fontSize: 5.5 },
    alternateRowStyles: { fillColor: FONDO },
    columnStyles: Object.fromEntries(
      [18, 19, 34, 18, 17, 20, 16, 16, 16, 16, 14, 14, 19, 14, 22]
        .map((cellWidth, indice) => [indice, { cellWidth }])
    ),
    styles: {
      font: 'helvetica',
      fontSize: 5.2,
      cellPadding: 0.8,
      textColor: TEXTO,
      lineColor: BORDE,
      lineWidth: 0.15,
      overflow: 'ellipsize',
    },
    didDrawPage: () => encabezado(doc, desde, hasta, estado),
  });

  pieDePagina(doc);
  return doc.output('blob');
}
