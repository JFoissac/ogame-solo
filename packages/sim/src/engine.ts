import { catalog, type Catalog } from '@ogame/data';
import { runDiplomacy, runOps, runStrategy, nextDiplomacyDelay, nextOpsDelay, nextStrategyDelay } from './ai/index.ts';
import { runDirector } from './ai/director.ts';
import { empirePowerMilli } from './ai/power.ts';
import { addResources, miningDroneCap, planetCapacity } from './economy.ts';
import { settleEliminations } from './elimination.ts';
import { nextEliminationCheckAt, peekEvent, popEvent, removeEvents, schedule } from './events.ts';
import { empirePlanets, findFleet } from './state.ts';
import { handleFleetArrival, handleFleetReturn } from './flight.ts';
import { hashWorld } from './hash.ts';
import { addDebris } from './flight/debris.ts';
import { log, milestone } from './journal.ts';
import { reconcilePreorders, tryStartNextPreorder } from './preorders.ts';
import { accruePlanetWithRetention, ensureRetention, grantItem, settleRetention } from './retention.ts';
import { deriveRng, nextInt } from './rng.ts';
import { capitalPlanet, reconcileResearchQueue, scheduleResearchRetry, startNextResearch } from './rules.ts';
import type { BuildingOrder, Empire, GameMs, Planet, ResourcesMilli, SimEvent, World } from './types.ts';
import { expireWorldEvents, maybeSpawnWorldEvent } from './worldEvents.ts';

/**
 * Moteur de simulation : avance le monde d'événement en événement, sans tick
 * global et sans lire l'horloge système.
 */
export class Simulation {
  readonly world: World;
  readonly cat: Catalog;

  constructor(world: World, cat: Catalog = catalog) {
    this.world = world;
    this.cat = cat;
    // Un monde créé à 0 puis chargé à l'heure réelle (serveur) peut porter un
    // contrôle d'élimination dans le passé : on le replace au prochain 04:00.
    const check = world.queue.find((event) => event.kind === 'eliminationCheck');
    if (check !== undefined) {
      const expected = nextEliminationCheckAt(world.nowMs);
      if (check.at !== expected) {
        removeEvents(world, (event) => event.kind === 'eliminationCheck');
        schedule(world, { kind: 'eliminationCheck' }, expected);
      }
    }
  }

  /** Avance jusqu'à `targetMs` inclus. Appels répétés = même résultat qu'un seul saut. */
  advanceTo(targetMs: GameMs): void {
    if (!Number.isInteger(targetMs)) throw new Error(`advanceTo: instant non entier ${targetMs}`);
    const world = this.world;
    if (targetMs < world.nowMs) {
      throw new Error(`advanceTo: recul du temps (${targetMs} < ${world.nowMs})`);
    }
    for (;;) {
      const next = peekEvent(world);
      if (next === undefined || next.at > targetMs) break;
      popEvent(world);
      world.nowMs = next.at;
      this.dispatch(next);
    }
    world.nowMs = targetMs;
    this.settle(targetMs);
  }

  runFor(durationMs: GameMs): void {
    if (!Number.isInteger(durationMs) || durationMs < 0) {
      throw new Error(`runFor: durée invalide ${durationMs}`);
    }
    this.advanceTo(this.world.nowMs + durationMs);
  }

  /**
   * Réconciliation ciblée au chargement : repart une file de recherche non
   * vide sans ordre actif, sans avancer le temps ni régler la rétention.
   */
  reconcile(): void {
    reconcileResearchQueue(this.world, this.cat);
    reconcilePreorders(this.world, this.cat);
  }

  hash(): string {
    return hashWorld(this.world);
  }

