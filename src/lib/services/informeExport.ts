import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as ExcelJS from 'exceljs';
import type { InformeGenerado, ColumnaInforme } from './informeService';
import { fmtNumero, fmtMoneda, fmtFecha, fmtFechaHora } from './informeService';

/**
 * Exportadores de informes (módulo 14): PDF profesional apto para presentar
 * en una inspección (logotipo, identificación de la empresa, fecha de
 * emisión, filtros aplicados, numeración de páginas y espacio de firma),
 * Excel con una hoja por sección y CSV plano.
 *
 * Los documentos describen los registros existentes; no acreditan por sí
 * mismos el cumplimiento legal.
 */

const slug = (s: string) => s.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const fechaArchivo = (iso: string) => iso.slice(0, 10);

function nombreBase(informe: InformeGenerado): string {
  return `${slug(informe.titulo)}_${fechaArchivo(informe.generadoEn)}`;
}

function descargarBlob(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Formatea un valor de celda según el formato de la columna (para PDF/Excel/CSV legibles). */
function formatearCelda(col: ColumnaInforme, valor: string | number | null): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  switch (col.formato) {
    case 'numero': return typeof valor === 'number' ? fmtNumero(valor) : String(valor);
    case 'moneda': return typeof valor === 'number' ? fmtMoneda(valor) : String(valor);
    case 'fecha': return fmtFecha(String(valor));
    case 'fechaHora': return fmtFechaHora(String(valor));
    default: return String(valor);
  }
}

/* ---------------------------------- PDF ---------------------------------- */

const AZUL = '#1d4ed8';
const GRIS_TEXTO = '#334155';
const GRIS_SUAVE = '#64748b';

function datosEmpresa(informe: InformeGenerado): string[] {
  const e = informe.empresa;
  const lineas: string[] = [];
  const razon = e.razonSocial || e.nombre;
  lineas.push(razon);
  if (e.nombreComercial && e.nombreComercial !== razon) lineas.push(e.nombreComercial);
  const identificacion = [e.cif ? `CIF/NIF: ${e.cif}` : null, e.registroSanitario ? `Reg. sanitario: ${e.registroSanitario}` : null].filter(Boolean).join(' · ');
  if (identificacion) lineas.push(identificacion);
  if (e.direccion) lineas.push(e.direccion);
  const contacto = [e.telefono, e.email].filter(Boolean).join(' · ');
  if (contacto) lineas.push(contacto);
  return lineas;
}

function imagenLogo(informe: InformeGenerado): { dataUrl: string; formato: 'PNG' | 'JPEG' } | null {
  const logo = informe.empresa.logo?.trim();
  if (!logo) return null;
  if (logo.startsWith('data:image/png')) return { dataUrl: logo, formato: 'PNG' };
  if (logo.startsWith('data:image/jpeg') || logo.startsWith('data:image/jpg')) return { dataUrl: logo, formato: 'JPEG' };
  if (logo.startsWith('data:image/')) return { dataUrl: logo, formato: 'PNG' };
  return null;
}

