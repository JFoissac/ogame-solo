import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { catalog } from '@ogame/data';
import { spawnWorldEventOfKind, type WorldEvent } from '@ogame/sim';
import { WorldEventCard } from '../src/components/WorldEventCard.tsx';
import { SessionContext } from '../src/gameContext.ts';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import { saveTutorial } from '../src/tutorial.ts';
import { Today } from '../src/screens/Today.tsx';
import { Shell } from '../src/components/Shell.tsx';
import { Galaxy } from '../src/screens/Galaxy.tsx';
import { formatResource } from '../src/format.ts';

const WALL = 1_700_000_000_000;
const NOW = 10 * 3_600_000;

function makeEvent(overrides: Partial<WorldEvent> = {}): WorldEvent {
  return {
    id: 'we-1',
    kind: 'wreck',
    createdAtMs: 0,
    expiresAtMs: NOW + 5 * 3_600_000,
    options: [
      { id: 'recover', cost: { metal: 1200, crystal: 800 }, gain: { fragments: 2, relics: 1 } },
      { id: 'leave', isDefault: true, relation: { empireId: 2, delta: 5 } },
    ],
    template: {
      title: 'Épave dérivante',
      description: 'Une épave flotte au large.',
      optionLabels: { recover: 'Récupérer', leave: 'Laisser' },
    },
    resolvedAtMs: null,
    resolvedOptionId: null,
    expired: false,
    site: { galaxy: 1, system: 42, position: 7 },
    ...overrides,
  };
}

const ok = (): Promise<boolean> => Promise.resolve(true);
const RICH ={ metal: 1e9, crystal: 1e9, deuterium: 1e9 };

afterEach(() => {
  localStorage.clear();
  window.location.hash = '';
});