  private settle(targetMs: GameMs): void {
    const world = this.world;
    this.materializeAdminEvents();
    for (const planet of world.planets) {
      if (planet.ruined === true) continue;
      const owner = world.empires[planet.ownerId];
      if (owner === undefined || !owner.alive) continue;
      accruePlanetWithRetention(world, this.cat, planet, owner.research, targetMs);
    }
    // Une file non vide sans recherche active doit repartir, y compris après
    // le chargement d'une sauvegarde interrompue. Sans effet quand tout tourne.
    reconcileResearchQueue(world, this.cat);
    // Expiration et apparition sont pilotées EXCLUSIVEMENT par le tick de file
    // `worldEvent`, livré à l'instant exact de l'échéance : c'est ce qui rend un
    // saut unique et N petits sauts équivalents (mêmes effets, mêmes débris).
    // Aucun filet ici : un événement manqué n'est jamais fabriqué rétroactivement.
    settleRetention(world, this.cat, targetMs);
    reconcilePreorders(world, this.cat);
    if (world.humanEmpireId !== null) {
      const player = world.empires[world.humanEmpireId];
      if (player !== undefined && player.alive) {
        const power = empirePowerMilli(this.cat, player, world);
        player.lastPower = power;
        if (power > player.stats.peakPower) player.stats.peakPower = power;
      }
    }
  }

  /** Matérialise et journalise une seule fois chaque événement admin dont le début est atteint. */
  private materializeAdminEvents(): void {
    const world = this.world;
    for (const event of world.adminEvents) {
      if (event.spawned === true || event.startsAtMs > world.nowMs) continue;
      if (event.kind === 'sectorDebris') {
        if (event.targetCoord === undefined || event.debris === undefined) continue;
        addDebris(world, event.targetCoord, event.debris.metal, event.debris.crystal);
      }
      event.spawned = true;
      if (event.journal) log(world, world.nowMs, 'incident', event.title);
    }
  }

  private dispatch(event: SimEvent & { at: GameMs; seq: number }): void {
    const world = this.world;
    // Le score du joueur doit être à jour avant chaque décision IA : sinon un
    // rattrapage en un saut et N petits sauts divergent sur l'intel.
    if (world.humanEmpireId !== null) {
      const player = world.empires[world.humanEmpireId];
      if (player !== undefined && player.alive) {
        player.lastPower = empirePowerMilli(this.cat, player, world);
      }
    }
    switch (event.kind) {
      case 'worldEvent':
        expireWorldEvents(world, this.cat);
        maybeSpawnWorldEvent(world, this.cat);
        break;
      case 'eliminationCheck':
        settleEliminations(world, this.cat, event.at);
        schedule(world, { kind: 'eliminationCheck' }, nextEliminationCheckAt(event.at));
        break;
      case 'buildingDone':
        this.finishBuilding(event.planetId, event.orderId, event.finishAt);
        break;
      case 'buildingPreorderCheck': {
        const planet = world.planets.find((item) => item.id === event.planetId);
        if (planet !== undefined && planet.preorderCheckAtMs === event.at) {
          planet.preorderCheckAtMs = null;
          tryStartNextPreorder(world, this.cat, planet);
        }
        break;
      }
      case 'researchDone':
        this.finishResearch(event.empireId, event.orderId, event.finishAt);
        break;
      case 'researchRetry': {
        const empire = world.empires[event.empireId];
        if (
          empire !== undefined &&
          empire.researchOrder === null &&
          empire.researchQueue.length > 0
        ) {
          if (startNextResearch(world, this.cat, empire) === null) scheduleResearchRetry(world, empire.id);
        }
        break;
      }
      case 'shipyardDone':
        this.finishShipyard(event.planetId, event.orderId, event.finishAt);
        break;
      case 'fleetArrive': {
        const fleet = findFleet(world, event.fleetId);
        const targetId = fleet?.targetPlanetId ?? null;
        if (fleet !== undefined) handleFleetArrival(world, this.cat, fleet);
        this.tryPreorderOn(targetId);
        break;
      }
      case 'fleetReturn': {
        const fleet = findFleet(world, event.fleetId);
        const originId = fleet?.originPlanetId ?? null;
        if (fleet !== undefined) handleFleetReturn(world, this.cat, fleet);
        this.tryPreorderOn(originId);
        break;
      }
      case 'aiOps': {
        const empire = world.empires[event.empireId];
        if (empire !== undefined && empire.alive && empire.id !== world.humanEmpireId) {
          runOps(world, this.cat, empire);
          schedule(world, { kind: 'aiOps', empireId: empire.id }, world.nowMs + nextOpsDelay(world, empire));
        }
        break;
      }
      case 'aiStrategy': {
        const empire = world.empires[event.empireId];
        if (empire !== undefined && empire.alive && empire.id !== world.humanEmpireId) {
          runStrategy(world, this.cat, empire);
          schedule(
            world,
            { kind: 'aiStrategy', empireId: empire.id },
            world.nowMs + nextStrategyDelay(world, empire),
          );
        }
        break;
      }
      case 'aiDiplomacy': {
        const empire = world.empires[event.empireId];
        if (empire !== undefined && empire.alive && empire.id !== world.humanEmpireId) {
          runDiplomacy(world, this.cat, empire);
          schedule(
            world,
            { kind: 'aiDiplomacy', empireId: empire.id },
            world.nowMs + nextDiplomacyDelay(world, empire),
          );
        }
        break;
      }
      case 'director': {
        runDirector(world);
        if (world.ai.director) {
          const intervalDays = world.humanEmpireId !== null ? 1 : 7;
          schedule(world, { kind: 'director' }, world.nowMs + intervalDays * 86_400_000);
        }
        break;
      }
    }
  }

