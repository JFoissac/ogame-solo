import { expect, test } from '@playwright/test';
import { grantFullUnlocks, newGame } from './helpers.ts';

test('diplomatie : guerre, alliance, paix et refus sont cliquables et lisibles', async ({ page }) => {
  test.setTimeout(90_000);
  await newGame(page);
  await grantFullUnlocks(page);

  const names = await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const player = view.world.empires[view.playerEmpireId];
    if (player === undefined) throw new Error('joueur absent');
    const neutral = (id: number, score: number): void => {
      const forward = player.relations[String(id)];
      const backward = view.world.empires[id]?.relations[String(player.id)];
      if (forward === undefined || backward === undefined) throw new Error('relation absente');
      forward.state = 'neutral';
      backward.state = 'neutral';
      forward.score = score;
      backward.score = score;
      forward.grudge = 0;
      backward.grudge = 0;
      forward.proposal = null;
      backward.proposal = null;
    };
    const empireOf = (id: number) => {
      const empire = view.world.empires[id];
      if (empire === undefined) throw new Error(`empire ${id} absent`);
      return empire;
    };
    neutral(1, 60);
    const ally = empireOf(1);
    const allyBack = ally.relations[String(player.id)];
    if (allyBack === undefined) throw new Error('relation retour absente');
    player.relations['1'] = { ...allyBack, state: 'peace' };
    allyBack.state = 'peace';
    ally.lastPower = player.lastPower;
    neutral(2, 10);
    neutral(4, 0);
    await game.command({ type: 'selectPlanet', planetId: view.selectedPlanetId });
    return {
      ally: ally.name,
      pendingPeace: empireOf(2).name,
      pendingAlliance: empireOf(3).name,
      war: empireOf(4).name,
    };
  });

  await page.locator('nav').getByRole('button', { name: /^Diplomatie/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Diplomatie' })).toBeVisible();

  // Alliance acceptée.
  await page.getByRole('button', { name: `Proposer une alliance à ${names.ally}` }).click();
  const allyRow = page.locator('tbody tr').filter({ hasText: names.ally }).first();
  await expect(allyRow.getByText('Pacte d’alliance conclu')).toBeVisible();
  await expect(allyRow.getByText('Alliance', { exact: true })).toBeVisible();

  // Proposition de paix reçue d'une IA : acceptation explicite.
  await page.evaluate(async (name) => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const player = view.world.empires[view.playerEmpireId];
    if (player === undefined) throw new Error('joueur absent');
    const target = view.world.empires.find((empire) => empire.name === name);
    if (target === undefined) throw new Error('empire cible absent');
    const forward = player.relations[String(target.id)];
    const backward = target.relations[String(player.id)];
    if (forward === undefined || backward === undefined) throw new Error('relation absente');
    forward.state = 'war';
    backward.state = 'war';
    const proposal = {
      kind: 'peace' as const,
      fromId: target.id,
      at: view.world.nowMs,
      status: 'pending' as const,
      decidedAt: null,
      reason: 'Guerre devenue trop coûteuse',
    };
    forward.proposal = { ...proposal };
    backward.proposal = { ...proposal };
    await game.command({ type: 'selectPlanet', planetId: view.selectedPlanetId });
  }, names.pendingPeace);

  await expect(page.getByText('Proposition de paix')).toBeVisible();
  await page
    .getByRole('button', { name: `Accepter la paix de ${names.pendingPeace}` })
    .click();
  const peaceRow = page.locator('tbody tr').filter({ hasText: names.pendingPeace }).first();
  await expect(peaceRow.getByText('Pacte de paix conclu')).toBeVisible();
  await expect(peaceRow.getByText('Paix', { exact: true })).toBeVisible();

  // Proposition d'alliance reçue : refus explicite.
  await page.evaluate(async (name) => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const player = view.world.empires[view.playerEmpireId];
    if (player === undefined) throw new Error('joueur absent');
    const target = view.world.empires.find((empire) => empire.name === name);
    if (target === undefined) throw new Error('empire cible absent');
    const forward = player.relations[String(target.id)];
    const backward = target.relations[String(player.id)];
    if (forward === undefined || backward === undefined) throw new Error('relation absente');
    forward.state = 'neutral';
    backward.state = 'neutral';
    const proposal = {
      kind: 'alliance' as const,
      fromId: target.id,
      at: view.world.nowMs,
      status: 'pending' as const,
      decidedAt: null,
      reason: 'Relations solides',
    };
    forward.proposal = { ...proposal };
    backward.proposal = { ...proposal };
    await game.command({ type: 'selectPlanet', planetId: view.selectedPlanetId });
  }, names.pendingAlliance);
  await page
    .getByRole('button', { name: `Refuser la proposition de ${names.pendingAlliance}` })
    .click();
  const refusedRow = page.locator('tbody tr').filter({ hasText: names.pendingAlliance }).first();
  await expect(refusedRow.getByText(/Refusée/)).toBeVisible();

  // Déclaration de guerre.
  await page.getByRole('button', { name: `Déclarer la guerre à ${names.war}` }).click();
  const warRow = page.locator('tbody tr').filter({ hasText: names.war }).first();
  await expect(warRow.getByText('Guerre', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: `Proposer la paix à ${names.war}` }),
  ).toBeVisible();
});
