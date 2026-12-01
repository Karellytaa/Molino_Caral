import { jsPDF } from 'jspdf';
import { EMPRESA } from '../config/empresa';
import autoTable from 'jspdf-autotable';
import { ComprobanteProveedor, DocumentoInternoVenta, folioDocumentoVenta } from './documentosVentaCompra';
import { cargarLogoCaral } from './logoCaral';

const VERDE = '#197348';
const DORADO = '#F4B82E';
const TEXTO = '#26342C';
const BORDE = '#C9DED0';
const CREMA = '#FFFDF7';
const DISCLAIMER = 'DOCUMENTO INTERNO - SIN VALIDEZ TRIBUTARIA';
const RUC_CARAL = '20600470583';

function rgb(hex: string): [number, number, number] {
  const value = hex.slice(1);
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function fechaLima(value: string): string {
  const [date, time = ''] = value.split('T');
  const [year, month, day] = date.split('-').map(Number);
  const months = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'set.', 'oct.', 'nov.', 'dic.'];
  let result = `${day} ${months[month - 1] || ''} ${year}`;
  if (time) {
    const [hour = '0', minute = '00'] = time.split(':');
    const hourNumber = Number(hour);
    result += ` · ${hourNumber % 12 || 12}:${minute.slice(0, 2)} ${hourNumber >= 12 ? 'p. m.' : 'a. m.'}`;
  }
  return result;
}

function formatoImporte(moneda: string, value: number): string {
  const locale = 'es-PE';
  const amount = Number(value).toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return moneda === 'PEN' ? `S/ ${amount}` : `${moneda} ${amount}`;
}

export async function generarPdfDocumentoVenta(documento: DocumentoInternoVenta, imprimir = false): Promise<Blob> {
  const logo = await cargarLogoCaral();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const tipoTitulo: Record<DocumentoInternoVenta['tipo'], string> = {
    COMPROBANTE_INTERNO: 'Comprobante interno de venta',
    NOTA_PEDIDO: 'Nota de pedido',
    ANULACION: 'Comprobante interno de anulación',
  };
  const folio = folioDocumentoVenta(documento);
  doc.setProperties({ title: `${tipoTitulo[documento.tipo]} ${folio}` });
  const cliente = documento.datos_snapshot.cliente;

  doc.setFillColor(...rgb(CREMA));
  doc.rect(0, 0, pageWidth, 47, 'F');
  doc.addImage(logo, 'PNG', margin, 9, 25, 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.setTextColor(...rgb(TEXTO));
  doc.text(EMPRESA.nombreComercial, margin + 31, 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${EMPRESA.razonSocial} · RUC: ${RUC_CARAL}`, margin + 31, 24);
  doc.setFontSize(8);
  doc.text(EMPRESA.domicilioFiscal, margin + 31, 29);
  doc.setDrawColor(...rgb(VERDE));
  doc.setLineWidth(1.2);
  doc.line(margin, 38, pageWidth - margin, 38);

  doc.setFillColor(...rgb(DORADO));
  doc.roundedRect(margin, 43, pageWidth - margin * 2, 9, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...rgb(TEXTO));
  doc.text(DISCLAIMER, pageWidth / 2, 49, { align: 'center' });

  let cursorY = 62;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...rgb(VERDE));
  doc.text(tipoTitulo[documento.tipo], margin, cursorY);
  cursorY += 9;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...rgb(TEXTO));
  doc.text(folio, pageWidth - margin, 62, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Fecha de emisión: ${fechaLima(documento.fecha_emision)}`, margin, cursorY);
  if (documento.estado === 'ANULADO') {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(190, 30, 45);
    doc.text('ANULADO', pageWidth - margin, cursorY, { align: 'right' });
    doc.setTextColor(...rgb(TEXTO));
  }
  cursorY += 8;

  doc.setDrawColor(...rgb(BORDE));
  doc.roundedRect(margin, cursorY, pageWidth - margin * 2, 26, 2, 2, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('CLIENTE', margin + 4, cursorY + 6);
  doc.setFont('helvetica', 'normal');
  doc.text(`Nombre: ${cliente.nombre || documento.cliente_nombre}`, margin + 4, cursorY + 12);
  doc.text(`Documento: ${cliente.documento || documento.cliente_documento || 'No registrado'}`, margin + 4, cursorY + 18);
  doc.text(`Destino: ${cliente.destino || '—'}`, pageWidth / 2, cursorY + 12);
  cursorY += 33;

  const lineas = documento.datos_snapshot.lineas.map((linea) => [
    linea.producto,
    linea.presentacion,
    `${linea.sacos} sacos · ${Number(linea.kg).toLocaleString('es-PE')} kg`,
    formatoImporte(documento.moneda, linea.precio_unitario),
    formatoImporte(documento.moneda, linea.subtotal),
  ]);
  autoTable(doc, {
    startY: cursorY,
    head: [['Producto', 'Presentación', 'Cantidad', 'Precio unitario', 'Subtotal']],
    body: lineas,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.5, textColor: rgb(TEXTO), lineColor: rgb(BORDE) },
    headStyles: { fillColor: rgb(VERDE), textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 53 },
      1: { cellWidth: 31 },
      2: { cellWidth: 38 },
      3: { cellWidth: 30, halign: 'right' },
      4: { cellWidth: 30, halign: 'right' },
    },
  });

  let finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || cursorY;
  finalY += 10;
  if (finalY > 256) {
    doc.addPage();
    finalY = 20;
  }
  doc.setDrawColor(...rgb(BORDE));
  doc.line(pageWidth - margin - 72, finalY, pageWidth - margin, finalY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...rgb(TEXTO));
  doc.text('TOTAL', pageWidth - margin - 70, finalY + 8);
  doc.setFontSize(14);
  doc.setTextColor(...rgb(VERDE));
  doc.text(formatoImporte(documento.moneda, documento.importe_total), pageWidth - margin, finalY + 8, { align: 'right' });
  finalY += 16;

  if (documento.observaciones || documento.datos_snapshot.observaciones_pedido) {
    const observaciones = documento.observaciones || documento.datos_snapshot.observaciones_pedido || '';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...rgb(TEXTO));
    doc.text('Observaciones', margin, finalY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const lineasObservacion = doc.splitTextToSize(observaciones, pageWidth - margin * 2);
    doc.text(lineasObservacion, margin, finalY + 5);
    finalY += 8 + lineasObservacion.length * 4;
  }

  if (documento.tipo === 'ANULACION' || documento.estado === 'ANULADO') {
    doc.setTextColor(190, 30, 45);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('ANULADO', margin, Math.min(finalY + 10, 270));
    if (documento.motivo_anulacion || documento.datos_snapshot.motivo_anulacion) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text(
        `Motivo: ${documento.motivo_anulacion || documento.datos_snapshot.motivo_anulacion}`,
        margin,
        Math.min(finalY + 16, 276)
      );
    }
  }

  const totalPaginas = doc.getNumberOfPages();
  for (let pagina = 1; pagina <= totalPaginas; pagina += 1) {
    doc.setPage(pagina);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...rgb(TEXTO));
    doc.text(DISCLAIMER, margin, 286);
    doc.text(`Página ${pagina} de ${totalPaginas}`, pageWidth - margin, 286, { align: 'right' });
  }
  if (imprimir) doc.autoPrint();
  return doc.output('blob');
}

