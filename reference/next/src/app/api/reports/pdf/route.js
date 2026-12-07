import { NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { situationPrintHtml } from '@/lib/report-html';
import { htmlToPdf, PdfBrowserMissingError } from '@/lib/report-pdf';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const runtime = 'nodejs';

const MAX_ROWS = 20000;
const MAX_COLUMNS = 40;
const text = (value, max = 500) => String(value ?? '').slice(0, max);

// Keeps only the expected shape of the report sent by the client: the template escapes
// every value, this just bounds the sizes and drops anything unexpected.
function sanitizeReport(body) {
  const columns = (Array.isArray(body.columns) ? body.columns : []).slice(0, MAX_COLUMNS).map((col, index) => ({
    key: `c${index}`,
    sourceKey: text(col?.key, 64),
    label: text(col?.label, 120),
    align: ['center', 'end'].includes(col?.align) ? col.align : '',
    mono: Boolean(col?.mono),
  }));
  const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, MAX_ROWS).map((row) => Object.fromEntries(
    columns.map((col) => [col.key, text(row?.[col.sourceKey], 2000)]),
  ));
  const pairs = (list) => (Array.isArray(list) ? list : []).slice(0, 30)
    .map((item) => ({ label: text(item?.label, 120), value: text(item?.value, 500) }));

  return {
    isAr: Boolean(body.isAr),
    orientation: body.orientation === 'portrait' ? 'portrait' : 'landscape',
    title: text(body.title, 300) || 'État de sortie',
    subtitle: text(body.subtitle, 300),
    printedOn: text(body.printedOn, 40),
    filters: pairs(body.filters),
    totals: pairs(body.totals),
    columns,
    rows,
  };
}

function safeFileName(value) {
  const base = String(value || 'etat-de-sortie')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'etat-de-sortie';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

export async function POST(request) {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ error: 'غير مصرح بالدخول' }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Requête invalide' }, { status: 400 });
  }
  if (!Array.isArray(body?.columns) || body.columns.length === 0) {
    return NextResponse.json({ error: 'Choisissez au moins une colonne / اختر عموداً واحداً على الأقل' }, { status: 400 });
  }

  try {
    const report = sanitizeReport(body);
    const [esg, anp] = await Promise.all(['esg', 'anp'].map((name) =>
      readFile(path.join(process.cwd(), 'public', 'branding', `${name}.png`))));
    report.logoEsg = `data:image/png;base64,${esg.toString('base64')}`;
    report.logoAnp = `data:image/png;base64,${anp.toString('base64')}`;
    const pdf = await htmlToPdf(situationPrintHtml(report));
    const fileName = safeFileName(body.fileName);
    return new NextResponse(pdf, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof PdfBrowserMissingError) {
      return NextResponse.json({
        error: 'Génération PDF indisponible sur le serveur (Microsoft Edge introuvable). Utilisez « Imprimer » puis « Enregistrer en PDF ». / تعذر توليد PDF على الخادم، استعمل الطباعة ثم الحفظ بصيغة PDF.',
        code: 'NO_PDF_BROWSER',
      }, { status: 501 });
    }
    console.error('Report PDF error:', error);
    return NextResponse.json({ error: 'Échec de la génération du PDF / تعذر توليد ملف PDF' }, { status: 500 });
  }
}