  /** Réévalue la pré-commande d'une planète après une arrivée ou un retour. */
  private tryPreorderOn(planetId: number | null): void {
    if (planetId === null) return;
    const planet = this.world.planets.find((item) => item.id === planetId);
    if (
      planet === undefined ||
      planet.ownerId !== this.world.humanEmpireId ||
      planet.buildingPreorders.length === 0
    ) {
      return;
    }
    tryStartNextPreorder(this.world, this.cat, planet);
  }

  private finishBuilding(planetId: number, orderId: number, finishAt: GameMs): void {    const world = this.world;
    const planet = world.planets.find((item) => item.id === planetId);
    if (planet === undefined) return;
    const index = planet.buildingQueue.findIndex((order) => order.id === orderId);
    if (index < 0) return;
    const order = planet.buildingQueue[index];
    if (order === undefined || order.finishAt !== finishAt) return;
    if (index !== 0) {
      // Un ordre non tête de file ne peut pas se terminer avant le précédent.
      return;
    }
    const empire = world.empires[planet.ownerId];
    if (empire !== undefined) {
      // Les taux de production changent maintenant : régler l'accumulation
      // avant d'appliquer le nouveau niveau, sinon le passé serait recalculé
      // avec le nouveau taux (divergence jour par jour / un seul saut).
      accruePlanetWithRetention(world, this.cat, planet, empire.research, world.nowMs);
    }
    planet.buildingQueue.shift();
    const mode = order.mode ?? 'upgrade';
    if (mode === 'copy') {
      const extra = planet.buildingsExtra ?? {};
      planet.buildingsExtra = extra;
      const list = extra[order.buildingId] ?? [];
      list.push(1);
      extra[order.buildingId] = list;
    } else if (mode === 'modernize') {
      const index = order.exemplar ?? 0;
      if (index === 0) {
        planet.buildings[order.buildingId] = order.targetLevel;
      } else {
        const extra = planet.buildingsExtra ?? {};
        planet.buildingsExtra = extra;
        const list = extra[order.buildingId] ?? [];
        list[index - 1] = order.targetLevel;
        extra[order.buildingId] = list;
      }
    } else {
      planet.buildings[order.buildingId] = order.targetLevel;
    }
    if (empire !== undefined) {
      const level = order.targetLevel;
      if (level === 10 || level === 15 || level === 20 || level === 25) {
        log(
          world,
          world.nowMs,
          'construction',
          `${empire.name} porte ${this.cat.buildings[order.buildingId].name} au niveau ${level} sur ${planet.name}.`,
          { empireId: empire.id, planetId: planet.id },
        );
      }
      if (order.buildingId === 'shipyard' && level === 4) {
        milestone(world, `shipyard4:${empire.id}`, world.nowMs, `${empire.name} ouvre un chantier niveau 4.`, empire.id);
      }
      this.maybeTriggerOverclockRefund(
        planet,
        empire,
        order.id,
        order.costPaid,
        this.cat.buildings[order.buildingId].name,
        'construction',
      );
    }
    // La file payée est libre : une pré-commande peut démarrer immédiatement.
    tryStartNextPreorder(world, this.cat, planet);
  }

