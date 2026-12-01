import { jsPDF } from 'jspdf';
import { EMPRESA } from '../config/empresa';
import autoTable from 'jspdf-autotable';
import { cargarLogoCaral } from './logoCaral';
import {
  ConteoIncidentes,
  DatosReporteIncidentApp,
  TecnicoRendimientoIncidentApp,
} from './reportesIncidentApp';

const COLORES = {
  verde: '#197348',
  dorado: '#F4B82E',
  naranja: '#E85D04',
  verdeOscuro: '#0F472D',
  texto: '#26342C',
  borde: '#C9DED0',
  fondo: '#FFFFFF',
  gris: '#64746A',
};
const AVISO_DOCUMENTO = 'DOCUMENTO INTERNO - SIN VALIDEZ TRIBUTARIA';

const COLORES_PRIORIDAD: Record<string, string> = {
  Alta: COLORES.naranja,
  Media: COLORES.dorado,
  Baja: COLORES.verde,
};

const COLORES_ESTADO: Record<string, string> = {
  Abierto: COLORES.naranja,
  'En proceso': COLORES.dorado,
  Resuelto: COLORES.verde,
  Cerrado: COLORES.verdeOscuro,
};

function rgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function textoCorto(doc: jsPDF, value: string, width: number): string {
  const lines = doc.splitTextToSize(value, width);
  return lines[0] || '';
}

function fechaPeruHora(fecha: Date): string {
  const date = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(fecha).replace(/([a-záéíóúñ]{3})\s+(\d{4})/i, '$1. $2');
  const time = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(fecha);
  return `${date} · ${time}`;
}

function etiquetaFecha(fecha: string): string {
  const [year, month, day] = fecha.split('-');
  return year && month && day ? `${day}/${month}` : fecha;
}

function textoNumero(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return value.toLocaleString('es-PE', { maximumFractionDigits: 2 });
}

function porcentaje(value: number, total: number): string {
  return total > 0 ? `${((value / total) * 100).toLocaleString('es-PE', { maximumFractionDigits: 1 })}%` : '0%';
}

function categoriaColor(item: ConteoIncidentes, tipo: 'prioridad' | 'estado'): string {
  const etiqueta = tipo === 'prioridad' ? item.prioridad || '' : item.estado || '';
  const colores = tipo === 'prioridad' ? COLORES_PRIORIDAD : COLORES_ESTADO;
  return colores[etiqueta] || COLORES.verde;
}

export interface ExportarReporteIncidentAppPdfInput {
  datos: DatosReporteIncidentApp;
  fechaInicio: string;
  fechaFin: string;
  sucursalNombre: string;
  usuarioNombre: string;
}

