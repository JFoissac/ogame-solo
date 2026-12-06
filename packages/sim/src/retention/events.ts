import { catalog as defaultCatalog, SHIP_IDS, type Catalog, type ShipId } from '@ogame/data';
import { resolveCombat } from '../combat.ts';
import { addDebris } from '../flight/debris.ts';
import { eventActiveAt } from '../liveops.ts';
import { deriveRng, mix32, nextInt, weightedIndex } from '../rng.ts';
import { combatTokens, grantTokens, structureDestroyed } from '../tokens.ts';
import type {
  Coord,
  DailyEventKind,
  DailyEventState,
  GameMs,
  PirateNestState,
  ResourcesMilli,
  RetentionReward,
  RetentionState,
  World,
} from '../types.ts';
import {
  businessDay,
  businessDayStart,
  capitalPlanetOf,
  empireOf,
  ensureRetention,
  retentionOf,
  zeroDefenses,
  zeroResearch,
  zeroShips,
} from './core.ts';
import { clampResources, grantItem, grantReward, productionForMinutes } from './rewards.ts';
import { refreshAchievements } from './achievements.ts';
import { settleRetention } from './settle.ts';

/**
 * Événement quotidien, nid pirate et orientation par le directeur. Extrait de
 * `retention.ts`.
 */

/**
 * Position du champ de débris de la tempête. Elle doit rester dans 1..15 :
 * la mission Recycler refuse la position 16 (réservée à l'expédition), donc un
 * dépôt en 16 ne serait pas recyclable (revue S10).
 */
export const STORM_DEBRIS_POSITION = 8;

// Types non calmes et leurs poids ; la journée calme est tirée à part (tuning.calmDayProbPct).
const ACTIVE_KINDS: readonly DailyEventKind[] = ['merchantConvoy', 'refugees', 'debrisStorm', 'researchBreakthrough', 'pirateNest'];
const ACTIVE_WEIGHTS: readonly number[] = [2, 1, 1, 1, 2];

export function generateEvent(
  world: World,
  cat: Catalog,
  state: RetentionState,
  day: number,
  forceKind?: DailyEventKind,
): DailyEventState {
  const rng = deriveRng(world.seed, 720, day);
  let kind: DailyEventKind;
  if (forceKind !== undefined) kind = forceKind;
  else if (nextInt(rng, 100) < world.tuning.calmDayProbPct) kind = 'quiet';
  else kind = ACTIVE_KINDS[weightedIndex(rng, ACTIVE_WEIGHTS)] ?? 'quiet';
  const human = world.humanEmpireId ?? 0;
  const system = 1 + (mix32(world.seed, 721, day) % Math.max(1, 80));
  const sectorCoord: Coord = { galaxy: 1, system, position: 16 };
  if (state.sector === null || state.sector.day !== day) {
    state.sector = { day, coord: sectorCoord };
  }
  const planet = world.planets.find((item) => item.ownerId === human && !item.isMoon);
  const empire = world.empires[human];
  let base: ResourcesMilli | null = null;
  const baseProduction = (): ResourcesMilli => {
    if (base !== null) return base;
    base = planet === undefined || empire === undefined
      ? { metal: 0, crystal: 0, deuterium: 0 }
      : productionForMinutes(cat, planet, empire.research, 60, world.tuning, world.adminEvents, businessDayStart(day));
    return base;
  };
  let rewardClaimed = false;
  let nest: PirateNestState | null = null;
  let title = 'Journée calme';
  let text = 'Aucun événement notable dans la galaxie.';
  switch (kind) {
    case 'merchantConvoy':
      title = 'Convoi marchand';
      text = 'Un convoi indépendant propose une cargaison au commandant.';
      break;
    case 'refugees':
      title = 'Réfugiés';
      text = 'Des réfugiés offrent des fragments d’archives en échange d’un abri.';
      break;
    case 'debrisStorm':
      title = 'Tempête de débris';
      text = 'Une tempête dépose un petit champ de débris dans le secteur du jour.';
      break;
    case 'researchBreakthrough':
      title = 'Percée théorique';
      text = 'Une percée théorique rapporte des fragments de blueprint.';
      break;
    case 'pirateNest': {
      title = 'Nid pirate';
      text = 'Un nid pirate est signalé : attaquez-le pour récupérer son butin.';
      const ships: Partial<Record<ShipId, number>> = {
        lightFighter: 3 + (day % 5),
        cruiser: 1 + (day % 3),
      };
      if (day % 4 === 0) ships.battleship = 1;
      nest = {
        coord: { galaxy: 1, system, position: 10 },
        ships,
        loot: {
          metal: baseProduction().metal * 2,
          crystal: baseProduction().crystal * 2,
          deuterium: Math.floor(baseProduction().deuterium),
        },
        defeated: state.event?.nest?.defeated === true && state.event.day === day,
      };
      if (state.event?.nest?.defeated === true && state.event.day === day) rewardClaimed = true;
      break;
    }
    default:
      break;
  }
  if (kind === 'debrisStorm' && planet !== undefined) {
    // Dépôt additif : deux tempêtes au même secteur s'additionnent, et l'ordre
    // de règlement (un saut ou N petits) ne change plus le résultat.
    const metal = 2_000 + (day % 7) * 500;
    const crystal = 1_000 + (day % 5) * 300;
    addDebris(
      world,
      { galaxy: sectorCoord.galaxy, system: sectorCoord.system, position: STORM_DEBRIS_POSITION },
      metal,
      crystal,
    );
  }
  return { day, kind, title, text, rewardClaimed, nest };
}

/**
 * Le directeur peut orienter l'événement du jour vers un nid pirate quand le
 * monde stagne. Il ne crédite aucune ressource et reste invisible : le joueur
 * voit seulement l'événement, comme les autres.
 */