  private applyOverclockRefund(
    planet: Planet,
    costPaid: ResourcesMilli,
  ): void {
    const refund: ResourcesMilli = {
      metal: Math.floor((costPaid.metal * 15) / 100),
      crystal: Math.floor((costPaid.crystal * 15) / 100),
      deuterium: Math.floor((costPaid.deuterium * 15) / 100),
    };
    const caps = planetCapacity(this.cat, planet);
    addResources(planet.resources, refund);
    planet.resources.metal = Math.min(planet.resources.metal, caps.metal);
    planet.resources.crystal = Math.min(planet.resources.crystal, caps.crystal);
    planet.resources.deuterium = Math.min(planet.resources.deuterium, caps.deuterium);
  }

  /**
   * Flux RNG isolé ('overclock', order.id) : 6 % de chance à l'achèvement d'un
   * ordre joueur de rembourser 15 % du coût payé (sans jamais toucher au RNG de combat).
   */
  private maybeTriggerOverclockRefund(
    planet: Planet,
    empire: Empire,
    eventIndex: number,
    costPaid: ResourcesMilli,
    label: string,
    journalKind: 'construction' | 'research',
  ): void {
    const world = this.world;
    if (world.humanEmpireId === null || empire.id !== world.humanEmpireId) return;
    if (costPaid.metal + costPaid.crystal + costPaid.deuterium <= 0) return;
    const rng = deriveRng(world.seed, 'overclock', eventIndex);
    if (nextInt(rng, 100) >= 6) return;
    this.applyOverclockRefund(planet, costPaid);
    log(
      world,
      world.nowMs,
      journalKind,
      `⚡ SURCHARGE DE CHANTIER : ${label} sur ${planet.name} (+15 % remboursés).`,
      { empireId: empire.id, planetId: planet.id },
    );
  }

  private finishResearch(empireId: number, orderId: number, finishAt: GameMs): void {
    const world = this.world;
    const empire = world.empires[empireId];
    if (empire === undefined) return;
    const order = empire.researchOrder;
    if (order === null || order.id !== orderId || order.finishAt !== finishAt) return;
    // La technologie Plasma change la production de toutes les planètes :
    // régler chaque planète avec l'ancien taux avant d'appliquer le niveau.
    for (const planet of empirePlanets(world, empire.id)) {
      accruePlanetWithRetention(world, this.cat, planet, empire.research, world.nowMs);
    }
    empire.researchOrder = null;
    empire.research[order.researchId] = order.targetLevel;
    log(
      world,
      world.nowMs,
      'research',
      `${empire.name} termine ${this.cat.research[order.researchId].name} niveau ${order.targetLevel}.`,
      { empireId: empire.id },
    );
    if (order.researchId === 'astrophysics' && order.targetLevel === 1) {
      milestone(world, `astro:${empire.id}`, world.nowMs, `${empire.name} découvre l’astrophysique.`, empire.id);
    }
    // Clé de déchiffrement : source « Espionnage 8 » (DATA-ITEMS §6.1), une fois.
    if (
      order.researchId === 'espionageTechnology' &&
      order.targetLevel === 8 &&
      world.humanEmpireId !== null &&
      empire.id === world.humanEmpireId
    ) {
      const state = ensureRetention(world);
      if (state !== null) grantItem(state, 'decryptionKey', 1);
    }
    if (world.humanEmpireId !== null && empire.id === world.humanEmpireId) {
      const capital = capitalPlanet(world, empire.id);
      this.maybeTriggerOverclockRefund(
        capital,
        empire,
        order.id,
        order.costPaid,
        this.cat.research[order.researchId].name,
        'research',
      );
    }
    // File de recherche : on enchaîne la suivante immédiatement. Si elle n'est
    // pas encore finançable, un rappel périodique réessaie (une seule chaîne).
    if (startNextResearch(world, this.cat, empire) === null && empire.researchQueue.length > 0) {
      scheduleResearchRetry(world, empire.id);
    }
  }

