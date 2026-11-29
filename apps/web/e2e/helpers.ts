import type { Page } from '@playwright/test';

export async function newGame(
  page: Page,
  empireIndex = 0,
  options: { tutorial?: boolean } = {},
): Promise<void> {
  if (options.tutorial !== true) {
    await page.addInitScript(() => {
      localStorage.setItem('hs-tutorial-skip', '1');
    });
  } else {
    await page.addInitScript(() => {
      localStorage.removeItem('hs-tutorial-skip');
    });
  }
  await page.goto('/');
  await page.waitForTimeout(400);
  const fonder = page.getByRole('button', { name: 'Fonder mon empire' });
  if ((await fonder.count()) > 0) {
    if (empireIndex > 0) {
      await page.getByRole('button', { name: /Choisir un autre monde/ }).click();
      await page.locator(`#empire-${empireIndex}`).check();
    }
    await fonder.click();
  }
  await page.getByRole('heading', { name: 'Tableau de bord' }).waitFor({ timeout: 15_000 });
}

export async function advance(page: Page, gameMs: number): Promise<void> {
  await page.evaluate(async (ms) => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    await game.advanceBy(ms);
  }, gameMs);
}

export async function grantResourcesAndInfrastructure(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.resources = { metal: 500_000_000, crystal: 500_000_000, deuterium: 500_000_000 };
    planet.buildings.metalStorage = 10;
    planet.buildings.crystalStorage = 10;
    planet.buildings.deuteriumTank = 10;
    planet.buildings.roboticsFactory = 2;
    planet.buildings.shipyard = 2;
    planet.buildings.researchLab = 1;
    const empire = view.world.empires[view.playerEmpireId];
    if (empire !== undefined) {
      empire.research.energyTechnology = 1;
      empire.research.combustionDrive = 1;
    }
    await game.command({ type: 'selectPlanet', planetId: planet.id });
  });
}
