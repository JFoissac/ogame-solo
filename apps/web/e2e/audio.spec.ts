import { expect, test } from '@playwright/test';
import { dismissDailyGift } from './helpers.ts';

test('audio : aucun contexte avant geste, déverrouillé au clic, coupure persistée', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));

  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Dirigez votre empire parmi les étoiles' }),
  ).toBeVisible();

  const before = await page.evaluate(() => ({
    hasContext: window.__audio?.hasContext ?? false,
    unlocked: window.__audio?.isUnlocked ?? false,
  }));
  expect(before).toEqual({ hasContext: false, unlocked: false });

  await page.getByRole('button', { name: 'Fonder mon empire' }).click();
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
  await dismissDailyGift(page);

  const after = await page.evaluate(() => ({
    hasContext: window.__audio?.hasContext ?? false,
    unlocked: window.__audio?.isUnlocked ?? false,
  }));
  expect(after).toEqual({ hasContext: true, unlocked: true });

  await page.evaluate(() => window.__audio?.setMuted(true));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
  await dismissDailyGift(page);
  expect(await page.evaluate(() => window.__audio?.isMuted())).toBe(true);

  const audioRequests = requests.filter((url) =>
    /\.(mp3|wav|ogg|m4a|aac|flac)(\?|$)/i.test(url),
  );
  expect(audioRequests).toEqual([]);
});
