// Outils communs aux scénarios : navigateur, connexion, et contrôle qu'une page s'affiche sans erreur.
import assert from 'node:assert/strict';
import { readFileSync, statSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

export const url = process.env.GEMI_UI_URL;
export const adminPassword = 'Ui_Test_2026!';

export async function launch() {
  const channel = process.env.GEMI_UI_BROWSER ?? (process.platform === 'win32' ? 'msedge' : undefined);
  // GEMI_UI_EXECUTABLE : navigateur déjà installé à utiliser tel quel (évite « npx playwright install »).
  const executablePath = process.env.GEMI_UI_EXECUTABLE;
  const browser = await chromium.launch(executablePath ? { executablePath }
    : channel && channel !== 'chromium' ? { channel } : {});
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { browser, page, errors };
}

export async function login(page, password = adminPassword) {
  await page.goto(`${url}/login`);
  await page.fill('#username', 'admin');
  await page.fill('#password', password);
  await page.click('#login-submit');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

/**
 * Remplit un champ d'un écran Blazor : tant que le circuit n'est pas actif, le rendu interactif peut remplacer la page
 * pré-rendue et effacer la saisie. On attend le circuit, puis on vérifie que la valeur est restée.
 */
export async function fillStable(page, selector, value) {
  await page.waitForFunction(() => !!window.Blazor);
  for (let attempt = 0; attempt < 10; attempt++) {
    await page.fill(selector, value);
    await page.waitForTimeout(500);
    if (await page.inputValue(selector) === value) return;
  }
  throw new Error(`Saisie effacée par l'écran : ${selector}`);
}

/** Lignes du journal du serveur écrites depuis la position donnée. */
const logSize = () => statSync(process.env.GEMI_UI_LOG).size;
const logSince = (start) => readFileSync(process.env.GEMI_UI_LOG).subarray(start).toString('utf8');

export async function screenshot(page, name) {
  const dir = path.join(process.env.GEMI_UI_WORK, 'captures');
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
}

/**
 * Vérifie que la page (déjà ouverte) fonctionne : pas d'erreur JavaScript, pas de bandeau d'erreur Blazor,
 * pas d'écran « GEMI indisponible », pas d'erreur côté serveur pendant l'affichage. Clique chaque onglet présent.
 */
export async function checkPage(page, errors, label) {
  const start = logSize();
  await page.waitForTimeout(1500);
  const tabs = page.locator('[role="tab"]');
  for (let i = 0; i < await tabs.count(); i++) {
    await tabs.nth(i).click();
    await page.waitForTimeout(700);
  }
  const blazorError = await page.locator('#blazor-error-ui').evaluateAll((els) => els.some((e) => getComputedStyle(e).display !== 'none'));
  const reconnect = await page.locator('#components-reconnect-modal').evaluateAll((els) =>
    els.some((e) => e.open || e.classList.contains('components-reconnect-show') || e.classList.contains('components-reconnect-failed')));
  // « fail: Catégorie[0] » est suivi de la ligne du message (Échec de GetEquipmentListQuery…) : les deux sont gardées.
  const lines = logSince(start).split(/\r?\n/);
  const serverErrors = lines.flatMap((l, i) => (/^fail:|Unhandled exception/.test(l) ? [`${l.trim()} ${(lines[i + 1] ?? '').trim()}`] : []));
  if (errors.length || blazorError || reconnect || serverErrors.length) await screenshot(page, label.replace(/[^\w-]+/g, '_'));
  assert.deepEqual(errors, [], `${label} : erreur JavaScript`);
  assert.equal(blazorError, false, `${label} : bandeau d'erreur Blazor affiché`);
  assert.equal(reconnect, false, `${label} : écran de reconnexion affiché`);
  assert.deepEqual(serverErrors, [], `${label} : erreur côté serveur`);
}

/** Pages du menu (contrôleurs MVC qui hébergent les écrans Blazor). */
export const pages = [
  '/', '/equipment', '/consumables', '/documents', '/inventory', '/maintenance', '/acquisitions',
  '/reports', '/import', '/settings', '/administration',
];
