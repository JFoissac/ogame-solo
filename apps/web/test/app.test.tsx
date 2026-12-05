import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';

const WALL = 1_700_000_000_000;

describe('application', () => {
  it('fonde un empire puis affiche le tableau de bord sans erreur', async () => {
    const session = new LocalGameSession({
      store: new MemorySaveStore(),
      now: () => WALL,
      autosave: false,
    });
    render(<App session={session} />);
    await screen.findByRole('heading', { name: 'Dirigez votre empire parmi les étoiles' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Fonder mon empire' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Tableau de bord' })).toBeInTheDocument();
    });
    expect(screen.getAllByText(/Dominion Aldébaran/).length).toBeGreaterThan(0);
    expect(screen.queryByText('Aucune partie chargée')).not.toBeInTheDocument();
  });

  it('affiche la progression sur la carte du bâtiment en cours', async () => {
    const session = new LocalGameSession({
      store: new MemorySaveStore(),
      now: () => WALL,
      autosave: false,
    });
    render(<App session={session} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Fonder mon empire' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Tableau de bord' })).toBeInTheDocument();
    });
    // La popup Cadeau quotidien s'ouvre automatiquement : la fermer sans la réclamer.
    const later = await screen
      .findByRole('button', { name: 'Plus tard' }, { timeout: 1_000 })
      .catch(() => null);
    if (later !== null) await user.click(later);
    await user.click(screen.getByRole('button', { name: /^Bâtiments/ }));
    // Attendre le rendu de l'écran puis de la carte avant de viser le bouton :
    // sous charge parallèle, l'ancien timeout de 5 s expirait au hasard.
    expect(
      await screen.findByRole('heading', { name: 'Bâtiments' }, { timeout: 20_000 }),
    ).toBeInTheDocument();
    await screen.findByText('Mine de métal', {}, { timeout: 20_000 });
    const improve = await screen.findByRole(
      'button',
      { name: /Moderniser Mine de métal/ },
      { timeout: 20_000 },
    );
    await user.click(improve);
    expect(await screen.findByText('Modernisation en cours', {}, { timeout: 20_000 })).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Modernisation en cours' }),
    ).toBeInTheDocument();
  }, 30_000);


  it('achète un exemplaire supplémentaire de mine', async () => {
    const session = new LocalGameSession({
      store: new MemorySaveStore(),
      now: () => WALL,
      autosave: false,
    });
    render(<App session={session} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Fonder mon empire' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Tableau de bord' })).toBeInTheDocument();
    });
    const gift = screen.queryByRole('dialog', { name: /Cadeau quotidien/ });
    if (gift !== null) {
      await user.click(within(gift).getByRole('button', { name: 'Plus tard' }));
    }
    await user.click(screen.getByRole('button', { name: /^Bâtiments/ }));
    expect(
      await screen.findByRole('heading', { name: 'Mine de métal' }, { timeout: 20_000 }),
    ).toBeInTheDocument();
    const card = screen.getByRole('heading', { name: 'Mine de métal' }).closest('article');
    expect(card).not.toBeNull();
    expect(within(card as HTMLElement).getByText('×1')).toBeInTheDocument();
    const oneMore = within(card as HTMLElement).getByRole('button', { name: 'Construire 1 exemplaire de plus' });
    expect(oneMore).toBeEnabled();
    await user.click(oneMore);
    await waitFor(() => {
      const planet = session
        .getView()
        .world.planets.find((item) => item.id === session.getView().selectedPlanetId);
      expect(planet?.buildingQueue.some((order) => order.mode === 'copy')).toBe(true);
    });
  }, 40_000);

  it('affiche un message clair quand la sauvegarde est corrompue', async () => {
    const store = new MemorySaveStore();
    await store.set(
      'autosave',
      { schemaVersion: 99, monde: 'cassé' } as unknown as Parameters<typeof store.set>[1],
    );
    const session = new LocalGameSession({ store, now: () => WALL, autosave: false });
    render(<App session={session} />);
    await screen.findByText(/Schéma de sauvegarde inconnu/);
    expect(screen.getByRole('button', { name: 'Fonder mon empire' })).toBeInTheDocument();
  });
});
