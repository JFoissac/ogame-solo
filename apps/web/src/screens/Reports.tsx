import { useMemo, useState, type JSX } from 'react';
import { useGame } from '../gameContext.ts';
import { EmptyState, Panel, Tabs } from '../components/ui.tsx';
import { formatGameDate, formatResource } from '../format.ts';
import { unitName, winnerLabel } from '../labels.ts';
import { Illustration } from '../components/Illustration.tsx';
import { screenIllustration } from '../illustration.ts';

type Tab = 'journal' | 'combats';
type JournalFilter = 'mine' | 'all' | 'combat' | 'colony' | 'construction' | 'research' | 'raid' | 'shortage' | 'incident' | 'alliance' | 'milestone';

export function Reports(): JSX.Element {
  const { view } = useGame();
  const [tab, setTab] = useState<Tab>('combats');
  const [filter, setFilter] = useState<JournalFilter>('mine');
  const [page, setPage] = useState(0);
  const [combatPage, setCombatPage] = useState(0);
  const [openCombat, setOpenCombat] = useState<number | null>(null);
  const player = view.playerEmpireId;

  const combats = useMemo(
    () =>
      view.world.combats
        .filter((combat) => combat.attackerId === player || combat.defenderId === player)
        .slice()
        .reverse(),
    [view, player],
  );

  const journal = useMemo(() => {
    let entries = view.world.journal;
    if (filter === 'mine') {
      entries = entries.filter(
        (entry) => entry.empireId === player || entry.otherId === player,
      );
    } else if (filter !== 'all') {
      entries = entries.filter((entry) => entry.kind === filter);
    }
    return entries.slice().reverse();
  }, [view, filter, player]);

  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(journal.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const combatTotalPages = Math.max(1, Math.ceil(combats.length / pageSize));
  const currentCombatPage = Math.min(combatPage, combatTotalPages - 1);
  const visibleCombats = combats.slice(
    currentCombatPage * pageSize,
    currentCombatPage * pageSize + pageSize,
  );

  const open = openCombat === null ? undefined : combats.find((combat) => combat.id === openCombat);

  return (
    <div>
      <Illustration src={screenIllustration('reports')} alt="Rapports de mission et de combat" size="banner" className="screen-banner" />
      <div className="screen-head">
        <div>
          <h1>Rapports</h1>
          <p>
            {combats.length} / 2 000 combats · {view.world.journal.length} / 30 000 entrées de
            journal
          </p>
        </div>
      </div>
      <Tabs
        tabs={[
          { id: 'combats', label: 'Combats' },
          { id: 'journal', label: 'Journal' },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'journal' ? (
        <Panel
          title="Journal"
          action={
            <select value={filter} onChange={(event) => setFilter(event.target.value as JournalFilter)} aria-label="Filtre du journal">
              <option value="mine">Mes événements</option>
              <option value="all">Tout</option>
              <option value="combat">Combats</option>
              <option value="raid">Raids</option>
              <option value="colony">Colonies</option>
              <option value="construction">Construction</option>
              <option value="research">Recherche</option>
              <option value="incident">Incident</option>
              <option value="alliance">Alliance</option>
              <option value="shortage">Pénurie</option>
              <option value="milestone">Jalon</option>
            </select>
          }
        >
          {journal.length === 0 ? (
            <EmptyState title="Aucune entrée">Aucun événement pour ce filtre.</EmptyState>
          ) : (
            <>
              <div className="timeline">
                {journal.slice(currentPage * pageSize, currentPage * pageSize + pageSize).map((entry, index) => (
                  <div className="timeline__item" key={`${entry.at}-${index}`}>
                    <span className="muted mono">{formatGameDate(entry.at)}</span> · {entry.text}
                  </div>
                ))}
              </div>
              <div className="chips" style={{ marginTop: 'var(--space-3)' }}>
                <button
                  type="button"
                  className="btn"
                  disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}
                >
                  Précédent
                </button>
                <span className="small muted">
                  page {currentPage + 1}/{totalPages}
                </span>
                <button
                  type="button"
                  className="btn"
                  disabled={currentPage >= totalPages - 1}
                  onClick={() => setPage(currentPage + 1)}
                >
                  Suivant
                </button>
              </div>
            </>
          )}
        </Panel>
      ) : (
        <Panel title="Combats du joueur" subtitle="Détail par type ; pas de tir par tir (non implémenté)." tour="reports-list">
          {combats.length === 0 ? (
            <EmptyState title="Aucun combat">Lancez une flotte ou subissez un raid.</EmptyState>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Date</th>
                  <th>Rôle</th>
                  <th>Issue</th>
                  <th className="num">Rounds</th>
                  <th className="num">Débris</th>
                  <th className="num">Butin crédité</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visibleCombats.map((combat) => (
                  <tr key={combat.id}>
                    <td className="mono">{combat.id}</td>
                    <td>{formatGameDate(combat.at)}</td>
                    <td>{combat.attackerId === player ? 'Attaque' : 'Défense'}</td>
                    <td>{winnerLabel(combat.winner)}</td>
                    <td className="num">{combat.rounds}</td>
                    <td className="num">
                      {formatResource(combat.debris.metal + combat.debris.crystal)}
                    </td>
                    <td className="num">
                      {formatResource(
                        combat.lootCredited.metal +
                          combat.lootCredited.crystal +
                          combat.lootCredited.deuterium,
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => setOpenCombat(combat.id)}
                      >
                        Détail
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {combats.length > pageSize ? (
            <div className="chips" style={{ marginTop: 'var(--space-3)' }}>
              <button
                type="button"
                className="btn"
                disabled={currentCombatPage === 0}
                onClick={() => setCombatPage(currentCombatPage - 1)}
              >
                Précédent
              </button>
              <span className="small muted">
                page {currentCombatPage + 1}/{combatTotalPages}
              </span>
              <button
                type="button"
                className="btn"
                disabled={currentCombatPage >= combatTotalPages - 1}
                onClick={() => setCombatPage(currentCombatPage + 1)}
              >
                Suivant
              </button>
            </div>
          ) : null}
        </Panel>
      )}

      {open === undefined ? null : (
        <Panel title={`Combat #${open.id}`} action={
          <button type="button" className="btn" onClick={() => setOpenCombat(null)}>
            Fermer
          </button>
        }>
          <dl className="kv">
            <dt>Vainqueur</dt>
            <dd>{winnerLabel(open.winner)}</dd>
            <dt>Rounds</dt>
            <dd>{open.rounds}</dd>
            <dt>Planète</dt>
            <dd>
              {(() => {
                const planet = view.world.planets.find((item) => item.id === open.planetId);
                return planet === undefined
                  ? `#${open.planetId}`
                  : `${planet.name} · ${planet.coord.galaxy}:${planet.coord.system}:${planet.coord.position}`;
              })()}
            </dd>
            <dt>Attaquant → défenseur</dt>
            <dd>
              {view.world.empires[open.attackerId]?.name} → {view.world.empires[open.defenderId]?.name}
            </dd>
            <dt>Vaisseaux perdus (attaquant)</dt>
            <dd>{Object.entries(open.attackerShipLosses).filter(([, n]) => n > 0).map(([id, n]) => `${unitName(id)} ×${n}`).join(', ') || 'aucun'}</dd>
            <dt>Vaisseaux perdus (défenseur)</dt>
            <dd>{Object.entries(open.defenderShipLosses).filter(([, n]) => n > 0).map(([id, n]) => `${unitName(id)} ×${n}`).join(', ') || 'aucun'}</dd>
            <dt>Défenses détruites</dt>
            <dd>{Object.entries(open.defenderDefenseLosses).filter(([, n]) => n > 0).map(([id, n]) => `${unitName(id)} ×${n}`).join(', ') || 'aucune'}</dd>
            <dt>Débris</dt>
            <dd>
              {formatResource(open.debris.metal)} M / {formatResource(open.debris.crystal)} C
            </dd>
            <dt>Butin</dt>
            <dd>
              {formatResource(open.loot.metal)} M / {formatResource(open.loot.crystal)} C /{' '}
              {formatResource(open.loot.deuterium)} D (crédité :{' '}
              {formatResource(open.lootCredited.metal + open.lootCredited.crystal + open.lootCredited.deuterium)})
            </dd>
            <dt>Graine du combat</dt>
            <dd className="mono">{open.seed}</dd>
          </dl>
        </Panel>
      )}
    </div>
  );
}
