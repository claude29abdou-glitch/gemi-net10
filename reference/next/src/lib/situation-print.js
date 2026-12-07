'use client';

// Printable « situation » of the inventory (equipment OR consumables, magasin OR distributed),
// A4, printed from a hidden iframe so the app's official-document print rules
// (C11/C12) do not interfere. The HTML itself lives in report-html.js (shared with the PDF export).

import { printHtml } from '@/lib/maintenance-vouchers';
import { situationPrintHtml } from '@/lib/report-html';

export { situationPrintHtml };

export function printSituation(options) {
  printHtml(situationPrintHtml(options));
}
