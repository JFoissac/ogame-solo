import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { injectCombat, newGame } from './helpers.ts';
import { makeCombatFixture, truncateFixture } from './combatFixture.ts';

interface Combat3DInfo {
  fps: number;
  calls: number;
  sceneCalls: number;
  geometries: number;
  textures: number;
  units: number;
  attackerAlive: number;
  defenderAlive: number;
  eventIndex: number;
  events: number;
  round: number;
  rounds: number;
  mode: 'cinematic' | 'analysis';
  speed: number;
  playing: boolean;
  truncated: boolean;
}

function infoOf(page: Page): Promise<Combat3DInfo | null> {
  return page.evaluate(() => {
    const viewer = (window as unknown as { __combat3d?: { info(): Combat3DInfo } }).__combat3d;
    return viewer === undefined ? null : viewer.info();
  });
}

async function openCombat3d(
  page: Page,
  fixture: ReturnType<typeof makeCombatFixture>,
): Promise<void> {
  await newGame(page);
  await injectCombat(page, fixture);
  await page
    .locator('nav')
    .getByRole('button', { name: /^Rapports/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Rapports' })).toBeVisible();
  await page.getByRole('button', { name: 'Détail' }).first().click();
  await expect(page.getByRole('button', { name: 'Rejouer en 3D' })).toBeVisible();
  await page.getByRole('button', { name: 'Rejouer en 3D' }).click();
  await expect(page.locator('[data-combat3d] canvas')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(
    () => {
      const viewer = (window as unknown as { __combat3d?: { info(): { events: number } } })
        .__combat3d;
      return viewer !== undefined && viewer.info().events > 0;
    },
    null,
    { timeout: 30_000 },
  );
}

test('combat 3D : synchronisation visible, rounds, analyse et clavier', async ({ page }) => {
  test.setTimeout(120_000);
  await openCombat3d(page, makeCombatFixture(9_001));

  const info = await infoOf(page);
  if (info === null) throw new Error('__combat3d absent');
  expect(info.units).toBeGreaterThan(0);
  expect(info.events).toBeGreaterThan(0);
  expect(info.calls).toBeLessThan(150);
  expect(info.sceneCalls).toBeLessThan(150);
  expect(info.truncated).toBe(false);

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = axe.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  expect(
    serious,
    serious.map((violation) => `${violation.id}: ${violation.help}`).join('\n'),
  ).toEqual([]);

  // Pause puis sélection d'un round.
  const pause = page.getByRole('button', { name: 'Pause' });
  if ((await pause.count()) > 0) await pause.click();
  await expect(page.getByRole('button', { name: 'Lecture' })).toBeVisible();
  await page.getByRole('button', { name: 'Round +' }).click();
  await expect.poll(async () => (await infoOf(page))?.round ?? 0).toBeGreaterThanOrEqual(1);

  // Vitesses réelles, sans rechargement.
  for (const label of ['0.5×', '2×', '4×', '1×']) {
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect.poll(async () => (await infoOf(page))?.speed).toBe(Number(label.replace('×', '')));
  }
  const roundBeforeClose = (await infoOf(page))?.round ?? 0;

  // Quitter puis revenir ne perd pas le round courant.
  await page.locator('.combat3d__controls').getByRole('button', { name: 'Fermer' }).click();
  await expect(page.locator('[data-combat3d]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Rejouer en 3D' }).click();
  await expect(page.locator('[data-combat3d] canvas')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const viewer = (window as unknown as { __combat3d?: { info(): { events: number } } })
      .__combat3d;
    return viewer !== undefined && viewer.info().events > 0;
  });
  await expect
    .poll(async () => (await infoOf(page))?.round ?? 0)
    .toBeGreaterThanOrEqual(roundBeforeClose);

  // Mode analyse : sélection d'une unité et fiche.
  await page.getByRole('button', { name: 'Analyse' }).click();
  const firstUnit = page.locator('.combat3d__unit-list button').first();
  await expect(firstUnit).toBeVisible();
  const unitLabel = (await firstUnit.textContent()) ?? '';
  await firstUnit.click();
  await expect(page.locator('.combat3d__card h4')).toContainText(
    unitLabel.split('×')[0]?.trim() ?? '',
  );
  await expect(page.locator('.combat3d__card')).toContainText('Coque');
  await expect(page.locator('.combat3d__card')).toContainText('Bouclier');

  // Clavier : Espace lecture/pause, Échap ferme la visionneuse.
  await page.locator('[data-combat3d]').focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Lecture' })).toBeVisible();

  // Flèches : round précédent / suivant.
  const roundBeforeKey = (await infoOf(page))?.round ?? 0;
  await page.locator('[data-combat3d]').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await infoOf(page))?.round ?? 0).toBeLessThan(roundBeforeKey);
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => (await infoOf(page))?.round ?? 0)
    .toBeGreaterThanOrEqual(roundBeforeKey);

  await page.keyboard.press('Escape');
  await expect(page.locator('[data-combat3d]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Journal détaillé (2D)' })).toBeVisible();
});

test('combat 3D : journal tronqué, aucun événement fabriqué, totaux du rapport', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const fixture = truncateFixture(makeCombatFixture(9_002));
  await openCombat3d(page, fixture);

  await expect(page.getByText('Journal tronqué', { exact: false }).first()).toBeVisible();
  await expect(page.getByText(/du rapport/).first()).toBeVisible();
  await page.evaluate(() => {
    const viewer = (
      window as unknown as {
        __combat3d?: {
          info(): { events: number };
          setEventIndex(index: number): void;
        };
      }
    ).__combat3d;
    viewer?.setEventIndex(1_000_000);
  });
  await expect
    .poll(async () => {
      const info = await infoOf(page);
      return info === null ? -1 : info.events - info.eventIndex;
    })
    .toBe(0);
  const info = await infoOf(page);
  expect(info?.truncated).toBe(true);
});

test('combat 3D : mobile 390 sans débordement, contexte perdu et repli 2D', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await openCombat3d(page, makeCombatFixture(9_003));

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = axe.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  expect(
    serious,
    serious.map((violation) => `${violation.id}: ${violation.help}`).join('\n'),
  ).toEqual([]);

  await page.locator('[data-combat3d] canvas').dispatchEvent('webglcontextlost');
  await expect(page.getByRole('alert').filter({ hasText: 'Contexte WebGL perdu' })).toBeVisible();
  await expect(page.locator('[data-combat3d]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Journal détaillé (2D)' })).toBeVisible();
});

test('combat 3D : prefers-reduced-motion démarre en pause', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openCombat3d(page, makeCombatFixture(9_004));
  const info = await infoOf(page);
  expect(info?.playing).toBe(false);
  await expect(page.getByRole('button', { name: 'Lecture' })).toBeVisible();
});
