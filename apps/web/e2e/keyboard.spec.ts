import { expect, test, type Page } from '@playwright/test';
import {
  advance,
  grantMissionFleet,
  grantResourcesAndInfrastructure,
  injectCombat,
  newGame,
} from './helpers.ts';
import { makeCombatFixture } from './combatFixture.ts';

async function buildingDuration(page: Page): Promise<number> {
  return page.evaluate(() => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    return planet?.buildingQueue[0]?.durationMs ?? 0;
  });
}

test('lien d’évitement, raccourcis hors champ et dialogue au clavier', async ({ page }) => {
  await newGame(page);

  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('main');
  expect(await page.evaluate(() => window.location.hash)).not.toContain('main');

  await page.keyboard.press('4');
  await expect(page.getByRole('heading', { level: 1, name: 'Recherche' })).toBeVisible();
  await page.keyboard.press('3');
  await expect(page.getByRole('heading', { level: 1, name: 'Bâtiments' })).toBeVisible();

  const planetSelect = page.locator('nav .planet-selector select');
  await planetSelect.focus();
  await page.keyboard.press('4');
  await expect(page.getByRole('heading', { level: 1, name: 'Bâtiments' })).toBeVisible();

  const help = page.getByRole('button', { name: /Aide et glossaire/ });
  await help.focus();
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Aide et glossaire' });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 20; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(
      () => document.activeElement?.closest('[role="dialog"]') !== null,
    );
    expect(inside, `focus sorti du dialogue au Tab ${i + 1}`).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(help).toBeFocused();
});

test('cinq parcours critiques entièrement au clavier', async ({ page }) => {
  test.setTimeout(240_000);
  await newGame(page);
  await grantResourcesAndInfrastructure(page);

  // 1. Construction.
  await page.keyboard.press('3');
  const metal = page.locator('article.card').filter({ hasText: 'Mine de métal' });
  const build = metal.getByRole('button', { name: /Améliorer Mine de métal/ });
  await build.focus();
  await page.keyboard.press('Enter');
  const queue = page.locator('.queue-line').filter({ hasText: 'Mine de métal' }).first();
  await expect(queue).toBeVisible();
  const duration = await buildingDuration(page);
  expect(duration).toBeGreaterThan(0);
  await advance(page, duration);
  await expect(page.locator('[aria-live="polite"]').filter({ hasText: 'Construction terminée.' }).first()).toBeVisible();

  // 2. Recherche.
  await page.keyboard.press('4');
  const research = page.getByRole('button', { name: 'Rechercher Technologie Énergie' });
  await research.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.queue-line').filter({ hasText: 'Technologie Énergie' }).first()).toBeVisible();

  // 3. Flotte.
  await grantMissionFleet(page);
  await page.keyboard.press('6');
  await expect(page.getByRole('heading', { level: 1, name: 'Flotte' })).toBeVisible();
  await page.locator('#fleet-target').selectOption({ index: 1 });
  await page.getByLabel('Nombre de Chasseur léger').focus();
  await page.keyboard.press('1');
  const send = page.getByRole('button', { name: 'Envoyer la flotte' });
  await send.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: /Confirmer l’envoi/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Envoyer', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Aucune flotte en vol|aller|retour/).first()).toBeVisible();

  // 4. Rituel.
  await page.keyboard.press('1');
  const claim = page.getByRole('button', { name: 'Réclamer le cadeau' });
  await claim.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Cadeau déjà réclamé aujourd’hui.')).toBeVisible();

  // 5. Rapports.
  await injectCombat(page, makeCombatFixture(9_101));
  await page.keyboard.press('8');
  await expect(page.getByRole('heading', { level: 1, name: 'Rapports' })).toBeVisible();
  await expect(page.locator('table.data-table tbody tr').first()).toBeVisible();
});
