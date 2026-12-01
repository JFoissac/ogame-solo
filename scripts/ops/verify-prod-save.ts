#!/usr/bin/env tsx
/**
 * Vérifie qu'une sauvegarde de production se charge après migration et continue
 * de jouer : $ pnpm tsx scripts/ops/verify-prod-save.ts <copie.sqlite>
 * Lecture seule sur le fichier fourni.
 */
import { DatabaseSync } from 'node:sqlite';
import { catalog } from '@ogame/data';
import { migrateWorld, validateWorldV9 } from '../../packages/sim/src/migrate.ts';
import { hashWorld } from '../../packages/sim/src/hash.ts';
import { Simulation } from '../../packages/sim/src/engine.ts';
import type { World } from '../../packages/sim/src/types.ts';

const path = process.argv[2];
if (path === undefined) {
  console.error('usage: tsx scripts/ops/verify-prod-save.ts <copie.sqlite>');
  process.exit(2);
}

// Fichier = COPIE de la prod : ouverture en lecture/écriture pour que SQLite
// puisse créer/récupérer le WAL sans toucher l'original.
const db = new DatabaseSync(path);
const row = db.prepare('SELECT state_json, save_version FROM world WHERE id = 1').get();
db.close();
if (row === undefined) throw new Error('table world vide');
const raw = JSON.parse(String(row.state_json)) as unknown;
const migrated = migrateWorld(raw);
validateWorldV9(migrated.world);
const world: World = migrated.world;
const before = hashWorld(world);
const simulation = new Simulation(world, catalog);
simulation.advanceTo(world.nowMs + 86_400_000);
const after = hashWorld(world);
console.log(
  JSON.stringify({
    ok: true,
    sourceVersion: row.save_version,
    version: world.saveVersion,
    empires: world.empires.length,
    planets: world.planets.length,
    warnings: migrated.warnings.length,
    hashBefore: before,
    hashAfter: after,
    advancedMs: 86_400_000,
  }),
);