export async function exportarReporteIncidentAppPdf({
  datos,
  fechaInicio,
  fechaFin,
  sucursalNombre,
  usuarioNombre,
}: ExportarReporteIncidentAppPdfInput): Promise<void> {
  const logo = await cargarLogoCaral();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let cursorY = 14;

  const setTextColor = (color: string) => doc.setTextColor(...rgb(color));
  const setDrawColor = (color: string) => doc.setDrawColor(...rgb(color));
  const setFillColor = (color: string) => doc.setFillColor(...rgb(color));
  const ensureSpace = (height: number) => {
    if (cursorY + height > pageHeight - 17) {
      doc.addPage();
      cursorY = 15;
    }
  };

  const table = (
    head: string[][],
    body: string[][],
    widths?: number[]
  ) => {
    let finalY = cursorY;
    autoTable(doc, {
      head,
      body,
      startY: cursorY,
      margin: { left: margin, right: margin, top: 14, bottom: 17 },
      theme: 'grid',
      pageBreak: 'avoid',
      rowPageBreak: 'avoid',
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: 2,
        textColor: rgb(COLORES.texto),
        lineColor: rgb(COLORES.borde),
        lineWidth: 0.2,
        overflow: 'ellipsize',
      },
      headStyles: {
        fillColor: rgb(COLORES.verde),
        textColor: rgb(COLORES.fondo),
        fontStyle: 'bold',
      },
      alternateRowStyles: { fillColor: [246, 250, 247] },
      ...(widths
        ? {
          columnStyles: Object.fromEntries(
            widths.map((cellWidth, index) => [index, { cellWidth }])
          ),
        }
        : {}),
      didDrawPage: (data) => {
        finalY = data.cursor?.y ?? finalY;
      },
    });
    cursorY = finalY + 6;
  };

  const drawCategorySection = (
    title: string,
    items: ConteoIncidentes[],
    type: 'prioridad' | 'estado'
  ) => {
    const body = items.map((item) => [
      type === 'prioridad' ? item.prioridad || 'Sin categoría' : item.estado || 'Sin estado',
      textoNumero(item.total),
      porcentaje(item.total, datos.estadisticas.total_incidentes_periodo),
    ]);
    if (!body.length) body.push(['Sin datos', '0', '0%']);

    ensureSpace(91);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    setTextColor(COLORES.texto);
    doc.text(title, margin, cursorY + 5);
    cursorY += 11;

    const max = Math.max(1, ...items.map((item) => item.total));
    for (const item of items) {
      const label = type === 'prioridad' ? item.prioridad || 'Sin categoría' : item.estado || 'Sin estado';
      const color = rgb(categoriaColor(item, type));
      const barX = margin + 43;
      const barWidth = 91;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      setTextColor(COLORES.texto);
      doc.text(textoCorto(doc, label, 39), margin, cursorY + 4);
      setFillColor('#EDF3EF');
      doc.roundedRect(barX, cursorY, barWidth, 4.5, 1, 1, 'F');
      if (item.total > 0) {
        doc.setFillColor(...color);
        doc.roundedRect(barX, cursorY, Math.max(1.5, (item.total / max) * barWidth), 4.5, 1, 1, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.text(textoNumero(item.total), barX + barWidth + 4, cursorY + 4);
      cursorY += 7;
    }
    if (!items.length) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      setTextColor(COLORES.gris);
      doc.text('No hay datos para el período seleccionado.', margin, cursorY + 4);
      cursorY += 7;
    }

    cursorY += 2;
    table(
      [['Categoría', 'Cantidad', 'Porcentaje']],
      body,
      [112, 35, 35]
    );
  };

  const drawDailyChart = () => {
    const items = datos.estadisticas.resueltos_por_dia;
    if (!items.length) return;
    ensureSpace(61);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    setTextColor(COLORES.texto);
    doc.text('Resueltos por día', margin, cursorY + 5);
    cursorY += 12;

    const chartX = margin + 2;
    const chartWidth = contentWidth - 4;
    const chartHeight = 34;
    const chartBottom = cursorY + chartHeight;
    const max = Math.max(1, ...items.map((item) => item.total));
    setDrawColor(COLORES.borde);
    doc.setLineWidth(0.3);
    doc.line(chartX, chartBottom, chartX + chartWidth, chartBottom);

    const slotWidth = chartWidth / items.length;
    const gap = Math.min(1, slotWidth * 0.18);
    items.forEach((item, index) => {
      const barWidth = Math.max(0.25, slotWidth - gap);
      const barHeight = item.total > 0 ? Math.max(0.8, (item.total / max) * chartHeight) : 0;
      const x = chartX + index * slotWidth + gap / 2;
      setFillColor(COLORES.verde);
      if (barHeight > 0) doc.rect(x, chartBottom - barHeight, barWidth, barHeight, 'F');
    });

    const labelEvery = Math.max(1, Math.ceil(items.length / 12));
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    setTextColor(COLORES.gris);
    items.forEach((item, index) => {
      if (index % labelEvery !== 0 && index !== items.length - 1) return;
      const x = chartX + index * slotWidth + slotWidth / 2;
      doc.text(etiquetaFecha(item.fecha || ''), x, chartBottom + 5, { align: 'center' });
    });
    cursorY = chartBottom + 11;
  };

  const drawComplementarySections = () => {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    setTextColor(COLORES.texto);
    doc.text('Reportes complementarios', margin, cursorY + 5);
    cursorY += 12;

    table(
      [['Sucursal', 'Total', 'Resueltos', 'Pendientes', 'Abiertos', 'En proceso', 'Prom. h']],
      datos.complementarios.por_sucursal.length
        ? datos.complementarios.por_sucursal.map((item) => [
          item.sucursal_nombre,
          textoNumero(item.total),
          textoNumero(item.resueltos),
          textoNumero(item.pendientes),
          textoNumero(item.abiertos),
          textoNumero(item.en_proceso),
          textoNumero(item.tiempo_promedio_horas),
        ])
        : [['Sin datos', '0', '0', '0', '0', '0', '—']],
      [65, 18, 22, 22, 20, 22, 13]
    );

    table(
      [['Categoría', 'Total', 'Resueltos', 'Pendientes']],
      datos.complementarios.por_categoria.length
        ? datos.complementarios.por_categoria.map((item) => [
          item.categoria,
          textoNumero(item.total),
          textoNumero(item.resueltos),
          textoNumero(item.pendientes),
        ])
        : [['Sin datos', '0', '0', '0']],
      [112, 23, 23, 24]
    );

    table(
      [['Incidente pendiente', 'Sucursal', 'Prioridad', 'Estado', 'Técnico', 'Antigüedad h']],
      datos.complementarios.pendientes.length
        ? datos.complementarios.pendientes.slice(0, 50).map((item) => [
          textoCorto(doc, item.titulo, 52),
          textoCorto(doc, item.sucursal_nombre, 38),
          item.prioridad,
          item.estado,
          textoCorto(doc, item.tecnico_nombre || 'Sin asignar', 38),
          textoNumero(item.antiguedad_horas),
        ])
        : [['Sin incidentes pendientes', '—', '—', '—', '—', '—']],
      [58, 36, 23, 24, 38, 23]
    );

    table(
      [['Incidente', 'Sucursal', 'Categoría', 'Prioridad', 'Estado', 'Técnico', 'Resolución h']],
      datos.complementarios.detalle.length
        ? datos.complementarios.detalle.slice(0, 100).map((item) => [
          textoCorto(doc, item.titulo, 44),
          textoCorto(doc, item.sucursal_nombre, 32),
          item.categoria,
          item.prioridad,
          item.estado,
          textoCorto(doc, item.tecnico_nombre || 'Sin asignar', 34),
          textoNumero(item.tiempo_resolucion_horas),
        ])
        : [['Sin datos', '—', '—', '—', '—', '—', '—']],
      [50, 32, 22, 21, 20, 34, 23]
    );
  };

  const drawTechnicianSection = (
    title: string,
    technicians: TecnicoRendimientoIncidentApp[]
  ) => {
    const estimatedHeight = technicians.length
      ? 33 + technicians.length * 5.2 + 13 + technicians.length * 7.5
      : 27;
    ensureSpace(estimatedHeight);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    setTextColor(COLORES.texto);
    doc.text(title, margin, cursorY + 5);
    cursorY += 11;

    if (!technicians.length) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      setTextColor(COLORES.gris);
      doc.text('Sin técnicos en este período.', margin, cursorY + 5);
      cursorY += 13;
      return;
    }

    const max = Math.max(1, ...technicians.map((technician) => technician.resueltos));
    const barX = margin + 48;
    const barWidth = contentWidth - 62;
    technicians.forEach((technician) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      setTextColor(COLORES.texto);
      doc.text(textoCorto(doc, technician.nombre, 45), margin, cursorY + 3.6);
      setFillColor('#EDF3EF');
      doc.roundedRect(barX, cursorY, barWidth, 3.8, 0.8, 0.8, 'F');
      if (technician.resueltos > 0) {
        setFillColor(COLORES.verde);
        doc.roundedRect(
          barX,
          cursorY,
          Math.max(1.5, (technician.resueltos / max) * barWidth),
          3.8,
          0.8,
          0.8,
          'F'
        );
      }
      doc.setFont('helvetica', 'bold');
      doc.text(String(technician.resueltos), barX + barWidth + 3, cursorY + 3.6);
      cursorY += 5.2;
    });

    cursorY += 3;
    table(
      [['Pos.', 'Técnico', 'Sucursal', 'Resueltos', 'Asignados', 'Pendientes', 'Prom. horas']],
      technicians.map((technician) => [
        String(technician.posicion),
        technician.nombre,
        technician.sucursal_nombre,
        textoNumero(technician.resueltos),
        textoNumero(technician.asignados),
        textoNumero(technician.pendientes),
        textoNumero(technician.tiempo_promedio_horas),
      ]),
      [13, 44, 34, 21, 21, 21, 28]
    );
  };

  doc.addImage(logo, 'PNG', margin, cursorY, 19, 19);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  setTextColor(COLORES.texto);
  doc.text(EMPRESA.nombreComercial, margin + 24, cursorY + 7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`${EMPRESA.razonSocial} · RUC: ${EMPRESA.ruc}`, margin + 24, cursorY + 13);
  setDrawColor(COLORES.verde);
  doc.setLineWidth(1);
  doc.line(margin, cursorY + 20, pageWidth - margin, cursorY + 20);
  cursorY += 28;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  setTextColor(COLORES.texto);
  doc.text('Reporte de incidentes', margin, cursorY);
  cursorY += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  setTextColor(COLORES.gris);
  const agregarDato = (label: string, value: string) => {
    const lines = doc.splitTextToSize(`${label}: ${value}`, contentWidth);
    doc.text(lines, margin, cursorY);
    cursorY += lines.length * 4.5;
  };
  agregarDato('Período', `${fechaInicio} al ${fechaFin}`);
  agregarDato('Sucursal', sucursalNombre || 'Todas');
  agregarDato('Generado por', usuarioNombre || 'Usuario ERP');
  agregarDato('Generado', fechaPeruHora(new Date()));
  cursorY += 5;

  const resumen = [
    {
      label: 'Total del período',
      value: textoNumero(datos.estadisticas.total_incidentes_periodo),
    },
    {
      label: 'Resueltos',
      value: textoNumero(datos.estadisticas.total_resueltos_periodo),
    },
    {
      label: 'Promedio de resolución (h)',
      value: textoNumero(datos.estadisticas.tiempo_promedio_resolucion_horas),
    },
  ];
  const cardGap = 4;
  const cardWidth = (contentWidth - cardGap * 2) / 3;
  resumen.forEach((item, index) => {
    const x = margin + index * (cardWidth + cardGap);
    setFillColor('#F4F8F5');
    setDrawColor(COLORES.borde);
    doc.roundedRect(x, cursorY, cardWidth, 22, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    setTextColor(COLORES.gris);
    doc.text(item.label, x + 3, cursorY + 7);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    setTextColor(COLORES.verdeOscuro);
    doc.text(item.value, x + 3, cursorY + 16);
  });
  cursorY += 29;

  drawCategorySection(
    'Incidentes por prioridad',
    datos.estadisticas.por_prioridad,
    'prioridad'
  );
  drawCategorySection(
    'Incidentes por estado',
    datos.estadisticas.por_estado,
    'estado'
  );
  drawDailyChart();
  drawComplementarySections();

  const topHeight = datos.rendimiento.top.length
    ? 33 + datos.rendimiento.top.length * 5.2 + 13 + datos.rendimiento.top.length * 7.5
    : 27;
  ensureSpace(10 + topHeight);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  setTextColor(COLORES.texto);
  doc.text('Rendimiento de técnicos', margin, cursorY + 5);
  cursorY += 10;
  drawTechnicianSection('Top Técnicos', datos.rendimiento.top);
  drawTechnicianSection('Menor Resolución', datos.rendimiento.menor);

  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    setTextColor(COLORES.gris);
    doc.text(AVISO_DOCUMENTO, margin, pageHeight - 8);
    doc.text(`Página ${page} de ${totalPages}`, pageWidth - margin, pageHeight - 8, {
      align: 'right',
    });
  }

  doc.save(`Reporte_Incidentes_CARAL_${fechaInicio}_${fechaFin}.pdf`);
}
