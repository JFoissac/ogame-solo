import { useState, type JSX } from 'react';
import type { ResearchId } from '@ogame/data';
import { capitalPlanet } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import {
  CardFilterToggle,
  EmptyState,
  Panel,
  ProgressBar,
  QueueActions,
  ScreenHead,
  TechCard,
  type CardFilter,
  type CardQueue,
} from '../components/ui.tsx';
import { formatDurationPrecise } from '../format.ts';
import { researchName } from '../labels.ts';
import { MicroModulesBar } from '../components/MicroModulesBar.tsx';
import { tutorialAssistActive } from '../tutorial.ts';
import { audio } from '../audio.ts';
import type { Route } from '../components/Shell.tsx';
import type { TechOption } from '../session/types.ts';

export const RESEARCH_GROUPS: { title: string; ids: ResearchId[] }[] = [
  {
    title: 'Économie',
    ids: ['energyTechnology', 'plasmaTechnology', 'astrophysics'],
  },
  {
    title: 'Intelligence',
    ids: ['aiInference'],
  },
  {
    title: 'Diplomatie',
    ids: ['artificialDiplomacy'],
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
  {
    title: 'Endgame orbital',
    ids: ['orbitalBallistics', 'hypervelocityKinetics'],
  },
];

/** Une technologie est disponible quand tous ses prérequis sont remplis. */
const isAvailable = (option: TechOption): boolean => option.requirementsMet && option.labOk;

export function Research({ navigate }: { navigate?: (route: Route) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const [filter, setFilter] = useState<CardFilter>('available');
  const empire = view.world.empires[view.playerEmpireId];
  if (empire === undefined) return <EmptyState title="Empire absent" />;
  const order = empire.researchOrder;
  const queueFor = (id: ResearchId): CardQueue | undefined => {
    const queued = (empire.researchQueue ?? []).filter((item) => item.researchId === id).length;
    const active = order !== null && order.researchId === id ? order : null;
    if (active === null && queued === 0) return undefined;
    if (active === null) return { value: 0, remainingMs: 0, count: queued };
    const remainingMs = Math.max(0, active.finishAt - view.world.nowMs);
    return {
      value: 1 - remainingMs / active.durationMs,
      remainingMs,
      count: 1 + queued,
    };
  };

  const visible = (option: TechOption): boolean => filter === 'all' || isAvailable(option);
  const lockedCount = previews.research.filter((option) => !isAvailable(option)).length;
  const researchSpeed = 1 + previews.laboratoryLevel;
  const capital = capitalPlanet(view.world, view.playerEmpireId);

  const renderCard = (option: TechOption): JSX.Element => (
    <TechCard
      key={option.id}
      option={option}
      tour={`research-${option.id}`}
      queue={queueFor(option.id)}
      available={capital.resources}
      canQueue={order !== null}
      onResearch={async () => {
        const ok = await runCommand(
          session,
          { type: 'enqueueResearch', researchId: option.id, assist: tutorialAssistActive() },
          notify,
        );
        if (ok) audio.play('research');
        return ok;
      }}
      onNavigate={navigate}
      onQueue={async () => {
        await runCommand(session, { type: 'queueResearch', researchId: option.id }, notify);
      }}
    />
  );

  return (
    <div>
      <ScreenHead
        hero="research"
        title="Recherche"
        subtitle={
          <>
            Laboratoire effectif : Niv. {previews.laboratoryLevel} — Bonus vitesse ×{researchSpeed}.
            Le coût est payé sur la capitale.
          </>
        }
        actions={<CardFilterToggle value={filter} onChange={setFilter} />}
      />

      <MicroModulesBar screen="research" />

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
            <QueueActions
              boost={{ target: 'research' }}
              cancelLabel="Annuler"
              cancelTitle="Annuler la recherche (remboursement)"
              onCancel={() => {
                void runCommand(session, { type: 'cancelResearch' }, notify);
              }}
            />
          </div>
        </Panel>
      ) : null}

      {RESEARCH_GROUPS.map((group) => {
        const options = previews.research
          .filter((option) => group.ids.includes(option.id))
          .filter(visible);
        if (options.length === 0) return null;
        return (
          <Panel key={group.title} title={group.title} tour={group.title === 'Économie' ? 'research-list' : undefined}>
            <div className="grid grid--four">{options.map(renderCard)}</div>
          </Panel>
        );
      })}

      {filter === 'available' && lockedCount > 0 ? (
        <p className="small muted">
          {lockedCount} technologie{lockedCount > 1 ? 's' : ''} verrouillée
          {lockedCount > 1 ? 's' : ''} — « Tout afficher » les révèle.
        </p>
      ) : null}
    </div>
  );
}
