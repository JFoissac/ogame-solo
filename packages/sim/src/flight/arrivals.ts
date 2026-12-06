import type { Catalog, ShipId } from '@ogame/data';
import { captureEspionage, sumDefenses, sumShips } from '../espionage.ts';
import { planetCapacity, planetPowerMilli, totalResourceValue, zeroResources } from '../economy.ts';
import { observePlanet } from '../ai/perception.ts';
import { resolveExpedition } from '../expeditions.ts';
import { astrophysicsForPosition, totalShips } from '../formulas.ts';
import { log, milestone } from '../journal.ts';
import { cargoBonusPctOf } from '../modules.ts';
import { deriveRng, nextRange } from '../rng.ts';
import { accruePlanetWithRetention, ensureRetention, grantItem, isProtected } from '../retention.ts';
import { canColonize } from '../rules.ts';
import { nextId, planetById, zeroBuildings, zeroDefenses, zeroShips } from '../state.ts';
import { grantTokens } from '../tokens.ts';
import type { Fleet, Planet, World } from '../types.ts';
import { resolveAttack } from './attack.ts';
import { debrisValue, findDebrisField } from './debris.ts';
import { cargoCapacity, coordLabel, findPlanetAt, fleetCargo, isFreeCoordinate } from './navigation.ts';
import { startReturn } from './recall.ts';
import { lastReportForFleet, recordMission } from './reports.ts';

/**
 * Arrivées de flotte : expédition, recyclage, stationnement, colonisation,
 * transport, espionnage puis attaque. Extrait du god file `flight.ts`.
 */

function handleExpeditionArrival(
  world: World,
  cat: Catalog,
  fleet: Fleet,
  empire: World['empires'][number],
): void {
  const result = resolveExpedition(cat, world, fleet, empire);
  if (
    world.humanEmpireId !== null &&
    empire.id === world.humanEmpireId &&
    (result.kind === 'resources' || result.kind === 'ships' || result.kind === 'item')
  ) {
    const astro = empire.research.astrophysics;
    const capacity = fleetCargo(cat, fleet, cargoBonusPctOf(empire));
    let base =
      25 + 15 * astro + Math.floor(Math.min(capacity, 500_000) / 5_000) * 5;
    if ((fleet.ships.pathfinder ?? 0) > 0) base = Math.floor((base * 3) / 2);
    grantTokens(world, empire, base);
  }
  if (result.resources !== undefined) {
    fleet.cargo = {
      metal: fleet.cargo.metal + result.resources.metal,
      crystal: fleet.cargo.crystal + result.resources.crystal,
      deuterium: fleet.cargo.deuterium + result.resources.deuterium,
    };
  }
  const items = result.itemId === undefined ? undefined : [result.itemId];
  if (result.destroyed === true) {
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'expedition',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'failure',
      text: result.text,
      shipsLost: result.shipsLost ?? { ...fleet.ships },
      ...(result.ambush === undefined ? {} : { ambush: result.ambush }),
    });
    const index = world.fleets.findIndex((item) => item.id === fleet.id);
    if (index >= 0) world.fleets.splice(index, 1);
    log(world, world.nowMs, 'milestone', `${empire.name} perd une flotte en expédition.`, {
      empireId: empire.id,
    });
    return;
  }
  recordMission(world, {
    empireId: empire.id,
    fleetId: fleet.id,
    mission: 'expedition',
    originPlanetId: fleet.originPlanetId,
    targetCoord: fleet.targetCoord,
    outcome: result.kind === 'empty' ? 'nothing' : 'success',
    text: result.text,
    ...(result.resources === undefined ? {} : { resources: result.resources }),
    ...(result.shipsGained === undefined ? {} : { shipsGained: result.shipsGained }),
    ...(result.shipsLost === undefined ? {} : { shipsLost: result.shipsLost }),
    ...(items === undefined ? {} : { items }),
    ...(result.relics === undefined ? {} : { relics: result.relics }),
    ...(result.delayMultiplier === undefined ? {} : { delayMultiplier: result.delayMultiplier }),
    ...(result.ambush === undefined ? {} : { ambush: result.ambush }),
  });
  if (result.kind !== 'empty') {
    log(world, world.nowMs, 'milestone', `${empire.name} : ${result.text}`, {
      empireId: empire.id,
    });
  }
  startReturn(world, cat, fleet);
  if (result.delayMultiplier !== undefined && fleet.returnAt !== null) {
    const remaining = Math.max(0, fleet.returnAt - world.nowMs);
    fleet.returnAt = world.nowMs + Math.floor(remaining * result.delayMultiplier);
  }
}

