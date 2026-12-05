import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DailyGiftModal } from '../src/components/DailyGiftModal.tsx';
import { SessionContext } from '../src/gameContext.ts';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import { saveTutorial } from '../src/tutorial.ts';
import { Ritual } from '../src/components/Ritual.tsx';
import { catalog } from '@ogame/data';
import { applyAdminAction, retentionOf } from '@ogame/sim';
import { fireEvent } from '@testing-library/react';
import { vi } from 'vitest';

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

describe('carte Colis spécial reçu', () => {
  async function mountRitual(options: {
    gift: boolean;
    tutorialDone: boolean;
  }): Promise<LocalGameSession> {
    const seed = nextSeed++;
    const session = new LocalGameSession({
      store: new MemorySaveStore(),
      now: () => WALL,
      autosave: false,
    });
    await session.newGame({ seed, empireId: 0 });
    if (options.tutorialDone) saveTutorial(seed, 0, { step: 0, done: true, skipped: false });
    if (options.gift) {
      const result = applyAdminAction(session.getView().world, catalog, {
        type: 'sendGift',
        gift: {
          title: 'Compensation maintenance',
          message: 'Merci de votre patience.',
          payload: { resources: { metal: 5000 }, tokens: 20, relics: 2 },
        },
      });
      expect(result.ok).toBe(true);
    }
    render(
      <SessionContext.Provider value={session}>
        <Ritual />
      </SessionContext.Provider>,
    );
    return session;
  }
  const card = (): HTMLElement | null => document.querySelector('[data-ritual="admin-gift"]');

  it('affiche titre, message, contenu et bouton Ouvrir', async () => {
    await mountRitual({ gift: true, tutorialDone: true });
    expect(card()).toBeInTheDocument();
    expect(screen.getByText('Colis spécial reçu')).toBeInTheDocument();
    expect(screen.getByText('Compensation maintenance')).toBeInTheDocument();
    expect(screen.getByText('Merci de votre patience.')).toBeInTheDocument();
    expect(screen.getByText(/ métal$/)).toBeInTheDocument();
    expect(screen.getByText('20 Tokens')).toBeInTheDocument();
    expect(screen.getByText('2 reliques')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ouvrir' })).toBeEnabled();
  });

  it('Ouvrir émet une seule commande claimAdminGift puis la carte disparaît', async () => {
    const session = await mountRitual({ gift: true, tutorialDone: true });
    const giftId = retentionOf(session.getView().world)?.adminGifts[0]?.id;
    expect(giftId).toBeDefined();
    const spy = vi.spyOn(session, 'command');
    const button = screen.getByRole('button', { name: 'Ouvrir' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => {
      expect(card()).not.toBeInTheDocument();
    });
    const claims = spy.mock.calls.filter(([command]) => command.type === 'claimAdminGift');
    expect(claims).toEqual([[{ type: 'claimAdminGift', giftId }]]);
    expect(screen.queryByRole('button', { name: 'Ouvrir' })).not.toBeInTheDocument();
  });

  it('aucun cadeau : pas de carte', async () => {
    await mountRitual({ gift: false, tutorialDone: true });
    expect(card()).not.toBeInTheDocument();
  });

  it('masquée tant que le tutoriel n’est pas terminé', async () => {
    await mountRitual({ gift: true, tutorialDone: false });
    expect(card()).not.toBeInTheDocument();
  });
});
