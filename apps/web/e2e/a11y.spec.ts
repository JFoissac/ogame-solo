import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { grantResourcesAndInfrastructure, newGame } from './helpers.ts';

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
  ['resources', 'Ressources'],
  ['fleet', 'Flotte'],
  ['reports', 'Rapports'],
  ['settings', 'Réglages'],
  ['galaxy', 'Galaxie'],
] as const;

test('accessibilité : aucune violation critical/serious sur 6 écrans', async ({ page }) => {
  await newGame(page);
  await grantResourcesAndInfrastructure(page);
  for (const [route, heading] of ROUTES) {
    await page.goto(`/#/${route}`);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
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