function handleRecycleArrival(
  world: World,
  cat: Catalog,
  fleet: Fleet,
  empire: World['empires'][number],
): void {
  const field = findDebrisField(world, fleet.targetCoord);
  if (field === undefined || debrisValue(field) <= 0) {
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'recycle',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'nothing',
      text: `Recyclage en ${coordLabel(fleet.targetCoord)} : le champ de débris est vide.`,
    });
    startReturn(world, cat, fleet);
    return;
  }
  const capacity = cargoCapacity(cat, fleet.ships, cargoBonusPctOf(empire)) * 1000;
  let remaining = capacity;
  const metal = Math.min(field.metal * 1000, remaining);
  remaining -= metal;
  const crystal = Math.min(field.crystal * 1000, remaining);
  field.metal -= Math.floor(metal / 1000);
  field.crystal -= Math.floor(crystal / 1000);
  if (debrisValue(field) <= 0) {
    world.debrisFields = world.debrisFields.filter((entry) => entry !== field);
  }
  fleet.cargo = { metal, crystal, deuterium: 0 };
  const harvested = metal + crystal;
  recordMission(world, {
    empireId: empire.id,
    fleetId: fleet.id,
    mission: 'recycle',
    originPlanetId: fleet.originPlanetId,
    targetCoord: fleet.targetCoord,
    outcome: harvested > 0 ? 'success' : 'nothing',
    resources: fleet.cargo,
    text:
      harvested > 0
        ? `Recyclage en ${coordLabel(fleet.targetCoord)} : cargaison de débris récupérée.`
        : `Recyclage en ${coordLabel(fleet.targetCoord)} : soute déjà pleine.`,
  });
  startReturn(world, cat, fleet);
}

function handleStationArrival(
  world: World,
  cat: Catalog,
  fleet: Fleet,
  empire: World['empires'][number],
  targetPlanet: Planet | undefined,
): void {
  if (targetPlanet === undefined) {
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'station',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'failure',
      text: 'Stationnement impossible : planète cible absente.',
    });
    startReturn(world, cat, fleet);
    return;
  }
  const own = targetPlanet.ownerId === empire.id;
  const allied = empire.relations[String(targetPlanet.ownerId)]?.state === 'alliance';
  if (!own && !allied) {
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'station',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'failure',
      text: `Stationnement refusé en ${coordLabel(fleet.targetCoord)} : planète non alliée.`,
    });
    startReturn(world, cat, fleet);
    return;
  }
  // Stationnement sur une planète du même empire : la flotte est intégrée à la
  // planète (vaisseaux + soute) et sort de world.fleets. Un stationnement à
  // domicile ne doit ni bloquer un emplacement ni rester en orbite.
  if (own) {
    accruePlanetWithRetention(world, cat, targetPlanet, empire.research, world.nowMs);
    const caps = planetCapacity(cat, targetPlanet);
    const delivered = {
      metal: Math.max(0, Math.min(caps.metal - targetPlanet.resources.metal, fleet.cargo.metal)),
      crystal: Math.max(
        0,
        Math.min(caps.crystal - targetPlanet.resources.crystal, fleet.cargo.crystal),
      ),
      deuterium: Math.max(
        0,
        Math.min(caps.deuterium - targetPlanet.resources.deuterium, fleet.cargo.deuterium),
      ),
    };
    targetPlanet.resources.metal += delivered.metal;
    targetPlanet.resources.crystal += delivered.crystal;
    targetPlanet.resources.deuterium += delivered.deuterium;
    for (const [unitId, count] of Object.entries(fleet.ships) as [ShipId, number | undefined][]) {
      if (count === undefined || count <= 0) continue;
      targetPlanet.ships[unitId] += count;
    }
    const index = world.fleets.findIndex((item) => item.id === fleet.id);
    if (index >= 0) world.fleets.splice(index, 1);
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'station',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'success',
      text: `Flotte intégrée à ${targetPlanet.name} (${coordLabel(fleet.targetCoord)}).`,
    });
    log(
      world,
      world.nowMs,
      'milestone',
      `${empire.name} intègre une flotte stationnée à ${coordLabel(fleet.targetCoord)}.`,
      { empireId: empire.id, planetId: targetPlanet.id },
    );
    return;
  }

  fleet.status = 'stationed';
  fleet.stationedAt = world.nowMs;
  fleet.returnAt = null;
  recordMission(world, {
    empireId: empire.id,
    fleetId: fleet.id,
    mission: 'station',
    originPlanetId: fleet.originPlanetId,
    targetCoord: fleet.targetCoord,
    outcome: 'success',
    text: `Flotte stationnée en ${coordLabel(fleet.targetCoord)}.`,
  });
  log(
    world,
    world.nowMs,
    'milestone',
    `${empire.name} stationne une flotte en ${coordLabel(fleet.targetCoord)}.`,
    { empireId: empire.id, planetId: targetPlanet.id },
  );
}

