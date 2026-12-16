import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SessionContext } from '../src/gameContext.ts';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import { BuildCard, QueueActions, ScreenHead, TechCard, UnitCard } from '../src/components/ui.tsx';
import { GlossaryList } from '../src/components/Glossary.tsx';
import { ResourceBar, PlanetSelector } from '../src/components/ResourceBar.tsx';
import { Shell, type Route } from '../src/components/Shell.tsx';
import { Today } from '../src/screens/Today.tsx';
import { formatGameDate } from '../src/format.ts';
import { savePinnedGoal } from '../src/pinnedGoal.ts';
import { GLOSSARY, GLOSSARY_THEMES } from '../src/glossary.ts';
import { Buildings } from '../src/screens/Buildings.tsx';
import { Research } from '../src/screens/Research.tsx';
import { Shipyard } from '../src/screens/Shipyard.tsx';
import { Fleet } from '../src/screens/Fleet.tsx';
import { buildAlerts } from '../src/alerts.ts';
import { routeLock } from '../src/unlocks.ts';
import Moon from '../src/screens/Moon.tsx';
import { LockedScreen } from '../src/components/LockedScreen.tsx';
import { Ritual } from '../src/components/Ritual.tsx';
import { ChangelogGate } from '../src/components/ChangelogGate.tsx';
import { MissionRecapGate } from '../src/components/MissionRecap.tsx';
import { LATEST_CHANGELOG } from '../src/changelog.ts';
import { retentionOf } from '@ogame/sim';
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
    requirements: [],
    gain: {
      headline: '+42 métal/h',
      detail: '205/h → 247/h',
      tone: 'good',
    },
    readyInMs: 0,
    waitingFor: null,
    lockDepth: 0,
    preorder: null,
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
    requirements: [{ key: 'lab:1', label: 'Labo 1', met: true, route: 'buildings' }],
    readyInMs: 0,
    waitingFor: null,
    lockDepth: 0,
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
    requirementsMet: true,
    blockers: [],
    requirements: [],
    readyInMs: 0,
    waitingFor: null,
    lockDepth: 0,
    maxCount: 10,
    ...overrides,
  };
}

