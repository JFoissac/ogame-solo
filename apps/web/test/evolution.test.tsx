import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BuildingCard } from '../src/components/BuildingCard.tsx';
import { FloatingNumbers, emitFloatingPop } from '../src/components/FloatingNumbers.tsx';
import { MicroModulesBar } from '../src/components/MicroModulesBar.tsx';
import { PlanetaryCore } from '../src/components/PlanetaryCore.tsx';
import { DailyGiftModal } from '../src/components/DailyGiftModal.tsx';
import { SessionContext } from '../src/gameContext.ts';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import { saveTutorial } from '../src/tutorial.ts';
import type { BuildOption } from '../src/session/types.ts';

const WALL = 1_700_000_000_000;

function sampleOption(overrides: Partial<BuildOption> = {}): BuildOption {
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

describe('BuildingCard 4 zones', () => {
  it('masque les ressources à 0, n’affiche pas /h sur l’énergie et n’a qu’un bouton i', () => {
    const { container } = render(<BuildingCard option={sampleOption()} onBuild={() => undefined} />);
    expect(container.querySelectorAll('.cost > span')).toHaveLength(2);
    expect(container.querySelector('[title*="deutérium"]')).toBeNull();
    const energyEl = container.querySelector('.hs-bcard__energy');
    expect(energyEl?.textContent).toContain('⚡');
    expect(energyEl?.textContent).not.toContain('/h');
    expect(screen.getAllByRole('button', { name: 'Formule de Mine de métal' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Détails sur/ })).not.toBeInTheDocument();
  });

  it('affiche la barre de slots cascade pour un bâtiment multi-exemplaires', () => {
    const { container } = render(
      <BuildingCard
        option={sampleOption({
          multi: {
            count: 3,
            max: 15,
            pending: 1,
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
            stopped: 1,
            minLevel: 2,
            maxLevel: 4,
            productionPerHour: 450,
            marginalPerHour: 120,
          },
        })}
        onBuild={() => undefined}
        onCopy={() => undefined}
        onModernize={() => undefined}
      />,
    );
    expect(container.querySelectorAll('.hs-bcard__slot')).toHaveLength(15);
    expect(container.querySelectorAll('.hs-bcard__slot.is-refitting')).toHaveLength(1);
    expect(container.querySelectorAll('.hs-bcard__slot.is-pending')).toHaveLength(1);
    expect(screen.getByText('×3')).toBeInTheDocument();
  });

  it('distingue is-upgraded, is-refitting et is-base via levels et déclenche la vague', () => {
    const onWave = vi.fn();
    const { container } = render(
      <BuildingCard
        option={sampleOption({
          multi: {
            count: 4,
            max: 15,
            pending: 0,
            nextNumber: 5,
            copyCost: { metal: 60_000, crystal: 15_000, deuterium: 0 },
            copyMax: 2,
            copyReason: null,
            modernize: {
              exemplar: 2,
              level: 3,
              targetLevel: 4,
              cost: { metal: 90_000, crystal: 22_000, deuterium: 0 },
              durationMs: 60_000,
              affordable: true,
              reason: null,
            },
            stopped: 1,
            minLevel: 3,
            maxLevel: 4,
            levels: [4, 3, 3, 3],
            queuedModernize: [1, 2, 3],
            wave: {
              count: 2,
              targetLevel: 4,
              cost: { metal: 180_000, crystal: 44_000, deuterium: 0 },
              durationMs: 120_000,
              affordable: true,
              reason: null,
            },
            productionPerHour: 450,
            marginalPerHour: 120,
          },
        })}
        onBuild={() => undefined}
        onCopy={() => undefined}
        onModernize={() => undefined}
        onModernizeWave={onWave}
      />,
    );
    expect(container.querySelectorAll('.hs-bcard__slot.is-upgraded')).toHaveLength(1);
    expect(container.querySelectorAll('.hs-bcard__slot.is-refitting')).toHaveLength(1);
    expect(container.querySelectorAll('.hs-bcard__slot.is-base')).toHaveLength(2);
    const waveBtn = screen.getByRole('button', { name: /Vague ×2/ });
    fireEvent.click(waveBtn);
    expect(onWave).toHaveBeenCalledTimes(1);
  });
});

describe('FloatingNumbers', () => {
  it('affiche les pops émis et borne la file à 24 éléments', () => {
    vi.useFakeTimers();
    const { container } = render(<FloatingNumbers />);
    act(() => {
      for (let i = 0; i < 30; i += 1) {
        emitFloatingPop({ x: 100, y: 100, text: `+${i}`, tone: 'cyan' });
      }
    });
    expect(container.querySelectorAll('.hs-float-pop')).toHaveLength(24);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(container.querySelectorAll('.hs-float-pop')).toHaveLength(0);
    vi.useRealTimers();
  });
});

describe('PlanetaryCore', () => {
  it('affiche le compteur, les entités Z-sorted et déclenche le ping au clic', () => {
    const onClick = vi.fn();
    const { container } = render(
      <PlanetaryCore
        planetName="Astraea"
        coords="1:42:6"
        headlineValue="1 240/h"
        headlineLabel="Production totale planète"
        satellitesCount={9}
        defensesCount={16}
        shipsCount={25}
        activeFleetsCount={2}
        onPlanetClick={onClick}
      />,
    );
    expect(screen.getByText('1 240/h')).toBeInTheDocument();
    expect(screen.getByText('50')).toBeInTheDocument();
    expect(screen.getByText('Astraea [1:42:6]')).toBeInTheDocument();
    const svg = container.querySelector('.hs-core__svg');
    expect(svg).not.toBeNull();
    if (svg !== null) fireEvent.click(svg);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.hs-core__radar')).toBeInTheDocument();
  });
});

describe('DailyGiftModal reveal', () => {
  it('décrypte le signal en 1,4 s avant d’afficher le badge de rareté', async () => {
    vi.useFakeTimers();
    const session = new LocalGameSession({
      store: new MemorySaveStore(),
      now: () => WALL,
      autosave: false,
    });
    await session.newGame({ seed: 1201, empireId: 0 });
    saveTutorial(1201, 0, { step: 0, done: true, skipped: false });

    render(
      <SessionContext.Provider value={session}>
        <DailyGiftModal />
      </SessionContext.Provider>,
    );

    const decrypt = screen.getByRole('button', { name: 'Décrypter le signal' });
    fireEvent.click(decrypt);
    expect(screen.getByText(/Analyse télémétrique/)).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1_450);
    });
    expect(screen.getByText(/STANDARD · Ravitaillement orbital/)).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe('MicroModulesBar', () => {
  it('installe un micro-module en 1 clic sans file d’attente', async () => {
    const session = new LocalGameSession({
      store: new MemorySaveStore(),
      now: () => WALL,
      autosave: false,
    });
    await session.newGame({ seed: 1201, empireId: 0 });
    const planetId = session.getView().selectedPlanetId;

    render(
      <SessionContext.Provider value={session}>
        <MicroModulesBar screen="buildings" planetId={planetId} />
      </SessionContext.Provider>,
    );

    const drillBtn = screen.getByRole('button', { name: /Foreuses calibrées/ });
    expect(drillBtn).toHaveTextContent('0/5');
    await act(async () => {
      fireEvent.click(drillBtn);
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: /Foreuses calibrées/ })).toHaveTextContent('1/5');
  });
});