export function handleFleetArrival(world: World, cat: Catalog, fleet: Fleet): void {
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('handleFleetArrival: empire inconnu');
  const targetPlanet =
    fleet.targetPlanetId === null
      ? undefined
      : world.planets.find((planet) => planet.id === fleet.targetPlanetId);

  // Une flotte rappelée a encore son événement d'arrivée planifié : il ne doit
  // plus rien faire. Même règle pour une flotte déjà stationnée.
  if (fleet.status !== 'outbound') return;

  if (fleet.mission === 'expedition') {
    handleExpeditionArrival(world, cat, fleet, empire);
    return;
  }
  if (fleet.mission === 'recycle') {
    handleRecycleArrival(world, cat, fleet, empire);
    return;
  }
  if (fleet.mission === 'station') {
    handleStationArrival(world, cat, fleet, empire, targetPlanet);
    return;
  }

  if (fleet.mission === 'colonize') {
    if (fleet.targetPlanetId !== null || !isFreeCoordinate(world, fleet.targetCoord)) {
      log(world, world.nowMs, 'colony', 'Colonisation impossible : coordonnée occupée.', {
        empireId: empire.id,
      });
      recordMission(world, {
        empireId: empire.id,
        fleetId: fleet.id,
        mission: 'colonize',
        originPlanetId: fleet.originPlanetId,
        targetCoord: fleet.targetCoord,
        outcome: 'failure',
        text: 'Colonisation impossible : coordonnée déjà occupée.',
      });
      startReturn(world, cat, fleet);
      return;
    }
    const position = fleet.targetCoord.position;
    const required = astrophysicsForPosition(position);
    if (empire.research.astrophysics < required || !canColonize(world, empire)) {
      log(world, world.nowMs, 'colony', 'Colonisation refusée : astrophysique ou limite de colonies.', {
        empireId: empire.id,
      });
      recordMission(world, {
        empireId: empire.id,
        fleetId: fleet.id,
        mission: 'colonize',
        originPlanetId: fleet.originPlanetId,
        targetCoord: fleet.targetCoord,
        outcome: 'failure',
        text: 'Colonisation refusée : astrophysique ou limite de colonies.',
      });
      startReturn(world, cat, fleet);
      return;
    }
    const fields = cat.planetFieldsByPosition[position];
    const temp = cat.planetTempByPosition[position];
    if (fields === undefined || temp === undefined) throw new Error('colonize: position hors table');
    const rng = deriveRng(world.seed, 500 + empire.id, fleet.id);
    const maxTemp = nextRange(rng, temp.min, temp.max);
    const colonyName = `${empire.name} — Colonie ${world.planets.filter((p) => p.ownerId === empire.id && !p.isMoon).length}`;
    const ruined = findPlanetAt(world, fleet.targetCoord);
    let planet: Planet;
    if (ruined !== undefined && ruined.ruined === true) {
      // B9 : une planète libérée est réutilisée (même id, même profil) plutôt
      // que recréée ; tous les restes de l'empire mort sont déjà à zéro.
      planet = ruined;
      planet.ownerId = empire.id;
      planet.ruined = false;
      planet.name = colonyName;
      planet.isMoon = false;
      planet.moonDiameter = null;
      planet.buildings = zeroBuildings();
      planet.buildingsExtra = {};
      planet.modules = {};
      planet.defenses = zeroDefenses();
      planet.ships = zeroShips();
      planet.resources = zeroResources();
      planet.accrualRemainder = zeroResources();
      planet.overflowLost = zeroResources();
      planet.lastAccrualMs = world.nowMs;
      planet.buildingQueue = [];
      planet.buildingPreorders = [];
      planet.preorderCheckAtMs = null;
      planet.shipyardQueue = [];
      planet.colonizedAt = world.nowMs;
      planet.jumpGateReadyAt = 0;
    } else {
      planet = {
        id: nextId(world),
        ownerId: empire.id,
        name: colonyName,
        coord: { ...fleet.targetCoord },
        isMoon: false,
        moonDiameter: null,
        fields: nextRange(rng, fields.min, fields.max),
        maxTemp,
        minTemp: maxTemp - 40,
        buildings: zeroBuildings(),
        defenses: zeroDefenses(),
        ships: zeroShips(),
        resources: zeroResources(),
        accrualRemainder: zeroResources(),
        overflowLost: zeroResources(),
        lastAccrualMs: world.nowMs,
        buildingQueue: [],
        buildingPreorders: [],
        preorderCheckAtMs: null,
        shipyardQueue: [],
        colonizedAt: world.nowMs,
        jumpGateReadyAt: 0,
      };
      world.planets.push(planet);
    }
    empire.stats.coloniesFounded += 1;
    world.stats.coloniesFounded += 1;
    fleet.ships.colonyShip -= 1;
    empire.lastColonyAt = world.nowMs;
    log(world, world.nowMs, 'colony', `${empire.name} fonde une colonie en ${coordLabel(planet.coord)}.`, {
      empireId: empire.id,
      planetId: planet.id,
    });
    const firstColony = milestone(
      world,
      `colony:${empire.id}`,
      world.nowMs,
      `Première colonie de ${empire.name}.`,
      empire.id,
    );
    // Pack colonial : source « jalon » (DATA-ITEMS §6.1), une fois au premier jalon.
    if (firstColony && world.humanEmpireId === empire.id) {
      const state = ensureRetention(world);
      if (state !== null) grantItem(state, 'colonyPack', 1);
    }
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'colonize',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'success',
      shipsLost: { colonyShip: 1 },
      text: `Colonie fondée en ${coordLabel(planet.coord)}.`,
    });
    startReturn(world, cat, fleet);
    return;
  }

  if (targetPlanet === undefined) {
    log(world, world.nowMs, 'combat', 'Cible disparue, flotte renvoyée.', { empireId: empire.id });
    startReturn(world, cat, fleet);
    return;
  }
  const targetOwner = world.empires[targetPlanet.ownerId];
  if (targetOwner === undefined) throw new Error('handleFleetArrival: propriétaire inconnu');

  if (fleet.mission === 'transport') {
    accruePlanetWithRetention(world, cat, targetPlanet, targetOwner.research, world.nowMs);
    const caps = planetCapacity(cat, targetPlanet);
    const delivered = {
      metal: Math.max(0, Math.min(caps.metal - targetPlanet.resources.metal, fleet.cargo.metal)),
      crystal: Math.max(
        0,
        Math.min(caps.crystal - targetPlanet.resources.crystal, fleet.cargo.crystal),
      ),
      deuterium: Math.max(
        0,
        Math.min(caps.deuterium - targetPlanet.resources.deuterium, fleet.cargo.deuterium),
      ),
    };
    targetPlanet.resources.metal += delivered.metal;
    targetPlanet.resources.crystal += delivered.crystal;
    targetPlanet.resources.deuterium += delivered.deuterium;
    targetPlanet.overflowLost.metal += fleet.cargo.metal - delivered.metal;
    targetPlanet.overflowLost.crystal += fleet.cargo.crystal - delivered.crystal;
    targetPlanet.overflowLost.deuterium += fleet.cargo.deuterium - delivered.deuterium;
    const deliveredTotal = delivered.metal + delivered.crystal + delivered.deuterium;
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'transport',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: deliveredTotal > 0 ? 'success' : 'nothing',
      resources: delivered,
      text:
        deliveredTotal > 0
          ? `Cargaison livrée en ${coordLabel(targetPlanet.coord)}.`
          : `Cargaison non livrée : stockage cible plein.`,
    });
    fleet.cargo = zeroResources();
    startReturn(world, cat, fleet);
    return;
  }

  if (fleet.mission === 'espionage') {
    accruePlanetWithRetention(world, cat, targetPlanet, targetOwner.research, world.nowMs);
    observePlanet(
      empire,
      targetPlanet,
      planetPowerMilli(cat, targetPlanet, targetOwner.research),
      totalResourceValue(targetPlanet.resources),
      world.nowMs,
    );
    log(
      world,
      world.nowMs,
      'raid',
      `Sonde de ${empire.name} en orbite de ${coordLabel(targetPlanet.coord)}.`,
      { empireId: empire.id, otherId: targetOwner.id, planetId: targetPlanet.id },
    );
    // B3/B15 : capture statique, datée et structurée, au moment exact du scan.
    // Aucune flotte en vol ni mouvement futur n'entre dans le rapport.
    const espionage = captureEspionage(targetPlanet, fleet.id, world.nowMs);
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'espionage',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'success',
      espionage,
      text:
        `Rapport d’espionnage de ${coordLabel(targetPlanet.coord)} : ` +
        `${sumShips(espionage.ships)} vaisseau(x), ${sumDefenses(espionage.defenses)} défense(s), ` +
        `ressources observées au moment du scan.`,
    });
    startReturn(world, cat, fleet);
    return;
  }

  if (isProtected(world, targetOwner.id, world.nowMs)) {
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'attack',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'failure',
      text: `Attaque annulée : ${targetOwner.name} est protégé par son pack de retour.`,
    });
    startReturn(world, cat, fleet);
    return;
  }


  resolveAttack(world, cat, fleet, empire, targetPlanet, targetOwner);
}