describe('cartes de construction', () => {
  it('affiche le coût total d’un lot sans le multiplier une seconde fois', () => {
    const { container } = render(
      <UnitCard
        option={unitOption()}
        count={10}
        onCount={() => undefined}
        onBuild={() => undefined}
      />,
    );
    const text = container.textContent ?? '';
    expect(text).toContain('30,0 k');
    expect(text).not.toContain('300,0 k');
    expect(text).toContain('30 min');
  });

  it('affiche un badge de production net avec un libellé accessible', () => {
    render(
      <BuildCard
        option={buildOption({
          gain: {
            headline: '+445 métal/h',
            tone: 'good',
            production: { resource: 'metal', perHour: 445, blocked: false },
          },
        })}
        onBuild={() => undefined}
      />,
    );
    expect(screen.getByLabelText('Produit 445 métal par heure')).toBeInTheDocument();
  });

  it('colore en rouge chaque ressource manquante sur la ligne de coût', () => {
    const { container } = render(
      <BuildCard
        option={buildOption()}
        onBuild={() => undefined}
        available={{ metal: 100_000, crystal: 50_000, deuterium: 0 }}
      />,
    );
    const missing = container.querySelectorAll('.cost__missing');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toHaveTextContent('202');
  });

  it('rend la mine neutre et signale le déficit d’énergie en note courte', () => {
    const { container } = render(
      <BuildCard
        option={buildOption({
          gain: { headline: '+42 métal/h', tone: 'good', energyDelta: 36 },
        })}
        onBuild={() => undefined}
        energyDeficit={36}
        satellitesNeeded={2}
        onSatellites={() => undefined}
      />,
    );
    const mine = screen.getByRole('button', { name: /Améliorer Mine de métal/ });
    expect(mine).not.toHaveClass('btn--primary');
    expect(mine).not.toHaveClass('btn--amber');
    expect(screen.queryByRole('button', { name: /Couvrir le déficit|satellite/i })).not.toBeInTheDocument();
    expect(screen.getByText('⚠ Déficit −36 ⚡')).toBeInTheDocument();
    expect(container.querySelectorAll('button')).toHaveLength(2);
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

  it('affiche le gain concret et réserve la formule à l’info-bulle', () => {
    render(<BuildCard option={buildOption()} onBuild={() => undefined} />);
    expect(screen.getByRole('button', { name: /Améliorer Mine de métal/ })).toBeInTheDocument();
    expect(screen.getByText('+42 métal/h')).toBeInTheDocument();
    expect(screen.getByText('205/h → 247/h')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Formule de Mine de métal' })).toBeInTheDocument();
  });

  it('cache l’action et les contrôles d’une carte verrouillée', () => {
    render(
      <BuildCard
        option={buildOption({
          requirementsMet: false,
          requirements: [
            { key: 'b:shipyard:2', label: 'Chantier 2', met: false, route: 'buildings' },
          ],
        })}
        onBuild={() => undefined}
      />,
    );
    expect(screen.queryByRole('button', { name: /Améliorer/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Chantier 2/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Chantier 2/ })).not.toBeInTheDocument();
  });

  it('affiche le délai d’attente quand les ressources manquent', () => {
    render(
      <BuildCard
        option={buildOption({
          affordable: false,
          blockers: ['Ressources insuffisantes'],
          readyInMs: 3_600_000,
        })}
        onBuild={() => undefined}
      />,
    );
    const button = screen.getByRole('button', { name: /Améliorer Mine de métal/ });
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Prêt dans 1 h 00');
  });

  it('nomme la production manquante quand elle est nulle', () => {
    render(
      <BuildCard
        option={buildOption({
          affordable: false,
          blockers: ['Ressources insuffisantes'],
          readyInMs: null,
          waitingFor: 'deuterium',
        })}
        onBuild={() => undefined}
      />,
    );
    expect(screen.getByRole('button', { name: /Améliorer Mine de métal/ })).toHaveTextContent(
      'Production deutérium requise',
    );
  });

  it('cache le bouton de recherche quand le laboratoire manque', () => {
    render(
      <TechCard
        option={techOption({
          labOk: false,
          requirements: [{ key: 'lab:1', label: 'Labo 1', met: false, route: 'buildings' }],
        })}
        onResearch={() => undefined}
      />,
    );
    expect(screen.getByText('Temps : — (labo 1 requis)')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Rechercher Technologie Énergie' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Labo 1/)).toBeInTheDocument();
  });

  it('remplace « Rechercher » par « Ajouter à la file » pendant une recherche active', () => {
    const onQueue = (): void => undefined;
    const available = techOption({ blockers: [] });
    const { rerender } = render(
      <TechCard option={available} onResearch={() => undefined} onQueue={onQueue} canQueue={false} />,
    );
    expect(screen.queryByRole('button', { name: 'Ajouter à la file' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rechercher Technologie Énergie' })).toBeInTheDocument();
    rerender(
      <TechCard option={available} onResearch={() => undefined} onQueue={onQueue} canQueue />,
    );
    expect(screen.getByRole('button', { name: 'Ajouter à la file' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Rechercher Technologie Énergie/ }),
    ).not.toBeInTheDocument();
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

  it('affiche les Tokens requis en mention discrète et non en gros bouton', () => {
    render(
      <BuildCard
        option={buildOption({
          affordable: false,
          blockers: ['Ressources insuffisantes'],
          readyInMs: 600_000,
          preorder: {
            available: false,
            tokensCost: 271,
            reason: '271 Tokens requis',
            startInMs: 0,
          },
        })}
        onBuild={() => undefined}
        onProgram={() => undefined}
      />,
    );
    expect(screen.queryByRole('button', { name: /271 Tokens requis/i })).not.toBeInTheDocument();
    expect(screen.getByText('Pré-commande : 271 Tokens requis')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Prêt dans 10 min/ })).toBeDisabled();
  });
});

describe('cartes de chantier', () => {
  it('affiche « Prêt dans » sur le Chantier quand les ressources manquent', () => {
    render(
      <UnitCard
        option={unitOption({
          affordable: false,
          blockers: ['Ressources insuffisantes'],
          readyInMs: 3_600_000,
        })}
        count={1}
        onCount={() => undefined}
        onBuild={() => undefined}
      />,
    );
    const button = screen.getByRole('button', { name: /Construire Chasseur léger/ });
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Prêt dans 1 h 00');
  });

  it('masque stats et quantité d’un vaisseau verrouillé', () => {
    render(
      <UnitCard
        option={unitOption({
          requirementsMet: false,
          requirements: [
            { key: 'r:combustionDrive:2', label: 'Combustion 2', met: false, route: 'research' },
          ],
        })}
        count={1}
        onCount={() => undefined}
        onBuild={() => undefined}
        stats={{ structure: 4_000, shield: 10, attack: 50, cargo: 50, speed: 12_500, fuel: 20 }}
      />,
    );
    expect(screen.queryByLabelText('Quantité de Chasseur léger')).not.toBeInTheDocument();
    expect(screen.queryByText('Structure')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Construire' })).not.toBeInTheDocument();
    expect(screen.getByText(/Combustion 2/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Combustion 2/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fiche de Chasseur léger' })).toBeInTheDocument();
  });

  it('garde la saisie libre et se limite à Construire et Max', () => {
    const onCount = vi.fn();
    const onBuild = vi.fn();
    const { container } = render(
      <UnitCard
        option={unitOption({ maxCount: 42 })}
        count={1}
        onCount={onCount}
        onBuild={onBuild}
      />,
    );
    expect(container.querySelectorAll('button')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '−' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+10' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+100' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Quantité de Chasseur léger'), { target: { value: '7' } });
    expect(onCount).toHaveBeenLastCalledWith(7);
    fireEvent.click(screen.getByRole('button', { name: 'Max' }));
    expect(onCount).toHaveBeenLastCalledWith(42);
    fireEvent.click(screen.getByRole('button', { name: 'Construire Chasseur léger' }));
    expect(onBuild).toHaveBeenCalledTimes(1);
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
    expect(screen.getByText(/5\s000/)).toBeInTheDocument();
    expect(screen.getByText(/\+299\/h/)).toBeInTheDocument();
    expect(screen.getByText('63/159')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /nergie/i })).toBeInTheDocument();
  });

  it('ouvre le détail par source et propose les satellites en déficit', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.buildings.solarPlant = 0;
    planet.buildings.metalMine = 12;
    planet.buildings.crystalMine = 10;
    const navigate = vi.fn();
    render(
      <SessionContext.Provider value={session}>
        <ResourceBar onOpenSettings={() => undefined} navigate={navigate} />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /nergie/i }));
    const dialog = screen.getByRole('dialog', { name: "Détail de l'énergie" });
    expect(within(dialog).getByText('Centrale solaire')).toBeInTheDocument();
    expect(within(dialog).getByText(/Satellites solaires/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Consommation/)).toBeInTheDocument();
    const cta = within(dialog).getByRole('button', { name: /Produire \d+ satellite/ });
    fireEvent.click(cta);
    expect(navigate).toHaveBeenCalledWith(
      'shipyard',
      expect.stringContaining('unit=solarSatellite&count='),
    );
  });
});

describe('actions de file', () => {
  it('garde ⚡ à gauche seulement avec une cellule, Annuler à droite', async () => {
    const withCells = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await withCells.newGame({ seed: 42, empireId: 0 });
    const retention = retentionOf(withCells.getView().world);
    if (retention === null) throw new Error('rétention absente');
    retention.items.boostCell = 3;
    const { unmount } = render(
      <SessionContext.Provider value={withCells}>
        <QueueActions boost={{ target: 'building' }} onCancel={() => undefined} />
      </SessionContext.Provider>,
    );
    expect(screen.getByRole('button', { name: /−30 min/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
    unmount();

    const withoutCells = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await withoutCells.newGame({ seed: 42, empireId: 0 });
    render(
      <SessionContext.Provider value={withoutCells}>
        <QueueActions boost={{ target: 'building' }} onCancel={() => undefined} />
      </SessionContext.Provider>,
    );
    expect(screen.queryByRole('button', { name: /−30 min/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
  });

  it('affiche un statut non cliquable quand aucune action n’est possible', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    render(
      <SessionContext.Provider value={session}>
        <QueueActions status="PRÊT DANS 39 MIN" />
      </SessionContext.Provider>,
    );
    expect(screen.getByText('PRÊT DANS 39 MIN')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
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
    expect(screen.getByText(/Nanite avant la saturation/)).toBeInTheDocument();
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
    expect(screen.getByText(/Déficit d’énergie .* rendement mines : \d+ %/)).toBeInTheDocument();
  });

  const mountDeficit = async (): Promise<LocalGameSession> => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.buildings.solarPlant = 1;
    planet.buildings.metalMine = 12;
    planet.buildings.crystalMine = 10;
    planet.ships.solarSatellite = 0;
    planet.resources = { metal: 10_000_000, crystal: 10_000_000, deuterium: 10_000_000 };
    render(
      <SessionContext.Provider value={session}>
        <Buildings />
      </SessionContext.Provider>,
    );
    return session;
  };
  const card = (id: string): HTMLElement => {
    const element = document.querySelector<HTMLElement>(`article[data-tour="build-${id}"]`);
    if (element === null) throw new Error(`carte ${id} absente`);
    return element;
  };

  it("signale le déficit énergétique en note texte sur les seules cartes qui consomment davantage", async () => {
    await mountDeficit();
    const storage = within(card('metalStorage'));
    expect(storage.queryByRole('button', { name: /satellite/i })).toBeNull();
    expect(storage.queryByText(/Déficit/)).toBeNull();
    const mine = within(card('metalMine'));
    expect(mine.getByText(/⚠ Déficit −\d+ ⚡/)).toBeInTheDocument();
    expect(mine.queryByRole('button', { name: /satellite|Couvrir le déficit/i })).toBeNull();
  });

  it('garde une seule puce « +1 exemplaire » par carte multi et émet copyBuilding', async () => {
    const session = await mountDeficit();
    const spy = vi.spyOn(session, 'command');
    const mine = within(card('metalMine'));
    const one = mine.getByRole('button', { name: 'Construire 1 exemplaire de plus' });
    expect(one).toHaveTextContent('+1 exemplaire');
    expect(mine.queryByRole('button', { name: 'Construire 5 exemplaires de plus' })).toBeNull();
    expect(mine.queryByRole('button', { name: "Construire le maximum d'exemplaires" })).toBeNull();
    expect(mine.queryByRole('button', { name: /Vague|Couvrir le déficit|Formule de/ })).toBeNull();
    expect(card('metalMine').querySelectorAll('button').length).toBeLessThanOrEqual(2);
    fireEvent.click(one);
    await waitFor(() => {
      expect(spy.mock.calls.some(([command]) => command.type === 'copyBuilding')).toBe(true);
    });
  });

  it('aucune note ni CTA satellites sur une carte sans hausse de consommation (fusion, centrale)', async () => {
    await mountDeficit();
    for (const id of ['solarPlant', 'fusionReactor']) {
      const element = document.querySelector<HTMLElement>(`article[data-tour="build-${id}"]`);
      if (element === null) continue;
      expect(within(element).queryByRole('button', { name: /satellite/i })).toBeNull();
    }
    const { container } = render(
      <BuildCard
        option={buildOption({ id: 'fusionReactor', name: 'Réacteur à fusion' })}
        onBuild={() => undefined}
        energyDeficit={0}
        satellitesNeeded={0}
      />,
    );
    expect(within(container).queryByText(/Déficit/)).toBeNull();
    expect(within(container).queryByRole('button', { name: /satellite/i })).toBeNull();
  });

  it('le filtre Disponibles masque réellement les technologies verrouillées', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    render(
      <SessionContext.Provider value={session}>
        <Research />
      </SessionContext.Provider>,
    );
    expect(screen.queryByText('Réseau de recherche intergalactique')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
    expect(screen.getByText('Réseau de recherche intergalactique')).toBeInTheDocument();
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
    expect(
      screen.getByText(/0 \/ 2 000 combats · 0 \/ 30 000 entrées de journal/),
    ).toBeInTheDocument();
  });
});

describe('flotte', () => {
  it('lit le flux de gauche à droite 1 → 2 → 3 sans bloc Sélection', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    render(
      <SessionContext.Provider value={session}>
        <Fleet navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    expect(screen.getByRole('heading', { name: '1. Composition de la flotte' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '2. Mission et cible' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '3. Résumé et envoi' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sélection' })).not.toBeInTheDocument();
  });

  it('garde l’envoi désactivé sans vaisseau ni cible', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    render(
      <SessionContext.Provider value={session}>
        <Fleet navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    expect(screen.getByRole('button', { name: 'Envoyer la flotte' })).toBeDisabled();
  });

  it('ouvre l’aide des missions avec le bouton !', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    render(
      <SessionContext.Provider value={session}>
        <Fleet navigate={() => undefined} />
      </SessionContext.Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Aide sur les missions' }));
    expect(screen.getByRole('dialog', { name: 'Missions de flotte' })).toBeInTheDocument();
    expect(screen.getByText(/satellites solaires et les crawlers/i)).toBeInTheDocument();
  });

  it('distingue une flotte absente d’un vrai premier vaisseau', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    const colonie = structuredClone(planet);
    colonie.id = 9999;
    colonie.name = 'Colonie test';
    colonie.coord = { galaxy: 1, system: 2, position: 3 };
    colonie.ships = { ...colonie.ships, lightFighter: 1 };
    view.world.planets.push(colonie);

    render(
      <SessionContext.Provider value={session}>
        <Fleet navigate={() => undefined} />
      </SessionContext.Provider>,
    );

    expect(screen.getByText('Aucun vaisseau disponible ici')).toBeInTheDocument();
    expect(
      screen.getByText(/Vos vaisseaux sont en mission ou sur une autre planète/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Construire mon premier vaisseau')).not.toBeInTheDocument();
  });
});

describe('polish des écrans verrouillés et du rituel', () => {
  it('garde les boutons Réclamer non dorés tant que l’ordre est incomplet', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    await session.advanceBy(86_400_000);
    render(
      <SessionContext.Provider value={session}>
        <Ritual />
      </SessionContext.Provider>,
    );
    const buttons = screen.getAllByRole('button', { name: 'Réclamer' });
    const locked = buttons.filter((button) => button.hasAttribute('disabled'));
    expect(locked.length).toBeGreaterThan(0);
    for (const button of locked) expect(button).not.toHaveClass('btn--primary');
  });

  it('accorde l’écran verrouillé et renvoie la Lune vers Bâtiments sans chantier', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const { unmount } = render(
      <SessionContext.Provider value={session}>
        <LockedScreen route="moon" navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    expect(
      screen.getByRole('heading', { name: 'L’écran Lune est verrouillé' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/remplir dans l’écran Bâtiments/)).toBeInTheDocument();
    unmount();
    render(
      <SessionContext.Provider value={session}>
        <Moon navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    expect(screen.getByRole('button', { name: 'Composer une flotte' })).toBeInTheDocument();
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
    expect(navigate).toHaveBeenCalledWith('help');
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

  it('masque le Centre de contrôle sur #/help et garde l’annulation bâtiment dans le panneau droit', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.resources.metal = 1_000_000;
    planet.resources.crystal = 1_000_000;
    await session.command({ type: 'enqueueBuilding', planetId: planet.id, buildingId: 'metalMine' });

    const { unmount } = render(
      <SessionContext.Provider value={session}>
        <Shell route="help" navigate={() => undefined}>
          <p>Aide</p>
        </Shell>
      </SessionContext.Provider>,
    );
    expect(screen.queryByLabelText('Centre de contrôle')).not.toBeInTheDocument();
    unmount();

    render(
      <SessionContext.Provider value={session}>
        <Shell route="buildings" navigate={() => undefined}>
          <Buildings />
        </Shell>
      </SessionContext.Provider>,
    );
    const aside = screen.getByLabelText('Centre de contrôle');
    expect(within(aside).getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(within(main).queryByRole('heading', { name: 'File de construction' })).not.toBeInTheDocument();
  });
});

describe('glossaire thématique et objectif épinglé', () => {
  it('regroupe les 43 termes par thèmes et filtre par thème + recherche', () => {
    render(<GlossaryList />);
    expect(screen.getByText(`${GLOSSARY.length} / ${GLOSSARY.length} termes`)).toBeInTheDocument();
    for (const theme of GLOSSARY_THEMES) {
      expect(screen.getByRole('heading', { level: 3, name: theme.label })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: /Combat & Lune/ }));
    expect(screen.getByText('Lune')).toBeInTheDocument();
    expect(screen.queryByText('Métal')).not.toBeInTheDocument();
  });

  it('affiche le widget d’objectif épinglé dans le header et le désépingle en 1 clic', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    savePinnedGoal(null, 42, 0, 'building:llmCore');
    render(
      <SessionContext.Provider value={session}>
        <ResourceBar onOpenSettings={() => undefined} />
      </SessionContext.Provider>,
    );
    const trigger = screen.getByRole('button', { name: /Large Language Model/ });
    expect(trigger).toHaveTextContent('0/3');
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Objectif Large Language Model' })).toBeInTheDocument();
    expect(screen.getByText(/Prochaine étape : Laboratoire de recherche/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Désépingler l’objectif' }));
    expect(screen.queryByRole('button', { name: /Large Language Model/ })).not.toBeInTheDocument();
  });
});

describe('popup de nouveautés', () => {
  async function fakeSession(
    overrides: { changelogSeen?: string | null; changelogEligible?: boolean } = {},
  ) {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    Object.defineProperty(session, 'changelogSeen', {
      configurable: true,
      value: overrides.changelogSeen ?? null,
    });
    Object.defineProperty(session, 'changelogEligible', {
      configurable: true,
      value: overrides.changelogEligible ?? true,
    });
    const mark = vi.fn(() => Promise.resolve());
    session.markChangelogSeen = mark;
    return { session, mark };
  }

  it('s’affiche sur un monde éligible et mémorise la fermeture par la croix', async () => {
    const { session, mark } = await fakeSession();
    render(
      <SessionContext.Provider value={session}>
        <ChangelogGate />
      </SessionContext.Provider>,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    await waitFor(() => {
      expect(mark).toHaveBeenCalledWith(LATEST_CHANGELOG.version);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ne s’affiche ni sur un nouveau monde ni sur une version déjà lue', async () => {
    for (const overrides of [
      { changelogEligible: false },
      { changelogSeen: LATEST_CHANGELOG.version },
    ]) {
      const { session } = await fakeSession(overrides);
      const { unmount } = render(
        <SessionContext.Provider value={session}>
          <ChangelogGate />
        </SessionContext.Provider>,
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      unmount();
    }
  });
});

describe('récap de mission', () => {
  function report(id: number, returnedAt: number | null, overrides: Record<string, unknown> = {}) {
    return {
      id,
      at: 0,
      empireId: 0,
      fleetId: id,
      mission: 'attack',
      originPlanetId: 1,
      targetCoord: { galaxy: 1, system: 2, position: 3 },
      outcome: returnedAt === null ? 'success' : 'success',
      title: 'Attaque',
      text: 'Combat terminé.',
      resources: { metal: 4_000, crystal: 2_000, deuterium: 0 },
      shipsLost: {},
      shipsGained: {},
      returnedAt,
      shipsReturned: returnedAt === null ? 0 : 7,
      lootCredited: returnedAt === null ? { metal: 0, crystal: 0, deuterium: 0 } : { metal: 3_000, crystal: 1_500, deuterium: 0 },
      overflowLost: { metal: 0, crystal: 0, deuterium: 0 },
      ...overrides,
    };
  }

  async function sessionWithReturns(reports: ReturnType<typeof report>[]) {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    session.getView().world.missionReports.push(...(reports as never[]));
    return session;
  }

  it('regroupe les retours postérieurs à la dernière vue et ouvre le rapport', async () => {
    window.localStorage.setItem('hs-tutorial-skip', '1');
    window.localStorage.setItem('hs-mission-recap-42-0', '500');
    const session = await sessionWithReturns([report(11, 1_000), report(12, 2_000)]);
    const navigate = vi.fn();
    render(
      <SessionContext.Provider value={session}>
        <MissionRecapGate navigate={navigate as never} />
      </SessionContext.Provider>,
    );
    expect(screen.getByRole('dialog', { name: /2 flottes/ })).toBeInTheDocument();
    expect(screen.getByText('Vaisseaux rentrés')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Voir le rapport' })[0]!);
    expect(navigate).toHaveBeenCalledWith('reports', 'tab=missions&report=11');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('hs-mission-recap-42-0')).toBe('2000');
  });

  it('première visite : ignore l’historique et pose l’ancre', async () => {
    window.localStorage.setItem('hs-tutorial-skip', '1');
    window.localStorage.removeItem('hs-mission-recap-42-0');
    const session = await sessionWithReturns([report(21, 1_000)]);
    render(
      <SessionContext.Provider value={session}>
        <MissionRecapGate navigate={vi.fn() as never} />
      </SessionContext.Provider>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('hs-mission-recap-42-0')).toBe('1000');
  });

  it('affiche la ligne de retour et le badge Rentrée dans Rapports', async () => {
    const session = await sessionWithReturns([report(41, 1_000)]);
    render(
      <SessionContext.Provider value={session}>
        <Reports navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Missions' }));
    expect(screen.getByText('Rentrée')).toBeInTheDocument();
    expect(screen.getByText(/butin crédité/)).toBeInTheDocument();
    expect(screen.getByText(/7 vaisseau\(x\) rentré/)).toBeInTheDocument();
  });

  it('transport livré : aucun faux « stockage plein »', async () => {
    window.localStorage.setItem('hs-tutorial-skip', '1');
    window.localStorage.setItem('hs-mission-recap-42-0', '500');
    const session = await sessionWithReturns([
      report(51, 1_000, {
        mission: 'transport',
        resources: { metal: 3_000_000, crystal: 1_000_000, deuterium: 0 },
        lootCredited: { metal: 0, crystal: 0, deuterium: 0 },
        overflowLost: { metal: 0, crystal: 0, deuterium: 0 },
        shipsReturned: 5,
      }),
    ]);
    render(
      <SessionContext.Provider value={session}>
        <MissionRecapGate navigate={vi.fn() as never} />
      </SessionContext.Provider>,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText(/Stockage plein/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Débordement de stockage/)).not.toBeInTheDocument();
  });

  it('flotte détruite : copie dédiée et badge unique', async () => {
    window.localStorage.setItem('hs-tutorial-skip', '1');
    window.localStorage.setItem('hs-mission-recap-42-0', '500');
    const session = await sessionWithReturns([
      report(61, 1_000, {
        outcome: 'destroyed',
        shipsReturned: 0,
        lootCredited: { metal: 0, crystal: 0, deuterium: 0 },
      }),
    ]);
    const { unmount } = render(
      <SessionContext.Provider value={session}>
        <MissionRecapGate navigate={vi.fn() as never} />
      </SessionContext.Provider>,
    );
    expect(screen.getByText(/Votre flotte a été détruite en mission/i)).toBeInTheDocument();
    expect(screen.queryByText(/retour est gratuit/)).not.toBeInTheDocument();
    expect(screen.getByText(/^Détruite /)).toBeInTheDocument();
    unmount();

    render(
      <SessionContext.Provider value={session}>
        <Reports navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Missions' }));
    expect(screen.getAllByText('Détruite')).toHaveLength(1);
    expect(screen.queryByText('Rentrée')).not.toBeInTheDocument();
  });

  it('réagit au hashchange quand on est déjà sur Rapports', async () => {
    window.history.replaceState(null, '', '#/reports');
    const session = await sessionWithReturns([report(71, 1_000), report(72, 2_000)]);
    render(
      <SessionContext.Provider value={session}>
        <Reports navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    expect(screen.getByRole('tab', { name: 'Combats' })).toHaveAttribute('aria-selected', 'true');
    window.location.hash = '#/reports?tab=missions&report=72';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Missions' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });
    expect(document.getElementById('report-72')).toBeInTheDocument();
    window.history.replaceState(null, '', '#/reports');
  });

  it('jamais pendant le tutoriel, même avec une ancre ancienne', async () => {
    window.localStorage.removeItem('hs-tutorial-skip');
    window.localStorage.setItem('hs-mission-recap-42-0', '500');
    const session = await sessionWithReturns([report(31, 1_000)]);
    render(
      <SessionContext.Provider value={session}>
        <MissionRecapGate navigate={vi.fn() as never} />
      </SessionContext.Provider>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    window.localStorage.setItem('hs-tutorial-skip', '1');
  });
});

describe('ScreenHead', () => {
  it('rend l’eyebrow, le titre et le sous-titre', () => {
    render(
      <ScreenHead
        eyebrow="Héritage Stellaire"
        title="Bâtiments"
        subtitle="Planète · 12/25 champs"
      />,
    );
    expect(screen.getByText('Héritage Stellaire')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bâtiments' })).toBeInTheDocument();
    expect(screen.getByText('Planète · 12/25 champs')).toBeInTheDocument();
  });

  it('porte la classe du hero demandé', () => {
    render(<ScreenHead hero="buildings" title="Bâtiments" />);
    expect(document.querySelector('.screen-head')).toHaveClass('screen-hero--buildings');
  });

  it('rend les actions fournies dans screen-head__actions', () => {
    render(
      <ScreenHead
        title="Bâtiments"
        actions={
          <button type="button" className="btn">
            Filtrer
          </button>
        }
      />,
    );
    const actions = document.querySelector('.screen-head__actions');
    expect(actions).not.toBeNull();
    expect(within(actions as HTMLElement).getByRole('button', { name: 'Filtrer' })).toBeInTheDocument();
  });

  it('réserve la ligne eyebrow même sans eyebrow', () => {
    render(<ScreenHead title="Rapports" />);
    expect(document.querySelector('.screen-head__eyebrow')).not.toBeNull();
  });

  it('rend les onglets dans screen-head__tabs', () => {
    render(<ScreenHead title="Rapports" tabs={<div>Onglets</div>} />);
    const tabs = document.querySelector('.screen-head__tabs');
    expect(tabs).not.toBeNull();
    expect(within(tabs as HTMLElement).getByText('Onglets')).toBeInTheDocument();
  });
});

describe('lot C — entête, alertes et tableau de bord', () => {
  it('affiche une horloge de jeu unique dans l’entête', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const { container } = render(
      <SessionContext.Provider value={session}>
        <ResourceBar onOpenSettings={() => undefined} />
      </SessionContext.Provider>,
    );
    const clock = container.querySelector('.game-clock');
    expect(clock).not.toBeNull();
    expect(clock?.textContent).toBe(formatGameDate(view.world.nowMs));
    expect(clock?.getAttribute('title')).toContain('Heure de jeu');
  });

  it('ouvre le popover d’alertes, ferme à Échap et rend le focus au badge', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.buildings.solarPlant = 0;
    planet.buildings.metalMine = 12;
    planet.buildings.crystalMine = 10;
    await session.command({ type: 'selectPlanet', planetId: planet.id });

    render(
      <SessionContext.Provider value={session}>
        <ResourceBar onOpenSettings={() => undefined} navigate={vi.fn()} />
      </SessionContext.Provider>,
    );

    const badge = screen.getByRole('button', { name: /alerte/i });
    expect(badge.getAttribute('aria-label')).toBeTruthy();
    fireEvent.click(badge);
    const dialog = screen.getByRole('dialog', { name: 'Alertes' });
    expect(within(dialog).getAllByRole('button').length).toBeGreaterThan(0);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Alertes' })).not.toBeInTheDocument();
    expect(badge).toHaveFocus();
  });

  it('groupe les planètes par système, place la lune après sa planète et propose la colonisation', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const base = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (base === undefined) throw new Error('planète absente');

    const colonie = structuredClone(base);
    colonie.id = 9999;
    colonie.name = 'Colonie test';
    colonie.coord = { galaxy: 1, system: 2, position: 3 };
    colonie.isMoon = false;
    colonie.ships = { ...colonie.ships, colonyShip: 0 };
    view.world.planets.push(colonie);

    const lune = structuredClone(base);
    lune.id = 9998;
    lune.name = 'Lune test';
    lune.isMoon = true;
    lune.coord = { ...base.coord };
    lune.ships = { ...lune.ships, colonyShip: 0 };
    view.world.planets.push(lune);

    const navigate = vi.fn();
    const { container, unmount } = render(
      <SessionContext.Provider value={session}>
        <PlanetSelector navigate={navigate} />
      </SessionContext.Provider>,
    );
    const groups = container.querySelectorAll('optgroup');
    expect(groups).toHaveLength(2);
    const baseGroup = container.querySelector(
      `optgroup[label="Système ${base.coord.galaxy}:${base.coord.system}"]`,
    );
    expect(baseGroup).not.toBeNull();
    expect(within(baseGroup as HTMLElement).getAllByRole('option')).toHaveLength(2);
    expect(within(baseGroup as HTMLElement).getByRole('option', { name: /Lune test.*\(lune\)/ })).toBeInTheDocument();
    unmount();

    colonie.ships = { ...colonie.ships, colonyShip: 1 };
    const second = render(
      <SessionContext.Provider value={session}>
        <PlanetSelector navigate={navigate} />
      </SessionContext.Provider>,
    );
    const colonize = screen.getByRole('option', { name: 'Coloniser un système…' });
    expect(colonize).toBeInTheDocument();
    const select = second.container.querySelector('select');
    expect(select).not.toBeNull();
    fireEvent.change(select as HTMLSelectElement, { target: { value: 'colonize' } });
    expect(window.location.hash).toBe('#/galaxy?filter=colonize');
    expect(navigate).toHaveBeenCalledWith('galaxy', 'filter=colonize');
    second.unmount();

    colonie.ships = { ...colonie.ships, colonyShip: 0 };
    render(
      <SessionContext.Provider value={session}>
        <PlanetSelector navigate={navigate} />
      </SessionContext.Provider>,
    );
    expect(screen.queryByRole('option', { name: 'Coloniser un système…' })).not.toBeInTheDocument();
  });

  it('affiche trois bandes nommées et au plus trois lignes dans la première', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    render(
      <SessionContext.Provider value={session}>
        <Today navigate={vi.fn()} />
      </SessionContext.Provider>,
    );

    for (const name of ['À faire maintenant', 'En cours', 'En attente']) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    }
    const todo = screen.getByRole('heading', { name: 'À faire maintenant' }).closest('.dash-band');
    expect(todo).not.toBeNull();
    expect(todo?.querySelectorAll('.dash-band__row').length).toBeLessThanOrEqual(3);
  });
});

describe('lot D — diplomatie, radar et alertes', () => {
  it('verrouille la diplomatie sans comptoir et la débloque avec diplomaticOutpost = 1', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    expect(routeLock(view, 'diplomacy').locked).toBe(true);

    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.buildings.diplomaticOutpost = 1;
    expect(routeLock(view, 'diplomacy').locked).toBe(false);
  });

  it('liste les trois conditions sur l’écran Diplomatie verrouillé', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    render(
      <SessionContext.Provider value={session}>
        <LockedScreen route="diplomacy" navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    expect(
      screen.getByRole('heading', { name: 'L’écran Diplomatie est verrouillé' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/10 jours/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Diplomatie artificielle/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Comptoir/).length).toBeGreaterThan(0);
  });

  it('affiche la portée du radar selon le niveau construit', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    const empire = view.world.empires[view.playerEmpireId];
    if (planet === undefined || empire === undefined) throw new Error('empire absent');
    planet.defenses.radar = 3;
    planet.buildings.shipyard = 4;
    planet.resources = { metal: 500_000_000, crystal: 500_000_000, deuterium: 500_000_000 };
    empire.research.espionageTechnology = 4;

    render(
      <SessionContext.Provider value={session}>
        <Shipyard navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Défenses' }));
    expect(screen.getByText(/Portée : détecte les raids IA à 3 systèmes/)).toBeInTheDocument();
    expect(screen.getByText(/niveau construit/)).toBeInTheDocument();
  });

  it('ne montre aucun raid sans radar, puis la ligne avec un radar de niveau 3', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const target = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    const foreign = view.world.planets.find((item) => item.ownerId !== view.playerEmpireId);
    if (target === undefined || foreign === undefined) throw new Error('planètes absentes');
    target.coord = { galaxy: 1, system: 10, position: 4 };
    foreign.coord = { galaxy: 1, system: 7, position: 5 };
    target.defenses.radar = 0;
    target.buildings.solarPlant = 20;
    target.resources = { metal: 0, crystal: 0, deuterium: 0 };
    view.world.fleets.push({
      id: 9001,
      ownerId: foreign.ownerId,
      originPlanetId: foreign.id,
      targetPlanetId: target.id,
      mission: 'attack',
      status: 'outbound',
      arriveAt: view.world.nowMs + 60_000,
    } as never);

    const first = render(
      <SessionContext.Provider value={session}>
        <ResourceBar onOpenSettings={() => undefined} navigate={vi.fn()} />
      </SessionContext.Provider>,
    );
    expect(screen.queryByRole('button', { name: /alerte/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Attaque de/)).not.toBeInTheDocument();
    first.unmount();

    target.defenses.radar = 3;
    render(
      <SessionContext.Provider value={session}>
        <ResourceBar onOpenSettings={() => undefined} navigate={vi.fn()} />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /alerte/i }));
    const dialog = screen.getByRole('dialog', { name: 'Alertes' });
    expect(within(dialog).getByText(/Attaque de .* vers .* impact dans/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Flotte' })).toBeInTheDocument();
  });

  it('garde exactement une alerte de stockage et une alerte d’énergie en déficit', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.resources = { metal: 1_000_000_000_000, crystal: 1_000_000_000_000, deuterium: 1_000_000_000_000 };
    planet.buildings.solarPlant = 0;
    planet.buildings.fusionReactor = 0;
    planet.buildings.metalMine = 12;
    planet.buildings.crystalMine = 10;

    const previews = session.getPreviews();
    expect(previews.fill.metal).toBeGreaterThanOrEqual(0.999);
    expect(previews.energy.ratio).toBeLessThan(1);
    const alerts = buildAlerts(view, previews);
    expect(alerts.filter((alert) => alert.id === 'storage')).toHaveLength(1);
    expect(alerts.filter((alert) => alert.id === 'energy')).toHaveLength(1);
    expect(alerts.filter((alert) => alert.id === 'raid')).toHaveLength(0);
    expect(alerts).toHaveLength(2);
  });
});

describe('lot E — récap de combat', () => {
  it('montre le résumé avant la 3D et ne charge pas la scène sans clic', async () => {
    window.localStorage.setItem('hs-tutorial-skip', '1');
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const player = view.world.empires[view.playerEmpireId]!;
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId)!;
    const defenderId = Object.values(view.world.empires).find(
      (empire) => empire.id !== player.id,
    )!.id;
    const empty = {} as never;
    view.world.combats.push({
      id: 9_001,
      at: view.world.nowMs,
      seed: 7,
      attackerId: player.id,
      defenderId,
      planetId: planet.id,
      winner: 'attacker',
      rounds: 3,
      attackerShipsBefore: { lightFighter: 10 } as never,
      defenderShipsBefore: empty,
      defenderDefensesBefore: empty,
      attackerResearch: player.research,
      defenderResearch: player.research,
      attackerShipLosses: { lightFighter: 2 } as never,
      defenderShipLosses: empty,
      defenderDefenseLosses: empty,
      debris: { metal: 12_000, crystal: 4_000 },
      loot: { metal: 3_000_000, crystal: 1_000_000, deuterium: 0 },
      lootCredited: { metal: 2_000_000, crystal: 1_000_000, deuterium: 0 },
    } as never);
    view.world.combatJournals.push({
      combatId: 9_001,
      at: view.world.nowMs,
      journal: {
        version: 1,
        events: [
          {
            round: 1,
            side: 'attacker',
            shooter: 'lightFighter',
            target: 'lightFighter',
            attack: 100_000,
            shieldAbsorbed: 10_000,
            hullDamage: 50_000,
            killed: true,
            exploded: true,
            rapid: false,
          },
        ] as never,
        truncated: false,
        totalShots: 1,
        rounds: 3,
        winner: 'attacker',
        attackerShipsBefore: { lightFighter: 10 } as never,
        defenderShipsBefore: empty,
        defenderDefensesBefore: empty,
        defensesRebuilt: empty,
      },
    });

    render(
      <SessionContext.Provider value={session}>
        <Reports navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Combats' }));
    fireEvent.click(screen.getByRole('button', { name: 'Détail' }));

    const summary = screen.getByRole('region', { name: 'Résumé du combat' });
    expect(within(summary).getByText('Issue')).toBeInTheDocument();
    expect(within(summary).getByText(/3 rounds · 1 tirs/)).toBeInTheDocument();
    expect(within(summary).getByText('Pertes attaquant')).toBeInTheDocument();
    expect(within(summary).getByText('2 vaisseaux')).toBeInTheDocument();
    expect(within(summary).getByText('Butin')).toBeInTheDocument();
    expect(within(summary).getByText('Débris')).toBeInTheDocument();
    expect(within(summary).getByText('Lune')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revoir en 3D' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(document.querySelector('canvas[data-viewport3d="combat"]')).toBeNull();
  });
});
