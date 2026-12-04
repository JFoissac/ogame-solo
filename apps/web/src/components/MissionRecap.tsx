import { useState, type JSX } from 'react';
import type { MissionReport } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { formatGameDate, formatResource } from '../format.ts';
import { missionLabel, unitName } from '../labels.ts';
import type { Route } from './Shell.tsx';
import { tutorialIsGuiding } from './ReturnRecap.tsx';
import { Modal, Stat } from './ui.tsx';

/** Dernier retour de mission vu par ce joueur, en millisecondes de jeu. */
function seenKey(seed: number, empireId: number): string {
  return `hs-mission-recap-${seed}-${empireId}`;
}

function loadSeen(seed: number, empireId: number): number | null {
  try {
    const raw = window.localStorage.getItem(seenKey(seed, empireId));
    if (raw === null) return null;
    const value = Number.parseInt(raw, 10);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function saveSeen(seed: number, empireId: number, gameMs: number): void {
  try {
    window.localStorage.setItem(seenKey(seed, empireId), String(gameMs));
  } catch {
    /* stockage indisponible : le récap reviendra au prochain chargement */
  }
}

function totalMilli(resources: { metal: number; crystal: number; deuterium: number }): number {
  return resources.metal + resources.crystal + resources.deuterium;
}

/** Cargaison restée au sol à l'atterrissage (stockage plein), déjà calculée par le moteur. */
function overflowOf(report: MissionReport): number {
  return totalMilli(report.overflowLost);
}

function lossesOf(report: MissionReport): number {
  return Object.values(report.shipsLost).reduce<number>((sum, count) => sum + (count ?? 0), 0);
}

function coordOf(report: MissionReport): string {
  const { galaxy, system, position } = report.targetCoord;
  return `${galaxy}:${system}:${position}`;
}

/** Retours postérieurs à la dernière vue ; pose l'ancre à la première visite. */
function loadFreshReturns(
  reports: readonly MissionReport[],
  seed: number,
  empireId: number,
): MissionReport[] | null {
  if (tutorialIsGuiding(seed, empireId)) return null;
  const returns = reports.filter(
    (report) => report.empireId === empireId && report.returnedAt !== null,
  );
  const latest = returns.reduce((max, report) => Math.max(max, report.returnedAt ?? 0), 0);
  const stored = loadSeen(seed, empireId);
  if (stored === null) {
    // Première visite après la mise à jour : on ne rejoue pas l'historique.
    saveSeen(seed, empireId, latest);
    return null;
  }
  const fresh = returns
    .filter((report) => (report.returnedAt ?? 0) > stored)
    .sort((a, b) => (a.returnedAt ?? 0) - (b.returnedAt ?? 0));
  return fresh.length > 0 ? fresh : null;
}

/**
 * Récap agrégé des retours de mission (lot A). Au chargement, si un rapport a
 * une rentrée postérieure à la dernière vue, une seule popup regroupe tous les
 * retours avec un lien direct vers chaque rapport. Jamais pendant le tutoriel.
 */
export function MissionRecapGate({
  navigate,
}: {
  navigate: (route: Route, query?: string) => void;
}): JSX.Element | null {
  const { view } = useGame();
  const seed = view.world.seed;
  const empireId = view.playerEmpireId;
  // Évalué une seule fois, au chargement : aucun retour ne surgit en plein jeu.
  const [recap, setRecap] = useState<MissionReport[] | null>(() =>
    loadFreshReturns(view.world.missionReports, seed, empireId),
  );
  const [dismissed, setDismissed] = useState(false);

  if (recap === null || dismissed) return null;

  const latestSeen = recap.reduce((max, report) => Math.max(max, report.returnedAt ?? 0), 0);
  const close = (): void => {
    saveSeen(seed, empireId, latestSeen);
    setDismissed(true);
    setRecap(null);
  };
  const openReport = (id: number): void => {
    saveSeen(seed, empireId, latestSeen);
    setDismissed(true);
    setRecap(null);
    navigate('reports', `tab=missions&report=${id}`);
  };
  const overflow = recap.reduce((sum, report) => sum + overflowOf(report), 0);
  const ships = recap.reduce((sum, report) => sum + report.shipsReturned, 0);
  const credited = recap.reduce((sum, report) => sum + totalMilli(report.lootCredited), 0);
  const destroyed = recap.filter((report) => report.outcome === 'destroyed').length;
  const returned = recap.length - destroyed;
  const title =
    destroyed === recap.length
      ? destroyed > 1
        ? `Récap de mission · ${destroyed} flottes détruites`
        : 'Flotte détruite en mission'
      : `Récap de mission · ${recap.length} flotte${recap.length > 1 ? 's' : ''}`;
  const intro =
    returned === 0
      ? destroyed > 1
        ? `${destroyed} flottes ont été détruites en mission : aucun vaisseau n'est revenu.`
        : "Votre flotte a été détruite en mission : aucun vaisseau n'est revenu."
      : destroyed > 0
        ? `${returned} flotte${returned > 1 ? 's sont rentrées' : ' est rentrée'}, ${destroyed} détruite${destroyed > 1 ? 's' : ''} en mission. Le détail est ci-dessous.`
        : returned > 1
          ? 'Vos flottes sont rentrées. Le détail de chaque retour est ci-dessous.'
          : 'Votre flotte est rentrée. Le retour est gratuit : aucun carburant à repayer.';

  return (
    <Modal open title={title} onClose={close} className="mission-recap-modal">
      <p className="muted">{intro}</p>
      <div className="stats-row" style={{ marginTop: 12 }}>
        <Stat label="Vaisseaux rentrés" value={ships} />
        <Stat label="Butin crédité" value={formatResource(credited)} tone="good" />
        <Stat
          label="Flottes détruites"
          value={destroyed}
          tone={destroyed > 0 ? 'bad' : 'default'}
        />
      </div>
      {overflow > 0 ? (
        <p className="warn" style={{ marginTop: 10 }}>
          Stockage plein : {formatResource(overflow)} de ressources n'ont pas pu être débarquées.
        </p>
      ) : null}
      <div className="mission-recap">
        {recap.map((report) => {
          const lost = lossesOf(report);
          const spilled = overflowOf(report);
          return (
            <article key={report.id} className="mission-recap__item">
              <h3>
                {missionLabel(report.mission)} · {coordOf(report)}
              </h3>
              {report.outcome === 'destroyed' ? (
                <p className="small muted">
                  Détruite {formatGameDate(report.returnedAt ?? report.at)} · 0 vaisseau rentré
                  {totalMilli(report.resources) > 0
                    ? ` · ${formatResource(totalMilli(report.resources))} de cargaison perdus`
                    : ''}
                </p>
              ) : (
                <p className="small muted">
                  Rentrée {report.returnedAt === null ? '—' : formatGameDate(report.returnedAt)} ·{' '}
                  {report.shipsReturned} vaisseau(x) · butin crédité{' '}
                  {formatResource(totalMilli(report.lootCredited))}
                </p>
              )}
              {lost > 0 ? (
                <p className="small muted">
                  Pertes :{' '}
                  {Object.entries(report.shipsLost)
                    .filter(([, count]) => (count ?? 0) > 0)
                    .map(([id, count]) => `${unitName(id)} −${count}`)
                    .join(', ')}
                </p>
              ) : null}
              {spilled > 0 ? (
                <p className="small warn">
                  Débordement de stockage : {formatResource(spilled)} de ressources perdues.
                </p>
              ) : null}
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => openReport(report.id)}
              >
                Voir le rapport
              </button>
            </article>
          );
        })}
      </div>
      <div className="chips" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
        <button type="button" className="btn btn--primary" onClick={close}>
          Fermer
        </button>
      </div>
    </Modal>
  );
}
