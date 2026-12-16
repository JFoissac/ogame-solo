import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { BuildingCard } from '../src/components/BuildingCard.tsx';
import { MicroModulesBar } from '../src/components/MicroModulesBar.tsx';
import { TechCard, UnitCard } from '../src/components/ui.tsx';
import { SessionContext } from '../src/gameContext.ts';
import { Buildings } from '../src/screens/Buildings.tsx';
import { Research } from '../src/screens/Research.tsx';
import { Shipyard } from '../src/screens/Shipyard.tsx';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import type { BuildOption, TechOption, UnitOption } from '../src/session/types.ts';

const WALL = 1_700_000_000_000;

async function newSession(): Promise<LocalGameSession> {
  const session = new LocalGameSession({
    store: new MemorySaveStore(),
    now: () => WALL,
    autosave: false,
  });
  await session.newGame({ seed: 42, empireId: 0 });
  return session;
}

/**
 * Compte les blocs d'information distincts d'une carte (hors boutons, champs
 * de saisie et conteneurs de mise en page).
 */
function countCardInfos(card: HTMLElement): number {
  const infoSelectors = [
    '.illustration',
    'h3',
    '.hs-bcard__badge',
    '.badge',
    '.hs-bcard__stats',
    '.hs-bcard__energy',
    '.card__effect',
    '.card__stats-line',
    '.cost',
    '.hs-bcard__time',
    '.card__meta',
    '.hs-bcard__progress',
    '.card__queue',
    '.hs-bcard__note',
    '.hs-bcard__stopped',
    '.card__blocked',
    '.card__preorder-note',
    '.reqs',
  ];
  return infoSelectors.reduce(
    (total, selector) => total + card.querySelectorAll(selector).length,
    0,
  );
}

function expectCardBudget(card: HTMLElement): void {
  const label = card.textContent?.slice(0, 80) ?? 'carte';
  expect(card.querySelectorAll('button').length, `${label} : boutons`).toBeLessThanOrEqual(2);
  expect(countCardInfos(card), `${label} : infos`).toBeLessThanOrEqual(10);
}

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
      energyDelta: 36,
      tone: 'good',
    },
    readyInMs: 0,
    waitingFor: null,
    lockDepth: 0,
    preorder: null,
    ...overrides,
  };
}