export async function exportarInformePDF(informe: InformeGenerado): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const anchoPagina = doc.internal.pageSize.getWidth();
  const altoPagina = doc.internal.pageSize.getHeight();
  const margen = 12;
  const anchoUtil = anchoPagina - margen * 2;

  // --- Cabecera de la primera página: logotipo + empresa + título ---
  let y = margen;
  const logo = imagenLogo(informe);
  let xTexto = margen;
  if (logo) {
    try {
      doc.addImage(logo.dataUrl, logo.formato, margen, y, 34, 20, undefined, 'FAST');
      xTexto = margen + 38;
    } catch { /* logotipo no válido: se omite */ }
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(AZUL);
  const lineasEmpresa = datosEmpresa(informe);
  doc.text(lineasEmpresa[0] ?? informe.empresa.nombre, xTexto, y + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(GRIS_TEXTO);
  lineasEmpresa.slice(1).forEach((linea, i) => doc.text(linea, xTexto, y + 9 + i * 4.5));
  y += 6 + lineasEmpresa.length * 4.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor('#0f172a');
  const tituloLineas = doc.splitTextToSize(informe.titulo, anchoUtil) as string[];
  tituloLineas.forEach((linea, i) => doc.text(linea, margen, y + 8 + i * 7));
  y += 8 + tituloLineas.length * 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(GRIS_TEXTO);
  const descripcion = doc.splitTextToSize(informe.descripcion, anchoUtil) as string[];
  descripcion.forEach(linea => { doc.text(linea, margen, y); y += 4.5; });
  y += 1.5;

  // --- Datos del informe: emisión, ámbito y filtros ---
  doc.setFontSize(9);
  const meta: [string, string][] = [
    ['Fecha de emisión', fmtFechaHora(informe.generadoEn)],
    ['Ámbito', informe.establecimientos.length ? informe.establecimientos.map(e => e.nombre).join(', ') : 'Todos los establecimientos'],
  ];
  if (informe.filtrosAplicados.length) {
    meta.push(['Filtros aplicados', informe.filtrosAplicados.map(f => `${f.etiqueta}: ${f.valor}`).join(' · ')]);
  }
  for (const [etiqueta, valor] of meta) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(GRIS_TEXTO);
    doc.text(`${etiqueta}:`, margen, y);
    doc.setFont('helvetica', 'normal');
    const lineas = doc.splitTextToSize(valor, anchoUtil - 38) as string[];
    lineas.forEach((linea, i) => doc.text(linea, margen + 38, y + i * 4.2));
    y += lineas.length * 4.2 + 0.8;
  }
  y += 2;

  // --- Secciones ---
  for (const seccion of informe.secciones) {
    if (y > altoPagina - 45) { doc.addPage(); y = margen; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(AZUL);
    doc.text(seccion.titulo, margen, y);
    y += 3;

    const columnas = seccion.columnas;
    const totalAncho = columnas.reduce((s, c) => s + (c.ancho ?? 24), 0) || 1;
    const escala = anchoUtil / totalAncho;
    const head = columnas.map(c => c.titulo);
    const body = seccion.filas.map(fila => columnas.map(c => formatearCelda(c, fila[c.clave] ?? null)));

    const tabla = autoTable(doc, {
      startY: y,
      head: [head],
      body,
      margin: { left: margen, right: margen, top: 14, bottom: 16 },
      tableWidth: anchoUtil,
      columnStyles: Object.fromEntries(columnas.map((c, i) => [i, {
        cellWidth: (c.ancho ?? 24) * escala,
        halign: c.alineacion ?? 'left',
      }])),
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 1.6, textColor: GRIS_TEXTO, lineColor: '#e2e8f0', lineWidth: 0.2 },
      headStyles: { fillColor: AZUL, textColor: '#ffffff', fontStyle: 'bold', fontSize: 8 },
      alternateRowStyles: { fillColor: '#f1f5f9' },
    });
    y = tabla.finalY + 4;

    if (seccion.resumen?.length) {
      if (y > altoPagina - 30) { doc.addPage(); y = margen; }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(GRIS_TEXTO);
      for (const r of seccion.resumen) {
        doc.text(`${r.etiqueta}:`, margen, y);
        doc.setFont('helvetica', 'normal');
        doc.text(r.valor, margen + 78, y);
        doc.setFont('helvetica', 'bold');
        y += 4.5;
      }
      y += 2;
    }
    y += 4;
  }

  // --- Notas ---
  if (informe.notas.length) {
    if (y > altoPagina - 35) { doc.addPage(); y = margen; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(AZUL);
    doc.text('Notas', margen, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(GRIS_TEXTO);
    for (const nota of informe.notas) {
      const lineas = doc.splitTextToSize(nota, anchoUtil) as string[];
      for (const linea of lineas) {
        if (y > altoPagina - 18) { doc.addPage(); y = margen; }
        doc.text(linea, margen, y);
        y += 4.2;
      }
      y += 1;
    }
  }

  // --- Espacio de firma del responsable ---
  if (y > altoPagina - 42) { doc.addPage(); y = margen; }
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(GRIS_TEXTO);
  doc.text('Firma del responsable', margen, y);
  y += 14;
  doc.setDrawColor(GRIS_SUAVE);
  doc.setLineWidth(0.3);
  doc.line(margen, y, margen + 80, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Nombre y apellidos:', margen, y + 6);
  doc.line(margen + 38, y + 6, margen + 110, y + 6);
  doc.text('Fecha:', margen + 118, y + 6);
  doc.line(margen + 132, y + 6, margen + 170, y + 6);

  // --- Pie con numeración en todas las páginas ---
  const totalPaginas = doc.getNumberOfPages();
  for (let i = 1; i <= totalPaginas; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(GRIS_SUAVE);
    doc.text(`${informe.titulo} · ${informe.empresa.nombre}`, margen, altoPagina - 8);
    doc.text(`Página ${i} de ${totalPaginas}`, anchoPagina - margen, altoPagina - 8, { align: 'right' });
  }

  doc.save(`${nombreBase(informe)}.pdf`);
}

/* --------------------------------- Excel --------------------------------- */

export async function exportarInformeExcel(informe: InformeGenerado): Promise<void> {
  const libro = new ExcelJS.Workbook();
  libro.creator = informe.empresa.nombre;
  libro.created = new Date(informe.generadoEn);

  const portada = libro.addWorksheet('Portada');
  portada.sheetProperties.pageSetUpPr.fitToPage = true;
  portada.pageSetup.orientation = 'portrait';
  portada.pageSetup.paperSize = 9; // A4
  portada.columns = [{ width: 28 }, { width: 90 }];
  const tituloCelda = portada.getCell('A1');
  tituloCelda.value = informe.titulo;
  tituloCelda.font = { size: 16, bold: true, color: { argb: 'FF1D4ED8' } };
  portada.mergeCells('A1:B1');
  const filasPortada: [string, string][] = [
    ['Empresa', informe.empresa.razonSocial || informe.empresa.nombre],
    ...(informe.empresa.cif ? [['CIF/NIF', informe.empresa.cif] as [string, string]] : []),
    ...(informe.empresa.registroSanitario ? [['Registro sanitario', informe.empresa.registroSanitario] as [string, string]] : []),
    ...(informe.empresa.direccion ? [['Dirección', informe.empresa.direccion] as [string, string]] : []),
    ['Fecha de emisión', fmtFechaHora(informe.generadoEn)],
    ['Ámbito', informe.establecimientos.length ? informe.establecimientos.map(e => e.nombre).join(', ') : 'Todos los establecimientos'],
    ['Descripción', informe.descripcion],
    ...informe.filtrosAplicados.map(f => [`Filtro: ${f.etiqueta}`, f.valor] as [string, string]),
  ];
  filasPortada.forEach(([etiqueta, valor], i) => {
    const fila = portada.getRow(i + 3);
    fila.getCell(1).value = etiqueta;
    fila.getCell(1).font = { bold: true };
    fila.getCell(2).value = valor;
    fila.getCell(2).alignment = { wrapText: true, vertical: 'top' };
  });
  let filaNotas = filasPortada.length + 4;
  portada.getCell(`A${filaNotas}`).value = 'Notas';
  portada.getCell(`A${filaNotas}`).font = { bold: true, color: { argb: 'FF1D4ED8' } };
  for (const nota of informe.notas) {
    filaNotas += 1;
    const fila = portada.getRow(filaNotas);
    fila.getCell(2).value = nota;
    fila.getCell(2).alignment = { wrapText: true, vertical: 'top' };
    portada.mergeCells(`A${filaNotas}:B${filaNotas}`);
  }
  const filaFirma = filaNotas + 2;
  portada.getCell(`A${filaFirma}`).value = 'Firma del responsable';
  portada.getCell(`A${filaFirma}`).font = { bold: true };
  portada.getCell(`A${filaFirma + 2}`).value = 'Nombre y apellidos:';
  portada.getCell(`A${filaFirma + 3}`).value = 'Fecha:';

  const usados = new Set<string>();
  for (const seccion of informe.secciones) {
    let nombreHoja = slug(seccion.titulo).slice(0, 31) || 'Seccion';
    let sufijo = 2;
    while (usados.has(nombreHoja.toLocaleLowerCase('es'))) nombreHoja = `${slug(seccion.titulo).slice(0, 28)}-${sufijo++}`;
    usados.add(nombreHoja.toLocaleLowerCase('es'));
    const hoja = libro.addWorksheet(nombreHoja);
    hoja.sheetProperties.pageSetUpPr.fitToPage = true;
    hoja.pageSetup.orientation = seccion.columnas.length > 8 ? 'landscape' : 'portrait';
    hoja.pageSetup.paperSize = 9;
    hoja.pageSetup.fitToWidth = 1;
    hoja.pageSetup.fitToHeight = 0;
    hoja.oddHeader.center.text = `${informe.titulo} · ${informe.empresa.nombre}`;
    hoja.oddHeader.center.size = 9;
    hoja.oddFooter.center.text = 'Página &P de &N';
    hoja.oddFooter.center.size = 9;
    hoja.columns = seccion.columnas.map(c => ({ header: c.titulo, key: c.clave, width: Math.max(11, Math.min(60, (c.ancho ?? 24) * 0.9)) }));
    const cabecera = hoja.getRow(1);
    cabecera.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cabecera.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };
    cabecera.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: seccion.columnas.length } };
    hoja.freezePanes = { xSplit: 0, ySplit: 1 };

    for (const fila of seccion.filas) {
      const obj: Record<string, string | number | null> = {};
      for (const col of seccion.columnas) {
        const valor = fila[col.clave] ?? null;
        obj[col.clave] = col.formato === 'numero' || col.formato === 'moneda'
          ? (typeof valor === 'number' ? valor : null)
          : formatearCelda(col, valor);
      }
      const filaExcel = hoja.addRow(obj);
      seccion.columnas.forEach((col, i) => {
        const celda = filaExcel.getCell(i + 1);
        if (col.formato === 'moneda') celda.numFmt = '#,##0.00" €"';
        if (col.formato === 'numero') celda.numFmt = '#,##0.###';
        if (col.alineacion === 'right') celda.alignment = { horizontal: 'right' };
        if (col.alineacion === 'center') celda.alignment = { horizontal: 'center' };
      });
    }

    if (seccion.resumen?.length) {
      hoja.addRow([]);
      for (const r of seccion.resumen) {
        const filaResumen = hoja.addRow([r.etiqueta, r.valor]);
        filaResumen.getCell(1).font = { bold: true };
      }
    }
  }

  const buffer = await libro.xlsx.writeBuffer();
  descargarBlob(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${nombreBase(informe)}.xlsx`);
}

/* ---------------------------------- CSV ---------------------------------- */

const escaparCSV = (valor: string) => {
  const seguro = /^[\s]*[=+@-]/.test(valor) ? `'${valor}` : valor;
  return /[",\n\r;]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
};

export function exportarInformeCSV(informe: InformeGenerado): void {
  const lineas: string[] = [];
  const cabecera = (etiqueta: string, valor: string) => lineas.push(`${escaparCSV(etiqueta)};${escaparCSV(valor)}`);
  cabecera('Informe', informe.titulo);
  cabecera('Empresa', informe.empresa.razonSocial || informe.empresa.nombre);
  if (informe.empresa.cif) cabecera('CIF/NIF', informe.empresa.cif);
  cabecera('Fecha de emisión', fmtFechaHora(informe.generadoEn));
  cabecera('Ámbito', informe.establecimientos.length ? informe.establecimientos.map(e => e.nombre).join(', ') : 'Todos los establecimientos');
  for (const f of informe.filtrosAplicados) cabecera(`Filtro: ${f.etiqueta}`, f.valor);
  lineas.push('');

  for (const seccion of informe.secciones) {
    lineas.push(escaparCSV(seccion.titulo));
    lineas.push(seccion.columnas.map(c => escaparCSV(c.titulo)).join(';'));
    for (const fila of seccion.filas) {
      lineas.push(seccion.columnas.map(c => escaparCSV(formatearCelda(c, fila[c.clave] ?? null))).join(';'));
    }
    if (seccion.resumen?.length) {
      lineas.push('');
      for (const r of seccion.resumen) lineas.push(`${escaparCSV(r.etiqueta)};${escaparCSV(r.valor)}`);
    }
    lineas.push('');
  }
  for (const nota of informe.notas) lineas.push(escaparCSV(`Nota: ${nota}`));

  const blob = new Blob(['\uFEFF' + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  descargarBlob(blob, `${nombreBase(informe)}.csv`);
}
