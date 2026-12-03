import { afterEach, describe, expect, it } from 'vitest';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import {
  TUTORIAL_STEPS,
  loadTutorial,
  nextStepIndex,
  resetTutorial,
  saveTutorial,
  setTutorialScope,
} from '../src/tutorial.ts';

const WALL = 1_700_000_000_000;

afterEach(() => setTutorialScope(null));

describe('tutoriel de première partie', () => {
  it('compte entre 7 et 10 étapes, chacune en deux phrases maximum', () => {
    expect(TUTORIAL_STEPS.length).toBeGreaterThanOrEqual(7);
    expect(TUTORIAL_STEPS.length).toBeLessThanOrEqual(10);
    for (const step of TUTORIAL_STEPS) {
      const sentences = step.text.split(/[.!?](?:\s|$)/).filter((part) => part.trim().length > 0);
      expect(sentences.length, step.id).toBeLessThanOrEqual(2);
      expect(step.target, step.id).toMatch(/^\[data-tour="/);
    }
  });

  it('n’avance qu’après l’action réelle et suit la file de construction', async () => {
    const session = new LocalGameSession({
      store: new MemorySaveStore(),
      now: () => WALL,
      autosave: false,
    });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');

    const afterObjective = { step: 1, done: false, skipped: false };
    expect(nextStepIndex(afterObjective, view)).toBe(1);

    await session.command({
      type: 'enqueueBuilding',
      planetId: planet.id,
      buildingId: 'metalMine',
    });
    expect(nextStepIndex(afterObjective, session.getView())).toBe(1);

    const order = planet.buildingQueue[0];
    if (order === undefined) throw new Error('file vide');
    await session.advanceBy(order.durationMs);
    expect(nextStepIndex(afterObjective, session.getView())).toBe(2);
  });

  it('sauvegarde et reprend la progression', () => {
    saveTutorial(42, 0, { step: 3, done: false, skipped: false });
    expect(loadTutorial(42, 0)).toEqual({ step: 3, done: false, skipped: false, replay: false });
  });

  it('relit toutes les étapes après « Revoir le tutoriel »', () => {
    expect(resetTutorial(42, 0)).toEqual({ step: 0, done: false, skipped: false, replay: true });
    expect(loadTutorial(42, 0).replay).toBe(true);
  });

  it('isole la progression du tutoriel par pseudo', () => {
    setTutorialScope('alice');
    saveTutorial(77, 0, { step: 5, done: false, skipped: false });
    expect(loadTutorial(77, 0).step).toBe(5);
    setTutorialScope('bob');
    expect(loadTutorial(77, 0).step).toBe(0);
    setTutorialScope(null);
    expect(loadTutorial(77, 0).step).toBe(0);
  });

  it('démarre un nouveau monde sans mode relecture, assistance comprise', () => {
    expect(resetTutorial(42, 0, false)).toEqual({
      step: 0,
      done: false,
      skipped: false,
      replay: false,
    });
    expect(loadTutorial(42, 0).replay).toBe(false);
  });
});