function multiView(overrides: Partial<NonNullable<BuildOption['multi']>> = {}): NonNullable<BuildOption['multi']> {
  return {
    count: 3,
    max: 15,
    pending: 0,
    nextNumber: 4,
    copyCost: { metal: 60_000, crystal: 15_000, deuterium: 0 },
    copyMax: 2,
    copyReason: null,
    modernize: {
      exemplar: 1,
      level: 2,
      targetLevel: 3,
      cost: { metal: 90_000, crystal: 22_000, deuterium: 0 },
      durationMs: 60_000,
      affordable: true,
      reason: null,
    },
    stopped: null,
    minLevel: 2,
    maxLevel: 4,
    productionPerHour: 450,
    marginalPerHour: 120,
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
    blockers: [],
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

const stats = { structure: 4_000, shield: 10, attack: 50, cargo: 50, speed: 12_500, fuel: 20 };

describe('budget des cartes — écrans complets', () => {
  it('Bâtiments : ≤ 2 boutons et ≤ 10 infos sur chaque carte, tous états visibles', async () => {
    const session = await newSession();
    const { container } = render(
      <SessionContext.Provider value={session}>
        <Buildings />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
    const cards = Array.from(container.querySelectorAll<HTMLElement>('article'));
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) expectCardBudget(card);
    expect(container.querySelector('.hs-bcard__slots')).toBeNull();
    expect(container.querySelector('.hs-bcard__copies')).toBeNull();
    expect(screen.queryAllByRole('button', { name: /Vague|Couvrir le déficit/ })).toHaveLength(0);
  });

  it('Recherche : ≤ 2 boutons et ≤ 10 infos sur chaque carte, verrouillées comprises', async () => {
    const session = await newSession();
    const { container } = render(
      <SessionContext.Provider value={session}>
        <Research />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
    const cards = Array.from(container.querySelectorAll<HTMLElement>('article'));
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) expectCardBudget(card);
  });

  it('Chantier : ≤ 2 boutons et ≤ 10 infos pour les vaisseaux et les défenses', async () => {
    const session = await newSession();
    const { container } = render(
      <SessionContext.Provider value={session}>
        <Shipyard />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
    const ships = Array.from(container.querySelectorAll<HTMLElement>('article'));
    expect(ships.length).toBeGreaterThan(0);
    for (const card of ships) expectCardBudget(card);

    fireEvent.click(screen.getByRole('tab', { name: 'Défenses' }));
    const defenses = Array.from(container.querySelectorAll<HTMLElement>('article'));
    expect(defenses.length).toBeGreaterThan(0);
    for (const card of defenses) expectCardBudget(card);
  });
});

describe('budget des cartes — états et micro-optimisations', () => {
  it('BuildingCard tient le budget dans tous ses états', () => {
    const locked = buildOption({
      requirementsMet: false,
      requirements: [
        { key: 'b:shipyard:2', label: 'Chantier 2', met: false, route: 'buildings' },
      ],
    });
    const cases: { name: string; element: ReactElement }[] = [
      {
        name: 'unique disponible',
        element: <BuildingCard option={buildOption()} onBuild={() => undefined} />,
      },
      {
        name: 'unique verrouillé',
        element: <BuildingCard option={locked} onBuild={() => undefined} />,
      },
      {
        name: 'multi disponible',
        element: (
          <BuildingCard
            option={buildOption({ multi: multiView() })}
            onBuild={() => undefined}
            onCopy={() => undefined}
            onModernize={() => undefined}
          />
        ),
      },
      {
        name: 'multi verrouillé',
        element: (
          <BuildingCard
            option={buildOption({ ...locked, multi: multiView() })}
            onBuild={() => undefined}
            onCopy={() => undefined}
            onModernize={() => undefined}
          />
        ),
      },
      {
        name: 'multi en file',
        element: (
          <BuildingCard
            option={buildOption({ multi: multiView() })}
            onBuild={() => undefined}
            onCopy={() => undefined}
            onModernize={() => undefined}
            queue={{ value: 0.5, remainingMs: 30_000, count: 2, mode: 'modernize' }}
          />
        ),
      },
      {
        name: 'unique en déficit énergie',
        element: (
          <BuildingCard
            option={buildOption()}
            onBuild={() => undefined}
            energyDeficit={36}
            satellitesNeeded={2}
            onSatellites={() => undefined}
          />
        ),
      },
      {
        name: 'multi avec exemplaire arrêté',
        element: (
          <BuildingCard
            option={buildOption({ multi: multiView({ stopped: 1 }) })}
            onBuild={() => undefined}
            onCopy={() => undefined}
            onModernize={() => undefined}
          />
        ),
      },
      {
        name: 'pré-commande disponible',
        element: (
          <BuildingCard
            option={buildOption({
              affordable: false,
              blockers: ['Ressources insuffisantes'],
              preorder: { available: true, tokensCost: 50, reason: null, startInMs: 0 },
              multi: multiView(),
            })}
            onBuild={() => undefined}
            onProgram={() => undefined}
            onCopy={() => undefined}
            onModernize={() => undefined}
          />
        ),
      },
      {
        name: 'pré-commande indisponible',
        element: (
          <BuildingCard
            option={buildOption({
              affordable: false,
              blockers: ['Ressources insuffisantes'],
              readyInMs: 60_000,
              preorder: { available: false, tokensCost: 271, reason: '271 Tokens requis', startInMs: 0 },
            })}
            onBuild={() => undefined}
            onProgram={() => undefined}
          />
        ),
      },
    ];
    for (const item of cases) {
      const { container, unmount } = render(item.element);
      const card = container.querySelector<HTMLElement>('article');
      expect(card, item.name).not.toBeNull();
      if (card !== null) {
        expect(card.querySelectorAll('button').length, item.name).toBeLessThanOrEqual(2);
        expect(countCardInfos(card), item.name).toBeLessThanOrEqual(10);
      }
      unmount();
    }
  });

  it('TechCard tient le budget dans tous ses états', () => {
    const locked = techOption({
      labOk: false,
      requirements: [{ key: 'lab:1', label: 'Labo 1', met: false, route: 'buildings' }],
    });
    const cases: { name: string; element: ReactElement }[] = [
      {
        name: 'disponible',
        element: <TechCard option={techOption()} onResearch={() => undefined} />,
      },
      {
        name: 'verrouillée',
        element: <TechCard option={locked} onResearch={() => undefined} />,
      },
      {
        name: 'en attente',
        element: (
          <TechCard
            option={techOption({
              affordable: false,
              blockers: ['Ressources insuffisantes'],
              readyInMs: 60_000,
            })}
            onResearch={() => undefined}
          />
        ),
      },
      {
        name: 'file active',
        element: (
          <TechCard
            option={techOption()}
            onResearch={() => undefined}
            onQueue={() => undefined}
            canQueue
          />
        ),
      },
      {
        name: 'en cours',
        element: (
          <TechCard
            option={techOption()}
            onResearch={() => undefined}
            queue={{ value: 0.4, remainingMs: 100_000, count: 3 }}
          />
        ),
      },
    ];
    for (const item of cases) {
      const { container, unmount } = render(item.element);
      const card = container.querySelector<HTMLElement>('article');
      expect(card, item.name).not.toBeNull();
      if (card !== null) {
        expect(card.querySelectorAll('button').length, item.name).toBeLessThanOrEqual(2);
        expect(countCardInfos(card), item.name).toBeLessThanOrEqual(10);
      }
      unmount();
    }
  });

  it('UnitCard tient le budget dans tous ses états', () => {
    const locked = unitOption({
      requirementsMet: false,
      requirements: [
        { key: 'r:combustionDrive:2', label: 'Combustion 2', met: false, route: 'research' },
      ],
    });
    const cases: { name: string; element: ReactElement }[] = [
      {
        name: 'vaisseau disponible',
        element: (
          <UnitCard
            option={unitOption()}
            count={1}
            onCount={() => undefined}
            onBuild={() => undefined}
            stats={stats}
          />
        ),
      },
      {
        name: 'vaisseau en attente',
        element: (
          <UnitCard
            option={unitOption({
              affordable: false,
              blockers: ['Ressources insuffisantes'],
              readyInMs: 60_000,
            })}
            count={1}
            onCount={() => undefined}
            onBuild={() => undefined}
            stats={stats}
          />
        ),
      },
      {
        name: 'vaisseau verrouillé',
        element: (
          <UnitCard
            option={locked}
            count={1}
            onCount={() => undefined}
            onBuild={() => undefined}
            stats={stats}
          />
        ),
      },
      {
        name: 'vaisseau en file',
        element: (
          <UnitCard
            option={unitOption()}
            count={1}
            onCount={() => undefined}
            onBuild={() => undefined}
            stats={stats}
            queue={{ value: 0.4, remainingMs: 100_000, count: 3 }}
          />
        ),
      },
      {
        name: 'satellite solaire',
        element: (
          <UnitCard
            option={unitOption({ unitId: 'solarSatellite', name: 'Satellite solaire' })}
            count={1}
            onCount={() => undefined}
            onBuild={() => undefined}
            energyPerUnit={25}
          />
        ),
      },
      {
        name: 'radar avec limite',
        element: (
          <UnitCard
            option={unitOption({ unitId: 'radar', name: 'Radar', kind: 'defense' })}
            count={1}
            onCount={() => undefined}
            onBuild={() => undefined}
            note="Portée : 3 systèmes"
            limit={{ label: 'Limite orbitale', owned: 1, max: 3 }}
          />
        ),
      },
    ];
    for (const item of cases) {
      const { container, unmount } = render(item.element);
      const card = container.querySelector<HTMLElement>('article');
      expect(card, item.name).not.toBeNull();
      if (card !== null) {
        expect(card.querySelectorAll('button').length, item.name).toBeLessThanOrEqual(2);
        expect(countCardInfos(card), item.name).toBeLessThanOrEqual(10);
      }
      unmount();
    }
  });

  it('MicroModulesBar à 5/5 n’affiche aucun bouton désactivé', async () => {
    const session = await newSession();
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.resources = { metal: 1_000_000_000, crystal: 1_000_000_000, deuterium: 1_000_000_000 };
    for (const moduleId of ['calibratedDrills', 'crystalLens'] as const) {
      for (let i = 0; i < 5; i += 1) {
        await session.command({ type: 'buyModule', moduleId, planetId: planet.id });
      }
    }
    const { container } = render(
      <SessionContext.Provider value={session}>
        <MicroModulesBar screen="buildings" planetId={planet.id} />
      </SessionContext.Provider>,
    );
    const bar = container.querySelector('.hs-modules-bar');
    expect(bar).not.toBeNull();
    expect(bar?.querySelectorAll('button:disabled')).toHaveLength(0);
    expect(bar?.querySelectorAll('button')).toHaveLength(0);
    expect(bar).toHaveTextContent(/Micro-optimisations au maximum/);
    expect(within(bar as HTMLElement).getByText(/Foreuses calibrées/, { exact: false })).toBeInTheDocument();

    // Un seul module au maximum : le chip max est un statut non cliquable, sans bouton désactivé.
    const partial = await newSession();
    const partialView = partial.getView();
    const partialPlanet = partialView.world.planets.find(
      (item) => item.id === partialView.selectedPlanetId,
    );
    if (partialPlanet === undefined) throw new Error('planète absente');
    partialPlanet.resources = {
      metal: 1_000_000_000,
      crystal: 1_000_000_000,
      deuterium: 1_000_000_000,
    };
    for (let i = 0; i < 5; i += 1) {
      await partial.command({
        type: 'buyModule',
        moduleId: 'calibratedDrills',
        planetId: partialPlanet.id,
      });
    }
    const partialRender = render(
      <SessionContext.Provider value={partial}>
        <MicroModulesBar screen="buildings" planetId={partialPlanet.id} />
      </SessionContext.Provider>,
    );
    const partialBar = partialRender.container.querySelector('.hs-modules-bar');
    expect(partialBar).not.toBeNull();
    expect(partialBar?.querySelector('button.is-maxed')).toBeNull();
    expect(partialBar?.querySelector('.hs-module-chip.is-maxed')?.tagName).toBe('DIV');
    expect(partialBar?.querySelectorAll('button:disabled')).toHaveLength(0);
  });
});