export async function descargarPdfListadoProveedores(
  comprobantes: ComprobanteProveedor[],
  desde: string,
  hasta: string
): Promise<void> {
  const logo = await cargarLogoCaral();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 12;

  doc.setFillColor(...rgb(CREMA));
  doc.rect(0, 0, pageWidth, 45, 'F');
  doc.addImage(logo, 'PNG', margin, 7, 24, 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...rgb(TEXTO));
  doc.text(EMPRESA.nombreComercial, margin + 29, 17);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${EMPRESA.razonSocial} · RUC: ${RUC_CARAL} · Listado de comprobantes recibidos`, margin + 29, 24);
  doc.setFillColor(...rgb(DORADO));
  doc.roundedRect(margin, 34, pageWidth - margin * 2, 8, 1, 1, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(DISCLAIMER, pageWidth / 2, 39.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Período: ${desde} al ${hasta}`, margin, 52);

  autoTable(doc, {
    startY: 57,
    head: [['Fecha', 'Proveedor', 'Documento', 'Tipo', 'Serie-Número', 'Lote', 'Moneda', 'Importe', 'Estado']],
    body: comprobantes.map((item) => [
      item.fecha_emision,
      item.proveedor_nombre,
      item.proveedor_documento || '—',
      item.tipo,
      `${item.serie}-${item.numero}`,
      item.codigo_lote,
      item.moneda,
      Number(item.importe_total).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      item.estado,
    ]),
    margin: { left: margin, right: margin, bottom: 16 },
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 7.5, cellPadding: 2, textColor: rgb(TEXTO), lineColor: rgb(BORDE) },
    headStyles: { fillColor: rgb(VERDE), textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 20 },
      1: { cellWidth: 43 },
      2: { cellWidth: 25 },
      3: { cellWidth: 30 },
      4: { cellWidth: 28 },
      5: { cellWidth: 25 },
      6: { cellWidth: 16 },
      7: { cellWidth: 24, halign: 'right' },
      8: { cellWidth: 22 },
    },
  });
  const totalPaginas = doc.getNumberOfPages();
  for (let pagina = 1; pagina <= totalPaginas; pagina += 1) {
    doc.setPage(pagina);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...rgb(TEXTO));
    doc.text(DISCLAIMER, margin, 202);
    doc.text(`Página ${pagina} de ${totalPaginas}`, pageWidth - margin, 202, { align: 'right' });
  }
  doc.save(`Comprobantes_Proveedor_CARAL_${desde}_${hasta}.pdf`);
}
