import { lazy, Suspense, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useGame } from '../gameContext.ts';
import type { Route } from '../components/Shell.tsx';
import { EmptyState, Panel, ScreenHead, Stat, Tabs } from '../components/ui.tsx';
import { catalog } from '@ogame/data';
import { formatAge, formatGameDate, formatResource } from '../format.ts';
import { missionLabel, outcomeLabel, unitName, winnerLabel } from '../labels.ts';
import {
  espionageSourceLabel,
  type CombatJournal,
  type CombatRecord,
  type CombatReplayLog,
  type EspionageDetail,
} from '@ogame/sim';
import { Illustration } from '../components/Illustration.tsx';
import { missionIllustration } from '../illustration.ts';
import { replayLogFor } from '../combatReplay.ts';
import { CombatSim, type CombatSimPrefill } from '../components/CombatSim.tsx';

const CombatViewer = lazy(() => import('../components/CombatViewer.tsx'));
const Viewport3D = lazy(() =>
  import('../components/Viewport3D.tsx').then((module) => ({ default: module.Viewport3D })),
);

type Tab = 'journal' | 'combats' | 'missions' | 'sim';
type JournalFilter =
  | 'mine'
  | 'all'
  | 'combat'
  | 'colony'
  | 'construction'
  | 'research'
  | 'raid'
  | 'shortage'
  | 'incident'
  | 'alliance'
  | 'milestone';

/** Somme d'un lot de ressources en milli-unités. */
function milliTotal(resources: { metal: number; crystal: number; deuterium: number }): number {
  return resources.metal + resources.crystal + resources.deuterium;
}

/** Rapport ciblé par le récap de mission (`#/reports?tab=missions&report=<id>`). */
function initialReportAnchor(): number | null {
  const query = window.location.hash.split('?')[1] ?? '';
  const raw = new URLSearchParams(query).get('report');
  if (raw === null) return null;
  const id = Number.parseInt(raw, 10);
  return Number.isFinite(id) ? id : null;
}

function initialReportsTab(): Tab {
  const query = window.location.hash.split('?')[1] ?? '';
  const tab = new URLSearchParams(query).get('tab');
  if (tab === 'journal' || tab === 'combats' || tab === 'missions' || tab === 'sim') return tab;
  return 'combats';
}

