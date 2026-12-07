'use client';

import { REPORT_HEADER_LINES, REPORT_SIGNATURE } from './report-branding.js';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function escapeXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function newWorkbook() {
  const excelModule = await import('exceljs/dist/exceljs.min.js');
  const ExcelJS = excelModule.default || excelModule;
  return new ExcelJS.Workbook();
}

async function imageDataUrl(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Logo introuvable : ${url}`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error(`Lecture du logo impossible : ${url}`));
    reader.readAsDataURL(blob);
  });
}

// rows: array of objects. columns (optional): ordered column names; by default the keys of
// the first row (columns present only in later rows would otherwise be lost).
export async function downloadExcel(rows, sheetName, fileName, columns = null, options = {}) {
  if (!Array.isArray(rows)) throw new Error('downloadExcel(rows, sheetName, fileName, columns?) : rows doit être un tableau');
  const workbook = await newWorkbook();
  // Excel forbids : \ / ? * [ ] in sheet names and limits them to 31 characters.
  const safeSheetName = String(sheetName || 'Export').replace(/[:\\/?*[\]]/g, '-').slice(0, 31) || 'Export';
  const worksheet = workbook.addWorksheet(safeSheetName);
  const headers = Array.isArray(columns) && columns.length
    ? columns
    : [...new Set(rows.flatMap((row) => Object.keys(row || {})))];
  const officialReport = Boolean(options.officialReportTitle);
  const tableHeaderRow = officialReport ? 9 : 1;
  const pageColumns = officialReport ? Math.max(7, headers.length) : headers.length;
  if (officialReport) {
    REPORT_HEADER_LINES.forEach((line, index) => {
      const rowNumber = index + 1;
      worksheet.mergeCells(rowNumber, 2, rowNumber, pageColumns - 1);
      const cell = worksheet.getCell(rowNumber, 2);
      cell.value = line;
      cell.font = { name: 'Times New Roman', size: 10, bold: true };
      cell.alignment = { horizontal: 'center', vertical: 'middle', shrinkToFit: true };
      worksheet.getRow(rowNumber).height = 19;
    });
    worksheet.getRow(6).height = 9;
    worksheet.mergeCells(7, 1, 7, pageColumns);
    const titleCell = worksheet.getCell(7, 1);
    titleCell.value = options.officialReportTitle;
    titleCell.font = { size: 14, bold: true };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    worksheet.getRow(7).height = 25;
    worksheet.getRow(8).height = 9;
    const [esg, anp] = await Promise.all([
      imageDataUrl('/branding/esg.png'),
      imageDataUrl('/branding/anp.png'),
    ]);
    worksheet.addImage(workbook.addImage({ base64: esg, extension: 'png' }), {
      tl: { col: 0, row: 0 }, ext: { width: 62, height: 72 },
    });
    worksheet.addImage(workbook.addImage({ base64: anp, extension: 'png' }), {
      tl: { col: pageColumns - 1, row: 0 }, ext: { width: 62, height: 72 },
    });
  }
  worksheet.addRow(headers);
  for (const row of rows) {
    worksheet.addRow(headers.map((header) => row[header] ?? ''));
  }

  // Readable sheet: bold frozen header row, filters, column widths fitted to the content.
  const headerRow = worksheet.getRow(tableHeaderRow);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  headerRow.alignment = { vertical: 'middle', wrapText: true };
  worksheet.views = [{ state: 'frozen', ySplit: tableHeaderRow }];
  if (headers.length) worksheet.autoFilter = { from: { row: tableHeaderRow, column: 1 }, to: { row: tableHeaderRow, column: headers.length } };
  headers.forEach((header, index) => {
    const longest = Math.max(String(header).length, ...rows.map((row) => String(row[header] ?? '').length));
    worksheet.getColumn(index + 1).width = Math.min(60, Math.max(10, longest + 2));
  });
  if (officialReport) {
    for (let column = headers.length + 1; column <= pageColumns; column++) {
      worksheet.getColumn(column).width = 12;
    }
    const signatureRow = tableHeaderRow + rows.length + 2;
    worksheet.mergeCells(signatureRow, Math.max(1, pageColumns - 2), signatureRow, pageColumns);
    const signatureCell = worksheet.getCell(signatureRow, Math.max(1, pageColumns - 2));
    signatureCell.value = REPORT_SIGNATURE;
    signatureCell.font = { bold: true, size: 11 };
    signatureCell.alignment = { horizontal: 'center', vertical: 'middle' };
    worksheet.getRow(signatureRow).height = 38;
    worksheet.pageSetup = {
      paperSize: 9,
      orientation: options.orientation === 'portrait' ? 'portrait' : 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printArea: `A1:${worksheet.getColumn(pageColumns).letter}${signatureRow}`,
    };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blobUrl = URL.createObjectURL(new Blob([buffer], { type: XLSX_MIME }));
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

export async function downloadWord(headers, rows, title, fileName) {
  const JSZipModule = await import('jszip');
  const JSZip = JSZipModule.default || JSZipModule;
  const zip = new JSZip();

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  let tableXml = '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="single" w:sz="6" w:space="0" w:color="0F766E"/><w:left w:val="single" w:sz="6" w:space="0" w:color="0F766E"/><w:bottom w:val="single" w:sz="6" w:space="0" w:color="0F766E"/><w:right w:val="single" w:sz="6" w:space="0" w:color="0F766E"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tblBorders></w:tblPr>';

  // Header row
  tableXml += '<w:tr><w:trPr><w:tblHeader/></w:trPr>' + headers.map((h) => 
    '<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="0F766E"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="22"/></w:rPr><w:t>' + escapeXml(h) + '</w:t></w:r></w:p></w:tc>'
  ).join('') + '</w:tr>';

  // Data rows
  for (const row of rows) {
    tableXml += '<w:tr>' + headers.map((h) => {
      const val = row[h] ?? '';
      return '<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/></w:tcPr><w:p><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>' + escapeXml(val) + '</w:t></w:r></w:p></w:tc>';
    }).join('') + '</w:tr>';
  }
  tableXml += '</w:tbl>';

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:b/><w:sz w:val="30"/><w:color w:val="0F172A"/></w:rPr><w:t>${escapeXml(title)}</w:t></w:r>
    </w:p>
    <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>LOGECI - Modèle officiel d'importation | نموذج رسمي للاستيراد</w:t></w:r></w:p>
    <w:p><w:r><w:t> </w:t></w:r></w:p>
    ${tableXml}
  </w:body>
</w:document>`;

  zip.file('[Content_Types].xml', contentTypes);
  zip.file('_rels/.rels', rels);
  zip.file('word/document.xml', docXml);

  const buffer = await zip.generateAsync({ type: 'blob' });
  const blobUrl = URL.createObjectURL(buffer);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

function cellText(value) {
  if (value == null) return '';
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) return value.richText.map((part) => part.text || '').join('');
    if ('text' in value) return String(value.text ?? '');
    if ('result' in value) return String(value.result ?? '');
    return '';
  }
  return String(value);
}

