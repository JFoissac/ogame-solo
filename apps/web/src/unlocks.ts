import type { GameView } from './session/types.ts';
import type { Route } from './components/Shell.tsx';

/** Routes de la navigation, dans l'ordre de déblocage progressif. */
export const ROUTES: readonly Route[] = [
  'today',
  'empire',
  'buildings',
  'research',
  'shipyard',
  'fleet',
  'galaxy',
  'reports',
  'diplomacy',
  'settings',
];

export interface RouteLock {
  locked: boolean;
  /** Prérequis exact, avec le nom du bâtiment ou de la recherche. */
  requirement?: string;
  /** Écran où remplir le prérequis. */
  path?: Route;
  pathLabel?: string;
}

export interface UnlockEntry extends RouteLock {
  route: Route;
}

type ViewState = Pick<GameView, 'world' | 'playerEmpireId' | 'selectedPlanetId'>;

function ownedPlanets(view: ViewState) {
  return view.world.planets.filter((planet) => planet.ownerId === view.playerEmpireId);
}

function playerPlanet(view: ViewState) {
  const planets = ownedPlanets(view);
  return planets.find((planet) => planet.id === view.selectedPlanetId) ?? planets[0];
}

function playerEmpire(view: ViewState) {
  return view.world.empires[view.playerEmpireId];
}

function totalShips(view: ViewState): number {
  let total = 0;
  for (const planet of ownedPlanets(view)) {
    for (const count of Object.values(planet.ships)) total += count;
  }
  return total;
}

function hasFleetActivity(view: ViewState): boolean {
  return view.world.fleets.some((fleet) => fleet.ownerId === view.playerEmpireId);
}

function hasReports(view: ViewState): boolean {
  return (
    view.world.missionReports.some((report) => report.empireId === view.playerEmpireId) ||
    view.world.combats.some(
      (combat) =>
        combat.attackerId === view.playerEmpireId || combat.defenderId === view.playerEmpireId,
    )
  );
}

function hasEncounter(view: ViewState): boolean {
  const empire = playerEmpire(view);
  if (
    empire !== undefined &&
    Object.values(empire.relations).some((relation) => relation.state !== 'neutral')
  ) {
    return true;
  }
  if (
    view.world.journal.some(
      (entry) =>
        (entry.kind === 'war' || entry.kind === 'peace' || entry.kind === 'alliance') &&
        (entry.empireId === view.playerEmpireId || entry.otherId === view.playerEmpireId),
    )
  ) {
    return true;
  }
  // Une mission vers une planète étrangère constitue la première rencontre.
  return view.world.fleets.some((fleet) => {
    if (fleet.ownerId !== view.playerEmpireId || fleet.targetPlanetId === null) return false;
    const target = view.world.planets.find((planet) => planet.id === fleet.targetPlanetId);
    return target !== undefined && target.ownerId !== view.playerEmpireId;
  });
}

function hasProgress(view: ViewState): boolean {
  if (hasFleetActivity(view) || hasReports(view) || totalShips(view) > 0) return true;
  const empire = playerEmpire(view);
  if (empire !== undefined && empire.researchOrder !== null) return true;
  return ownedPlanets(view).some((planet) => planet.buildingQueue.length > 0);
}

const UNLOCKED: RouteLock = { locked: false };

function toBuildings(requirement: string): RouteLock {
  return { locked: true, requirement, path: 'buildings', pathLabel: 'Aller à Bâtiments' };
}

export function routeLock(view: ViewState, route: Route): RouteLock {
  const planet = playerPlanet(view);
  if (planet === undefined) {
    // Monde en attente (aucune partie fondée) : seuls les écrans de base.
    return route === 'today' || route === 'empire' || route === 'buildings' || route === 'research'
      ? UNLOCKED
      : toBuildings('Fonder d’abord un empire');
  }
  switch (route) {
    case 'today':
    case 'empire':
    case 'buildings':
    case 'research':
      return UNLOCKED;

    case 'shipyard': {
      if (planet.buildings.roboticsFactory >= 2) return UNLOCKED;
      return toBuildings(
        `Usine robotique niveau 2 (actuellement ${planet.buildings.roboticsFactory})`,
      );
    }

    case 'fleet': {
      if (planet.buildings.shipyard >= 1) return UNLOCKED;
      const robotics = planet.buildings.roboticsFactory;
      if (robotics < 2) {
        return toBuildings(
          `Usine robotique niveau 2 puis Chantier spatial niveau 1 (robotique ${robotics}/2)`,
        );
      }
      return toBuildings('Chantier spatial niveau 1');
    }

    case 'galaxy': {
      if (totalShips(view) > 0) return UNLOCKED;
      return {
        locked: true,
        requirement: 'Construire un premier vaisseau',
        path: planet.buildings.shipyard >= 1 ? 'shipyard' : 'buildings',
        pathLabel: planet.buildings.shipyard >= 1 ? 'Aller au Chantier' : 'Aller à Bâtiments',
      };
    }

    case 'reports': {
      if (hasReports(view) || hasFleetActivity(view)) return UNLOCKED;
      return {
        locked: true,
        requirement: 'Envoyer une première mission',
        path: planet.buildings.shipyard >= 1 ? 'fleet' : 'buildings',
        pathLabel: planet.buildings.shipyard >= 1 ? 'Aller à Flotte' : 'Aller à Bâtiments',
      };
    }

    case 'diplomacy': {
      if (hasEncounter(view)) return UNLOCKED;
      return {
        locked: true,
        requirement: 'Une première rencontre : mission vers une planète étrangère ou contact diplomatique',
        path: totalShips(view) > 0 ? 'fleet' : 'buildings',
        pathLabel: totalShips(view) > 0 ? 'Aller à Flotte' : 'Aller à Bâtiments',
      };
    }

    case 'settings': {
      if (hasProgress(view)) return UNLOCKED;
      return toBuildings('Lancer une première amélioration ou une recherche');
    }

    default:
      return UNLOCKED;
  }
}

export function visibleRoutes(view: ViewState): UnlockEntry[] {
  return ROUTES.map((route) => ({ route, ...routeLock(view, route) }));
}

export function unlockedRoutes(view: ViewState): Route[] {
  return ROUTES.filter((route) => !routeLock(view, route).locked);
}

export function routeLabel(route: Route): string {
  switch (route) {
    case 'today':
      return 'Tableau de bord';
    case 'empire':
      return 'Empire';
    case 'buildings':
      return 'Bâtiments';
    case 'research':
      return 'Recherche';
    case 'shipyard':
      return 'Chantier';
    case 'fleet':
      return 'Flotte';
    case 'galaxy':
      return 'Galaxie';
    case 'reports':
      return 'Rapports';
    case 'diplomacy':
      return 'Diplomatie';
    case 'settings':
      return 'Réglages';
  }
}
