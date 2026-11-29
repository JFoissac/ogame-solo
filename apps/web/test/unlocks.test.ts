import { describe, expect, it } from 'vitest';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import { ROUTES, routeLock, unlockedRoutes, visibleRoutes } from '../src/unlocks.ts';
import type { GameView } from '../src/session/types.ts';

const WALL = 1_700_000_000_000;

async function freshView(): Promise<GameView> {
  const session = new LocalGameSession({
    store: new MemorySaveStore(),
    now: () => WALL,
    autosave: false,
  });
  await session.newGame({ seed: 42, empireId: 0 });
  return session.getView();
}

function planet(view: GameView) {
  const found = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  if (found === undefined) throw new Error('planète absente');
  return found;
}

describe('déblocage progressif', () => {
  it('ne laisse au départ que Tableau de bord, Empire, Bâtiments et Recherche', async () => {
    const view = await freshView();
    expect(unlockedRoutes(view)).toEqual(['today', 'empire', 'buildings', 'research']);
    for (const route of ['shipyard', 'fleet', 'galaxy', 'reports', 'diplomacy', 'settings'] as const) {
      const lock = routeLock(view, route);
      expect(lock.locked, route).toBe(true);
      expect(lock.requirement, route).toBeTruthy();
      expect(lock.path, route).toBeTruthy();
      expect(lock.pathLabel, route).toBeTruthy();
    }
  });

  it('ouvre le chantier après Robotique 2, puis la flotte après Chantier 1', async () => {
    const view = await freshView();
    const capital = planet(view);
    capital.buildings.roboticsFactory = 1;
    expect(routeLock(view, 'shipyard').locked).toBe(true);
    expect(routeLock(view, 'shipyard').requirement).toMatch(/robotique/i);

    capital.buildings.roboticsFactory = 2;
    expect(routeLock(view, 'shipyard').locked).toBe(false);
    expect(routeLock(view, 'fleet').locked).toBe(true);
    expect(routeLock(view, 'fleet').requirement).toMatch(/Chantier spatial/);

    capital.buildings.shipyard = 1;
    expect(routeLock(view, 'fleet').locked).toBe(false);
    expect(routeLock(view, 'galaxy').locked).toBe(true);

    capital.ships.lightFighter = 1;
    expect(routeLock(view, 'galaxy').locked).toBe(false);
  });

  it('ouvre les rapports après une mission, la diplomatie après une rencontre, les réglages après une action', async () => {
    const view = await freshView();
    const capital = planet(view);
    capital.buildings.shipyard = 1;
    expect(routeLock(view, 'reports').locked).toBe(true);
    expect(routeLock(view, 'settings').locked).toBe(true);

    view.world.fleets.push({
      id: 1,
      ownerId: view.playerEmpireId,
      targetPlanetId: null,
    } as never);
    expect(routeLock(view, 'reports').locked).toBe(false);
    expect(routeLock(view, 'settings').locked).toBe(false);

    expect(routeLock(view, 'diplomacy').locked).toBe(true);
    const foreign = view.world.planets.find((item) => item.ownerId !== view.playerEmpireId);
    if (foreign === undefined) throw new Error('planète étrangère absente');
    view.world.fleets.push({
      id: 2,
      ownerId: view.playerEmpireId,
      targetPlanetId: foreign.id,
    } as never);
    expect(routeLock(view, 'diplomacy').locked).toBe(false);
  });

  it('lit le déblocage depuis l’état : une partie avancée retrouve tous ses menus', async () => {
    const view = await freshView();
    const capital = planet(view);
    capital.buildings.roboticsFactory = 2;
    capital.buildings.shipyard = 1;
    capital.ships.lightFighter = 1;
    view.world.fleets.push({ id: 9, ownerId: view.playerEmpireId, targetPlanetId: null } as never);
    const empire = view.world.empires[view.playerEmpireId];
    if (empire === undefined) throw new Error('empire absent');
    empire.research.computerTechnology = 1;
    empire.relations['1'] = {
      state: 'peace',
      score: 10,
      grudge: 0,
      lastChangeAt: 0,
      warsDeclared: 0,
      peaceOffers: 1,
      lastBetrayalAt: null,
    };
    expect(unlockedRoutes(view)).toEqual([...ROUTES]);
  });

  it('expose toutes les routes connues une seule fois', async () => {
    const view = await freshView();
    const routes = visibleRoutes(view).map((entry) => entry.route);
    expect(new Set(routes).size).toBe(routes.length);
    for (const route of ROUTES) expect(routes).toContain(route);
  });
});
