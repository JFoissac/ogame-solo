import type { EmpireIntel, World } from './types.ts';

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
 * Les planètes, files, flottes, recherches, relations et le journal sont
 * conservés à chaque étape.
 */
export function migrateWorld(raw: unknown): MigrationResult {
  if (!isRecord(raw)) throw new Error('migrateWorld: monde absent ou illisible');
  const version = raw['saveVersion'];
  if (version !== 2 && version !== 3 && version !== 4 && version !== 5) {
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
    warnings.push('Sauvegarde migrée en v4 : champs de débris et rapports de mission initialisés vides.');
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
    warnings.push('Sauvegarde migrée en v5 : journaux de combat et scans phalange initialisés vides.');
  }
  return { world, warnings };
}
