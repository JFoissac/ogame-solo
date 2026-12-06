import { CATALOG_VERSION, SHIP_IDS, catalog } from '@ogame/data';
import type { DiplomaticProposal, EmpireIntel, World } from './types.ts';
import { initRetention } from './retention.ts';
import { planetCapacity, zeroResources } from './economy.ts';
import { clampTuning, DEFAULT_GAME_TUNING, TUNING_SPECS } from './tuning.ts';
import { scheduleNextEliminationCheck } from './elimination.ts';
import { scheduleNextWorldEvent } from './worldEvents.ts';

export interface MigrationResult {
  world: World;
  warnings: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Migration pure et déterministe des sauvegardes de monde.
 * v2 → v3 ajoute l'état IA (intel, mémoire, plan, timestamps, directeur).
 * v3 → v4 ajoute les champs de débris et les rapports de mission.
 * v4 → v5 ajoute les journaux de combat, les scans phalange et les champs de lune.
 * v5 → v6 ajoute les propositions diplomatiques joueur et le rapport
 * d'espionnage structuré (champ optionnel sur les rapports existants).
 * v6 → v7 ajoute la rétention du joueur (cadeau, série, ordres, objets).
 * v7 → v8 ajoute la file de recherche séquentielle (vide sur les anciennes
 * sauvegardes ; rien n'est relancé rétroactivement).
 * v8 → v9 ajoute l'idempotence du bonus 3/3 des ordres du jour
 * (`ordersBonusDay`, null sur les anciennes sauvegardes).
 * v10 → v11 ajoute la ressource Tokens, `aiInference`, `llmCore` et la file de
 * pré-commande bâtiment (vide sur les anciennes sauvegardes).
 * v13 → v14 ajoute `artificialDiplomacy`, `diplomaticOutpost` et `radar`
 * (tous à 0 sur les anciennes sauvegardes).
 * v15 → v16 ajoute world.tuning (défaut identité).
 * v16 → v17 ajoute adminEvents, adminGifts et les champs de tuning de phase 2.
 * Les planètes, files, flottes, recherches, relations et le journal sont
 * conservés à chaque étape.
 */
export function migrateWorld(raw: unknown): MigrationResult {
  if (!isRecord(raw)) throw new Error('migrateWorld: monde absent ou illisible');
  const version = raw['saveVersion'];
  if (
    version !== 2 &&
    version !== 3 &&
    version !== 4 &&
    version !== 5 &&
    version !== 6 &&
    version !== 7 &&
    version !== 8 &&
    version !== 9 &&
    version !== 10 &&
    version !== 11 &&
    version !== 12 &&
    version !== 13 &&
    version !== 14 &&
    version !== 15 &&
    version !== 16 &&
    version !== 17 &&
    version !== 18 &&
    version !== 19
  ) {
    throw new Error(`migrateWorld: version de monde incompatible (${String(version)})`);
  }
  const world = JSON.parse(JSON.stringify(raw)) as World;
  if (!Array.isArray(world.empires) || !Array.isArray(world.planets)) {
    throw new Error('migrateWorld: monde incomplet (empires ou planètes absents)');
  }
  const warnings: string[] = [];

  if (version === 2) {
    world.saveVersion = 3;
    world.ai = { perception: 'estimated', director: true };
    world.director = { lastRunAt: 0, lastIncidentAt: null, incidents: 0 };
    for (const empire of world.empires) {
      empire.intel = {};
      empire.memory = [];
      empire.plan = null;
      empire.foundedAt = 0;
      empire.lastFleetAt = null;
      empire.lastCombatAt = null;
      empire.lastColonyAt = null;
      empire.lastTransportAt = null;
      for (const other of world.empires) {
        if (other.id === empire.id) continue;
        const planets = world.planets.filter((planet) => planet.ownerId === other.id).length;
        const intel: EmpireIntel = {
          empireId: other.id,
          power: 0,
          planets: Math.max(1, planets),
          updatedAt: 0,
          planetsIntel: {},
        };
        empire.intel[String(other.id)] = intel;
      }
      for (const relation of Object.values(empire.relations)) {
        relation.lastBetrayalAt = relation.lastBetrayalAt ?? null;
      }
    }
    warnings.push(
      'Sauvegarde v2 migrée en v3 : la mémoire et l’intel IA commencent vides, la perception passe en mode estimé.',
    );
  } else {
    // v3/v4 : tolérer les champs optionnels manquants d'une sauvegarde ancienne
    // du même schéma, sans inventer de valeur de jeu.
    if (world.ai === undefined) {
      world.ai = { perception: 'estimated', director: true };
      warnings.push('Champ ai absent : valeurs par défaut appliquées.');
    }
    if (world.director === undefined) {
      world.director = { lastRunAt: 0, lastIncidentAt: null, incidents: 0 };
      warnings.push('Champ director absent : valeurs par défaut appliquées.');
    }
    for (const empire of world.empires) {
      if (!isRecord(empire.intel)) empire.intel = {};
      if (!Array.isArray(empire.memory)) empire.memory = [];
      if (empire.plan === undefined) empire.plan = null;
      if (empire.foundedAt === undefined) empire.foundedAt = 0;
      if (empire.lastFleetAt === undefined) empire.lastFleetAt = null;
      if (empire.lastCombatAt === undefined) empire.lastCombatAt = null;
      if (empire.lastColonyAt === undefined) empire.lastColonyAt = null;
      if (empire.lastTransportAt === undefined) empire.lastTransportAt = null;
      for (const relation of Object.values(empire.relations)) {
        if (relation.lastBetrayalAt === undefined) relation.lastBetrayalAt = null;
      }
    }
  }

  for (const empire of world.empires) {
    if (empire.alive === undefined) empire.alive = true;
  }
  if (Array.isArray(world.fleets)) {
    for (const fleet of world.fleets) {
      if (fleet.fuelRefunded === undefined) fleet.fuelRefunded = false;
      if (fleet.stationedAt === undefined) fleet.stationedAt = null;
    }
  }
  if (version < 4) {
    world.saveVersion = 4;
    world.nextReportId = 1;
    world.debrisFields = [];
    world.missionReports = [];
    warnings.push(
      'Sauvegarde migrée en v4 : champs de débris et rapports de mission initialisés vides.',
    );
  } else {
    if (!Array.isArray(world.debrisFields)) {
      world.debrisFields = [];
      warnings.push('Champ debrisFields absent : liste vide appliquée.');
    }
    if (!Array.isArray(world.missionReports)) {
      world.missionReports = [];
      warnings.push('Champ missionReports absent : liste vide appliquée.');
    }
    if (!Number.isInteger(world.nextReportId) || world.nextReportId < 1) {
      world.nextReportId = world.missionReports.length + 1;
    }
  }
  // v5 : journal de combat détaillé, scans phalange, champs de lune. Les
  // sauvegardes v4 n'ont ni lune ni journal ; on initialise des listes vides
  // sans inventer de partie jouée.
  if (!Array.isArray(world.combatJournals)) {
    world.combatJournals = [];
    if (version >= 5) warnings.push('Champ combatJournals absent : liste vide appliquée.');
  }
  if (!Array.isArray(world.phalanxReports)) {
    world.phalanxReports = [];
    if (version >= 5) warnings.push('Champ phalanxReports absent : liste vide appliquée.');
  }
  for (const planet of world.planets) {
    if (planet.jumpGateReadyAt === undefined) planet.jumpGateReadyAt = 0;
    if (planet.moonDiameter === undefined) planet.moonDiameter = null;
  }
  if (world.stats !== undefined) {
    if (world.stats.moonsCreated === undefined) world.stats.moonsCreated = 0;
    if (world.stats.moonsDestroyed === undefined) world.stats.moonsDestroyed = 0;
  }
  if (version < 5) {
    world.saveVersion = 5;
    warnings.push(
      'Sauvegarde migrée en v5 : journaux de combat et scans phalange initialisés vides.',
    );
  }
  // v6 : propositions diplomatiques joueur. Les rapports d'espionnage
  // existants restent lisibles ; le champ structuré est optionnel et ne
  // réécrit aucun rapport passé.
  for (const empire of world.empires) {
    for (const relation of Object.values(empire.relations)) {
      if (relation.proposal === undefined) relation.proposal = null;
      else if (relation.proposal !== null && !isProposal(relation.proposal)) {
        relation.proposal = null;
        if (version >= 6) warnings.push('Proposition diplomatique invalide remise à null.');
      }
    }
  }
  if (version < 6) {
    world.saveVersion = 6;
    warnings.push(
      'Sauvegarde migrée en v6 : propositions diplomatiques initialisées, rapports d’espionnage passés inchangés.',
    );
  } else {
    world.saveVersion = 6;
  }
  // v7 : rétention du joueur. Aucun cadeau ni pack rétroactif : le jour et
  // l'ancre d'absence sont initialisés à l'instant de la migration.
  if (world.retention === undefined || world.retention === null) {
    world.retention = initRetention(world);
    if (version >= 7)
      warnings.push('Champ retention absent : rétention initialisée sans rétroactif.');
  } else if (
    world.humanEmpireId !== null &&
    world.retention[String(world.humanEmpireId)] === undefined
  ) {
    world.retention = initRetention(world);
    warnings.push('Rétention du joueur absente : initialisée sans rétroactif.');
  }
  if (version < 7) {
    world.saveVersion = 7;
    warnings.push(
      'Sauvegarde migrée en v7 : rétention initialisée au jour courant, aucun cadeau ni pack rétroactif.',
    );
  } else {
    world.saveVersion = 7;
  }
  // v8 : file de recherche séquentielle. Une sauvegarde antérieure démarre avec
  // une file vide ; la recherche éventuellement en cours est conservée telle
  // quelle (aucun ordre inventé).
  let queueInitialized = false;
  for (const empire of world.empires) {
    if (!Array.isArray(empire.researchQueue)) {
      empire.researchQueue = [];
      queueInitialized = true;
    }
  }
  // Le ruleset a changé (équilibrage) : une sauvegarde antérieure est
  // compatible au niveau du schéma, on réétiquette donc son catalogue.
  if (world.catalogVersion !== CATALOG_VERSION) {
    world.catalogVersion = CATALOG_VERSION;
    if (version >= 8)
      warnings.push('Catalogue réétiqueté sur le ruleset courant (équilibrage mis à jour).');
  }
  if (version < 8) {
    world.saveVersion = 8;
    warnings.push(
      queueInitialized
        ? 'Sauvegarde migrée en v8 : file de recherche initialisée (vide).'
        : 'Sauvegarde migrée en v8 : file de recherche absente, initialisée vide.',
    );
  } else {
    world.saveVersion = 8;
  }
  // v9 : idempotence du bonus 3/3 des ordres du jour.
  let bonusDayAdded = false;
  if (world.retention !== undefined && world.retention !== null) {
    for (const state of Object.values(world.retention)) {
      if (state !== undefined && state.ordersBonusDay === undefined) {
        state.ordersBonusDay = null;
        bonusDayAdded = true;
      }
    }
  }
  if (version < 9) {
    world.saveVersion = 9;
    warnings.push(
      bonusDayAdded
        ? 'Sauvegarde migrée en v9 : bonus 3/3 des ordres réarmé (aucun bonus rétroactif).'
        : 'Sauvegarde migrée en v9 : ordres du jour inchangés.',
    );
  } else {
    world.saveVersion = 9;
  }
  // v10 : moteur corrigé (bonus Plasma dédoublé, expéditions, phalange,
  // ricochet). Le schéma ne change pas ; seul le hash de référence est réaligné.
  if (version < 10) {
    world.saveVersion = 10;
    warnings.push(
      'Sauvegarde migrée en v10 : correctifs moteur appliqués, comportement de simulation mis à jour.',
    );
  } else {
    world.saveVersion = 10;
  }
  // v11 : Tokens, Inférence IA, Large Language Model et pré-commande bâtiment.
  // Aucun token rétroactif : l'ancre d'accumulation est posée à maintenant.
  let tokensInitialized = false;
  for (const empire of world.empires) {
    if (empire.tokens === undefined || !Number.isInteger(empire.tokens)) {
      empire.tokens = empire.id === world.humanEmpireId ? 180_000 : 0;
      tokensInitialized = true;
    }
    if (empire.tokenRemainder === undefined || !Number.isInteger(empire.tokenRemainder)) {
      empire.tokenRemainder = 0;
    }
    if (empire.tokenAccrualAtMs === undefined || !Number.isInteger(empire.tokenAccrualAtMs)) {
      empire.tokenAccrualAtMs = world.nowMs;
    }
    if (empire.research.aiInference === undefined) empire.research.aiInference = 0;
  }
  for (const planet of world.planets) {
    if (!Array.isArray(planet.buildingPreorders)) planet.buildingPreorders = [];
    if (planet.preorderCheckAtMs === undefined) planet.preorderCheckAtMs = null;
    const buildings = planet.buildings as unknown as Record<string, number>;
    if (buildings['llmCore'] === undefined) buildings['llmCore'] = 0;
  }
  if (!Number.isInteger(world.nextPreorderId) || world.nextPreorderId < 1) {
    world.nextPreorderId = 1;
  }
  if (version < 11) {
    world.saveVersion = 11;
    warnings.push(
      tokensInitialized
        ? 'Sauvegarde migrée en v11 : 180 Tokens au joueur, 0 aux IA, files de pré-commande vides.'
        : 'Sauvegarde migrée en v11 : Tokens et pré-commandes inchangés.',
    );
  } else {
    world.saveVersion = 11;
  }
  if (version < 12) {
    for (const empire of world.empires) {
      const research = empire.research as unknown as Record<string, number>;
      for (const id of ['orbitalBallistics', 'hypervelocityKinetics']) {
        if (typeof research[id] !== 'number') research[id] = 0;
      }
    }
    for (const planet of world.planets) {
      const defenses = planet.defenses as unknown as Record<string, number>;
      if (typeof defenses['orbitalSentinel'] !== 'number') defenses['orbitalSentinel'] = 0;
    }
    world.saveVersion = 12;
    warnings.push(
      'Sauvegarde migrée en v12 : Balistique Orbitale, Propulsion Cinétique Hypervéloce et Sentinelle Orbitale initialisées à 0.',
    );
  } else {
    world.saveVersion = 12;
  }
  if (version < 13) {
    // v13 : le rapport de mission porte la rentrée de la flotte. Les rapports
    // antérieurs restent « non rentrés » (null / 0), sans invention de valeur.
    for (const report of world.missionReports) {
      const raw = report as unknown as Record<string, unknown>;
      if (raw['returnedAt'] === undefined) raw['returnedAt'] = null;
      if (raw['shipsReturned'] === undefined) raw['shipsReturned'] = 0;
      if (raw['lootCredited'] === undefined) raw['lootCredited'] = zeroResources();
      if (raw['overflowLost'] === undefined) raw['overflowLost'] = zeroResources();
    }
    world.saveVersion = 13;
    warnings.push(
      'Sauvegarde migrée en v13 : champs de retour des rapports de mission initialisés.',
    );
  } else {
    world.saveVersion = 13;
  }
  if (version < 14) {
    // v14 : Diplomatie artificielle, Comptoir diplomatique et Radar. Les
    // sauvegardes antérieures démarrent à 0, sans invention de niveau.
    for (const empire of world.empires) {
      const research = empire.research as unknown as Record<string, number>;
      if (typeof research['artificialDiplomacy'] !== 'number') {
        research['artificialDiplomacy'] = 0;
      }
    }
    for (const planet of world.planets) {
      const buildings = planet.buildings as unknown as Record<string, number>;
      if (typeof buildings['diplomaticOutpost'] !== 'number') {
        buildings['diplomaticOutpost'] = 0;
      }
      const defenses = planet.defenses as unknown as Record<string, number>;
      if (typeof defenses['radar'] !== 'number') {
        defenses['radar'] = 0;
      }
    }
    world.saveVersion = 14;
    warnings.push(
      'Sauvegarde migrée en v14 : Diplomatie artificielle, Comptoir diplomatique et Radar initialisés à 0.',
    );
  } else {
    world.saveVersion = 14;
  }
  if (version < 15) {
    // v15 : bâtiments multi-exemplaires. Le niveau existant reste celui de
    // l'exemplaire 1 ; aucun exemplaire supplémentaire n'est créé.
    for (const planet of world.planets) {
      const raw = planet as unknown as Record<string, unknown>;
      if (raw['buildingsExtra'] === undefined || raw['buildingsExtra'] === null) {
        raw['buildingsExtra'] = {};
      }
    }
    world.saveVersion = 15;
    warnings.push(
      'Sauvegarde migrée en v15 : bâtiments multi-exemplaires initialisés (exemplaire 1 conservé).',
    );
  } else {
    world.saveVersion = 15;
  }
  if (version < 16) {
    world.tuning ??= { ...DEFAULT_GAME_TUNING };
    world.saveVersion = 16;
    warnings.push('Sauvegarde migrée en v16 : tuning admin par défaut (identité à 100).');
  } else {
    world.saveVersion = 16;
  }
  if (version < 17) {
    // v17 : LiveOps. Le tuning existant est complété par les champs de phase 2 à
    // leur défaut ; aucun événement ni cadeau n'est inventé.
    world.tuning = clampTuning(world.tuning ?? {}, DEFAULT_GAME_TUNING);
    world.adminEvents ??= [];
    for (const state of Object.values(world.retention ?? {})) {
      state.adminGifts ??= [];
    }
    world.saveVersion = 17;
    warnings.push('Sauvegarde migrée en v17 : événements admin, cadeaux et tuning de phase 2 initialisés.');
  } else {
    world.saveVersion = 17;
  }
  if (version < 18) {
    // v18 : événements de monde à choix. Aucun événement rétroactif : seul le
    // prochain tirage est planifié à partir de l'instant de la migration.
    world.worldEvents ??= [];
    world.nextWorldEventAtMs ??= null;
    world.nextWorldEventSeq ??= 1;
    scheduleNextWorldEvent(world, world.nowMs);
    world.saveVersion = 18;
    warnings.push('Sauvegarde migrée en v18 : événements de monde initialisés, aucun événement rétroactif.');
  } else {
    world.saveVersion = 18;
  }
  if (version < 19) {
    // v19 : B9. Les champs optionnels restent absents tant qu'aucun empire
    // n'est sans vaisseau ; on planifie seulement le contrôle quotidien.
    scheduleNextEliminationCheck(world, world.nowMs);
    world.saveVersion = 19;
    warnings.push('Sauvegarde migrée en v19 : contrôle d’élimination planifié, aucune planète modifiée.');
  } else {
    world.saveVersion = 19;
  }
  // Correctif stationnement : une flotte « stationnée » sur une planète du
  // même empire est fusionnée à l'ouverture (sauvegardes antérieures au
  // correctif). Idempotent : une sauvegarde déjà propre n'est pas modifiée.
  let mergedStationed = 0;
  const keptFleets = [];
  for (const fleet of world.fleets) {
    const target =
      fleet.targetPlanetId === null
        ? undefined
        : world.planets.find((planet) => planet.id === fleet.targetPlanetId);
    if (fleet.status !== 'stationed' || target === undefined || target.ownerId !== fleet.ownerId) {
      keptFleets.push(fleet);
      continue;
    }
    const caps = planetCapacity(catalog, target);
    target.resources.metal = Math.min(
      caps.metal,
      target.resources.metal + Math.max(0, fleet.cargo.metal),
    );
    target.resources.crystal = Math.min(
      caps.crystal,
      target.resources.crystal + Math.max(0, fleet.cargo.crystal),
    );
    target.resources.deuterium = Math.min(
      caps.deuterium,
      target.resources.deuterium + Math.max(0, fleet.cargo.deuterium),
    );
    for (const [unitId, count] of Object.entries(fleet.ships)) {
      if (count === undefined || count <= 0) continue;
      target.ships[unitId as keyof typeof target.ships] += count;
    }
    mergedStationed += 1;
  }
  if (mergedStationed > 0) {
    world.fleets = keptFleets;
    warnings.push(
      `Sauvegarde normalisée : ${mergedStationed} flotte(s) stationnée(s) à domicile fusionnée(s).`,
    );
  }

  // Le dépôt d'alliance a quitté le catalogue solo. Les sauvegardes
  // antérieures peuvent encore le contenir : on retire son niveau et ses
  // ordres en file plutôt que de laisser le moteur buter sur un id inconnu.
  let removedAllianceDepot = false;
  for (const planet of world.planets) {
    const buildings = planet.buildings as unknown as Record<string, number> | undefined;
    if (buildings !== undefined && buildings['allianceDepot'] !== undefined) {
      delete buildings['allianceDepot'];
      removedAllianceDepot = true;
    }
    if (Array.isArray(planet.buildingQueue)) {
      const before = planet.buildingQueue.length;
      planet.buildingQueue = planet.buildingQueue.filter(
        (order) => String(order.buildingId) !== 'allianceDepot',
      );
      if (planet.buildingQueue.length !== before) removedAllianceDepot = true;
    }
  }
  if (removedAllianceDepot) {
    warnings.push(
      'Dépôt d’alliance retiré de la sauvegarde : bâtiment hors solo, niveau et ordres supprimés.',
    );
  }

  // Normalisation des vaisseaux ajoutés en Phase 3b (`miningDrone`, `combatDrone`)
  // sur les sauvegardes v18 existantes : initialise les clés absentes à 0.
  for (const planet of world.planets) {
    if (isRecord(planet.ships)) {
      const ships = planet.ships as Record<string, number>;
      for (const shipId of SHIP_IDS) {
        if (typeof ships[shipId] !== 'number') ships[shipId] = 0;
      }
    }
  }
  // Validation stricte des sauvegardes déjà au format v5+. Les migrations
  // v2–v4 restent tolérantes à des champs optionnels absents (tests de
  // compatibilité) ; un monde v5 réel doit passer ce contrôle.
  if (version >= 5) validateWorldV9(world);
  return { world, warnings };
}

function isInt(value: unknown, min = 0): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min;
}

function isProposal(value: unknown): value is DiplomaticProposal {
  if (!isRecord(value)) return false;
  if (value['kind'] !== 'peace' && value['kind'] !== 'alliance') return false;
  if (
    value['status'] !== 'pending' &&
    value['status'] !== 'accepted' &&
    value['status'] !== 'refused'
  ) {
    return false;
  }
  return (
    isInt(value['fromId']) &&
    isInt(value['at']) &&
    (value['decidedAt'] === null || isInt(value['decidedAt'])) &&
    typeof value['reason'] === 'string'
  );
}

function isCoord(value: unknown): boolean {
  return (
    isRecord(value) &&
    isInt(value['galaxy'], 1) &&
    isInt(value['system'], 1) &&
    isInt(value['position'], 1)
  );
}

/**
 * Validation structurelle stricte du schéma v6. Elle refuse un monde
 * incohérent plutôt que de laisser le moteurlever plus tard sur un id
 * orphelin. Aucune valeur de jeu n'est inventée ici.
 */
export function validateWorldV9(world: World): void {
  const fail = (message: string): never => {
    throw new Error(`validateWorldV9: ${message}`);
  };
  if (world.saveVersion !== 19) fail(`version ${String(world.saveVersion)} ≠ 19`);
  if (!isInt(world.seed)) fail('graine invalide');
  if (!isInt(world.nowMs)) fail('horloge de jeu invalide');
  if (!isInt(world.plannedEndMs ?? 0)) fail('fin planifiée invalide');
  if (!Number.isInteger(world.nextEntityId) || world.nextEntityId < 1)
    fail('nextEntityId invalide');
  if (!Number.isInteger(world.nextOrderId) || world.nextOrderId < 1) fail('nextOrderId invalide');
  if (!Number.isInteger(world.nextPreorderId) || world.nextPreorderId < 1)
    fail('nextPreorderId invalide');
  if (!Number.isInteger(world.nextEventSeq) || world.nextEventSeq < 1)
    fail('nextEventSeq invalide');
  if (!Number.isInteger(world.nextCombatId) || world.nextCombatId < 1)
    fail('nextCombatId invalide');
  if (!Number.isInteger(world.nextReportId) || world.nextReportId < 1)
    fail('nextReportId invalide');
  if (!Array.isArray(world.empires) || world.empires.length === 0) fail('empires absents');
  if (!Array.isArray(world.planets)) fail('planètes absentes');
  if (!Array.isArray(world.fleets)) fail('flottes absentes');
  if (!Array.isArray(world.queue)) fail('file d’événements absente');
  if (!Array.isArray(world.missionReports)) fail('rapports de mission absents');
  if (!Array.isArray(world.phalanxReports)) fail('rapports phalange absents');
  if (!Array.isArray(world.combatJournals)) fail('journaux de combat absents');
  if (!Array.isArray(world.debrisFields)) fail('champs de débris absents');
  if (world.retention === undefined || world.retention === null) fail('rétention absente');
  if (world.tuning === undefined || world.tuning === null || !isRecord(world.tuning)) {
    fail('tuning absent');
  } else {
    // Bornes de TUNING_SPECS : un réglage hors bornes ou non entier est refusé,
    // jamais corrigé en silence au chargement.
    for (const [key, spec] of Object.entries(TUNING_SPECS)) {
      const value = (world.tuning as unknown as Record<string, unknown>)[key];
      if (!isInt(value) || value < spec.min || value > spec.max) {
        fail(`tuning ${key} invalide (${String(value)})`);
      }
    }
  }
  if (!Array.isArray(world.adminEvents)) fail('événements admin absents');
  const eventKinds = ['globalModifier', 'sectorDebris', 'sectorPirateNest', 'sectorConvoy'];
  for (const event of world.adminEvents) {
    if (
      typeof event.id !== 'string' ||
      event.id.length === 0 ||
      !eventKinds.includes(event.kind) ||
      !Number.isInteger(event.startsAtMs) ||
      !Number.isInteger(event.endsAtMs) ||
      event.endsAtMs <= event.startsAtMs
    ) {
      fail('événement admin invalide');
    }
  }
  if (!Array.isArray(world.worldEvents)) fail('événements de monde absents');
  if (!isInt(world.nextWorldEventSeq, 1)) fail('nextWorldEventSeq invalide');
  if (world.nextWorldEventAtMs !== null && !isInt(world.nextWorldEventAtMs)) fail('nextWorldEventAtMs invalide');
  for (const event of world.worldEvents) {
    if (typeof event.id !== 'string' || event.id.length === 0) fail('événement de monde sans id');
    if (event.resolvedAtMs !== null) continue;
    if (
      !isInt(event.createdAtMs) ||
      !isInt(event.expiresAtMs) ||
      event.expiresAtMs <= event.createdAtMs ||
      !Array.isArray(event.options) ||
      event.options.length === 0 ||
      event.options.filter((option) => option.isDefault === true).length !== 1
    ) {
      fail(`événement de monde ${event.id} invalide`);
    }
  }
  for (const state of Object.values(world.retention)) {
    if (!Array.isArray(state.adminGifts)) fail('cadeaux admin absents');
  }
  if (world.humanEmpireId !== null && world.retention[String(world.humanEmpireId)] === undefined) {
    fail('rétention du joueur absente');
  }
  const human = world.humanEmpireId;
  if (human !== null && (!isInt(human) || human >= world.empires.length)) {
    fail('empire joueur hors bornes');
  }
  world.empires.forEach((empire, index) => {
    if (empire.id !== index) fail(`empire ${index} a l’id ${empire.id}`);
    if (!isInt(empire.tokens)) fail(`tokens invalides pour l’empire ${empire.id}`);
    if (!isInt(empire.tokenRemainder) || empire.tokenRemainder >= 3_600_000) {
      fail(`reste de Tokens invalide pour l’empire ${empire.id}`);
    }
    if (!isInt(empire.tokenAccrualAtMs)) fail(`ancre de Tokens invalide pour l’empire ${empire.id}`);
    if (empire.relations === undefined || !isRecord(empire.relations)) fail(`relations absentes pour l’empire ${empire.id}`);
    if (empire.modules !== undefined) {
      if (!isRecord(empire.modules)) fail(`modules invalides pour l’empire ${empire.id}`);
      for (const [key, val] of Object.entries(empire.modules)) {
        if (!isInt(val)) fail(`module ${key} invalide pour l’empire ${empire.id}`);
      }
    }
    for (const other of world.empires) {
      if (other.id === empire.id) continue;
      const relation = empire.relations[String(other.id)];
      if (relation === undefined) {
        fail(`relation ${empire.id}→${other.id} absente`);
        continue;
      }
      if (relation.proposal !== null && !isProposal(relation.proposal)) {
        fail(`proposition invalide ${empire.id}→${other.id}`);
      }
    }
  });
  const planetIds = new Set<number>();
  for (const planet of world.planets) {
    if (!isInt(planet.id)) fail('planète sans id');
    if (planetIds.has(planet.id)) fail(`planète dupliquée ${planet.id}`);
    planetIds.add(planet.id);
    if (!isInt(planet.ownerId) || planet.ownerId >= world.empires.length) {
      fail(`planète ${planet.id} sans propriétaire`);
    }
    if (!isCoord(planet.coord)) fail(`coordonnée invalide pour la planète ${planet.id}`);
    if (typeof planet.isMoon !== 'boolean') fail(`isMoon invalide pour la planète ${planet.id}`);
    if (planet.moonDiameter !== null && (!isInt(planet.moonDiameter) || planet.moonDiameter <= 0)) {
      fail(`diamètre de lune invalide pour ${planet.id}`);
    }
    for (const key of ['metal', 'crystal', 'deuterium'] as const) {
      if (!isInt(planet.resources?.[key])) fail(`ressource ${key} invalide pour ${planet.id}`);
    }
    if (!Array.isArray(planet.buildingQueue)) fail(`file bâtiment invalide pour ${planet.id}`);
    if (!Array.isArray(planet.buildingPreorders)) fail(`file de pré-commande invalide pour ${planet.id}`);
    for (const entry of planet.buildingPreorders) {
      if (!isInt(entry.id) || !isInt(entry.targetLevel) || entry.targetLevel < 1) {
        fail(`pré-commande invalide pour ${planet.id}`);
      }
      if (!isInt(entry.tokensPaid) || !isInt(entry.queuedAtMs)) {
        fail(`pré-commande sans Tokens ou date pour ${planet.id}`);
      }
    }
    if (planet.preorderCheckAtMs !== null && !isInt(planet.preorderCheckAtMs)) {
      fail(`contrôle de pré-commande invalide pour ${planet.id}`);
    }
    if (!Array.isArray(planet.shipyardQueue)) fail(`file chantier invalide pour ${planet.id}`);
    if (planet.modules !== undefined) {
      if (!isRecord(planet.modules)) fail(`modules invalides pour la planète ${planet.id}`);
      for (const [key, val] of Object.entries(planet.modules)) {
        if (!isInt(val)) fail(`module ${key} invalide pour la planète ${planet.id}`);
      }
    }
  }
  const fleetIds = new Set<number>();
  for (const fleet of world.fleets) {
    if (!isInt(fleet.id)) fail('flotte sans id');
    if (fleetIds.has(fleet.id)) fail(`flotte dupliquée ${fleet.id}`);
    fleetIds.add(fleet.id);
    if (!isInt(fleet.ownerId) || fleet.ownerId >= world.empires.length) {
      fail(`flotte ${fleet.id} sans propriétaire`);
    }
    if (!planetIds.has(fleet.originPlanetId)) fail(`flotte ${fleet.id} d’origine orpheline`);
    if (fleet.targetPlanetId !== null && !planetIds.has(fleet.targetPlanetId)) {
      fail(`flotte ${fleet.id} de cible orpheline`);
    }
    if (!isCoord(fleet.targetCoord)) fail(`flotte ${fleet.id} sans coordonnée cible`);
    if (
      fleet.status !== 'outbound' &&
      fleet.status !== 'returning' &&
      fleet.status !== 'stationed'
    ) {
      fail(`flotte ${fleet.id} avec statut ${String(fleet.status)}`);
    }
  }
  for (const event of world.queue) {
    if (!isInt(event.at) || !isInt(event.seq)) fail('événement sans date ou séquence');
  }
  for (const report of world.missionReports) {
    if (!isInt(report.id) || !isInt(report.at)) fail('rapport de mission sans id ou date');
    if (!isInt(report.empireId) || report.empireId >= world.empires.length) {
      fail(`rapport ${report.id} avec empire inconnu`);
    }
    if (!isCoord(report.targetCoord)) fail(`rapport ${report.id} sans coordonnée`);
    if (report.returnedAt !== null && !isInt(report.returnedAt)) {
      fail(`rapport ${report.id} avec heure de retour invalide`);
    }
    if (!isInt(report.shipsReturned)) fail(`rapport ${report.id} sans vaisseaux rentrés`);
    if (!isRecord(report.lootCredited)) fail(`rapport ${report.id} sans butin crédité`);
    if (!isRecord(report.overflowLost)) fail(`rapport ${report.id} sans débordement de retour`);
    if (report.espionage !== undefined) {
      if (!isInt(report.espionage.planetId)) fail(`rapport ${report.id} sans planète observée`);
      if (!isInt(report.espionage.observedAt)) fail(`rapport ${report.id} sans date d’observation`);
      if (report.espionage.source !== 'espionage') fail(`rapport ${report.id} de source inconnue`);
    }
  }
  for (const field of world.debrisFields) {
    if (!isInt(field.metal) || !isInt(field.crystal)) fail('champ de débris invalide');
  }
}

/** Alias historique conservé pour les tests et la revue du Sprint 9. */
export const validateWorldV6 = validateWorldV9;
export const validateWorldV7 = validateWorldV9;
export const validateWorldV8 = validateWorldV9;
export const validateWorldV10 = validateWorldV9;
export const validateWorldV11 = validateWorldV9;
