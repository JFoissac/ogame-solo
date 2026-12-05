// Scénario d'acceptation du serveur MCP sandbox, joué via les handlers d'outils.
import { SandboxBackend } from '../src/backend.ts';
import { SandboxWorld } from '../src/sandbox.ts';
import { createToolHandlers } from '../src/tools.ts';

const sandbox = new SandboxWorld({ seed: 42, empireCount: 10 });
const tools = createToolHandlers(new SandboxBackend(sandbox));

function call(name: string, args: unknown = {}): Record<string, unknown> {
  const tool = tools[name];
  if (tool === undefined) throw new Error(`outil absent : ${name}`);
  const output = tool.run(args) as Record<string, unknown>;
  if (output.ok === false) throw new Error(`${name} : ${String(output.error)}`);
  return output;
}

const started = Date.now();
const play = call('sim_auto_play', { days: 30 });
console.log(`1. Avance de 30 jours        : jour ${Number(play.gameMs) / 86_400_000}, hash ${String(play.hash)}`);
const saved = call('sim_checkpoint', { action: 'save', label: 'avant-economie' });
console.log(`2. Checkpoint               : ${String(saved.id)} (hash ${String(saved.hash)})`);
const tuning = call('admin_update_tuning', { patch: { economyPct: 150 } }) as {
  before: { economyPct: number };
  after: { economyPct: number };
};
console.log(`3. economyPct               : ${tuning.before.economyPct} -> ${tuning.after.economyPct}`);
const day = call('sim_advance', { hours: 24 });
console.log(`4. Avance de 1 jour          : jour ${String(day.day)}, hash ${String(day.hash)}`);
const inv = call('sim_check_invariants') as { violations: string[] };
console.log(`5. Invariants               : ${inv.violations.length === 0 ? 'aucune violation' : inv.violations.join(' ; ')}`);
const restored = call('sim_checkpoint', { action: 'restore', id: saved.id });
const same = restored.hash === saved.hash;
console.log(`6. Restauration             : hash ${String(restored.hash)} ${same ? '= checkpoint' : '!= checkpoint'}`);
console.log(`   economyPct après restore : ${sandbox.world.tuning.economyPct}`);
const summary = call('game_get_summary');
console.log(`   Résumé                   : jour ${String(summary.day)}, ${(summary.planets as unknown[]).length} planète(s) joueur`);
console.log(`Durée : ${Date.now() - started} ms — ${same && inv.violations.length === 0 ? 'SUCCÈS' : 'ÉCHEC'}`);
if (!same || inv.violations.length > 0) process.exit(1);