/** Retour d'une flotte : vaisseaux réintégrés, soute créditée au plafond. */
export function handleFleetReturn(world: World, cat: Catalog, fleet: Fleet): void {
  const origin = planetById(world, fleet.originPlanetId);
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('handleFleetReturn: empire inconnu');
  accruePlanetWithRetention(world, cat, origin, empire.research, world.nowMs);
  const caps = planetCapacity(cat, origin);
  for (const id of Object.keys(fleet.ships) as ShipId[]) {
    origin.ships[id] += fleet.ships[id];
  }
  const credited = {
    metal: Math.max(0, Math.min(caps.metal - origin.resources.metal, fleet.cargo.metal)),
    crystal: Math.max(0, Math.min(caps.crystal - origin.resources.crystal, fleet.cargo.crystal)),
    deuterium: Math.max(
      0,
      Math.min(caps.deuterium - origin.resources.deuterium, fleet.cargo.deuterium),
    ),
  };
  origin.resources.metal += credited.metal;
  origin.resources.crystal += credited.crystal;
  origin.resources.deuterium += credited.deuterium;
  origin.overflowLost.metal += fleet.cargo.metal - credited.metal;
  origin.overflowLost.crystal += fleet.cargo.crystal - credited.crystal;
  origin.overflowLost.deuterium += fleet.cargo.deuterium - credited.deuterium;

  const amount = Math.floor((credited.metal + credited.crystal + credited.deuterium) / 1000);
  if (amount > 0) {
    empire.stats.resourcesLooted += amount;
    world.stats.resourcesLooted += amount;
  }
  if (fleet.combatId !== null) {
    const record = world.combats.find((entry) => entry.id === fleet.combatId);
    if (record !== undefined) record.lootCredited = credited;
  }
  // Le rapport de la mission porte désormais la rentrée : sans lui, le joueur
  // ne saurait pas que sa flotte est revenue. Le butin est celui réellement
  // crédité (le débordement est déjà compté dans `overflowLost`).
  const shipsReturned = totalShips(fleet.ships);
  const report = lastReportForFleet(world, fleet.id);
  if (report !== undefined) {
    report.returnedAt = world.nowMs;
    report.shipsReturned = shipsReturned;
    report.lootCredited = { ...credited };
    // Seul le vrai débordement d'atterrissage est compté ici : `resources`
    // peut désigner une livraison ou un remboursement, pas la soute revenue.
    report.overflowLost = {
      metal: Math.max(0, fleet.cargo.metal - credited.metal),
      crystal: Math.max(0, fleet.cargo.crystal - credited.crystal),
      deuterium: Math.max(0, fleet.cargo.deuterium - credited.deuterium),
    };
  }
  log(
    world,
    world.nowMs,
    'raid',
    `Retour de flotte de ${empire.name} : ${shipsReturned} vaisseaux, ${amount} ressources créditées.`,
    { empireId: empire.id, planetId: origin.id },
  );
  world.fleets = world.fleets.filter((item) => item.id !== fleet.id);
}
