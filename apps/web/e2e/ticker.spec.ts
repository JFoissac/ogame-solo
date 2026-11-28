import { expect, test } from '@playwright/test';
import { newGame } from './helpers.ts';

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`ticker : la date ne recouvre pas les entrées en ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await newGame(page);
    await page.waitForTimeout(1_000);
    const boxes = await page.evaluate(() => {
      const date = document.querySelector('.ticker__date');
      const viewportBox = document.querySelector('.ticker__viewport');
      if (date === null || viewportBox === null) throw new Error('ticker absent');
      const a = date.getBoundingClientRect();
      const b = viewportBox.getBoundingClientRect();
      return { dateRight: a.right, viewportLeft: b.left, dateWidth: a.width, viewportWidth: b.width };
    });
    expect(boxes.dateWidth).toBeGreaterThan(0);
    expect(boxes.viewportWidth).toBeGreaterThan(0);
    expect(boxes.viewportLeft).toBeGreaterThanOrEqual(boxes.dateRight - 1);
    await expect(page.locator('footer.ticker')).toHaveAttribute('aria-label', 'Fil d’actualité');
    await expect(page.locator('.nav__item kbd').first()).toHaveAttribute('title', 'Raccourci 1');
    await expect(page.locator('.nav__item kbd').first()).toHaveAttribute(
      'aria-label',
      'Raccourci 1',
    );
  });
}
