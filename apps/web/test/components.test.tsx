import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SessionContext } from '../src/gameContext.ts';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import { BuildCard, TechCard, UnitCard } from '../src/components/ui.tsx';
import { ResourceBar } from '../src/components/ResourceBar.tsx';
import { Shell, type Route } from '../src/components/Shell.tsx';
import { Buildings } from '../src/screens/Buildings.tsx';
import { Reports } from '../src/screens/Reports.tsx';
import type { BuildOption, TechOption, UnitOption } from '../src/session/types.ts';

const WALL = 1_700_000_000_000;

function buildOption(overrides: Partial<BuildOption> = {}): BuildOption {
  return {
    id: 'metalMine',
    name: 'Mine de métal',
    effect: '+30·L·1,1^L métal/h',
    level: 4,
    targetLevel: 5,
    cost: { metal: 202_000, crystal: 50_000, deuterium: 0 },
    durationMs: 108_000,
    affordable: true,
    requirementsMet: true,
    fieldsOk: true,
    blockers: [],
    ...overrides,
  };
}

function techOption(overrides: Partial<TechOption> = {}): TechOption {
  return {
    id: 'energyTechnology',
    name: 'Technologie Énergie',
    effect: '+2 % production',
    level: 1,
    targetLevel: 2,
    cost: { metal: 0, crystal: 800_000, deuterium: 400_000 },
    durationMs: 2_880_000,
    affordable: true,
    requirementsMet: true,
    labOk: true,
    laboratory: 1,
    laboratoryLevel: 0,
    blockers: ['Laboratoire 1 requis'],
    ...overrides,
  };
}

function unitOption(overrides: Partial<UnitOption> = {}): UnitOption {
  return {
    unitId: 'lightFighter',
    name: 'Chasseur léger',
    kind: 'ship',
    count: 10,
    cost: { metal: 30_000_000, crystal: 10_000_000, deuterium: 0 },
    durationMs: 1_800_000,
    affordable: true,
    unlocked: true,
    blockers: [],
    ...overrides,
  };
}

describe('cartes de construction', () => {
  it('affiche le coût total d’un lot sans le multiplier une seconde fois', () => {
    const { container } = render(
      <UnitCard option={unitOption()} count={10} onCount={() => undefined} onBuild={() => undefined} />,
    );
    const text = container.textContent ?? '';
    expect(text).toContain('30,0 k');
    expect(text).not.toContain('300,0 k');
    expect(text).toContain('30 min');
  });

  it('désactive une carte bloquée et expose le motif', () => {
    render(
      <BuildCard
        option={buildOption({ blockers: ['Ressources insuffisantes'] })}
        onBuild={() => undefined}
      />,
    );
    expect(screen.getByRole('button', { name: /Améliorer Mine de métal/ })).toBeDisabled();
    expect(screen.getByText(/Ressources insuffisantes/)).toBeInTheDocument();
  });

  it('appelle onBuild quand la carte est disponible', () => {
    const onBuild = vi.fn();
    render(<BuildCard option={buildOption()} onBuild={onBuild} />);
    fireEvent.click(screen.getByRole('button', { name: /Améliorer Mine de métal/ }));
    expect(onBuild).toHaveBeenCalledTimes(1);
  });

  it('nomme le bouton par bâtiment et affiche la production de base', () => {
    render(<BuildCard option={buildOption()} onBuild={() => undefined} />);
    expect(screen.getByRole('button', { name: /Améliorer Mine de métal/ })).toBeInTheDocument();
    expect(screen.getByText(/dont \+30\/h de base/)).toBeInTheDocument();
  });

  it('n’affiche pas un temps de recherche quand le laboratoire manque', () => {
    render(<TechCard option={techOption({ labOk: false })} onResearch={() => undefined} />);
    expect(screen.getByText('Temps : — (labo 1 requis)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rechercher Technologie Énergie' })).toBeDisabled();
  });

  it('n’anime que le bouton cliqué, sans état partagé entre les cartes', async () => {
    let resolveFirst: () => void = () => undefined;
    const first = new Promise<void>((resolve) => {
      resolveFirst = resolve;
    });
    render(
      <>
        <BuildCard option={buildOption()} onBuild={() => first} />
        <BuildCard
          option={buildOption({ id: 'crystalMine', name: 'Mine de cristal' })}
          onBuild={() => undefined}
        />
      </>,
    );
    const metal = screen.getByRole('button', { name: /Améliorer Mine de métal/ });
    const crystal = screen.getByRole('button', { name: /Améliorer Mine de cristal/ });
    fireEvent.click(metal);
    await waitFor(() => {
      expect(metal).toHaveTextContent('Envoi…');
    });
    expect(metal).toHaveAttribute('aria-busy', 'true');
    expect(crystal).toHaveTextContent('Améliorer');
    expect(crystal).not.toHaveAttribute('aria-busy', 'true');
    resolveFirst();
    await waitFor(() => {
      expect(metal).toHaveTextContent('Améliorer');
    });
  });
});

