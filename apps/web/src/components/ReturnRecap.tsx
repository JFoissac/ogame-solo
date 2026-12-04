import { Fragment, useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { useGame } from '../gameContext.ts';
import { formatDuration, formatResource } from '../format.ts';
import { buildingName, researchName, unitName } from '../labels.ts';
import {
  buildReturnRecap,
  capturePresence,
  loadPresence,
  savePresence,
  PRESENCE_TAB_ALIVE_KEY,
  RETURN_RECAP_OPEN_MIN_AWAY_MS,
  RETURN_RECAP_REOPEN_MIN_AWAY_MS,
  type PresenceSnapshot,
  type ReturnRecap,
} from '../session/presence.ts';
import { loadTutorial, tutorialDisabledByQuery } from '../tutorial.ts';
import type { Route } from './Shell.tsx';
import { Modal, Stat } from './ui.tsx';

const INTERACTION_CAPTURE_MS = 10_000;
const IDLE_CHECK_MS = 60_000;

/** Le tutoriel guide encore : un récap automatique masquerait sa consigne. */
export function tutorialIsGuiding(seed: number, empireId: number): boolean {
  if (tutorialDisabledByQuery()) return false;
  const progress = loadTutorial(seed, empireId);
  return !progress.done && !progress.skipped && progress.replay !== true;
}

/**
 * sessionStorage survit à un rechargement mais pas à la fermeture de l'onglet.
 * Absent au chargement = onglet rouvert : seuil de 4 jours ; présent = onglet
 * resté ouvert ou rechargé : seuil de 4 h.
 */
function tabWasReopened(): boolean {
  try {
    const alive = window.sessionStorage.getItem(PRESENCE_TAB_ALIVE_KEY) === '1';
    window.sessionStorage.setItem(PRESENCE_TAB_ALIVE_KEY, '1');
    return !alive;
  } catch {
    return false;
  }
}

/**
 * Détecte un retour après absence et prépare le récapitulatif.
 *
 * - onglet ouvert : 4 h d'inactivité (onglet caché, fenêtre inactive ou
 *   aucun clic/clavier) ;
 * - onglet fermé puis rouvert : 4 jours ;
 * - la référence est posée à la sortie et, en mémoire, au fil des interactions
 *   (au plus toutes les 10 s), pour que l'inactivité se mesure depuis le
 *   dernier geste réel.
 */
export function useReturnRecap(): { recap: ReturnRecap | null; close: () => void } {
  const { view } = useGame();
  const [recap, setRecap] = useState<ReturnRecap | null>(null);
  const latest = useRef({ view });
  useEffect(() => {
    latest.current = { view };
  }, [view]);

  const baseline = useRef<PresenceSnapshot | null>(null);
  const pending = useRef(false);
  const pendingThreshold = useRef(RETURN_RECAP_OPEN_MIN_AWAY_MS);
  const dialogOpen = useRef(false);
  const initialized = useRef(false);
  const firstEvaluationDone = useRef(false);
  const lastInteraction = useRef(0);
  const lastCapture = useRef(0);

  const remember = useCallback(() => {
    const current = latest.current.view;
    const snapshot = capturePresence(current.world, current.playerEmpireId, Date.now());
    baseline.current = snapshot;
    lastCapture.current = Date.now();
    savePresence(snapshot);
  }, []);

  const evaluate = useCallback(
    (minAwayMs: number) => {
      if (dialogOpen.current) return;
      const current = latest.current.view;
      if (tutorialIsGuiding(current.world.seed, current.playerEmpireId)) {
        pending.current = false;
        firstEvaluationDone.current = true;
        remember();
        return;
      }
      const previous = baseline.current;
      if (previous === null) {
        pending.current = false;
        firstEvaluationDone.current = true;
        remember();
        return;
      }
      const result = buildReturnRecap(
        previous,
        current.world,
        current.playerEmpireId,
        Date.now(),
        minAwayMs,
      );
      if (result === null) {
        const gameDelta = current.world.nowMs - previous.gameMs;
        const awayMs = Date.now() - previous.wallMs;
        // État pas encore rafraîchi : on garde l'attente pour le prochain tick.
        if (gameDelta >= 0 && gameDelta < 30_000 && awayMs >= minAwayMs) {
          pending.current = true;
          pendingThreshold.current = minAwayMs;
          return;
        }
        pending.current = false;
        firstEvaluationDone.current = true;
        remember();
        return;
      }
      dialogOpen.current = true;
      pending.current = false;
      firstEvaluationDone.current = true;
      setRecap(result);
    },
    [remember],
  );

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const current = latest.current.view;
    const stored = loadPresence(current.world.seed, current.playerEmpireId);
    if (stored !== null) baseline.current = stored;
    const reopened = tabWasReopened();
    pendingThreshold.current = reopened
      ? RETURN_RECAP_REOPEN_MIN_AWAY_MS
      : RETURN_RECAP_OPEN_MIN_AWAY_MS;
    lastInteraction.current = Date.now();
    lastCapture.current = Date.now();
    evaluate(pendingThreshold.current);
  }, [evaluate]);

  useEffect(() => {
    if (pending.current) evaluate(pendingThreshold.current);
  }, [view, evaluate]);

  useEffect(() => {
    const checkReturn = (): void => {
      if (firstEvaluationDone.current) {
        pendingThreshold.current = RETURN_RECAP_OPEN_MIN_AWAY_MS;
      }
      pending.current = true;
      evaluate(pendingThreshold.current);
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        pending.current = false;
        remember();
        return;
      }
      checkReturn();
    };
    const onFocus = (): void => {
      checkReturn();
    };
    const onBlur = (): void => {
      pending.current = false;
      remember();
    };
    const onPageHide = (): void => {
      remember();
    };
    const onPageShow = (event: PageTransitionEvent): void => {
      if (!event.persisted) return;
      checkReturn();
    };
    const onActivity = (): void => {
      const now = Date.now();
      const idleMs = now - lastInteraction.current;
      lastInteraction.current = now;
      if (dialogOpen.current) return;
      if (idleMs >= RETURN_RECAP_OPEN_MIN_AWAY_MS) {
        pendingThreshold.current = RETURN_RECAP_OPEN_MIN_AWAY_MS;
        pending.current = true;
        evaluate(RETURN_RECAP_OPEN_MIN_AWAY_MS);
        return;
      }
      if (now - lastCapture.current >= INTERACTION_CAPTURE_MS) remember();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity);
    window.addEventListener('wheel', onActivity, { passive: true });
    window.addEventListener('touchstart', onActivity, { passive: true });
    // Filet pour une fenêtre restée au premier plan sans aucun geste.
    const idleTimer = window.setInterval(() => {
      if (dialogOpen.current) return;
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
      if (Date.now() - lastInteraction.current < RETURN_RECAP_OPEN_MIN_AWAY_MS) return;
      pendingThreshold.current = RETURN_RECAP_OPEN_MIN_AWAY_MS;
      pending.current = true;
      evaluate(RETURN_RECAP_OPEN_MIN_AWAY_MS);
    }, IDLE_CHECK_MS);
    return () => {
      window.clearInterval(idleTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
      window.removeEventListener('wheel', onActivity);
      window.removeEventListener('touchstart', onActivity);
    };
  }, [evaluate, remember]);

  const close = useCallback(() => {
    dialogOpen.current = false;
    setRecap(null);
    remember();
  }, [remember]);

  return { recap, close };
}

