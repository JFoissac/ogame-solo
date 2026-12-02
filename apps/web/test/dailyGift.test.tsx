import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DailyGiftModal } from '../src/components/DailyGiftModal.tsx';
import { SessionContext } from '../src/gameContext.ts';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import { saveTutorial } from '../src/tutorial.ts';

const WALL = 1_700_000_000_000;
let nextSeed = 900;

async function setup(): Promise<{
  session: LocalGameSession;
  seed: number;
  unmount: () => void;
}> {
  const seed = nextSeed++;
  const session = new LocalGameSession({
    store: new MemorySaveStore(),
    now: () => WALL,
    autosave: false,
  });
  await session.newGame({ seed, empireId: 0 });
  const rendered = render(
    <SessionContext.Provider value={session}>
      <DailyGiftModal />
    </SessionContext.Provider>,
  );
  return { session, seed, unmount: rendered.unmount };
}

const giftDialog = (): HTMLElement | null =>
  screen.queryByRole('dialog', { name: /Cadeau quotidien disponible/ });

afterEach(() => {
  localStorage.clear();
});

describe('popup Cadeau et tutoriel', () => {
  it('reste absente pendant le tutoriel actif et pendant un rechargement', async () => {
    const { session, seed, unmount } = await setup();
    expect(giftDialog()).not.toBeInTheDocument();

    // Rechargement : même sauvegarde, le tutoriel est toujours en cours.
    const view = session.getView();
    unmount();
    render(
      <SessionContext.Provider value={session}>
        <DailyGiftModal />
      </SessionContext.Provider>,
    );
    expect(giftDialog()).not.toBeInTheDocument();
    expect(seed).toBeGreaterThan(0);
    expect(view.playerEmpireId).toBe(0);
  });

  it('s’ouvre automatiquement quand le tutoriel est terminé', async () => {
    const { session, seed } = await setup();
    expect(giftDialog()).not.toBeInTheDocument();
    act(() => {
      saveTutorial(seed, session.getView().playerEmpireId, {
        step: 0,
        done: true,
        skipped: false,
      });
    });
    await waitFor(() => {
      expect(giftDialog()).toBeInTheDocument();
    });
  });

  it('s’ouvre quand le tutoriel est passé', async () => {
    const { session, seed } = await setup();
    expect(giftDialog()).not.toBeInTheDocument();
    act(() => {
      saveTutorial(seed, session.getView().playerEmpireId, {
        step: 0,
        done: false,
        skipped: true,
      });
    });
    await waitFor(() => {
      expect(giftDialog()).toBeInTheDocument();
    });
  });

  it('ne bloque pas pendant une relecture « Revoir le tutoriel »', async () => {
    const { session, seed } = await setup();
    act(() => {
      saveTutorial(seed, session.getView().playerEmpireId, {
        step: 0,
        done: false,
        skipped: false,
        replay: true,
      });
    });
    await waitFor(() => {
      expect(giftDialog()).toBeInTheDocument();
    });
  });
});
