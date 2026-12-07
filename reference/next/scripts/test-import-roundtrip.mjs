import fs from 'fs';
import path from 'path';
import { readExcelRows, readDocxRows } from '../src/lib/excel-client.js';
import { mapRowFields } from '../src/lib/import-templates.js';

async function test() {
  console.log('Testing reading generated models...');

  // Test reading Excel OM
  const xlsxPath = path.join(process.cwd(), 'public', 'models', 'LOGECI_Modele_Equipement_OM_ar.xlsx');
  const xlsxBuffer = fs.readFileSync(xlsxPath);
  const fakeXlsxFile = {
    name: 'test.xlsx',
    size: xlsxBuffer.length,
    arrayBuffer: async () => xlsxBuffer.buffer.slice(xlsxBuffer.byteOffset, xlsxBuffer.byteOffset + xlsxBuffer.byteLength),
  };
  const xlsxRows = await readExcelRows(fakeXlsxFile);
  console.log('Excel read back rows count:', xlsxRows.length);
  console.log('First Excel row mapped:', mapRowFields(xlsxRows[0]));

  // Test reading Word OM
  const docxPath = path.join(process.cwd(), 'public', 'models', 'LOGECI_Modele_Equipement_OM_ar.docx');
  const docxBuffer = fs.readFileSync(docxPath);
  const fakeDocxFile = {
    name: 'test.docx',
    size: docxBuffer.length,
    arrayBuffer: async () => docxBuffer.buffer.slice(docxBuffer.byteOffset, docxBuffer.byteOffset + docxBuffer.byteLength),
  };
  const docxRows = await readDocxRows(fakeDocxFile);
  console.log('Word read back rows count:', docxRows.length);
  console.log('First Word row mapped:', mapRowFields(docxRows[0]));

  console.log('Roundtrip test passed!');
}

test().catch((err) => {
  console.error('Test error:', err);
  process.exit(1);
});