function signedResource(milli: number): string {
  if (milli === 0) return formatResource(0);
  return `${milli > 0 ? '+' : '-'}${formatResource(Math.abs(milli))}`;
}

function resourceTone(milli: number): 'default' | 'good' | 'bad' {
  if (milli === 0) return 'default';
  return milli > 0 ? 'good' : 'bad';
}

export function ReturnRecapModal({
  recap,
  navigate,
  onClose,
}: {
  recap: ReturnRecap | null;
  navigate: (route: Route) => void;
  onClose: () => void;
}): JSX.Element | null {
  const { view, previews } = useGame();
  if (recap === null) return null;

  const selected = view.world.planets.find((planet) => planet.id === view.selectedPlanetId);
  const researchBusy = (view.world.empires[view.playerEmpireId]?.researchOrder ?? null) !== null;
  const upgradeBuildings = previews.buildings
    .filter((option) => option.affordable && option.requirementsMet && option.fieldsOk)
    .slice(0, 5);
  const upgradeResearch = researchBusy
    ? []
    : previews.research
        .filter((option) => option.affordable && option.requirementsMet && option.labOk)
        .slice(0, 5);
  const overflowTotal =
    recap.overflowLost.metal + recap.overflowLost.crystal + recap.overflowLost.deuterium;
  const hasCompleted =
    recap.buildings.length > 0 ||
    recap.research.length > 0 ||
    recap.units.length > 0 ||
    recap.newPlanets.length > 0;

  return (
    <Modal open title="Rapport de retour" onClose={onClose}>
      <p className="muted">
        Absent {formatDuration(recap.awayMs)} : le monde a continué de produire sans vous.
      </p>

      <div className="stats-row" style={{ marginTop: 12 }}>
        <Stat
          label="Métal"
          value={signedResource(recap.resources.metal)}
          tone={resourceTone(recap.resources.metal)}
          sub="variation nette"
        />
        <Stat
          label="Cristal"
          value={signedResource(recap.resources.crystal)}
          tone={resourceTone(recap.resources.crystal)}
          sub="variation nette"
        />
        <Stat
          label="Deutérium"
          value={signedResource(recap.resources.deuterium)}
          tone={resourceTone(recap.resources.deuterium)}
          sub="variation nette"
        />
      </div>

      {overflowTotal > 0 ? (
        <p className="warn" style={{ marginTop: 10 }}>
          Stockage plein : {formatResource(recap.overflowLost.metal)} métal,{' '}
          {formatResource(recap.overflowLost.crystal)} cristal et{' '}
          {formatResource(recap.overflowLost.deuterium)} deutérium perdus.
        </p>
      ) : null}

      {recap.combats > 0 ? (
        <p className="warn" style={{ marginTop: 10 }}>
          {recap.combats} combat(s) pendant l'absence
          {recap.shipsLost > 0 ? `, ${recap.shipsLost} vaisseau(x) perdu(s)` : ''}.
        </p>
      ) : null}

      <h3 style={{ marginTop: 18 }}>Terminé pendant l'absence</h3>
      {hasCompleted ? (
        <dl className="kv">
          {recap.newPlanets.map((name) => (
            <Fragment key={`planet-${name}`}>
              <dt>Nouvelle colonie</dt>
              <dd>{name}</dd>
            </Fragment>
          ))}
          {recap.buildings.map((item) => (
            <Fragment key={`building-${item.planetName}-${item.buildingId}`}>
              <dt>{buildingName(item.buildingId)}</dt>
              <dd>
                {item.planetName} · niveau {item.level}
              </dd>
            </Fragment>
          ))}
          {recap.research.map((item) => (
            <Fragment key={`research-${item.researchId}`}>
              <dt>{researchName(item.researchId)}</dt>
              <dd>niveau {item.level}</dd>
            </Fragment>
          ))}
          {recap.units.map((item) => (
            <Fragment key={`unit-${item.planetName}-${item.unitId}`}>
              <dt>{unitName(item.unitId)}</dt>
              <dd>
                +{item.count} · {item.planetName}
              </dd>
            </Fragment>
          ))}
        </dl>
      ) : (
        <p className="muted">Aucune construction, recherche ou unité terminée.</p>
      )}

      <h3 style={{ marginTop: 18 }}>
        Améliorable tout de suite
        {selected === undefined ? '' : ` sur ${selected.name}`}
      </h3>
      {upgradeBuildings.length === 0 && upgradeResearch.length === 0 ? (
        <p className="muted">Rien de finançable pour l'instant.</p>
      ) : (
        <div className="chips">
          {upgradeBuildings.map((option) => (
            <button
              key={`build-${option.id}`}
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                onClose();
                navigate('buildings');
              }}
            >
              {option.name} niv. {option.targetLevel}
            </button>
          ))}
          {upgradeResearch.map((option) => (
            <button
              key={`tech-${option.id}`}
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                onClose();
                navigate('research');
              }}
            >
              {option.name} niv. {option.targetLevel}
            </button>
          ))}
        </div>
      )}
      {researchBusy && upgradeBuildings.length > 0 ? (
        <p className="muted" style={{ marginTop: 8 }}>
          Une recherche est déjà en cours : les technologies attendront la fin.
        </p>
      ) : null}

      <div className="chips" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
        <button
          type="button"
          className="btn"
          onClick={() => {
            onClose();
            navigate('buildings');
          }}
        >
          Bâtiments
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            onClose();
            navigate('research');
          }}
        >
          Recherches
        </button>
        <button type="button" className="btn btn--primary" onClick={onClose}>
          Fermer
        </button>
      </div>
    </Modal>
  );
}