export function Reports({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, session } = useGame();
  const [anchor, setAnchor] = useState<number | null>(initialReportAnchor);
  const [scrollTick, setScrollTick] = useState(0);
  const [tab, setTab] = useState<Tab>(() => (anchor === null ? initialReportsTab() : 'missions'));
  const [filter, setFilter] = useState<JournalFilter>('mine');
  const [page, setPage] = useState(0);
  const [combatPage, setCombatPage] = useState(0);
  // Le rapport ciblé peut être ancien : on ouvre directement sa page.
  const [missionPage, setMissionPage] = useState(() => {
    if (anchor === null) return 0;
    const ordered = view.world.missionReports
      .filter((report) => report.empireId === view.playerEmpireId)
      .slice()
      .reverse();
    const index = ordered.findIndex((report) => report.id === anchor);
    return index < 0 ? 0 : Math.floor(index / 50);
  });
  const [openCombat, setOpenCombat] = useState<number | null>(null);
  const [combat3d, setCombat3d] = useState(false);
  const [combat3dFallback, setCombat3dFallback] = useState<string | null>(null);
  const [fetchedReplay, setFetchedReplay] = useState<{
    id: number;
    log: CombatReplayLog | null;
  } | null>(null);
  const [simPrefill, setSimPrefill] = useState<CombatSimPrefill | null>(null);
  const player = view.playerEmpireId;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('hs:overlay', { detail: combat3d }));
    return () => {
      window.dispatchEvent(new CustomEvent('hs:overlay', { detail: false }));
    };
  }, [combat3d]);

  const combats = useMemo(
    () =>
      view.world.combats
        .filter((combat) => combat.attackerId === player || combat.defenderId === player)
        .slice()
        .reverse(),
    [view, player],
  );

  const missions = useMemo(
    () =>
      view.world.missionReports
        .filter((report) => report.empireId === player)
        .slice()
        .reverse(),
    [view, player],
  );

  const journal = useMemo(() => {
    let entries = view.world.journal;
    if (filter === 'mine') {
      entries = entries.filter((entry) => entry.empireId === player || entry.otherId === player);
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
  const missionTotalPages = Math.max(1, Math.ceil(missions.length / pageSize));
  const currentMissionPage = Math.min(missionPage, missionTotalPages - 1);
  const visibleCombats = combats.slice(
    currentCombatPage * pageSize,
    currentCombatPage * pageSize + pageSize,
  );

  // Rejoue la navigation quand on clique « Voir le rapport » depuis Rapports :
  // le hash change, la route non, donc le composant ne remonte pas.
  const missionsRef = useRef(missions);
  useEffect(() => {
    missionsRef.current = missions;
  }, [missions]);
  useEffect(() => {
    const onHash = (): void => {
      const next = initialReportAnchor();
      if (next === null) return;
      setAnchor(next);
      setTab('missions');
      const index = missionsRef.current.findIndex((report) => report.id === next);
      setMissionPage(index < 0 ? 0 : Math.floor(index / 50));
      setScrollTick((tick) => tick + 1);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Amène la carte du rapport ciblé à l'écran (l'onglet et la page sont déjà posés).
  useEffect(() => {
    if (anchor === null) return;
    const handle = window.setTimeout(() => {
      document.getElementById(`report-${anchor}`)?.scrollIntoView({ block: 'center' });
    }, 80);
    return () => window.clearTimeout(handle);
  }, [anchor, scrollTick]);

  const open = openCombat === null ? undefined : combats.find((combat) => combat.id === openCombat);
  const openId = open?.id ?? null;
  const openJournal =
    open === undefined
      ? undefined
      : view.world.combatJournals.find((entry) => entry.combatId === open.id)?.journal;
  const openMoonCreated =
    open === undefined ? false : resolveMoonCreated(view.world, open, openJournal);

  useEffect(() => {
    if (!combat3d || openId === null) return;
    let cancelled = false;
    void session.combatReplay(openId).then((log) => {
      if (!cancelled) setFetchedReplay({ id: openId, log });
    });
    return () => {
      cancelled = true;
    };
  }, [combat3d, openId, session]);

  return (
    <div>
      <ScreenHead
        hero="common"
        title="Rapports"
        subtitle={
          <>
            {missions.length} rapport{missions.length > 1 ? 's' : ''} de mission ·{' '}
            {combats.length} / 2 000 combats · {view.world.journal.length} / 30 000 entrées de
            journal
          </>
        }
      />
      <div data-tour="reports-tabs">
        <Tabs
          tabs={[
            { id: 'missions', label: 'Missions' },
            { id: 'combats', label: 'Combats' },
            { id: 'journal', label: 'Journal' },
            { id: 'sim', label: 'Simulateur' },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>
      {tab === 'sim' ? <CombatSim prefill={simPrefill} /> : null}
      {tab === 'missions' ? (
        <Panel
          title="Rapports de mission"
          subtitle="Transport, attaque, espionnage, stationnement, colonisation, recyclage, expédition et rappel."
        >
          {missions.length === 0 ? (
            <EmptyState
              title="Aucun rapport de mission"
              icon="fleet"
              action={
                <button type="button" className="btn btn--primary" onClick={() => navigate('fleet')}>
                  Envoyer une flotte
                </button>
              }
            >
              Envoyez une flotte : son résultat apparaîtra ici.
            </EmptyState>
          ) : (
            <>
              <div className="mission-reports">
                {missions
                  .slice(currentMissionPage * pageSize, currentMissionPage * pageSize + pageSize)
                  .map((report) => (
                    <article
                      key={report.id}
                      id={`report-${report.id}`}
                      className={`mission-report mission-report--${report.outcome}`}
                    >
                      <div className="mission-report__head">
                        <span className="mission-report__icon">
                          <Illustration
                            src={missionIllustration(report.mission)}
                            alt=""
                            size="icon"
                          />
                        </span>
                        <div>
                          <h3>{missionLabel(report.mission)}</h3>
                          <p className="small muted">
                            {formatGameDate(report.at)} · {report.targetCoord.galaxy}:
                            {report.targetCoord.system}:{report.targetCoord.position}
                          </p>
                        </div>
                        <span className="mission-report__badges">
                          {report.returnedAt !== null && report.outcome !== 'destroyed' ? (
                            <span className="badge badge--returned">Rentrée</span>
                          ) : null}
                          <span className={`badge badge--${report.outcome}`}>
                            {outcomeLabel(report.outcome)}
                          </span>
                        </span>
                      </div>
                      <p>{report.text}</p>
                      {report.returnedAt === null ? null : report.outcome === 'destroyed' ? (
                        <p className="mission-report__return small muted">
                          Détruite {formatGameDate(report.returnedAt)} · 0 vaisseau rentré
                          {milliTotal(report.resources) > 0
                            ? ` · ${formatResource(milliTotal(report.resources))} de cargaison perdus`
                            : ''}
                        </p>
                      ) : (
                        <p className="mission-report__return small muted">
                          Retour {formatGameDate(report.returnedAt)} · {report.shipsReturned}{' '}
                          vaisseau(x) rentré(s) · butin crédité{' '}
                          {formatResource(milliTotal(report.lootCredited))}
                          {milliTotal(report.overflowLost) > 0
                            ? ` · stockage plein : ${formatResource(milliTotal(report.overflowLost))} perdus`
                            : ''}
                        </p>
                      )}
                      {report.espionage === undefined ? null : (
                        <EspionageDetailView
                          detail={report.espionage}
                          nowMs={view.world.nowMs}
                          onSimulate={(prefill) => {
                            setSimPrefill(prefill);
                            setTab('sim');
                          }}
                        />
                      )}
                      {report.resources.metal +
                        report.resources.crystal +
                        report.resources.deuterium >
                      0 ? (
                        <p className="small muted">
                          Ressources : {formatResource(report.resources.metal)} M ·{' '}
                          {formatResource(report.resources.crystal)} C ·{' '}
                          {formatResource(report.resources.deuterium)} D
                        </p>
                      ) : null}
                      {Object.keys(report.shipsLost).length +
                        Object.keys(report.shipsGained).length >
                      0 ? (
                        <p className="small muted">
                          {Object.entries(report.shipsLost)
                            .map(([id, count]) => `${unitName(id)} −${count}`)
                            .join(', ')}
                          {Object.keys(report.shipsLost).length > 0 &&
                          Object.keys(report.shipsGained).length > 0
                            ? ' · '
                            : ''}
                          {Object.entries(report.shipsGained)
                            .map(([id, count]) => `${unitName(id)} +${count}`)
                            .join(', ')}
                        </p>
                      ) : null}
                    </article>
                  ))}
              </div>
              {missions.length > pageSize ? (
                <div className="chips" style={{ marginTop: 'var(--space-3)' }}>
                  <button
                    type="button"
                    className="btn"
                    disabled={currentMissionPage === 0}
                    onClick={() => setMissionPage(currentMissionPage - 1)}
                  >
                    Précédent
                  </button>
                  <span className="small muted">
                    page {currentMissionPage + 1}/{missionTotalPages}
                  </span>
                  <button
                    type="button"
                    className="btn"
                    disabled={currentMissionPage >= missionTotalPages - 1}
                    onClick={() => setMissionPage(currentMissionPage + 1)}
                  >
                    Suivant
                  </button>
                </div>
              ) : null}
            </>
          )}
        </Panel>
      ) : null}
      {tab === 'journal' ? (
        <Panel
          title="Journal"
          action={
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value as JournalFilter)}
              aria-label="Filtre du journal"
            >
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
            <EmptyState title="Aucune entrée" icon="reports">Aucun événement pour ce filtre.</EmptyState>
          ) : (
            <>
              <div className="timeline">
                {journal
                  .slice(currentPage * pageSize, currentPage * pageSize + pageSize)
                  .map((entry, index) => (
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
        <Panel
          title="Combats du joueur"
          subtitle="Détail par type et journal tir par tir des combats du joueur."
          tour="reports-list"
        >
          {combats.length === 0 ? (
            <EmptyState
              title="Aucun combat"
              icon="reports"
              action={
                <button type="button" className="btn btn--primary" onClick={() => navigate('fleet')}>
                  Composer une flotte
                </button>
              }
            >
              Lancez une flotte ou subissez un raid.
            </EmptyState>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Date</th>
                  <th scope="col">Rôle</th>
                  <th scope="col">Issue</th>
                  <th scope="col" className="num">Rounds</th>
                  <th scope="col" className="num">Débris</th>
                  <th scope="col" className="num">Butin crédité</th>
                  <th scope="col" />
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
        <Panel
          title={`Combat #${open.id}`}
          action={
            <button type="button" className="btn" onClick={() => setOpenCombat(null)}>
              Fermer
            </button>
          }
        >
          <CombatSummary
            record={open}
            journal={openJournal}
            moonCreated={openMoonCreated}
            playerId={view.playerEmpireId}
          />
          <h3>Détail du combat</h3>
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
              {view.world.empires[open.attackerId]?.name} →{' '}
              {view.world.empires[open.defenderId]?.name}
            </dd>
            <dt>Vaisseaux perdus (attaquant)</dt>
            <dd>
              {Object.entries(open.attackerShipLosses)
                .filter(([, n]) => n > 0)
                .map(([id, n]) => `${unitName(id)} ×${n}`)
                .join(', ') || 'aucun'}
            </dd>
            <dt>Vaisseaux perdus (défenseur)</dt>
            <dd>
              {Object.entries(open.defenderShipLosses)
                .filter(([, n]) => n > 0)
                .map(([id, n]) => `${unitName(id)} ×${n}`)
                .join(', ') || 'aucun'}
            </dd>
            <dt>Défenses détruites</dt>
            <dd>
              {Object.entries(open.defenderDefenseLosses)
                .filter(([, n]) => n > 0)
                .map(([id, n]) => `${unitName(id)} ×${n}`)
                .join(', ') || 'aucune'}
            </dd>
            <dt>Débris</dt>
            <dd>
              {formatResource(open.debris.metal)} M / {formatResource(open.debris.crystal)} C
            </dd>
            <dt>Butin</dt>
            <dd>
              {formatResource(open.loot.metal)} M / {formatResource(open.loot.crystal)} C /{' '}
              {formatResource(open.loot.deuterium)} D (crédité :{' '}
              {formatResource(
                open.lootCredited.metal + open.lootCredited.crystal + open.lootCredited.deuterium,
              )}
              )
            </dd>
            <dt>Graine du combat</dt>
            <dd className="mono">{open.seed}</dd>
          </dl>
          {(() => {
            const journal = view.world.combatJournals.find(
              (entry) => entry.combatId === open.id,
            )?.journal;
            if (journal === undefined) {
              return (
                <p className="muted small">
                  Journal tir par tir non conservé pour ce combat (combat IA ou ancien).
                </p>
              );
            }
            const exact = combat3d && fetchedReplay?.id === open.id ? fetchedReplay.log : null;
            const replayLog = exact ?? replayLogFor(view.world, open, journal);
            return (
              <>
                <div className="chips combat-3d-toggle">
                  <button
                    type="button"
                    className={`btn ${combat3d ? 'btn--primary' : ''}`}
                    aria-pressed={combat3d}
                    onClick={() => {
                      setCombat3d((value) => !value);
                      setCombat3dFallback(null);
                    }}
                  >
                    {combat3d ? 'Résumé' : 'Revoir en 3D'}
                  </button>
                  <span className="small muted">
                    {combat3d
                      ? 'Replay 3D — bouton « Résumé » pour revenir.'
                      : 'Le résumé et le journal 2D restent affichés ; la 3D ne s’ouvre qu’au clic.'}
                  </span>
                </div>
                {combat3dFallback === null ? null : (
                  <p role="alert" className="warn small">
                    {combat3dFallback}
                  </p>
                )}
                {combat3d && replayLog !== undefined ? (
                  <div style={{ height: '60vh', minHeight: 320 }}>
                    <Suspense
                      fallback={<p className="muted small">Chargement de la visionneuse 3D…</p>}
                    >
                      <Viewport3D
                        mode="combat"
                        combatLog={replayLog}
                        onFallback2D={() => {
                          setCombat3d(false);
                          setCombat3dFallback(
                            'WebGL indisponible sur ce poste : journal 2D affiché à la place.',
                          );
                        }}
                      />
                    </Suspense>
                  </div>
                ) : null}
                <h3>Journal détaillé (2D)</h3>
                <Suspense fallback={<p className="muted small">Chargement de la visionneuse…</p>}>
                  <CombatViewer journal={journal} record={open} />
                </Suspense>
              </>
            );
          })()}
        </Panel>
      )}
    </div>
  );
}

function EspionageDetailView({
  detail,
  nowMs,
  onSimulate,
}: {
  detail: EspionageDetail;
  nowMs: number;
  onSimulate?: (prefill: CombatSimPrefill) => void;
}): JSX.Element {
  const ships = Object.entries(detail.ships).filter(([, count]) => (count ?? 0) > 0);
  const defenses = Object.entries(detail.defenses).filter(([, count]) => (count ?? 0) > 0);
  return (
    <div className="espionage-detail">
      <p className="small muted">
        {espionageSourceLabel(detail.source)} · observé {formatGameDate(detail.observedAt)} ·{' '}
        {formatAge(Math.max(0, nowMs - detail.observedAt))}
      </p>
      <div className="espionage-detail__grid">
        <div>
          <h4>Vaisseaux observés</h4>
          {ships.length === 0 ? (
            <p className="small muted">Aucun vaisseau au moment du scan.</p>
          ) : (
            <ul className="espionage-list">
              {ships.map(([id, count]) => (
                <li key={id}>
                  <span>{unitName(id)}</span>
                  <span className="mono">×{count}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h4>Défenses observées</h4>
          {defenses.length === 0 ? (
            <p className="small muted">Aucune défense au moment du scan.</p>
          ) : (
            <ul className="espionage-list">
              {defenses.map(([id, count]) => (
                <li key={id}>
                  <span>{unitName(id)}</span>
                  <span className="mono">×{count}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <p className="small">
        Ressources observées : {formatResource(detail.resources.metal)} M ·{' '}
        {formatResource(detail.resources.crystal)} C · {formatResource(detail.resources.deuterium)}{' '}
        D
      </p>
      <p className="small muted">
        Rapport figé au moment du scan : aucun mouvement futur ni flotte en vol n'est révélé.
      </p>
      {onSimulate === undefined ? null : (
        <button
          type="button"
          className="btn btn--primary"
          onClick={() =>
            onSimulate({
              label: `espionnage ${detail.coord.galaxy}:${detail.coord.system}:${detail.coord.position}`,
              ships: detail.ships,
              defenses: detail.defenses,
            })
          }
        >
          Simuler ce combat
        </button>
      )}
    </div>
  );
}

/** Nombre de vaisseaux/défenses perdus, tous types confondus. */
function lossesCount(counts: Record<string, number | undefined>): number {
  let total = 0;
  for (const count of Object.values(counts)) total += Math.max(0, count ?? 0);
  return total;
}

/** Valeur estimée des pertes, en milli-unités, aux coûts du catalogue. */
function lossesValue(
  ships: Record<string, number | undefined>,
  defenses: Record<string, number | undefined> = {},
): number {
  let total = 0;
  for (const [id, count] of Object.entries(ships)) {
    const def = catalog.ships[id as keyof typeof catalog.ships];
    if (def === undefined) continue;
    total += (def.cost.metal + def.cost.crystal + def.cost.deuterium) * Math.max(0, count ?? 0);
  }
  for (const [id, count] of Object.entries(defenses)) {
    const def = catalog.defenses[id as keyof typeof catalog.defenses];
    if (def === undefined) continue;
    total += (def.cost.metal + def.cost.crystal + def.cost.deuterium) * Math.max(0, count ?? 0);
  }
  return total * 1000;
}

/**
 * Résumé de bataille lisible, affiché avant le détail et avant toute 3D
 * (lot E) : issue, rounds et tirs, pertes des deux camps chiffrées, butin,
 * débris et lune éventuelle.
 */
function CombatSummary({
  record,
  journal,
  moonCreated,
  playerId,
}: {
  record: CombatRecord;
  journal: CombatJournal | undefined;
  moonCreated: boolean;
  playerId: number;
}): JSX.Element {
  const shots = journal === undefined ? null : journal.events.length;
  const wonByPlayer =
    record.winner === 'attacker' ? record.attackerId === playerId : record.defenderId === playerId;
  const tone = record.winner === 'draw' ? 'warn' : wonByPlayer ? 'good' : 'bad';
  const attackerLosses = lossesCount(record.attackerShipLosses);
  const defenderShipLosses = lossesCount(record.defenderShipLosses);
  const defenderDefenseLosses = lossesCount(record.defenderDefenseLosses);
  const lootTotal = record.loot.metal + record.loot.crystal + record.loot.deuterium;
  const creditedTotal =
    record.lootCredited.metal + record.lootCredited.crystal + record.lootCredited.deuterium;
  return (
    <section className="combat-summary stats-row" aria-label="Résumé du combat">
      <Stat
        label="Issue"
        value={winnerLabel(record.winner)}
        tone={tone}
        sub={
          shots === null
            ? `${record.rounds} rounds · journal non conservé`
            : `${record.rounds} rounds · ${shots} tirs`
        }
      />
      <Stat
        label="Pertes attaquant"
        value={`${attackerLosses} vaisseau${attackerLosses > 1 ? 'x' : ''}`}
        sub={`valeur ~ ${formatResource(lossesValue(record.attackerShipLosses))}`}
      />
      <Stat
        label="Pertes défenseur"
        value={`${defenderShipLosses} vaisseau${defenderShipLosses > 1 ? 'x' : ''}`}
        sub={`${defenderDefenseLosses} défense${defenderDefenseLosses > 1 ? 's' : ''} · ~ ${formatResource(
          lossesValue(record.defenderShipLosses, record.defenderDefenseLosses),
        )}`}
      />
      <Stat
        label="Butin"
        value={formatResource(lootTotal)}
        sub={`crédité : ${formatResource(creditedTotal)}`}
      />
      <Stat
        label="Débris"
        value={`${formatResource(record.debris.metal)} M / ${formatResource(record.debris.crystal)} C`}
        sub="champ de débris laissé sur place"
      />
      <Stat
        label="Lune"
        value={moonCreated ? 'Créée' : 'Aucune'}
        tone={moonCreated ? 'good' : 'default'}
        sub={moonCreated ? 'une lune orbite désormais la planète' : 'aucune lune formée'}
      />
    </section>
  );
}

/**
 * Lune créée ? Le drapeau vit dans le log de rejeu ; un journal incomplet ou
 * ancien ne doit jamais casser l'écran Rapports.
 */
function resolveMoonCreated(
  world: Parameters<typeof replayLogFor>[0],
  record: CombatRecord,
  journal: CombatJournal | undefined,
): boolean {
  if (record.replayLog !== undefined) return record.replayLog.moonCreated;
  if (journal === undefined) return false;
  try {
    return replayLogFor(world, record, journal)?.moonCreated ?? false;
  } catch {
    return false;
  }
}
