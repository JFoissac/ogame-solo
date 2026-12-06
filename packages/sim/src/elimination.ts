import { nextEliminationCheckAt, schedule } from './events.ts';
import { log } from './journal.ts';
import { settleRetention } from './retention/settle.ts';
import { zeroResources } from './economy.ts';
import { zeroBuildings, zeroDefenses, zeroShips } from './state.ts';
import type { Catalog } from '@ogame/data';
import type { Empire, GameMs, World } from './types.ts';

/**
 * B9 — élimination : un empire sans aucun vaisseau pendant 7 jours de jeu est
 * rayé. Ses planètes sont rasées et marquées `ruined`, donc colonisables, et
 * son nom sort des classements et des cibles IA. Aucun transfert de propriété.
 */
export const FLEETLESS_GRACE_MS = 7 * 86_400_000;

/** Planifie le prochain contrôle quotidien s'il n'existe pas déjà. */
export function scheduleNextEliminationCheck(world: World, fromMs: GameMs = world.nowMs): void {
  if (world.queue.some((event) => event.kind === 'eliminationCheck')) return;
  schedule(world, { kind: 'eliminationCheck' }, nextEliminationCheckAt(fromMs));
}

/** Vrai si l'empire possède au moins un vaisseau, au sol ou en vol. */
export function empireHasShips(world: World, empireId: number): boolean {
  for (const planet of world.planets) {
    if (planet.ownerId !== empireId || planet.ruined === true) continue;
    for (const count of Object.values(planet.ships)) if (count > 0) return true;
  }
  for (const fleet of world.fleets) {
    if (fleet.ownerId !== empireId) continue;
    for (const count of Object.values(fleet.ships)) if (count > 0) return true;
  }
  return false;
}

/** Contrôle quotidien : avertit au premier jour sans vaisseau, élimine au 8e. */
export function settleEliminations(
  world: World,
  cat: Catalog,
  nowMs: GameMs = world.nowMs,
): number {
  let eliminated = 0;
  for (const empire of world.empires) {
    if (!empire.alive) continue;
    if (empireHasShips(world, empire.id)) {
      if (empire.fleetlessSince !== undefined && empire.fleetlessSince !== null) {
        empire.fleetlessSince = null;
      }
      continue;
    }
    const since = empire.fleetlessSince ?? null;
    if (since === null) {
      empire.fleetlessSince = nowMs;
      log(
        world,
        nowMs,
        'incident',
        `${empire.name} n’a plus aucun vaisseau : élimination dans 7 jours s’il n’en reconstruit pas.`,
        { empireId: empire.id },
      );
      continue;
    }
    if (nowMs - since < FLEETLESS_GRACE_MS) continue;
    eliminateEmpire(world, cat, empire, nowMs);
    eliminated += 1;
  }
  return eliminated;
}

function eliminateEmpire(world: World, cat: Catalog, empire: Empire, nowMs: GameMs): void {
  // Régler la rétention jusqu'à l'élimination avant de marquer l'empire mort :
  // un saut unique et N petits sauts doivent voir le même état du joueur.
  if (world.humanEmpireId === empire.id) settleRetention(world, cat, nowMs);
  const owned = world.planets.filter((planet) => planet.ownerId === empire.id);
  const moons = owned.filter((planet) => planet.isMoon);
  const planets = owned.filter((planet) => !planet.isMoon);

  // Les lunes disparaissent avec l'empire ; les flottes qui les visaient sont
  // redirigées vers la planète parente quand elle existe encore.
  for (const moon of moons) {
    const parent = planets.find(
      (planet) =>
        planet.coord.galaxy === moon.coord.galaxy &&
        planet.coord.system === moon.coord.system &&
        planet.coord.position === moon.coord.position,
    );
    for (const fleet of world.fleets) {
      if (fleet.targetPlanetId === moon.id && parent !== undefined) {
        fleet.targetPlanetId = parent.id;
        fleet.targetCoord = { ...parent.coord };
      }
      if (fleet.originPlanetId === moon.id && parent !== undefined) {
        fleet.originPlanetId = parent.id;
      }
    }
  }
  if (moons.length > 0) {
    const moonIds = new Set(moons.map((moon) => moon.id));
    world.planets = world.planets.filter((planet) => !moonIds.has(planet.id));
  }

  for (const planet of planets) {
    planet.buildings = zeroBuildings();
    planet.buildingsExtra = {};
    planet.modules = {};
    planet.defenses = zeroDefenses();
    planet.ships = zeroShips();
    planet.resources = zeroResources();
    planet.accrualRemainder = zeroResources();
    planet.overflowLost = zeroResources();
    planet.buildingQueue = [];
    planet.buildingPreorders = [];
    planet.preorderCheckAtMs = null;
    planet.shipyardQueue = [];
    planet.jumpGateReadyAt = 0;
    planet.colonizedAt = 0;
    planet.ruined = true;
  }

  empire.alive = false;
  empire.eliminatedAtMs = nowMs;
  empire.defeatPlanets = planets.length;
  empire.fleetlessSince = null;
  empire.researchOrder = null;
  empire.researchQueue = [];
  empire.tokens = 0;
  empire.tokenRemainder = 0;
  empire.plan = null;

  // Plus aucune cible, intel ou mémoire ne doit pointer vers l'empire mort.
  for (const other of world.empires) {
    if (other.id === empire.id) continue;
    delete other.intel[String(empire.id)];
    other.memory = other.memory.filter((entry) => entry.otherId !== empire.id);
  }

  if (!world.milestones.includes(`eliminated:${empire.id}`)) {
    world.milestones.push(`eliminated:${empire.id}`);
  }
  log(
    world,
    nowMs,
    'incident',
    `${empire.name} est éliminé après 7 jours sans vaisseau : ses planètes sont rasées et libres.`,
    { empireId: empire.id },
  );
}