describe('WorldEventCard', () => {
  it('affiche titre, description, options du gabarit, compte à rebours et chiffres', () => {
    render(<WorldEventCard event={makeEvent()} nowMs={NOW} available={RICH} onResolve={ok} />);
    expect(screen.getByText('Épave dérivante')).toBeInTheDocument();
    expect(screen.getByText('Une épave flotte au large.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Récupérer' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Laisser' })).toBeEnabled();
    expect(screen.getByText(/Expire dans 5 h/)).toBeInTheDocument();
    expect(
      screen.getByText(`coût : ${formatResource(1_200_000)} métal · ${formatResource(800_000)} cristal`),
    ).toBeInTheDocument();
    expect(screen.getByText('gain : +2 fragments · +1 relique')).toBeInTheDocument();
    expect(screen.getByText('relation : +5')).toBeInTheDocument();
  });

  it('utilise le texte du LLM quand source = llm, jamais en repli', () => {
    const llm = { title: 'Le Vaisseau fantôme', description: 'Récit rédigé.', optionLabels: { recover: 'Aborder' } };
    const { rerender } = render(
      <WorldEventCard event={makeEvent()} nowMs={NOW} llmText={{ ...llm, source: 'llm' }} onResolve={ok} />,
    );
    expect(screen.getByText('Le Vaisseau fantôme')).toBeInTheDocument();
    expect(screen.getByText('Récit rédigé.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aborder' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Laisser' })).toBeInTheDocument();
    rerender(
      <WorldEventCard event={makeEvent()} nowMs={NOW} llmText={{ ...llm, source: 'fallback' }} onResolve={ok} />,
    );
    expect(screen.getByText('Épave dérivante')).toBeInTheDocument();
    expect(screen.queryByText('Le Vaisseau fantôme')).not.toBeInTheDocument();
  });

  it('un clic (même double) appelle onResolve une seule fois avec le bon optionId', async () => {
    let release: (ok: boolean) => void = () => undefined;
    const onResolve = vi.fn(() => new Promise<boolean>((resolve) => (release = resolve)));
    render(<WorldEventCard event={makeEvent()} nowMs={NOW} available={RICH} onResolve={onResolve} />);
    const button = screen.getByRole('button', { name: 'Laisser' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith('leave');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Récupérer' })).toBeDisabled();
    });
    release(true);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Récupérer' })).toBeEnabled();
    });
  });

  it('option trop chère : bouton désactivé avec une explication', () => {
    render(
      <WorldEventCard
        event={makeEvent()}
        nowMs={NOW}
        available={{ metal: 500_000, crystal: 0, deuterium: 0 }}
        onResolve={ok}
      />,
    );
    const button = screen.getByRole('button', { name: 'Récupérer' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', expect.stringMatching(/Ressources insuffisantes.*métal, cristal/));
    expect(screen.getByRole('button', { name: 'Laisser' })).toBeEnabled();
  });

  it('événement résolu ou expiré : résumé, aucun bouton d’option', () => {
    const { rerender } = render(
      <WorldEventCard
        event={makeEvent({ resolvedAtMs: NOW, resolvedOptionId: 'recover' })}
        nowMs={NOW}
        onResolve={ok}
      />,
    );
    expect(screen.getByText('Résolu : Récupérer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Récupérer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cibler' })).not.toBeInTheDocument();
    rerender(
      <WorldEventCard
        event={makeEvent({ resolvedAtMs: NOW, resolvedOptionId: 'leave', expired: true })}
        nowMs={NOW}
        onResolve={ok}
      />,
    );
    expect(screen.getByText('Expiré : option par défaut appliquée')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Laisser' })).not.toBeInTheDocument();
  });

  it('site, dégâts réels, débris et recycleur pré-rempli', () => {
    const navigate = vi.fn();
    render(
      <WorldEventCard
        event={makeEvent({
          debris: { metal: 3000, crystal: 1500 },
          damage: { ships: { lightFighter: 4 }, building: { id: 'metalMine', exemplar: 1, fromLevel: 5, toLevel: 4 } },
        })}
        nowMs={NOW}
        navigate={navigate}
        onResolve={ok}
      />,
    );
    expect(screen.getByRole('button', { name: '1:42:7' })).toBeInTheDocument();
    expect(screen.getByText(/Vaisseaux détruits : 4 × /)).toBeInTheDocument();
    expect(screen.getByText(/Bâtiment endommagé : .* niv\. 5 → 4/)).toBeInTheDocument();
    expect(
      screen.getByText(
        `Débris estimés : ${formatResource(3_000_000)} métal · ${formatResource(1_500_000)} cristal — à recycler sur place`,
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer un recycleur' }));
    expect(navigate).toHaveBeenCalledWith('fleet');
    expect(window.location.hash).toBe('#/fleet?mission=recycle&galaxy=1&system=42&position=7');
    fireEvent.click(screen.getByRole('button', { name: 'Cibler' }));
    expect(navigate).toHaveBeenLastCalledWith('galaxy');
    expect(window.location.hash).toContain('system=42');
  });
});

async function sessionWithEvent(seed: number): Promise<{ session: LocalGameSession; event: WorldEvent }> {
  const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL, autosave: false });
  await session.newGame({ seed, empireId: 0 });
  saveTutorial(seed, 0, { step: 0, done: true, skipped: false });
  const event = spawnWorldEventOfKind(session.getView().world, catalog, 'refugees');
  if (event === null) throw new Error('événement non créé');
  return { session, event };
}

describe('intégration écrans', () => {
  it('Today : carte visible, commande resolveWorldEvent, puis carte retirée', async () => {
    const { session, event } = await sessionWithEvent(1201);
    const spy = vi.spyOn(session, 'command');
    render(
      <SessionContext.Provider value={session}>
        <Today navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    const card = document.querySelector(`[data-world-event="${event.id}"]`) as HTMLElement;
    expect(card).toBeInTheDocument();
    const option = event.options.find((o) => o.cost === undefined) ?? event.options[0];
    if (option === undefined) throw new Error('aucune option');
    fireEvent.click(within(card).getByRole('button', { name: event.template.optionLabels[option.id] }));
    await waitFor(() => {
      expect(document.querySelector('[data-world-event]')).not.toBeInTheDocument();
    });
    const calls = spy.mock.calls.filter(([command]) => command.type === 'resolveWorldEvent');
    expect(calls).toEqual([[{ type: 'resolveWorldEvent', eventId: event.id, optionId: option.id }]]);
  });

  it('Today : carte masquée pendant le tutoriel', async () => {
    const { session } = await sessionWithEvent(1202);
    localStorage.clear();
    render(
      <SessionContext.Provider value={session}>
        <Today navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    expect(document.querySelector('[data-world-event]')).not.toBeInTheDocument();
  });

  it('Centre de contrôle : section avec titre et « Expire dans »', async () => {
    const { session, event } = await sessionWithEvent(1203);
    const navigate = vi.fn();
    render(
      <SessionContext.Provider value={session}>
        <Shell route="buildings" navigate={navigate}>
          <p>contenu</p>
        </Shell>
      </SessionContext.Provider>,
    );
    const section = document.querySelector('[data-tour="context-world-event"]') as HTMLElement;
    expect(section).toBeInTheDocument();
    expect(within(section).getByText(event.template.title)).toBeInTheDocument();
    expect(within(section).getByText(/Expire dans/)).toBeInTheDocument();
    fireEvent.click(within(section).getByRole('button', { name: 'Voir' }));
    expect(navigate).toHaveBeenCalledWith('today');
  });

  it('Galaxie : un champ de débris du monde figure dans « Sites connus »', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL, autosave: false });
    await session.newGame({ seed: 1204, empireId: 0 });
    session.getView().world.debrisFields.push({ galaxy: 1, system: 77, position: 9, metal: 4000, crystal: 2000 });
    window.location.hash = '#/galaxy?filter=colonize'; // mode 2D : pas de WebGL en test
    render(
      <SessionContext.Provider value={session}>
        <Galaxy navigate={() => undefined} />
      </SessionContext.Provider>,
    );
    const list = document.querySelector('[data-known-sites]') as HTMLElement;
    const row = within(list).getByText('1:77:9').closest('li') as HTMLElement;
    expect(within(row).getByText('Débris')).toBeInTheDocument();
    expect(
      within(row).getByText(`${formatResource(4_000_000)} métal`),
    ).toBeInTheDocument();
    expect(
      within(row).getByText(`${formatResource(2_000_000)} cristal`),
    ).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: 'Recycler' }));
    expect(window.location.hash).toBe('#/fleet?mission=recycle&galaxy=1&system=77&position=9');
  });
});
