import type { JSX } from 'react';
import type { ResearchId } from '@ogame/data';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import { EmptyState, Panel, ProgressBar, TechCard } from '../components/ui.tsx';
import { formatDurationPrecise } from '../format.ts';
import { researchName } from '../labels.ts';
import { tutorialAssistActive } from '../tutorial.ts';

const GROUPS: { title: string; ids: ResearchId[] }[] = [
  {
    title: 'Économie',
    ids: ['energyTechnology', 'plasmaTechnology', 'astrophysics'],
  },
  {
    title: 'Combat',
    ids: ['laserTechnology', 'ionTechnology', 'weaponsTechnology', 'shieldingTechnology', 'armourTechnology'],
  },
  {
    title: 'Expansion et propulsion',
    ids: [
      'espionageTechnology',
      'computerTechnology',
      'combustionDrive',
      'impulseDrive',
      'hyperspaceDrive',
      'hyperspaceTechnology',
      'intergalacticResearchNetwork',
      'gravitonTechnology',
    ],
  },
];

export function Research(): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const empire = view.world.empires[view.playerEmpireId];
  if (empire === undefined) return <EmptyState title="Empire absent" />;
  const order = empire.researchOrder;
  const queueFor = (id: ResearchId): { value: number; remainingMs: number } | undefined => {
    if (order === null || order.researchId !== id) return undefined;
    const remainingMs = Math.max(0, order.finishAt - view.world.nowMs);
    return { value: 1 - remainingMs / order.durationMs, remainingMs };
  };

  return (
    <div>
      <div className="screen-head">
        <div>
          <h1>Recherche</h1>
          <p>
            Laboratoire effectif {previews.laboratoryLevel} (meilleur labo de l’empire). Le coût est
            payé sur la capitale.
          </p>
        </div>
      </div>

      {order !== null ? (
        <Panel title="File de recherche" subtitle="Une seule recherche à la fois.">
          <div className="queue-line">
            <span>
              {researchName(order.researchId)} → niveau {order.targetLevel}
            </span>
            <small>{formatDurationPrecise(Math.max(0, order.finishAt - view.world.nowMs))}</small>
            <ProgressBar
              value={1 - Math.max(0, order.finishAt - view.world.nowMs) / order.durationMs}
              label="recherche"
            />
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                void runCommand(session, { type: 'cancelResearch' }, notify);
              }}
            >
              Annuler (remboursement)
            </button>
          </div>
        </Panel>
      ) : null}

      {GROUPS.map((group) => {
        const options = previews.research.filter((option) => group.ids.includes(option.id));
        return (
          <Panel key={group.title} title={group.title} tour={group.title === 'Économie' ? 'research-list' : undefined}>
            <div className="grid">
              {options.map((option) => (
                <TechCard
                  key={option.id}
                  option={option}
                  tour={`research-${option.id}`}
                  queue={queueFor(option.id)}
                  onResearch={() =>
                    runCommand(
                      session,
                      { type: 'enqueueResearch', researchId: option.id, assist: tutorialAssistActive() },
                      notify,
                    )
                  }
                />
              ))}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
