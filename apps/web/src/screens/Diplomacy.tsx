import type { JSX } from 'react';
import { availableDiplomacyActions, distance, pendingProposalsFor } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import type { Route } from '../components/Shell.tsx';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import { EmptyState, Panel, ScreenHead } from '../components/ui.tsx';
import { formatAge, formatGameDate, formatResource } from '../format.ts';
import { relationLabel, memoryLabel } from '../labels.ts';
import { GlossaryTerm } from '../components/Glossary.tsx';
import { LlmFeed } from '../components/LlmFeed.tsx';

const POSTURE_LABELS: Record<string, string> = {
  expand: 'Expansion',
  consolidate: 'Consolidation',
  raid: 'Offensif',
  defend: 'Défensif',
};

export function Diplomacy({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, session } = useGame();
  const { notify } = useToast();
  const player = view.world.empires[view.playerEmpireId];
  if (player === undefined) return <p className="muted">Empire absent.</p>;
  const planets = view.world.planets.filter((planet) => planet.ownerId === player.id);
  const capital = planets[0];
  const pending = pendingProposalsFor(view.world, player.id);
  const others = view.world.empires.filter((empire) => empire.id !== player.id && empire.alive);

  const command = (
    targetEmpireId: number,
    type: 'declareWar' | 'proposePeace' | 'proposeAlliance',
  ): void => {
    void runCommand(session, { type, targetEmpireId }, notify);
  };
  const respond = (targetEmpireId: number, accept: boolean): void => {
    void runCommand(session, { type: 'respondProposal', targetEmpireId, accept }, notify);
  };

  return (
    <div>
      <ScreenHead
        hero="common"
        title="Diplomatie"
        subtitle={
          <>
            Relations de {player.name}. Déclarez la guerre, proposez la paix ou une{' '}
            <GlossaryTerm id="alliance">alliance</GlossaryTerm> ; l’IA répond selon ses relations
            et sa mémoire, sans aléatoire.
          </>
        }
      />

      <Panel
        title="Propositions en attente"
        subtitle="Une proposition reçue reste ouverte jusqu’à votre réponse."
      >
        {pending.length === 0 ? (
          <EmptyState
            title="Aucune proposition en attente"
            icon="diplomacy"
            action={
              <button type="button" className="btn" onClick={() => navigate('fleet')}>
                Rencontrer un empire
              </button>
            }
          >
            Les IA peuvent proposer la paix ou une alliance quand leurs conditions sont réunies.
          </EmptyState>
        ) : (
          <div className="mission-reports">
            {pending.map(({ targetId, proposal }) => {
              const target = view.world.empires[targetId];
              return (
                <article key={targetId} className="mission-report mission-report--success">
                  <div className="mission-report__head">
                    <div>
                      <h3>{target?.name ?? `Empire ${targetId}`}</h3>
                      <p className="small muted">
                        {proposal.kind === 'peace' ? 'Proposition de paix' : 'Proposition d’alliance'} ·{' '}
                        {formatGameDate(proposal.at)} · {formatAge(view.world.nowMs - proposal.at)}
                      </p>
                    </div>
                  </div>
                  <p className="small muted">Motif de l’IA : {proposal.reason}</p>
                  <div className="chips">
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => respond(targetId, true)}
                    >
                      Accepter {proposal.kind === 'peace' ? 'la paix' : 'l’alliance'} de{' '}
                      {target?.name ?? `l’empire ${targetId}`}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => respond(targetId, false)}
                    >
                      Refuser la proposition de {target?.name ?? `l’empire ${targetId}`}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </Panel>

      <LlmFeed
        kind="diplomacy"
        title="Messages générés"
        subtitle="Déclarations des IA, produites hors tick ; le repli déterministe reste lisible."
        emptyTitle="Aucun message généré"
        emptyText="Les messages apparaissent après une guerre, une paix ou une alliance réelle."
      />

      <Panel
        title="Relations"
        subtitle="Guerre, paix et alliance sont des pactes lisibles ; un refus conserve sa raison."
      >
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Empire</th>
              <th scope="col">Relation</th>
              <th scope="col">Proposition</th>
              <th scope="col">Souvenirs</th>
              <th scope="col" className="num">Score</th>
              <th scope="col" className="num">Rancune</th>
              <th scope="col" className="num">Puissance</th>
              <th scope="col" className="num">Distance</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {others.map((empire) => {
              const relation = player.relations[String(empire.id)];
              const theirCapital = view.world.planets.find(
                (planet) => planet.ownerId === empire.id,
              );
              const dist =
                capital !== undefined && theirCapital !== undefined
                  ? distance(capital.coord, theirCapital.coord)
                  : null;
              const proposal = relation?.proposal ?? null;
              const current = relation?.state ?? 'neutral';
              const actions = availableDiplomacyActions(current);
              return (
                <tr key={empire.id}>
                  <td>
                    <div>{empire.name}</div>
                    <div className="small muted">
                      Posture : {POSTURE_LABELS[empire.posture] ?? empire.posture}
                    </div>
                  </td>
                  <td className={current === 'war' || current === 'hostile' ? 'bad' : ''}>
                    {relationLabel(current)}
                  </td>
                  <td className="small">
                    {proposal === null ? (
                      <span className="muted">—</span>
                    ) : proposal.status === 'pending' ? (
                      <span>
                        {proposal.fromId === player.id
                          ? 'En attente de l’IA'
                          : 'Reçue · en attente'}{' '}
                        · {formatAge(view.world.nowMs - proposal.at)}
                      </span>
                    ) : proposal.status === 'accepted' ? (
                      <span className="good">
                        {proposal.kind === 'peace' ? 'Pacte de paix' : 'Pacte d’alliance'} conclu
                      </span>
                    ) : (
                      <span className="bad">
                        Refusée · {proposal.reason}{' '}
                        <span className="muted">
                          ({proposal.decidedAt === null ? '—' : formatAge(view.world.nowMs - proposal.decidedAt)})
                        </span>
                      </span>
                    )}
                  </td>
                  <td className="small">
                    {empire.memory.length === 0 ? (
                      <span className="muted">—</span>
                    ) : (
                      <ul className="diplomacy-memory">
                        {empire.memory
                          .slice()
                          .sort((a, b) => b.at - a.at)
                          .slice(0, 3)
                          .map((entry, index) => (
                            <li key={`${entry.at}-${entry.kind}-${String(index)}`}>
                              {memoryLabel(entry.kind)}{' '}
                              {entry.otherId === null
                                ? 'un inconnu'
                                : (view.world.empires[entry.otherId]?.name ?? 'inconnu')}{' '}
                              <span className="muted">
                                ({formatAge(view.world.nowMs - entry.at)})
                              </span>
                            </li>
                          ))}
                      </ul>
                    )}
                  </td>
                  <td className="num">{relation?.score ?? 0}</td>
                  <td className="num">{relation?.grudge ?? 0}</td>
                  <td className="num">{formatResource(empire.lastPower)}</td>
                  <td className="num">{dist ?? '—'}</td>
                  <td>
                    <div className="chips">
                      {actions.canProposePeace ? (
                        <button
                          type="button"
                          className="btn btn--ghost"
                          onClick={() => command(empire.id, 'proposePeace')}
                        >
                          Proposer la paix à {empire.name}
                        </button>
                      ) : null}
                      {actions.canDeclareWar ? (
                        <button
                          type="button"
                          className="btn btn--ghost"
                          onClick={() => command(empire.id, 'declareWar')}
                        >
                          Déclarer la guerre à {empire.name}
                        </button>
                      ) : null}
                      {actions.canProposeAlliance ? (
                        <button
                          type="button"
                          className="btn btn--ghost"
                          onClick={() => command(empire.id, 'proposeAlliance')}
                        >
                          Proposer une alliance à {empire.name}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
