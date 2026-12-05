import { describe, expect, it } from 'vitest';
import { DAY_MS, planetCapacity } from '@ogame/sim';
import { SandboxBackend } from '../src/backend.ts';
import { SandboxWorld } from '../src/sandbox.ts';
import { createToolHandlers } from '../src/tools.ts';

function setup() {
  const sandbox = new SandboxWorld({ seed: 11, empireCount: 4 });
  const tools = createToolHandlers(new SandboxBackend(sandbox));
  const call = (name: string, args: unknown = {}) => {
    const tool = tools[name];
    if (tool === undefined) throw new Error(`outil absent : ${name}`);
    return tool.run(args) as Record<string, unknown>;
  };
  const planet = sandbox.world.planets.find((item) => item.ownerId === 0);
  if (planet === undefined) throw new Error('planète joueur absente');
  return { sandbox, tools, call, planet };
}

describe('outils MCP (sandbox)', () => {
  it('expose exactement les 12 outils', () => {
    expect(Object.keys(setup().tools).sort()).toEqual(
      [
        'admin_grant',
        'admin_liveops',
        'admin_update_tuning',
        'game_batch_commands',
        'game_command',
        'game_get_summary',
        'game_inspect',
        'sim_advance',
        'sim_auto_play',
        'sim_check_invariants',
        'sim_checkpoint',
        'sim_set_time_scale',
      ].sort(),
    );
  });

  it('sim_advance, sim_set_time_scale, sim_checkpoint, game_get_summary', () => {
    const { call } = setup();
    expect(call('sim_advance', { hours: 2 })).toMatchObject({ gameMs: 2 * 3_600_000, day: 0 });
    expect(call('sim_advance', { hours: 1, minutes: 5 })).toMatchObject({ ok: false });
    expect(call('sim_advance', { untilNextEvent: true }).gameMs).toBeGreaterThan(2 * 3_600_000);
    expect(call('sim_set_time_scale', { scale: 2 })).toEqual({
      ok: false,
      error: 'outil disponible en mode live uniquement',
    });
    const saved = call('sim_checkpoint', { action: 'save' });
    call('sim_advance', { hours: 5 });
    expect(call('sim_checkpoint', { action: 'list' })).toEqual({ ok: true, checkpoints: ['cp-1'] });
    expect(call('sim_checkpoint', { action: 'restore', id: 'cp-1' }).hash).toBe(saved.hash);
    expect(call('game_get_summary').planets).toHaveLength(1);
  });

  it('game_command sur enqueueBuilding change le hash', () => {
    const { call, sandbox, planet } = setup();
    const before = sandbox.hash();
    const result = call('game_command', {
      command: { type: 'enqueueBuilding', planetId: planet.id, buildingId: 'metalMine' },
    });
    expect(result.ok).toBe(true);
    expect(result.hash).not.toBe(before);
  });

  it('game_batch_commands s’arrête à la première erreur avec stopOnError', () => {
    const { call, planet } = setup();
    const result = call('game_batch_commands', {
      stopOnError: true,
      commands: [
        { type: 'cancelBuilding', planetId: planet.id, orderId: 999_999 },
        { type: 'enqueueBuilding', planetId: planet.id, buildingId: 'metalMine' },
      ],
    });
    expect(result.results).toEqual([expect.objectContaining({ index: 0, ok: false })]);
  });

  it('admin_update_tuning change economyPct', () => {
    const { call, sandbox } = setup();
    const result = call('admin_update_tuning', { patch: { economyPct: 150 } });
    expect(result).toMatchObject({ ok: true, before: { economyPct: 100 }, after: { economyPct: 150 } });
    expect(sandbox.world.tuning.economyPct).toBe(150);
  });

  it('admin_grant crédite en respectant le plafond de stockage', () => {
    const { call, sandbox, planet } = setup();
    const result = call('admin_grant', { planetId: planet.id, resources: { metal: 1e12 } });
    expect(result.ok).toBe(true);
    const capacity = planetCapacity(sandbox.cat, planet);
    expect(planet.resources.metal).toBe(capacity.metal);
  });

  it('admin_liveops crée un événement visible dans game_inspect', () => {
    const { call } = setup();
    const created = call('admin_liveops', {
      action: 'createEvent',
      event: {
        kind: 'globalModifier',
        title: 'Ruée sur le métal',
        description: 'Test',
        startsAtMs: 0,
        endsAtMs: DAY_MS,
        modifierKind: 'metalBoost',
        modifierPct: 25,
        journal: false,
      },
    });
    expect(created.ok).toBe(true);
    expect(call('admin_liveops', { action: 'aiTrigger', empireId: 1, cycle: 'ops' }).ok).toBe(true);
    const inspected = call('game_inspect', { scope: 'tuning' });
    expect(inspected.events).toEqual([expect.objectContaining({ title: 'Ruée sur le métal' })]);
    expect(call('game_inspect', { scope: 'galaxy' }).systems).toBeDefined();
  });

  it('game_inspect couvre les six portées', () => {
    const { call, planet } = setup();
    expect(call('game_inspect', { scope: 'planet', planetId: planet.id }).id).toBe(planet.id);
    expect(call('game_inspect', { scope: 'ai_empires' })).toHaveLength(4);
    expect(Array.isArray(call('game_inspect', { scope: 'reports' }))).toBe(true);
    expect(call('game_inspect', { scope: 'llm_usage' })).toEqual({ messages: 0, cout24h: 0 });
  });

  it('sim_check_invariants est vide et sim_auto_play avance de 3 jours', () => {
    const { call } = setup();
    expect(call('sim_check_invariants')).toEqual({ violations: [] });
    const result = call('sim_auto_play', { days: 3 });
    expect(result).toMatchObject({ days: 3, gameMs: 3 * DAY_MS, violations: [] });
  });
});