describe('barre de ressources', () => {
  it('affiche les ressources, le taux et l’énergie de la planète sélectionnée', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    render(
      <SessionContext.Provider value={session}>
        <ResourceBar onOpenSettings={() => undefined} />
      </SessionContext.Provider>,
    );
    expect(screen.getByText('2,0 k')).toBeInTheDocument();
    expect(screen.getByText('+149/h')).toBeInTheDocument();
    expect(screen.getByText('79/63')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'énergie' })).toBeInTheDocument();
  });
});

describe('avertissements et filtres', () => {
  it('avertit quand les champs sont presque saturés sans Nanite', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.fields = 63;
    planet.buildings.metalMine = 50;
    planet.buildings.solarPlant = 8;
    planet.buildings.naniteFactory = 0;
    await session.command({ type: 'selectPlanet', planetId: planet.id });
    render(
      <SessionContext.Provider value={session}>
        <Buildings />
      </SessionContext.Provider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/Nanite avant la saturation/);
  });

  it('explique la réduction énergétique quand la consommation dépasse la production', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.buildings.solarPlant = 0;
    planet.buildings.metalMine = 10;
    render(
      <SessionContext.Provider value={session}>
        <Buildings />
      </SessionContext.Provider>,
    );
    expect(screen.getByText(/Production réduite à \d+ %/)).toBeInTheDocument();
  });

  it('expose les filtres Incident et Alliance dans Rapports', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    render(
      <SessionContext.Provider value={session}>
        <Reports navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    const journal = screen.getByRole('tab', { name: 'Journal' });
    fireEvent.click(journal);
    expect(screen.getByRole('option', { name: 'Incident' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Alliance' })).toBeInTheDocument();
    expect(screen.getByText(/0 \/ 2 000 combats · 0 \/ 30 000 entrées de journal/)).toBeInTheDocument();
  });
});

describe('shell', () => {
  it('navigue au clavier et ouvre l’aide avec ?', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const navigate = vi.fn<(route: Route) => void>();
    render(
      <SessionContext.Provider value={session}>
        <Shell route="today" navigate={navigate}>
          <p>Aujourd’hui</p>
        </Shell>
      </SessionContext.Provider>,
    );
    fireEvent.keyDown(window, { key: '3' });
    expect(navigate).toHaveBeenCalledWith('buildings');
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Aide et glossaire' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Aide et glossaire' })).not.toBeInTheDocument();
    });
  });

  it('cache les menus verrouillés au lieu de les griser', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const { unmount } = render(
      <SessionContext.Provider value={session}>
        <Shell route="today" navigate={() => undefined}>
          <p>Aujourd’hui</p>
        </Shell>
      </SessionContext.Provider>,
    );
    const nav = screen.getByRole('navigation', { name: 'Navigation principale' });
    for (const label of ['Tableau de bord', 'Empire', 'Bâtiments', 'Recherche']) {
      expect(within(nav).getByRole('button', { name: new RegExp(label) })).toBeInTheDocument();
    }
    for (const hidden of ['Chantier', 'Flotte', 'Galaxie', 'Rapports', 'Diplomatie', 'Réglages']) {
      expect(within(nav).queryByText(hidden)).not.toBeInTheDocument();
    }

    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.buildings.roboticsFactory = 2;
    unmount();
    render(
      <SessionContext.Provider value={session}>
        <Shell route="today" navigate={() => undefined}>
          <p>Aujourd’hui</p>
        </Shell>
      </SessionContext.Provider>,
    );
    const nav2 = screen.getByRole('navigation', { name: 'Navigation principale' });
    expect(within(nav2).getByRole('button', { name: /Chantier/ })).toBeInTheDocument();
    expect(within(nav2).queryByText('Flotte')).not.toBeInTheDocument();
  });

  it('ignore les raccourcis dans un champ de saisie', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const navigate = vi.fn<(route: Route) => void>();
    render(
      <SessionContext.Provider value={session}>
        <Shell route="today" navigate={navigate}>
          <input aria-label="champ" />
        </Shell>
      </SessionContext.Provider>,
    );
    fireEvent.keyDown(screen.getByLabelText('champ'), { key: '3' });
    expect(navigate).not.toHaveBeenCalled();
  });
});
