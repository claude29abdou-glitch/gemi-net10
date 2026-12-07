import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { IMPORT_TEMPLATES } from '../src/lib/import-templates.js';

const modelsDir = path.join(process.cwd(), 'public', 'models');
if (!fs.existsSync(modelsDir)) {
  fs.mkdirSync(modelsDir, { recursive: true });
}

function escapeXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function createExcelFile(rows, sheetName, filePath) {
  const workbook = new ExcelJS.Workbook();
  const safeSheetName = String(sheetName || 'Modele').replace(/[:\\/?*[\]]/g, '-').slice(0, 31);
  const worksheet = workbook.addWorksheet(safeSheetName);

  const headers = [...new Set(rows.flatMap((row) => Object.keys(row || {})))];
  worksheet.addRow(headers);
  for (const row of rows) {
    worksheet.addRow(headers.map((h) => row[h] ?? ''));
  }

  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  headerRow.alignment = { vertical: 'middle', wrapText: true };
  worksheet.views = [{ state: 'frozen', ySplit: 1 }];
  if (headers.length) worksheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };

  headers.forEach((header, index) => {
    const longest = Math.max(String(header).length, ...rows.map((row) => String(row[header] ?? '').length));
    worksheet.getColumn(index + 1).width = Math.min(60, Math.max(12, longest + 4));
  });

  const buffer = await workbook.xlsx.writeBuffer();
  fs.writeFileSync(filePath, Buffer.from(buffer));
}

async function createWordFile(headers, rows, title, filePath) {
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
    '<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="0F766E"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="20"/></w:rPr><w:t>' + escapeXml(h) + '</w:t></w:r></w:p></w:tc>'
  ).join('') + '</w:tr>';

  // Data rows
  for (const row of rows) {
    tableXml += '<w:tr>' + headers.map((h) => {
      const val = row[h] ?? '';
      return '<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/></w:tcPr><w:p><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>' + escapeXml(val) + '</w:t></w:r></w:p></w:tc>';
    }).join('') + '</w:tr>';
  }
  tableXml += '</w:tbl>';

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="0F172A"/></w:rPr><w:t>${escapeXml(title)}</w:t></w:r>
    </w:p>
    <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr><w:t>LOGECI - Modèle officiel d'importation | نموذج رسمي للاستيراد</w:t></w:r></w:p>
    <w:p><w:r><w:t> </w:t></w:r></w:p>
    ${tableXml}
  </w:body>
</w:document>`;

  zip.file('[Content_Types].xml', contentTypes);
  zip.file('_rels/.rels', rels);
  zip.file('word/document.xml', docXml);

  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync(filePath, buffer);
}

async function run() {
  console.log('Generating document models in public/models/ ...');
  for (const [key, tmpl] of Object.entries(IMPORT_TEMPLATES)) {
    // 1. Excel FR
    const xlsxFr = path.join(modelsDir, `${tmpl.fileBaseName}_fr.xlsx`);
    await createExcelFile(tmpl.sampleRowsFr, 'Modele_Import', xlsxFr);
    console.log(` Created ${path.basename(xlsxFr)}`);

    // 2. Excel AR
    const xlsxAr = path.join(modelsDir, `${tmpl.fileBaseName}_ar.xlsx`);
    await createExcelFile(tmpl.sampleRowsAr, 'نموذج_الاستيراد', xlsxAr);
    console.log(` Created ${path.basename(xlsxAr)}`);

    // 3. Word FR
    const docxFr = path.join(modelsDir, `${tmpl.fileBaseName}_fr.docx`);
    await createWordFile(Object.keys(tmpl.sampleRowsFr[0]), tmpl.sampleRowsFr, tmpl.title_fr, docxFr);
    console.log(` Created ${path.basename(docxFr)}`);

    // 4. Word AR
    const docxAr = path.join(modelsDir, `${tmpl.fileBaseName}_ar.docx`);
    await createWordFile(Object.keys(tmpl.sampleRowsAr[0]), tmpl.sampleRowsAr, tmpl.title_ar, docxAr);
    console.log(` Created ${path.basename(docxAr)}`);
  }
  console.log('All models generated successfully!');
}

run().catch((err) => {
  console.error('Error generating models:', err);
  process.exit(1);
});
