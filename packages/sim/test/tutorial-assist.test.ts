import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { applyCommand } from '../src/commands.ts';
import { TUTORIAL_ASSIST_MS } from '../src/rules.ts';
import { home, setResources, testWorld } from './helpers.ts';

function enqueue(world: ReturnType<typeof testWorld>, assist?: boolean) {
  const planet = home(world);
  setResources(planet, 10_000_000, 10_000_000, 10_000_000);
  const result = applyCommand(world, catalog, planet.ownerId, {
    type: 'enqueueBuilding',
    planetId: planet.id,
    buildingId: 'roboticsFactory',
    ...(assist === undefined ? {} : { assist }),
  });
  expect(result.ok).toBe(true);
  const order = planet.buildingQueue[0];
  expect(order).toBeDefined();
  return order as NonNullable<typeof order>;
}

describe('tutoriel accéléré', () => {
  it('plafonne une amélioration à quelques secondes quand assist est actif', () => {
    const order = enqueue(testWorld(), true);
    expect(order.durationMs).toBeLessThanOrEqual(TUTORIAL_ASSIST_MS);
    expect(order.finishAt - order.startedAt).toBe(order.durationMs);
  });

  it('laisse le temps normal hors tutoriel', () => {
    const order = enqueue(testWorld(), false);
    expect(order.durationMs).toBeGreaterThan(TUTORIAL_ASSIST_MS);
  });

  it('sans champ assist, rien ne change', () => {
    const order = enqueue(testWorld());
    expect(order.durationMs).toBeGreaterThan(TUTORIAL_ASSIST_MS);
  });
});
