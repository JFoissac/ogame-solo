import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '@ogame/sim';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import {
  ROUTES,
  routeLock,
  routeLabel,
  UNLOCK_GUIDE,
  unlockedRoutes,
  visibleRoutes,
} from '../src/unlocks.ts';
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
    for (const route of ['shipyard', 'fleet', 'galaxy', 'moon', 'reports', 'diplomacy', 'settings'] as const) {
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

  it('ouvre les rapports après une mission et les réglages après une action, sans débloquer la diplomatie par rencontre', async () => {
    const view = await freshView();
    const capital = planet(view);
    expect(routeLock(view, 'settings').locked).toBe(true);
    capital.buildings.shipyard = 1;
    expect(routeLock(view, 'reports').locked).toBe(true);
    expect(routeLock(view, 'settings').locked).toBe(false);

    view.world.fleets.push({
      id: 1,
      ownerId: view.playerEmpireId,
      targetPlanetId: null,
    } as never);
    expect(routeLock(view, 'reports').locked).toBe(false);
    expect(routeLock(view, 'settings').locked).toBe(false);

    // Une première rencontre (mission vers une planète étrangère) ne suffit
    // plus : la Diplomatie exige le Comptoir diplomatique.
    expect(routeLock(view, 'diplomacy').locked).toBe(true);
    const foreign = view.world.planets.find((item) => item.ownerId !== view.playerEmpireId);
    if (foreign === undefined) throw new Error('planète étrangère absente');
    view.world.fleets.push({
      id: 2,
      ownerId: view.playerEmpireId,
      targetPlanetId: foreign.id,
    } as never);
    expect(routeLock(view, 'diplomacy').locked).toBe(true);
  });

  it('lit le déblocage depuis l’état : une partie avancée retrouve tous ses menus', async () => {
    const view = await freshView();
    const capital = planet(view);
    capital.buildings.roboticsFactory = 2;
    capital.buildings.shipyard = 1;
    capital.buildings.diplomaticOutpost = 1;
    capital.ships.lightFighter = 1;
    view.world.fleets.push({ id: 9, ownerId: view.playerEmpireId, targetPlanetId: null } as never);
    view.world.planets.push({
      ...capital,
      id: 999_002,
      name: 'Lune test',
      isMoon: true,
      moonDiameter: 8_366,
      buildings: { ...capital.buildings, lunarBase: 1 },
      buildingQueue: [],
      shipyardQueue: [],
    });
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
      proposal: null,
    };
    expect(unlockedRoutes(view)).toEqual([...ROUTES]);
  });

  it('garde la galaxie débloquée après le départ du premier vaisseau', async () => {
    const view = await freshView();
    const capital = planet(view);
    const empire = view.world.empires[view.playerEmpireId];
    if (empire === undefined) throw new Error('empire absent');
    empire.stats.shipsBuilt = 1;
    capital.ships.lightFighter = 0;
    expect(routeLock(view, 'galaxy').locked).toBe(false);
  });

  it('garde les réglages débloqués après la première action terminée', async () => {
    const view = await freshView();
    const capital = planet(view);
    capital.buildingQueue.length = 0;
    capital.buildings.roboticsFactory = (DEFAULT_CONFIG.start.buildings.roboticsFactory ?? 0) + 1;
    expect(routeLock(view, 'settings').locked).toBe(false);
  });

  it('ne débloque pas les réglages à cause des ordres des empires IA', async () => {
    const view = await freshView();
    // nextOrderId est global au monde : les IA l'incrémentent sans que le
    // joueur ait rien fait.
    view.world.nextOrderId = 999;
    expect(routeLock(view, 'settings').locked).toBe(true);
  });

  it('ne débloque pas les réglages sur un combat subi', async () => {
    const view = await freshView();
    view.world.combats.push({
      id: 1,
      at: 0,
      seed: 1,
      attackerId: 1,
      defenderId: view.playerEmpireId,
      planetId: view.selectedPlanetId,
      winner: 'attacker',
      rounds: 1,
    } as never);
    expect(routeLock(view, 'settings').locked).toBe(true);
  });

  it('laisse la diplomatie verrouillée sans comptoir, même après une mission étrangère', async () => {
    const view = await freshView();
    const foreign = view.world.planets.find((item) => item.ownerId !== view.playerEmpireId);
    if (foreign === undefined) throw new Error('planète étrangère absente');
    view.world.missionReports.push({
      id: 1,
      at: 0,
      empireId: view.playerEmpireId,
      fleetId: 1,
      mission: 'transport',
      originPlanetId: view.selectedPlanetId,
      targetCoord: foreign.coord,
      outcome: 'success',
      title: 'Transport',
      text: 'Livraison effectuée.',
      resources: { metal: 0, crystal: 0, deuterium: 0 },
      shipsLost: {},
      shipsGained: {},
      returnedAt: null,
      shipsReturned: 0,
      lootCredited: { metal: 0, crystal: 0, deuterium: 0 },
      overflowLost: { metal: 0, crystal: 0, deuterium: 0 },
    });
    expect(view.world.fleets).toHaveLength(0);
    expect(routeLock(view, 'diplomacy').locked).toBe(true);
    expect(routeLock(view, 'diplomacy').path).toBe('research');
  });

  it('débloque la diplomatie avec un Comptoir diplomatique niveau 1, même sur une autre planète', async () => {
    const view = await freshView();
    const capital = planet(view);
    const empire = view.world.empires[view.playerEmpireId];
    if (empire === undefined) throw new Error('empire absent');
    empire.research.artificialDiplomacy = 1;
    expect(routeLock(view, 'diplomacy').locked).toBe(true);
    expect(routeLock(view, 'diplomacy').path).toBe('buildings');
    expect(unlockedRoutes(view)).not.toContain('diplomacy');

    // Le comptoir peut être ailleurs que sur la planète sélectionnée.
    const colonie = structuredClone(capital);
    colonie.id = 999_003;
    colonie.name = 'Colonie comptoir';
    colonie.coord = { galaxy: 1, system: 3, position: 5 };
    colonie.buildings = { ...colonie.buildings, diplomaticOutpost: 1 };
    view.world.planets.push(colonie);
    expect(capital.buildings.diplomaticOutpost).toBe(0);
    expect(routeLock(view, 'diplomacy').locked).toBe(false);
    expect(unlockedRoutes(view)).toContain('diplomacy');
  });

  it('rend chaque seuil de Q39 lisible, avec l’écran où le remplir', async () => {
    expect(UNLOCK_GUIDE.map((entry) => entry.route)).toEqual([
      'shipyard',
      'fleet',
      'galaxy',
      'moon',
      'reports',
      'diplomacy',
      'settings',
    ]);
    const view = await freshView();
    for (const entry of UNLOCK_GUIDE) {
      expect(entry.requirement.length).toBeGreaterThan(3);
      expect(routeLabel(entry.where).length).toBeGreaterThan(0);
      // Le seuil affiché n'est jamais un simple renvoi au nom de l'écran.
      expect(entry.requirement).not.toBe(routeLabel(entry.route));
      expect(routeLock(view, entry.route).locked).toBe(true);
    }
  });

  it('expose toutes les routes connues une seule fois', async () => {
    const view = await freshView();
    const routes = visibleRoutes(view).map((entry) => entry.route);
    expect(new Set(routes).size).toBe(routes.length);
    for (const route of ROUTES) expect(routes).toContain(route);
  });
});
