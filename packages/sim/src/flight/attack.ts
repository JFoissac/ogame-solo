import { createCombatJournal, resolveCombat } from '../combat.ts';
import { archetypeForPlanet, CombatTrace, traceToReplayLog } from '../combatReplay.ts';
import { addMemory, observePlanet } from '../ai/perception.ts';
import { fleetPowerMilli } from '../ai/power.ts';
import { planetPowerMilli, totalResourceValue, zeroResources } from '../economy.ts';
import { log, milestone } from '../journal.ts';
import { maybeCreateMoon, maybeDestroyMoon, parentPlanetOf } from '../moon.ts';
import { cargoBonusPctOf } from '../modules.ts';
import { accruePlanetWithRetention } from '../retention.ts';
import { mix32 } from '../rng.ts';
import { zeroDefenses, zeroShips } from '../state.ts';
import { combatTokens, grantTokens, structureDestroyed } from '../tokens.ts';
import type { Catalog, ShipId } from '@ogame/data';
import type {
  CombatJournal,
  CombatRecord,
  Fleet,
  Planet,
  ResourcesMilli,
  ShipCounts,
  World,
} from '../types.ts';
import { addDebris } from './debris.ts';
import { cargoCapacity, coordLabel } from './navigation.ts';
import { startReturn } from './recall.ts';
import { recordMission } from './reports.ts';

/**
 * Résolution d'une attaque : combat, pertes, alliances, butin, lune et rejeu.
 * Extrait du god file `flight.ts`.
 */

function countDestroyed(before: Record<string, number>, after: Record<string, number>): number {
  let lost = 0;
  for (const id of Object.keys(before)) {
    lost += Math.max(0, (before[id] ?? 0) - (after[id] ?? 0));
  }
  return lost;
}

function lossShips(before: ShipCounts, after: ShipCounts): ShipCounts {
  const losses = zeroShips();
  for (const id of Object.keys(before) as ShipId[]) {
    losses[id] = Math.max(0, before[id] - after[id]);
  }
  return losses;
}

function nonZeroCounts(counts: Record<string, number>): Partial<Record<string, number>> {
  const result: Partial<Record<string, number>> = {};
  for (const [id, count] of Object.entries(counts)) {
    if (count > 0) result[id] = count;
  }
  return result;
}

function lossDefenses(before: Planet['defenses'], after: Planet['defenses']): Planet['defenses'] {
  const losses = zeroDefenses();
  for (const id of Object.keys(before) as (keyof Planet['defenses'])[]) {
    losses[id] = Math.max(0, before[id] - after[id]);
  }
  return losses;
}

function lootPlanet(target: Planet, capacityMilli: number): ResourcesMilli {
  const loot = zeroResources();
  let remaining = capacityMilli;
  const take = (available: number, share: number): number => Math.min(available, share);

  const metal = take(Math.floor(target.resources.metal / 2), Math.floor(remaining / 3));
  loot.metal = metal;
  remaining -= metal;

  const crystal = take(Math.floor(target.resources.crystal / 2), Math.floor(remaining / 2));
  loot.crystal = crystal;
  remaining -= crystal;

  const deut = take(Math.floor(target.resources.deuterium / 2), remaining);
  loot.deuterium = deut;
  remaining -= deut;

  if (remaining > 0) {
    const extraMetal = take(Math.floor(target.resources.metal / 2) - loot.metal, remaining);
    loot.metal += extraMetal;
    remaining -= extraMetal;
  }
  if (remaining > 0) {
    const extraCrystal = take(Math.floor(target.resources.crystal / 2) - loot.crystal, remaining);
    loot.crystal += extraCrystal;
  }

  target.resources.metal -= loot.metal;
  target.resources.crystal -= loot.crystal;
  target.resources.deuterium -= loot.deuterium;
  return loot;
}

