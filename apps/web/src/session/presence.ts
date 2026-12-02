import type { GameMs, ResourcesMilli, World } from '@ogame/sim';

/**
 * Instantané de présence : ce que le joueur avait sous les yeux au dernier
 * moment où il regardait la partie. Au retour, la différence avec le monde
 * courant donne le récapitulatif (ressources, files terminées, combats).
 *
 * Le serveur reste autoritaire et produit même sans client : cet instantané
 * ne sert qu'à raconter ce qui s'est passé pendant l'absence.
 */

const STORAGE_VERSION = 1;
const STORAGE_PREFIX = 'hs-presence';

/** Onglet resté ouvert : il faut 4 h d'inactivité pour parler d'une absence. */
export const RETURN_RECAP_OPEN_MIN_AWAY_MS = 4 * 3_600_000;

/** Onglet fermé puis rouvert : il faut 4 jours. */
export const RETURN_RECAP_REOPEN_MIN_AWAY_MS = 4 * 86_400_000;

/** Marqueur de session : survit à un rechargement, disparaît à la fermeture de l'onglet. */
export const PRESENCE_TAB_ALIVE_KEY = 'hs-presence-tab-alive';

/** Évite un récap vide quand l'état reçu n'a pas encore rattrapé l'absence. */
const MIN_GAME_ADVANCE_MS = 30_000;

export interface PresencePlanet {
  id: number;
  name: string;
  buildings: Record<string, number>;
  ships: Record<string, number>;
  defenses: Record<string, number>;
}

export interface PresenceShipyardOrder {
  planetName: string;
  unitId: string;
  count: number;
  finishAt: GameMs;
}

export interface PresenceSnapshot {
  version: 1;
  seed: number;
  playerEmpireId: number;
  wallMs: number;
  gameMs: GameMs;
  /** Ressources des planètes + cargaisons des flottes du joueur. */
  assets: ResourcesMilli;
  /** Production déjà perdue à cause du stockage plein (cumul). */
  overflowLost: ResourcesMilli;
  planets: PresencePlanet[];
  research: Record<string, number>;
  shipyardOrders: PresenceShipyardOrder[];
}

export interface ReturnRecap {
  awayMs: number;
  gameMs: GameMs;
  resources: ResourcesMilli;
  overflowLost: ResourcesMilli;
  buildings: { planetName: string; buildingId: string; level: number }[];
  research: { researchId: string; level: number }[];
  units: { planetName: string; unitId: string; count: number }[];
  newPlanets: string[];
  combats: number;
  shipsLost: number;
}

function emptyResources(): ResourcesMilli {
  return { metal: 0, crystal: 0, deuterium: 0 };
}

function addResources(target: ResourcesMilli, source: ResourcesMilli): void {
  target.metal += source.metal;
  target.crystal += source.crystal;
  target.deuterium += source.deuterium;
}

function ownedPlanets(world: World, playerEmpireId: number) {
  return world.planets.filter((planet) => planet.ownerId === playerEmpireId);
}

function totalAssets(world: World, playerEmpireId: number): ResourcesMilli {
  const total = emptyResources();
  for (const planet of ownedPlanets(world, playerEmpireId)) addResources(total, planet.resources);
  for (const fleet of world.fleets) {
    if (fleet.ownerId === playerEmpireId) addResources(total, fleet.cargo);
  }
  return total;
}

function totalOverflow(world: World, playerEmpireId: number): ResourcesMilli {
  const total = emptyResources();
  for (const planet of ownedPlanets(world, playerEmpireId)) {
    if (planet.overflowLost !== undefined) addResources(total, planet.overflowLost);
  }
  return total;
}

function copyLevels(levels: Record<string, number>): Record<string, number> {
  const copy: Record<string, number> = {};
  for (const [key, value] of Object.entries(levels)) {
    if (Number.isFinite(value)) copy[key] = value;
  }
  return copy;
}