export async function readExcelRows(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error('حجم ملف Excel يجب ألا يتجاوز 10 ميغابايت');
  const workbook = await newWorkbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const worksheet = workbook.worksheets[0];
  if (!worksheet) return [];
  const headers = worksheet.getRow(1).values.map(cellText);
  const result = [];
  worksheet.eachRow({ includeEmpty: false }, (row, number) => {
    if (number === 1) return;
    if (result.length >= 5000) throw new Error('الملف يتجاوز الحد الأقصى البالغ 5000 صف');
    const record = {};
    headers.forEach((header, index) => {
      if (header) record[header] = cellText(row.getCell(index).value);
    });
    if (Object.values(record).some(Boolean)) result.push(record);
  });
  return result;
}

export async function readDocxRows(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error('حجم ملف Word يجب ألا يتجاوز 10 ميغابايت');
  const JSZipModule = await import('jszip');
  const JSZip = JSZipModule.default || JSZipModule;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) throw new Error('ملف Word غير صالح أو لا يحتوي على جدول بيانات');
  const xml = await docXmlFile.async('text');

  const rows = [];
  const trMatches = xml.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/g) || [];
  for (const tr of trMatches) {
    const rowCells = [];
    const tcMatches = tr.match(/<w:tc[\s>][\s\S]*?<\/w:tc>/g) || [];
    for (const tc of tcMatches) {
      const cellText = Array.from(tc.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g), (m) => m[1])
        .join('')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#39;/g, "'")
        .trim();
      rowCells.push(cellText);
    }
    if (rowCells.some(Boolean)) rows.push(rowCells);
  }

  if (rows.length < 2) throw new Error('لم يتم العثور على جدول يحتوي على صفوف بيانات في ملف Word');
  const headers = rows[0];
  const result = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const record = {};
    headers.forEach((header, index) => {
      if (header) record[header] = r[index] ?? '';
    });
    if (Object.values(record).some(Boolean)) result.push(record);
  }
  return result;
}

export async function readFileRows(file) {
  const fileName = (file?.name || '').toLowerCase();
  if (fileName.endsWith('.docx') || fileName.endsWith('.doc')) {
    return readDocxRows(file);
  }
  return readExcelRows(file);
}
