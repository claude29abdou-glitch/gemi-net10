// Bascule sur SQL Server depuis Paramètres › SQL Server, tous les écrans sur SQL Server, puis retour à SQLite.
// Joué seulement si GEMI_TEST_SQLSERVER donne un SQL Server de test (jamais celui de production).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { checkPage, fillStable, launch, login, pages, screenshot, url } from './lib.mjs';

const connection = process.env.GEMI_TEST_SQLSERVER;

function parse(cs) {
  const parts = Object.fromEntries(cs.split(';').filter(Boolean).map((p) => {
    const i = p.indexOf('=');
    return [p.slice(0, i).trim().toLowerCase(), p.slice(i + 1).trim()];
  }));
  const [server, port] = (parts.server ?? parts['data source'] ?? '').split(',');
  return { server, port: port ?? '1433', user: parts['user id'] ?? parts.uid, password: parts.password ?? parts.pwd };
}

test('bascule sur SQL Server puis retour à SQLite', { skip: !connection && 'GEMI_TEST_SQLSERVER non défini' }, async () => {
  const target = parse(connection);
  const database = `GEMI_UI_${Date.now()}`;
  const { browser, page, errors } = await launch();
  try {
    await login(page);
    await page.goto(`${url}/settings?tab=sqlserver`);
    await page.waitForTimeout(2000);
    await fillStable(page, 'input[placeholder="SRV-SQL01"]', target.server);
    await fillStable(page, 'input[placeholder="GEMI"]', 'GEMI_UI_Synchro');
    await fillStable(page, 'input[placeholder="sa"]', target.user);
    await fillStable(page, 'input[type="password"]', target.password);
    await page.getByText('Enregistrer', { exact: false }).first().click();
    await page.waitForTimeout(2000);
    await page.reload();
    await page.waitForTimeout(2500);

    const section = () => page.locator('section', { hasText: 'Migrer les données vers une base SQL Server' });
    await section().locator('input[dir="ltr"]').fill(database);
    await section().locator('input[type="checkbox"]').check();
    await section().getByRole('button', { name: 'Migrer vers SQL Server' }).click();
    await page.locator('div.fixed.inset-0').getByRole('button', { name: 'Migrer et basculer' }).click();
    await section().getByText('SIGMAT travaille sur la base SQL Server').waitFor({ timeout: 120_000 });
    await screenshot(page, 'sqlserver-bascule');

    // Tous les écrans lisent maintenant SQL Server (SQL SQLite traduit à la volée).
    for (const path of pages) {
      await page.goto(`${url}${path}`);
      await checkPage(page, errors, `SQL Server ${path}`);
    }

    await page.goto(`${url}/settings?tab=sqlserver`);
    await page.waitForTimeout(2000);
    await section().getByRole('button', { name: 'Revenir à SQLite' }).click();
    await page.locator('div.fixed.inset-0').getByRole('button', { name: 'Revenir à SQLite' }).click();
    await section().getByText('SIGMAT travaille de nouveau sur SQLite').waitFor({ timeout: 120_000 });
    assert.equal(await section().getByText('SIGMAT travaille sur la base SQL Server').count(), 0);

    await page.goto(`${url}/equipment`);
    await checkPage(page, errors, 'retour SQLite /equipment');
  } finally {
    await browser.close();
    // La base SQL Server n'est jamais supprimée par GEMI : on retire celle de l'essai si sqlcmd est disponible.
    try {
      execFileSync('sqlcmd', ['-C', '-S', `${target.server},${target.port}`, '-U', target.user, '-P', target.password, '-Q',
        `IF DB_ID(N'${database}') IS NOT NULL BEGIN ALTER DATABASE [${database}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${database}]; END`],
      { stdio: 'ignore' });
    } catch {
      console.log(`# Base de test à supprimer sur SQL Server : ${database}`);
    }
  }
});