export function presenceKey(seed: number, playerEmpireId: number): string {
  return `${STORAGE_PREFIX}-v${STORAGE_VERSION}-${seed}-${playerEmpireId}`;
}

/** Capture l'état visible maintenant ; `wallMs` doit être l'heure réelle. */
export function capturePresence(
  world: World,
  playerEmpireId: number,
  wallMs: number,
): PresenceSnapshot {
  const planets = ownedPlanets(world, playerEmpireId);
  const empire = world.empires[playerEmpireId];
  const shipyardOrders: PresenceShipyardOrder[] = [];
  for (const planet of planets) {
    for (const order of planet.shipyardQueue) {
      shipyardOrders.push({
        planetName: planet.name,
        unitId: order.unitId,
        count: order.count,
        finishAt: order.finishAt,
      });
    }
  }
  return {
    version: STORAGE_VERSION,
    seed: world.seed,
    playerEmpireId,
    wallMs,
    gameMs: world.nowMs,
    assets: totalAssets(world, playerEmpireId),
    overflowLost: totalOverflow(world, playerEmpireId),
    planets: planets.map((planet) => ({
      id: planet.id,
      name: planet.name,
      buildings: copyLevels(planet.buildings),
      ships: copyLevels(planet.ships),
      defenses: copyLevels(planet.defenses),
    })),
    research: empire === undefined ? {} : copyLevels(empire.research),
    shipyardOrders,
  };
}

/**
 * Récapitule le temps écoulé entre `previous` et le monde courant.
 * Retourne null si l'absence est trop courte, si la partie a changé, ou si
 * l'état courant n'a pas encore rattrapé l'horloge murale.
 */
export function buildReturnRecap(
  previous: PresenceSnapshot,
  world: World,
  playerEmpireId: number,
  wallNowMs: number,
  minAwayMs: number,
): ReturnRecap | null {
  if (previous.version !== STORAGE_VERSION) return null;
  if (previous.seed !== world.seed || previous.playerEmpireId !== playerEmpireId) return null;
  const awayMs = wallNowMs - previous.wallMs;
  if (!Number.isFinite(awayMs) || !Number.isFinite(minAwayMs) || awayMs < minAwayMs) return null;
  const advancedMs = world.nowMs - previous.gameMs;
  if (!Number.isFinite(advancedMs) || advancedMs < MIN_GAME_ADVANCE_MS) return null;

  const previousPlanets = new Map(previous.planets.map((planet) => [planet.id, planet]));
  const currentPlanets = ownedPlanets(world, playerEmpireId);
  const buildings: ReturnRecap['buildings'] = [];
  const newPlanets: string[] = [];

  for (const planet of currentPlanets) {
    const before = previousPlanets.get(planet.id);
    if (before === undefined) {
      newPlanets.push(planet.name);
      continue;
    }
    for (const [buildingId, level] of Object.entries(planet.buildings)) {
      const previousLevel = before.buildings[buildingId] ?? 0;
      if (level > previousLevel) {
        buildings.push({ planetName: planet.name, buildingId, level });
      }
    }
  }

  const currentEmpire = world.empires[playerEmpireId];
  const research: ReturnRecap['research'] = [];
  if (currentEmpire !== undefined) {
    for (const [researchId, level] of Object.entries(currentEmpire.research)) {
      const previousLevel = previous.research[researchId] ?? 0;
      if (level > previousLevel) research.push({ researchId, level });
    }
  }

  const unitsByKey = new Map<string, ReturnRecap['units'][number]>();
  for (const order of previous.shipyardOrders) {
    if (order.finishAt <= previous.gameMs || order.finishAt > world.nowMs) continue;
    const key = `${order.planetName}|${order.unitId}`;
    const entry = unitsByKey.get(key);
    if (entry === undefined) {
      unitsByKey.set(key, {
        planetName: order.planetName,
        unitId: order.unitId,
        count: order.count,
      });
    } else {
      entry.count += order.count;
    }
  }

  let combats = 0;
  let shipsLost = 0;
  for (const combat of world.combats) {
    if (combat.at <= previous.gameMs) continue;
    if (combat.attackerId !== playerEmpireId && combat.defenderId !== playerEmpireId) continue;
    combats += 1;
    if (combat.attackerId === playerEmpireId) {
      for (const count of Object.values(combat.attackerShipLosses)) shipsLost += count;
    }
    if (combat.defenderId === playerEmpireId) {
      for (const count of Object.values(combat.defenderShipLosses)) shipsLost += count;
    }
  }

  const currentAssets = totalAssets(world, playerEmpireId);
  const currentOverflow = totalOverflow(world, playerEmpireId);

  return {
    awayMs,
    gameMs: world.nowMs,
    resources: {
      metal: currentAssets.metal - previous.assets.metal,
      crystal: currentAssets.crystal - previous.assets.crystal,
      deuterium: currentAssets.deuterium - previous.assets.deuterium,
    },
    overflowLost: {
      metal: Math.max(0, currentOverflow.metal - previous.overflowLost.metal),
      crystal: Math.max(0, currentOverflow.crystal - previous.overflowLost.crystal),
      deuterium: Math.max(0, currentOverflow.deuterium - previous.overflowLost.deuterium),
    },
    buildings,
    research,
    units: [...unitsByKey.values()],
    newPlanets,
    combats,
    shipsLost,
  };
}