/** Issue d'une attaque arrivée à destination. */
export function resolveAttack(
  world: World,
  cat: Catalog,
  fleet: Fleet,
  empire: World['empires'][number],
  targetPlanet: Planet,
  targetOwner: World['empires'][number],
): void {
  // Attaque
  accruePlanetWithRetention(world, cat, targetPlanet, targetOwner.research, world.nowMs);
  const observedPower = planetPowerMilli(cat, targetPlanet, targetOwner.research);
  const observedResources = totalResourceValue(targetPlanet.resources);
  observePlanet(empire, targetPlanet, observedPower, observedResources, world.nowMs);
  const attackerPower = fleetPowerMilli(cat, fleet.ships, empire.research);
  addMemory(targetOwner, {
    at: world.nowMs,
    kind: 'attackedBy',
    otherId: empire.id,
    planetId: targetPlanet.id,
    magnitude: attackerPower,
  });
  const combatSeed = mix32(world.seed, 1_000, world.nextCombatId);
  const combatRng = { s: combatSeed };
  const combatId = world.nextCombatId;
  world.nextCombatId += 1;
  // Le journal détaillé n'est conservé que pour un combat du joueur : les
  // combats IA n'ont pas de visionneuse et ne doivent pas alourdir le monde.
  const keepJournal =
    world.humanEmpireId !== null &&
    (empire.id === world.humanEmpireId || targetOwner.id === world.humanEmpireId);
  const journal: CombatJournal | undefined = keepJournal ? createCombatJournal() : undefined;
  const trace = journal === undefined ? undefined : new CombatTrace();
  const result = resolveCombat(
    cat,
    { ships: fleet.ships, research: empire.research },
    { ships: targetPlanet.ships, defenses: targetPlanet.defenses, research: targetOwner.research },
    combatRng,
    journal === undefined ? undefined : { journal, trace },
  );

  const attackerBefore = { ...fleet.ships };
  const defenderShipsBefore = { ...targetPlanet.ships };
  const defenderDefensesBefore = { ...targetPlanet.defenses };

  fleet.ships = result.attackerSurvivors;
  targetPlanet.ships = result.defenderShipSurvivors;
  targetPlanet.defenses = result.defenderDefenseSurvivors;

  const attackerDestroyed = countDestroyed(attackerBefore, fleet.ships);
  const defenderShipsDestroyed = countDestroyed(defenderShipsBefore, targetPlanet.ships);
  const defenderDefensesDestroyed = countDestroyed(defenderDefensesBefore, targetPlanet.defenses);
  const attackerShipLosses = lossShips(attackerBefore, fleet.ships);
  const defenderShipLosses = lossShips(defenderShipsBefore, targetPlanet.ships);
  const defenderDefenseLosses = lossDefenses(defenderDefensesBefore, targetPlanet.defenses);

  empire.stats.shipsLost += attackerDestroyed;
  empire.stats.attacksLaunched += 1;
  targetOwner.stats.shipsLost += defenderShipsDestroyed;
  targetOwner.stats.defensesLost += defenderDefensesDestroyed;
  targetOwner.stats.raidsSurvived += 1;
  targetOwner.lastAttackedAt = world.nowMs;
  targetOwner.lastAttackerId = empire.id;

  const attackerRelation = empire.relations[String(targetOwner.id)];
  const defenderRelation = targetOwner.relations[String(empire.id)];
  const wasPeace =
    attackerRelation?.state === 'peace' || defenderRelation?.state === 'peace';
  if (attackerRelation !== undefined) {
    attackerRelation.grudge = Math.min(100, attackerRelation.grudge + 15);
    attackerRelation.score = Math.max(-100, attackerRelation.score - 20);
    if (attackerRelation.state !== 'war') attackerRelation.state = 'hostile';
  }
  if (defenderRelation !== undefined) {
    defenderRelation.grudge = Math.min(100, defenderRelation.grudge + 25);
    defenderRelation.score = Math.max(-100, defenderRelation.score - 25);
    if (defenderRelation.state !== 'war') defenderRelation.state = 'hostile';
  }
  if (wasPeace) {
    const now = world.nowMs;
    if (attackerRelation !== undefined) attackerRelation.lastBetrayalAt = now;
    if (defenderRelation !== undefined) defenderRelation.lastBetrayalAt = now;
    addMemory(targetOwner, {
      at: now,
      kind: 'betrayal',
      otherId: empire.id,
      planetId: targetPlanet.id,
      magnitude: 1,
    });
  }
  empire.lastCombatAt = world.nowMs;
  targetOwner.lastCombatAt = world.nowMs;

  // Appel aux armes : les alliés de la cible réagissent immédiatement.
  for (const ally of world.empires) {
    if (!ally.alive || ally.id === empire.id || ally.id === targetOwner.id) continue;
    if (targetOwner.relations[String(ally.id)]?.state !== 'alliance') continue;
    if (ally.relations[String(targetOwner.id)]?.state !== 'alliance') continue;
    const allyRelation = ally.relations[String(empire.id)];
    const attackerRelationToAlly = empire.relations[String(ally.id)];
    if (allyRelation === undefined || attackerRelationToAlly === undefined) continue;
    if (allyRelation.state === 'war' || attackerRelationToAlly.state === 'war') continue;
    if (ally.lastPower >= empire.lastPower * 0.5) {
      allyRelation.state = 'war';
      allyRelation.score = Math.max(-100, allyRelation.score - 40);
      allyRelation.lastChangeAt = world.nowMs;
      attackerRelationToAlly.state = 'war';
      attackerRelationToAlly.score = Math.max(-100, attackerRelationToAlly.score - 40);
      attackerRelationToAlly.lastChangeAt = world.nowMs;
      ally.stats.declaredWars += 1;
      world.stats.warsDeclared += 1;
      addMemory(ally, {
        at: world.nowMs,
        kind: 'war',
        otherId: empire.id,
        planetId: null,
        magnitude: allyRelation.grudge,
      });
      log(
        world,
        world.nowMs,
        'war',
        `${ally.name} déclare la guerre à ${empire.name} pour défendre ${targetOwner.name}.`,
        { empireId: ally.id, otherId: empire.id },
      );
    } else {
      const targetAllyRelation = targetOwner.relations[String(ally.id)];
      const allyTargetRelation = ally.relations[String(targetOwner.id)];
      if (targetAllyRelation === undefined || allyTargetRelation === undefined) continue;
      targetAllyRelation.state = 'neutral';
      allyTargetRelation.state = 'neutral';
      targetAllyRelation.lastBetrayalAt = world.nowMs;
      allyTargetRelation.lastBetrayalAt = world.nowMs;
      addMemory(targetOwner, {
        at: world.nowMs,
        kind: 'betrayal',
        otherId: ally.id,
        planetId: null,
        magnitude: 1,
      });
      log(
        world,
        world.nowMs,
        'alliance',
        `${ally.name} rompt son alliance avec ${targetOwner.name}, trop faible pour l’appel aux armes.`,
        { empireId: ally.id, otherId: targetOwner.id },
      );
    }
  }

  world.stats.combats += 1;
  world.stats.shipsDestroyed += attackerDestroyed + defenderShipsDestroyed;
  world.stats.debrisMetal += result.debris.metal;
  world.stats.debrisCrystal += result.debris.crystal;

  let loot = zeroResources();
  if (result.winner === 'attacker') {
    loot = lootPlanet(targetPlanet, cargoCapacity(cat, fleet.ships, cargoBonusPctOf(empire)) * 1000);
    fleet.cargo = { ...loot };
    empire.stats.attacksWon += 1;
    /* Le butin n'est compté qu'au retour, après le clamp de stockage. */
    const amount = Math.floor((loot.metal + loot.crystal + loot.deuterium) / 1000);
    targetOwner.stats.resourcesLost += amount;
    if (world.humanEmpireId !== null && empire.id === world.humanEmpireId) {
      grantTokens(
        world,
        empire,
        combatTokens(structureDestroyed(cat, defenderShipLosses, defenderDefenseLosses)),
      );
    }
  } else if (result.winner === 'defender') {
    empire.stats.attacksLost += 1;
    milestone(
      world,
      `defense:${targetOwner.id}`,
      world.nowMs,
      `${targetOwner.name} repousse une attaque.`,
      targetOwner.id,
    );
  }

  if (targetOwner.id !== world.humanEmpireId) {
    observePlanet(
      empire,
      targetPlanet,
      planetPowerMilli(cat, targetPlanet, targetOwner.research),
      totalResourceValue(targetPlanet.resources),
      world.nowMs,
    );
  }
  addMemory(empire, {
    at: world.nowMs,
    kind: result.winner === 'attacker' ? 'raidWon' : 'raidLost',
    otherId: targetOwner.id,
    planetId: targetPlanet.id,
    magnitude: attackerDestroyed,
  });
  addMemory(targetOwner, {
    at: world.nowMs,
    kind: result.winner === 'attacker' ? 'raidLost' : 'raidWon',
    otherId: empire.id,
    planetId: targetPlanet.id,
    magnitude: defenderShipsDestroyed,
  });

  const record: CombatRecord = {
    id: combatId,
    at: world.nowMs,
    seed: combatSeed,
    attackerId: empire.id,
    defenderId: targetOwner.id,
    planetId: targetPlanet.id,
    winner: result.winner,
    rounds: result.rounds,
    attackerShipsBefore: { ...attackerBefore },
    defenderShipsBefore: { ...defenderShipsBefore },
    defenderDefensesBefore: { ...defenderDefensesBefore },
    attackerResearch: { ...empire.research },
    defenderResearch: { ...targetOwner.research },
    attackerShipLosses,
    defenderShipLosses,
    defenderDefenseLosses,
    debris: { ...result.debris },
    loot: { ...loot },
    lootCredited: zeroResources(),
  };
  world.combats.push(record);
  if (world.combats.length > 2_000) world.combats.splice(0, 500);
  if (journal !== undefined) {
    world.combatJournals.push({ combatId, at: world.nowMs, journal });
    if (world.combatJournals.length > 20) world.combatJournals.splice(0, world.combatJournals.length - 20);
  }
  fleet.combatId = combatId;

  addDebris(world, targetPlanet.coord, result.debris.metal, result.debris.crystal);
  const createdMoon = maybeCreateMoon(world, targetPlanet, result.debris.metal, result.debris.crystal, combatId);
  if (journal !== undefined && trace !== undefined && trace.shots.length > 0) {
    // Rejeu 3D borné : uniquement pour les combats journalisés du joueur
    // (20 derniers). Slots exacts collectés dans la boucle, sans hasard.
    record.replayLog = traceToReplayLog(record, trace, {
      attackerName: empire.name,
      defenderName: targetOwner.name,
      location: {
        galaxy: targetPlanet.coord.galaxy,
        system: targetPlanet.coord.system,
        position: targetPlanet.coord.position,
        planetName: targetPlanet.name,
        planetArchetype: archetypeForPlanet(targetPlanet.id),
      },
      moonCreated: createdMoon !== null,
    });
  }
  if (targetPlanet.isMoon && result.winner === 'attacker') {
    const deathstars = fleet.ships.deathstar;
    if (deathstars > 0) {
      const destruction = maybeDestroyMoon(world, targetPlanet, deathstars, combatId);
      if (destruction.destroyed) {
        const parent = parentPlanetOf(world, targetPlanet);
        record.planetId = destruction.parentPlanetId ?? parent?.id ?? record.planetId;
      }
    }
  }
  const lootTotal = loot.metal + loot.crystal + loot.deuterium;
  recordMission(world, {
    empireId: empire.id,
    fleetId: fleet.id,
    mission: 'attack',
    originPlanetId: fleet.originPlanetId,
    targetCoord: fleet.targetCoord,
    outcome: result.winner === 'attacker' ? 'success' : 'failure',
    resources: loot,
    shipsLost: nonZeroCounts(attackerShipLosses),
    text:
      `Combat en ${coordLabel(targetPlanet.coord)} contre ${targetOwner.name} : ` +
      `${result.winner}, ${result.rounds} rounds, ` +
      `butin ${Math.floor(lootTotal / 1000)}.`,
  });
  log(
    world,
    world.nowMs,
    'combat',
    `${empire.name} attaque ${coordLabel(targetPlanet.coord)} (${targetOwner.name}) : ` +
      `${result.winner}, ${result.rounds} rounds, ` +
      `vaisseaux perdus ${attackerDestroyed}/${defenderShipsDestroyed}, ` +
      `défenses détruites ${defenderDefensesDestroyed}, ` +
      `butin ${Math.floor((loot.metal + loot.crystal + loot.deuterium) / 1000)}.`,
    { empireId: empire.id, otherId: targetOwner.id, planetId: record.planetId },
  );

  startReturn(world, cat, fleet);
}