  private finishShipyard(planetId: number, orderId: number, finishAt: GameMs): void {
    const world = this.world;
    const planet = world.planets.find((item) => item.id === planetId);
    if (planet === undefined) return;
    const index = planet.shipyardQueue.findIndex((order) => order.id === orderId);
    if (index < 0) return;
    const order = planet.shipyardQueue[index];
    if (order === undefined || order.finishAt !== finishAt) return;
    if (index !== 0) return;
    const empire = world.empires[planet.ownerId];
    if (empire !== undefined) {
      accruePlanetWithRetention(world, this.cat, planet, empire.research, world.nowMs);
    }
    planet.shipyardQueue.shift();
    const shipDef = this.cat.ships[order.unitId as keyof typeof this.cat.ships];
    if (shipDef !== undefined) {
      planet.ships[shipDef.id] += order.count;
      if (empire !== undefined) {
        empire.stats.shipsBuilt += order.count;
        if (shipDef.id === 'cruiser') {
          milestone(world, `cruiser:${empire.id}`, world.nowMs, `${empire.name} aligne son premier croiseur.`, empire.id);
        }
        if (shipDef.id === 'battleship') {
          milestone(world, `battleship:${empire.id}`, world.nowMs, `${empire.name} lance son premier cuirassé.`, empire.id);
        }
        if (shipDef.id === 'deathstar') {
          milestone(world, `deathstar:${empire.id}`, world.nowMs, `${empire.name} achève une étoile de la mort.`, empire.id);
        }
        if (
          world.humanEmpireId !== null &&
          empire.id === world.humanEmpireId &&
          order.costPaid.metal + order.costPaid.crystal + order.costPaid.deuterium > 0
        ) {
          const rng = deriveRng(world.seed, 'overclock', order.id);
          if (nextInt(rng, 100) < 6) {
            const canBonusUnit =
              shipDef.id !== 'miningDrone' || planet.ships.miningDrone < miningDroneCap(planet);
            if (canBonusUnit) {
              planet.ships[shipDef.id] += 1;
              empire.stats.shipsBuilt += 1;
              log(
                world,
                world.nowMs,
                'construction',
                `⚡ SURCHARGE DE CHANTIER : +1 ${shipDef.name} bonus sur ${planet.name}.`,
                { empireId: empire.id, planetId: planet.id },
              );
            } else {
              this.applyOverclockRefund(planet, order.costPaid);
              log(
                world,
                world.nowMs,
                'construction',
                `⚡ SURCHARGE DE CHANTIER : ${shipDef.name} sur ${planet.name} (+15 % remboursés).`,
                { empireId: empire.id, planetId: planet.id },
              );
            }
          }
        }
      }
      return;
    }
    const defenseDef = this.cat.defenses[order.unitId as keyof typeof this.cat.defenses];
    if (defenseDef !== undefined) {
      planet.defenses[defenseDef.id] += order.count;
      if (empire !== undefined) {
        empire.stats.defensesBuilt += order.count;
        this.maybeTriggerOverclockRefund(
          planet,
          empire,
          order.id,
          order.costPaid,
          defenseDef.name,
          'construction',
        );
      }
    }
  }
}

/** Hash de l'état, utilitaire pour les tests et le CLI. */
export function hashWorldState(world: World): string {
  return hashWorld(world);
}

/** Vérifie qu'un ordre de bâtiment est bien en tête de file (export de test). */
export function isHeadOrder(planet: { buildingQueue: BuildingOrder[] }, orderId: number): boolean {
  return planet.buildingQueue[0]?.id === orderId;
}