export function orientDailyEvent(world: World): boolean {
  const state = retentionOf(world);
  if (state === null) return false;
  settleRetention(world, defaultCatalog, world.nowMs);
  const day = businessDay(world.nowMs);
  if (state.event === null || state.event.day !== day) return false;
  if (state.event.kind !== 'quiet' || state.event.rewardClaimed) return false;
  state.event = generateEvent(world, defaultCatalog, state, day, 'pirateNest');
  return true;
}

export function claimEvent(
  world: World,
  cat: Catalog,
  nowMs: GameMs = world.nowMs,
): RetentionReward {
  const state = ensureRetention(world);
  if (state === null) throw new Error('Événement réservé au joueur');
  settleRetention(world, cat, nowMs);
  const event = state.event;
  if (event === null || event.day !== businessDay(nowMs)) throw new Error('Aucun événement aujourd’hui');
  if (event.rewardClaimed) throw new Error('Événement déjà réclamé');
  if (event.kind === 'pirateNest') throw new Error('Le nid pirate se pille par un raid');
  if (event.kind === 'quiet') throw new Error('Aucune récompense aujourd’hui');
  const human = world.humanEmpireId;
  if (human === null) throw new Error('Événement réservé au joueur');
  const empire = empireOf(world, human);
  const planet = capitalPlanetOf(world, human);
  const base = productionForMinutes(cat, planet, empire.research, 60, world.tuning, world.adminEvents);
  let reward: RetentionReward;
  switch (event.kind) {
    case 'merchantConvoy':
      reward = { metal: base.metal, crystal: base.crystal, deuterium: base.deuterium };
      break;
    case 'refugees':
      reward = { fragments: 2, relics: 1 };
      break;
    case 'researchBreakthrough':
      reward = { fragments: 3 };
      break;
    case 'debrisStorm':
      reward = { metal: Math.floor(base.metal / 2), crystal: Math.floor(base.crystal / 2) };
      break;
    default:
      reward = {};
  }
  grantReward(world, cat, state, planet, reward);
  event.rewardClaimed = true;
  state.lastActiveDay = businessDay(nowMs);
  state.lastActiveAt = nowMs;
  state.totalClaims += 1;
  refreshAchievements(world);
  return reward;
}

/** Raid d'un nid pirate : réutilise le moteur de combat existant. */
export function raidPirateNest(
  world: World,
  cat: Catalog,
  planetId: number,
  nowMs: GameMs = world.nowMs,
): { winner: string; loot: ResourcesMilli; lost: number } {
  const state = ensureRetention(world);
  if (state === null) throw new Error('Nid pirate réservé au joueur');
  settleRetention(world, cat, nowMs);
  const event = state.event;
  const dailyNest =
    event !== null && event.kind === 'pirateNest' && event.day === businessDay(nowMs) ? event.nest : null;
  const adminEvent =
    dailyNest !== null && !dailyNest.defeated
      ? undefined
      : world.adminEvents.find(
          (item) =>
            item.kind === 'sectorPirateNest' &&
            item.nest !== undefined &&
            item.spawned === true &&
            !item.nest.defeated &&
            eventActiveAt(item, nowMs),
        );
  const nest = adminEvent?.nest ?? dailyNest;
  if (nest === null || nest === undefined) throw new Error('Aucun nid pirate aujourd’hui');
  if (nest.defeated) throw new Error('Nid pirate déjà détruit');
  const human = world.humanEmpireId;
  if (human === null) throw new Error('Nid pirate réservé au joueur');
  const planet = world.planets.find((item) => item.id === planetId);
  if (planet === undefined || planet.ownerId !== human) throw new Error('Planète étrangère');
  const ships = { ...planet.ships };
  let total = 0;
  for (const id of SHIP_IDS) total += ships[id];
  if (total === 0) throw new Error('Aucun vaisseau pour attaquer le nid');
  const empire = empireOf(world, human);
  const nestShips = zeroShips();
  for (const [id, count] of Object.entries(nest.ships) as [ShipId, number][]) {
    if (count > 0) nestShips[id] = count;
  }
  const adminSeq = adminEvent === undefined ? 0 : Number.parseInt(adminEvent.id.slice(4), 10);
  const rng =
    adminEvent === undefined
      ? deriveRng(world.seed, 730, event?.day ?? 0)
      : deriveRng(world.seed, 731, Number.isNaN(adminSeq) ? 0 : adminSeq);
  const result = resolveCombat(
    cat,
    { ships, research: empire.research },
    { ships: nestShips, defenses: zeroDefenses(), research: zeroResearch() },
    rng,
  );
  planet.ships = result.attackerSurvivors;
  let lost = 0;
  for (const id of SHIP_IDS) lost += result.attackerShipsLost[id];
  empire.stats.shipsLost += lost;
  empire.stats.attacksLaunched += 1;
  let loot: ResourcesMilli = { metal: 0, crystal: 0, deuterium: 0 };
  if (result.winner === 'attacker') {
    empire.stats.attacksWon += 1;
    loot = nest.loot;
    clampResources(planet, cat, loot);
    nest.defeated = true;
    // Contrat mercenaire : source « nid pirate » (DATA-ITEMS §6.1), un par nid.
    grantItem(state, 'mercenaryContract', 1);
    if (adminEvent === undefined && event !== null) event.rewardClaimed = true;
    state.totalClaims += 1;
    grantTokens(
      world,
      empire,
      combatTokens(structureDestroyed(cat, result.defenderShipsLost, result.defenderDefensesLost)),
    );
  }
  state.lastActiveDay = businessDay(nowMs);
  state.lastActiveAt = nowMs;
  refreshAchievements(world);
  return { winner: result.winner, loot, lost };
}
