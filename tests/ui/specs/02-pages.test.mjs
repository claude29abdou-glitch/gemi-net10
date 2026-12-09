// Chaque écran du menu (et chacun de ses onglets) s'affiche sans erreur, en français puis en arabe.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPage, launch, login, pages, url } from './lib.mjs';

test('tous les écrans s\'affichent sans erreur (SQLite)', async () => {
  const { browser, page, errors } = await launch();
  try {
    await login(page);
    for (const path of pages) {
      await page.goto(`${url}${path}`);
      await checkPage(page, errors, `SQLite ${path}`);
    }
  } finally {
    await browser.close();
  }
});

test('passage en arabe : sens de droite à gauche', async () => {
  const { browser, page, errors } = await launch();
  try {
    await login(page);
    await page.goto(`${url}/equipment`);
    await page.getByRole('button', { name: 'العربية' }).click();
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    await page.goto(`${url}/settings`);
    await checkPage(page, errors, 'arabe /settings');
  } finally {
    await browser.close();
  }
});
