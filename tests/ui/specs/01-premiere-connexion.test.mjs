// Installation neuve : le compte admin sans mot de passe doit d'abord en définir un, puis se reconnecter avec.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adminPassword, checkPage, fillStable, launch, login, url } from './lib.mjs';

test('première connexion : définir le mot de passe administrateur', async () => {
  const { browser, page, errors } = await launch();
  try {
    await page.goto(`${url}/login`);
    await page.click('#login-submit');
    await page.waitForURL(/changePassword=1/);

    // Tant que le mot de passe n'est pas défini, les autres pages restent fermées.
    await page.goto(`${url}/equipment`);
    await page.waitForURL(/changePassword=1/);

    await fillStable(page, 'input[name="newPassword"]', adminPassword);
    await fillStable(page, 'input[name="confirmPassword"]', adminPassword);
    await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click();
    await page.waitForURL((u) => !u.search.includes('changePassword'));
    await checkPage(page, errors, 'changement de mot de passe');

    await page.context().clearCookies();
    await page.goto(`${url}/login`);
    await page.click('#login-submit');
    await page.waitForTimeout(1500);
    assert.match(page.url(), /\/login/, 'le mot de passe vide ne doit plus fonctionner');

    await login(page);
    await page.goto(`${url}/equipment`);
    assert.doesNotMatch(page.url(), /changePassword|login/);
    await checkPage(page, errors, 'connexion avec le nouveau mot de passe');
  } finally {
    await browser.close();
  }
});
