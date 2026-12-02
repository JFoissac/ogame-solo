import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { grantFullUnlocks, newGame } from './helpers.ts';

async function blockingViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
}

const ROUTES = [
  ['today', 'Tableau de bord'],
  ['buildings', 'Bâtiments'],
  ['research', 'Recherche'],
  ['shipyard', 'Chantier'],
  ['fleet', 'Flotte'],
  ['reports', 'Rapports'],
  ['settings', 'Réglages'],
  ['galaxy', 'Galaxie'],
  ['moon', 'Lune'],
  ['diplomacy', 'Diplomatie'],
] as const;

test('accessibilité : aucune violation critical/serious sur 10 écrans', async ({ page }) => {
  test.setTimeout(120_000);
  await newGame(page);
  await grantFullUnlocks(page);
  for (const [route, heading] of ROUTES) {
    await page.goto(`/#/${route}`);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    const blocking = results.violations.filter(
      (violation) => violation.impact === 'critical' || violation.impact === 'serious',
    );
    expect(
      blocking,
      blocking.map((violation) => `${violation.id}: ${violation.help}`).join('\n'),
    ).toEqual([]);
  }
});

test('accessibilité : accueil et tutoriel sans violation critical/serious', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dirigez votre empire parmi les étoiles' })).toBeVisible();
  expect(await blockingViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Fonder mon empire' }).click();
  await expect(page.getByRole('region', { name: 'Tutoriel' })).toBeVisible();
  expect(await blockingViolations(page)).toEqual([]);
});
