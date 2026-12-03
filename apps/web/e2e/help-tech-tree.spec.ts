import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { dismissDailyGift, newGame } from './helpers.ts';

test('arbre technologique complet, recherche, plan de déblocage et navigation directe', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await newGame(page);
  await page.goto('/#/help');
  await expect(page.getByRole('heading', { level: 1, name: 'Aide & Glossaire' })).toBeVisible();
  // Point 1 : le Centre de contrôle ne déborde plus sous la navigation sur #/help.
  await expect(page.locator('aside.context')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Arbre technologique/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('.tech-node')).toHaveCount(60);
  // Point 2a : liens épurés par défaut au repos, basculables sur « Tous ».
  const edgeToggle = page.getByRole('button', { name: /Liens :/ });
  await expect(edgeToggle).toHaveText('Liens : Sélection');
  const totalEdges = await page.locator('.tech-edge').count();
  expect(totalEdges).toBeGreaterThan(60);
  await expect(page.locator('.tech-edge.is-hidden')).toHaveCount(totalEdges);
  await edgeToggle.click();
  await expect(edgeToggle).toHaveText('Liens : Tous');
  await expect(page.locator('.tech-edge.is-hidden')).toHaveCount(0);
  await edgeToggle.click();
  await expect(edgeToggle).toHaveText('Liens : Sélection');
  const zoomBar = page.locator('.tech-zoom');
  await expect(zoomBar).toBeVisible();
  const zoomBefore = await zoomBar.boundingBox();
  const canvas = await page.locator('.tech-viewport').boundingBox();
  expect(zoomBefore).not.toBeNull();
  expect(canvas).not.toBeNull();
  if (zoomBefore !== null && canvas !== null) {
    expect(zoomBefore.x).toBeGreaterThanOrEqual(0);
    expect(zoomBefore.x + zoomBefore.width).toBeLessThanOrEqual(1600);
    expect(zoomBefore.y + zoomBefore.height).toBeLessThanOrEqual(canvas.y + 1);
  }

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const blocking = axe.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  expect(blocking, blocking.map((violation) => `${violation.id}: ${violation.help}`).join('\n')).toEqual([]);
  await expect(page.getByText('60', { exact: true })).toBeVisible();

  for (const asset of ['building-llmCore.webp', 'research-aiInference.webp']) {
    const response = await page.request.get(`/assets/illustrations/${asset}`);
    expect(response.status(), asset).toBe(200);
    expect(response.headers()['content-type'], asset).toContain('image/webp');
  }

  // Recherche insensible aux accents, puis sélection d'une unité avancée.
  const search = page.getByLabel('Rechercher');
  await search.fill('etoile de la mort');
  const result = page.locator('.tech-search__result').filter({ hasText: 'Étoile de la mort' });
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.getByRole('heading', { name: 'Étoile de la mort' })).toBeVisible();
  await expect(page.locator('.tech-detail .tech-eyebrow')).toContainText('Palier VII');
  // La barre de zoom est hors du canvas : elle ne bouge pas quand la carte se recentre.
  const zoomAfter = await zoomBar.boundingBox();
  expect(zoomAfter).toEqual(zoomBefore);

  // Le plan remonte les prérequis transitifs et propose l'écran d'action.
  const plan = page.locator('.tech-plan');
  await expect(plan).toContainText('Technologie Graviton');
  await expect(plan).toContainText('Chantier spatial');
  await expect(plan).toContainText('Technologie Hyperespace');
  await expect(page.getByRole('button', { name: 'Aller à Chantier' }).first()).toBeVisible();
  const researchAction = page
    .locator('.tech-step')
    .filter({ hasText: 'Technologie Graviton' })
    .getByRole('button', { name: 'Aller à Recherche' });
  await expect(researchAction).toBeVisible();

  // Point 2b : épingler en objectif affiche le widget dans le header, persisté au rechargement.
  await page.getByRole('button', { name: 'Épingler en objectif' }).click();
  const pinned = page.locator('.pinned-goal');
  await expect(pinned).toBeVisible();
  await expect(pinned).toContainText('Étoile de la mort');
  await expect(pinned.locator('.pinned-goal__progress')).toHaveText(/\d+\/\d+/);
  await page.reload();
  await dismissDailyGift(page);
  await expect(page.locator('.pinned-goal')).toContainText('Étoile de la mort');
  await page.locator('.pinned-goal__trigger').click();
  await expect(page.getByRole('dialog', { name: 'Objectif Étoile de la mort' })).toBeVisible();
  await page.getByRole('button', { name: 'Désépingler l’objectif' }).click();
  await expect(page.locator('.pinned-goal')).toHaveCount(0);

  // Points 3 & 4 : Guide Bento Grid + Glossaire par thèmes et filtres.
  await page.getByRole('tab', { name: /Guide & Raccourcis/ }).click();
  const guideCols = await page
    .locator('.help-guide')
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(guideCols).toBeGreaterThanOrEqual(2);

  await page.getByRole('tab', { name: /Glossaire/ }).click();
  await expect(page.locator('.glossary-group')).toHaveCount(6);
  await page.getByRole('button', { name: /Combat & Lune/ }).click();
  await expect(page.locator('.glossary-group')).toHaveCount(1);
  await expect(page.locator('.glossary-card').filter({ hasText: 'Phalange de capteurs' })).toBeVisible();
  await page.getByRole('tab', { name: /Arbre technologique/ }).click();

  // Filtre par catégorie : les autres nœuds restent en fantôme, pas supprimés.
  await search.fill('');
  await page.getByRole('button', { name: 'Vaisseaux', exact: true }).click();
  await expect(page.locator('.tech-node:not(.is-ghost)')).toHaveCount(17);
  await expect(page.locator('.tech-node.is-ghost')).toHaveCount(43);
  await page.getByRole('button', { name: 'Tous', exact: true }).click();

  // Le bouton d'action mène réellement à l'écran de recherche.
  await search.fill('Graviton');
  await page.locator('.tech-search__result').filter({ hasText: 'Technologie Graviton' }).click();
  await expect(page.getByRole('heading', { name: 'Technologie Graviton' })).toBeVisible();
  await page.getByRole('button', { name: 'Aller à Recherche' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Recherche' })).toBeVisible();
  await expect(page).toHaveURL(/#\/research/);

  expect(errors, errors.join('\n')).toEqual([]);
});
