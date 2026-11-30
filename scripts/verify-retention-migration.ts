/**
 * Vérifie la migration v6 → v7 sur une COPIE de la base de production.
 * N'ouvre jamais la base de prod : le chemin est fourni en argument et le
 * script ne fait que lire puis migrer en mémoire.
 */
import { DatabaseSync } from 'node:sqlite';
import { catalog } from '@ogame/data';
import { hashWorld, migrateWorld, type World } from '../packages/sim/src/index.ts';

const path = process.argv[2];
if (path === undefined) {
  console.error('usage: tsx scripts/verify-retention-migration.ts <copie.sqlite>');
  process.exit(2);
}
const db = new DatabaseSync(path, { readOnly: true });
const row = db
  .prepare('SELECT state_json, seq, save_version FROM world WHERE id = 1')
  .get() as { state_json: string; seq: number; save_version: number } | undefined;
db.close();
if (row === undefined) throw new Error('monde absent de la copie');

const raw = JSON.parse(row.state_json) as World;
const before = {
  saveVersion: raw.saveVersion,
  seq: row.seq,
  seed: raw.seed,
  humanEmpireId: raw.humanEmpireId,
  empires: raw.empires.length,
  planets: raw.planets.length,
  fleets: raw.fleets.length,
  nextEntityId: raw.nextEntityId,
  nextCombatId: raw.nextCombatId,
  planetsSnapshot: JSON.stringify(
    raw.planets.map((planet) => ({
      id: planet.id,
      ownerId: planet.ownerId,
      coord: planet.coord,
      resources: planet.resources,
      buildings: planet.buildings,
      queues: [planet.buildingQueue, planet.shipyardQueue],
    })),
  ),
  empiresSnapshot: JSON.stringify(
    raw.empires.map((empire) => ({ id: empire.id, research: empire.research, stats: empire.stats })),
  ),
  fleetsSnapshot: JSON.stringify(raw.fleets),
  queueSnapshot: JSON.stringify(raw.queue),
};
const migrated = migrateWorld(raw).world;
const after = {
  saveVersion: migrated.saveVersion,
  seed: migrated.seed,
  humanEmpireId: migrated.humanEmpireId,
  empires: migrated.empires.length,
  planets: migrated.planets.length,
  fleets: migrated.fleets.length,
  nextEntityId: migrated.nextEntityId,
  nextCombatId: migrated.nextCombatId,
  planetsSnapshot: JSON.stringify(
    migrated.planets.map((planet) => ({
      id: planet.id,
      ownerId: planet.ownerId,
      coord: planet.coord,
      resources: planet.resources,
      buildings: planet.buildings,
      queues: [planet.buildingQueue, planet.shipyardQueue],
    })),
  ),
  empiresSnapshot: JSON.stringify(
    migrated.empires.map((empire) => ({ id: empire.id, research: empire.research, stats: empire.stats })),
  ),
  fleetsSnapshot: JSON.stringify(migrated.fleets),
  queueSnapshot: JSON.stringify(migrated.queue),
};
const identical =
  before.seq === row.seq &&
  before.seed === after.seed &&
  before.humanEmpireId === after.humanEmpireId &&
  before.empires === after.empires &&
  before.planets === after.planets &&
  before.fleets === after.fleets &&
  before.nextEntityId === after.nextEntityId &&
  before.nextCombatId === after.nextCombatId &&
  before.planetsSnapshot === after.planetsSnapshot &&
  before.empiresSnapshot === after.empiresSnapshot &&
  before.fleetsSnapshot === after.fleetsSnapshot &&
  before.queueSnapshot === after.queueSnapshot;
const retention =
  migrated.humanEmpireId === null
    ? null
    : (migrated.retention[String(migrated.humanEmpireId)] ?? null);
console.log(
  JSON.stringify(
    {
      catalog: catalog.version,
      saveVersionBefore: before.saveVersion,
      saveVersionAfter: after.saveVersion,
      seq: row.seq,
      seed: after.seed,
      humanEmpireId: after.humanEmpireId,
      empires: after.empires,
      planets: after.planets,
      fleets: after.fleets,
      nextEntityId: after.nextEntityId,
      nextCombatId: after.nextCombatId,
      stateIdentical: identical,
      retention: retention === null
        ? null
        : {
            day: retention.day,
            lastClaimedDay: retention.lastClaimedDay,
            packAnchorDay: retention.packAnchorDay,
            totalClaims: retention.totalClaims,
            calendarClaimed: retention.calendar.filter(Boolean).length,
          },
      hashBefore: hashWorld({ ...raw, retention: {} } as World),
      hashAfter: hashWorld(migrated),
    },
    null,
    2,
  ),
);
if (!identical) process.exit(1);
if (after.saveVersion !== 7) process.exit(1);
if (retention === null) process.exit(1);
if (retention.lastClaimedDay !== null || retention.totalClaims !== 0) process.exit(1);
