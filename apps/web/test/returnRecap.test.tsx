import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SessionContext } from '../src/gameContext.ts';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import { capturePresence, PRESENCE_TAB_ALIVE_KEY, savePresence } from '../src/session/presence.ts';
import { saveTutorial } from '../src/tutorial.ts';
import { Shell } from '../src/components/Shell.tsx';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

async function start(seed: number): Promise<LocalGameSession> {
  const session = new LocalGameSession({ store: new MemorySaveStore(), autosave: false });
  await session.newGame({ seed, empireId: 0 });
  saveTutorial(session.getView().world.seed, 0, { step: 0, done: true, skipped: false });
  return session;
}

function renderShell(session: LocalGameSession): void {
  render(
    <SessionContext.Provider value={session}>
      <Shell route="today" navigate={() => undefined}>
        <p>Aujourd’hui</p>
      </Shell>
    </SessionContext.Provider>,
  );
}

describe('popup de retour', () => {
  it('après 4 h, résume l’absence puis laisse la place au cadeau quotidien', async () => {
    const session = await start(906);
    const view = session.getView();
    sessionStorage.setItem(PRESENCE_TAB_ALIVE_KEY, '1');
    savePresence(capturePresence(view.world, 0, Date.now() - 24 * HOUR));
    await session.advanceBy(24 * HOUR);

    renderShell(session);

    const recap = await screen.findByRole('dialog', { name: 'Rapport de retour' });
    expect(recap).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /Cadeau quotidien/ })).not.toBeInTheDocument();

    const closeButtons = screen.getAllByRole('button', { name: 'Fermer' });
    fireEvent.click(closeButtons[closeButtons.length - 1]!);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Rapport de retour' })).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('dialog', { name: /Cadeau quotidien/ })).toBeInTheDocument();
  });

  it('après 4 jours et un onglet rouvert, ouvre le rapport', async () => {
    const session = await start(907);
    const view = session.getView();
    sessionStorage.clear();
    savePresence(capturePresence(view.world, 0, Date.now() - 5 * DAY));
    await session.advanceBy(5 * DAY);

    renderShell(session);

    expect(await screen.findByRole('dialog', { name: 'Rapport de retour' })).toBeInTheDocument();
  });
});
