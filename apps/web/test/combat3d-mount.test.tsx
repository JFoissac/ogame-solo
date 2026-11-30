import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CombatJournal, CombatRecord } from '@ogame/sim';
import { makeCombatFixture } from '../e2e/combatFixture.ts';
import { CombatScene } from '../src/combat3d/CombatScene.tsx';

/**
 * En mode serveur, `RemoteGameSession.applyState` remplace `view.world` à
 * chaque rafraîchissement (1 s). Les props `journal` et `record` du visionneur
 * changent donc d'identité sans changer de contenu. Le reel — et donc l'effet
 * qui construit le renderer WebGL — ne doit pas être reconstruit à chaque tick.
 *
 * jsdom n'a pas de WebGL : à chaque exécution de l'effet de scène, la
 * construction du renderer échoue et `onFallback` est appelé. Compter ces
 * appels mesure donc directement le nombre de constructions de scène.
 */

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('visionneuse 3D — stabilité face aux snapshots serveur', () => {
  it('un rafraîchissement qui remplace le monde ne reconstruit pas la scène', async () => {
    const first: { journal: CombatJournal; record: CombatRecord } = makeCombatFixture(9_777);
    const onFallback = vi.fn<(reason: string) => void>();

    const { rerender } = render(
      <CombatScene
        journal={first.journal}
        record={first.record}
        playerEmpireId={0}
        onFallback={onFallback}
      />,
    );
    await flush();
    expect(onFallback).toHaveBeenCalledTimes(1);

    // Même contenu, nouvelles références : ce que produit /api/world chaque seconde.
    const second = { journal: clone(first.journal), record: clone(first.record) };
    expect(second.journal).not.toBe(first.journal);
    expect(second.record).not.toBe(first.record);
    rerender(
      <CombatScene
        journal={second.journal}
        record={second.record}
        playerEmpireId={0}
        onFallback={onFallback}
      />,
    );
    await flush();

    expect(onFallback).toHaveBeenCalledTimes(1);
  });
});
