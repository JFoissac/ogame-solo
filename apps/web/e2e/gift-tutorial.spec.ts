import { expect, test, type Page } from '@playwright/test';
import { newGame } from './helpers.ts';

const giftDialog = (page: Page) =>
  page.getByRole('dialog', { name: /Cadeau quotidien disponible/ });

test('Cadeau : bloqué pendant le tutoriel, ouvert à sa fin sans rechargement', async ({ page }) => {
  test.setTimeout(120_000);
  await newGame(page, 0, { tutorial: true });

  const tour = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tour).toBeVisible();
  await expect(giftDialog(page)).toHaveCount(0);

  // Étape 1 -> étape 2 sur Bâtiments, sans popup devant la carte entourée.
  await tour.getByRole('button', { name: 'Suivant' }).click();
  await tour.getByRole('button', { name: /Aller à l’écran/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bâtiments' })).toBeVisible();
  await expect(tour.getByText('Améliorez la mine de métal')).toBeVisible();
  await expect(giftDialog(page)).toHaveCount(0);

  // Passer le tutoriel : la popup doit apparaître immédiatement, sans reload.
  await tour.getByRole('button', { name: 'Passer le tutoriel' }).click();
  await expect(tour.getByRole('alert')).toContainText('Passer le tutoriel ?');
  await tour.getByRole('button', { name: 'Confirmer' }).click();
  await expect(tour).toHaveCount(0);
  await expect(giftDialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(giftDialog(page)).toHaveCount(0);
});

test('Cadeau : un rechargement en cours de tutoriel ne rouvre pas la popup', async ({ page }) => {
  test.setTimeout(120_000);
  await newGame(page, 0, { tutorial: true });
  await expect(page.getByRole('region', { name: 'Tutoriel' })).toBeVisible();
  await expect(giftDialog(page)).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole('region', { name: 'Tutoriel' })).toBeVisible();
  await expect(giftDialog(page)).toHaveCount(0);
});

test('Cadeau : Échap ferme la popup et elle reste cliquable si le tutoriel est relancé', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await newGame(page, 0, { tutorial: true });
  const tour = page.getByRole('region', { name: 'Tutoriel' });
  await tour.getByRole('button', { name: 'Passer le tutoriel' }).click();
  await tour.getByRole('button', { name: 'Confirmer' }).click();
  await expect(giftDialog(page)).toBeVisible();

  // Relecture du tutoriel : la popup reste au-dessus du calque et cliquable.
  await page.evaluate(() => window.dispatchEvent(new Event('hs:tutorial-restart')));
  await expect(tour).toBeVisible();
  await expect(giftDialog(page)).toBeVisible();
  await giftDialog(page).getByRole('button', { name: 'Plus tard' }).click();
  await expect(giftDialog(page)).toHaveCount(0);
});