function isNumberRecord(value: unknown): value is Record<string, number> {
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).every((entry) => typeof entry === 'number' && Number.isFinite(entry));
}

function isResources(value: unknown): value is ResourcesMilli {
  return isNumberRecord(value) && ['metal', 'crystal', 'deuterium'].every((key) => key in value);
}

function isPresencePlanet(value: unknown): value is PresencePlanet {
  if (typeof value !== 'object' || value === null) return false;
  const planet = value as Partial<PresencePlanet>;
  return (
    typeof planet.id === 'number' &&
    typeof planet.name === 'string' &&
    isNumberRecord(planet.buildings) &&
    isNumberRecord(planet.ships) &&
    isNumberRecord(planet.defenses)
  );
}

function isPresenceSnapshot(value: unknown): value is PresenceSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const snapshot = value as Partial<PresenceSnapshot>;
  return (
    snapshot.version === STORAGE_VERSION &&
    typeof snapshot.seed === 'number' &&
    typeof snapshot.playerEmpireId === 'number' &&
    typeof snapshot.wallMs === 'number' &&
    Number.isFinite(snapshot.wallMs) &&
    typeof snapshot.gameMs === 'number' &&
    Number.isFinite(snapshot.gameMs) &&
    isResources(snapshot.assets) &&
    isResources(snapshot.overflowLost) &&
    Array.isArray(snapshot.planets) &&
    snapshot.planets.every(isPresencePlanet) &&
    isNumberRecord(snapshot.research) &&
    Array.isArray(snapshot.shipyardOrders) &&
    snapshot.shipyardOrders.every(
      (order) =>
        typeof order === 'object' &&
        order !== null &&
        typeof order.planetName === 'string' &&
        typeof order.unitId === 'string' &&
        typeof order.count === 'number' &&
        typeof order.finishAt === 'number',
    )
  );
}

export function loadPresence(seed: number, playerEmpireId: number): PresenceSnapshot | null {
  try {
    const raw = window.localStorage.getItem(presenceKey(seed, playerEmpireId));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return isPresenceSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function savePresence(snapshot: PresenceSnapshot): void {
  try {
    window.localStorage.setItem(
      presenceKey(snapshot.seed, snapshot.playerEmpireId),
      JSON.stringify(snapshot),
    );
  } catch {
    // Stockage indisponible (navigation privée) : le récap reste possible
    // dans l'onglet courant, mais pas après un rechargement.
  }
}
