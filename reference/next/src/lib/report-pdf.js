// Server-side HTML → PDF, offline: renders the page with the Chromium browser already present
// on the Windows host (Microsoft Edge, otherwise Google Chrome) in headless mode.
// No npm dependency and full Arabic / RTL shaping, since the browser's own engine lays it out.
// GEMI_PDF_BROWSER may point to another Chromium-based executable.

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RENDER_TIMEOUT_MS = 90_000;

function browserCandidates() {
  const env = process.env;
  const roots = [env['PROGRAMFILES(X86)'], env.PROGRAMFILES, env.LOCALAPPDATA].filter(Boolean);
  return [
    env.GEMI_PDF_BROWSER,
    ...roots.map((root) => path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
    ...roots.map((root) => path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
}

export function findPdfBrowser() {
  return browserCandidates().find((candidate) => existsSync(candidate)) || null;
}

function run(executable, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('PDF rendering timed out'));
    }, RENDER_TIMEOUT_MS);
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`PDF renderer exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

export class PdfBrowserMissingError extends Error {}

// html: complete, already-escaped document. Returns the PDF bytes.
export async function htmlToPdf(html) {
  const browser = findPdfBrowser();
  if (!browser) throw new PdfBrowserMissingError('No Edge/Chrome executable found for PDF rendering');

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gemi-report-'));
  const htmlPath = path.join(workDir, 'report.html');
  const pdfPath = path.join(workDir, 'report.pdf');
  try {
    await fs.writeFile(htmlPath, html, 'utf8');
    await run(browser, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      // Scripts stay enabled: headless --print-to-pdf silently writes nothing without them.
      // The report itself carries a CSP that forbids any script or external resource.
      '--no-pdf-header-footer',
      '--print-to-pdf-no-header',
      `--user-data-dir=${path.join(workDir, 'profile')}`,
      `--print-to-pdf=${pdfPath}`,
      pathToFileURL(htmlPath).href,
    ]);
    return await fs.readFile(pdfPath);
  } finally {
    // The headless browser may keep its profile locked a moment after exiting.
    await fs.rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}
