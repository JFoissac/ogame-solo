import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { createWorld, DEFAULT_CONFIG, type QueuedEvent } from '@ogame/sim';
import { eventLabel } from '../src/labels.ts';

function world() {
  return createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
}

function event(overrides: Record<string, unknown>): QueuedEvent {
  return { at: 1000, seq: 1, ...overrides } as QueuedEvent;
}

describe('eventLabel nomme l’objet concerné', () => {
  it('bâtiment : nom et niveau cible', () => {
    const w = world();
    const planet = w.planets.find((p) => p.ownerId === w.humanEmpireId);
    expect(planet).toBeDefined();
    planet!.buildingQueue.push({
      id: 77,
      buildingId: 'metalMine',
      targetLevel: 4,
      startedAt: 0,
      finishAt: 1000,
      durationMs: 1000,
      costPaid: { metal: 0, crystal: 0, deuterium: 0 },
    });
    const label = eventLabel(
      event({ kind: 'buildingDone', planetId: planet!.id, orderId: 77, finishAt: 1000 }),
      w,
    );
    expect(label).toContain('Mine de métal');
    expect(label).toContain('niv. 4');
  });

  it('recherche : nom de la technologie', () => {
    const w = world();
    const empireId = w.humanEmpireId;
    expect(empireId).not.toBeNull();
    const empire = w.empires[empireId!];
    if (empire === undefined) throw new Error('empire absent');
    empire.researchOrder = {
      id: 88,
      researchId: 'energyTechnology',
      targetLevel: 2,
      startedAt: 0,
      finishAt: 1000,
      durationMs: 1000,
      costPaid: { metal: 0, crystal: 0, deuterium: 0 },
    };
    const label = eventLabel(
      event({ kind: 'researchDone', empireId: w.humanEmpireId, orderId: 88, finishAt: 1000 }),
      w,
    );
    expect(label).toContain('Énergie');
    expect(label).toContain('niv. 2');
  });

  it('chantier : unité et quantité', () => {
    const w = world();
    const planet = w.planets.find((p) => p.ownerId === w.humanEmpireId);
    expect(planet).toBeDefined();
    planet!.shipyardQueue.push({
      id: 99,
      unitId: 'lightFighter',
      count: 3,
      startedAt: 0,
      finishAt: 1000,
      perUnitMs: 100,
      durationMs: 300,
      costPaid: { metal: 0, crystal: 0, deuterium: 0 },
    });
    const label = eventLabel(
      event({ kind: 'shipyardDone', planetId: planet!.id, orderId: 99, finishAt: 1000 }),
      w,
    );
    expect(label).toContain('Chasseur léger');
    expect(label).toContain('×3');
  });
});
