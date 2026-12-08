#!/usr/bin/env node
/**
 * Contrôle d'intégrité et résumé d'une base ou d'une sauvegarde.
 *
 *   node scripts/ops/check-db.mjs data/world.sqlite.bak-20260101-120000
 *   node scripts/ops/check-db.mjs data/admin.sqlite.bak-20260101-120000 admin
 *
 * Sort en erreur si SQLite ne répond pas `ok` à `PRAGMA integrity_check`.
 * N'écrit jamais dans la base : ouverture en lecture seule.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkDatabase } from './backup.mjs';

const path = resolve(process.argv[2] ?? process.env.DB_PATH ?? 'data/world.sqlite');

if (!existsSync(path)) {
  process.stderr.write(`${JSON.stringify({ level: 'error', event: 'check.missing', path })}\n`);
  process.exit(1);
}

try {
  const summary = checkDatabase(path, process.argv[3]);
  process.stdout.write(`${JSON.stringify({ level: 'info', event: 'check.ok', path, ...summary })}\n`);
} catch (error) {
  process.stderr.write(
    `${JSON.stringify({
      level: 'error',
      event: 'check.failed',
      path,
      message: error instanceof Error ? error.message : String(error),
    })}\n`,
  );
  process.exitCode = 1;
}
