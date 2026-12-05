import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useGame } from '../gameContext.ts';
import type { Route } from './Shell.tsx';
import {
  TUTORIAL_STEPS,
  clearTutorialSkip,
  loadTutorial,
  nextStepIndex,
  resetTutorial,
  saveTutorial,
  setTutorialAssist,
  tutorialDisabledByQuery,
  type TutorialProgress,
} from '../tutorial.ts';

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function Tutorial({
  route,
  navigate,
}: {
  route: Route;
  navigate: (route: Route, query?: string) => void;
}): JSX.Element | null {
  const { view } = useGame();
  const seed = view.world.seed;
  const empireId = view.playerEmpireId;
  const [progress, setProgress] = useState<TutorialProgress>(() => loadTutorial(seed, empireId));
  const [rect, setRect] = useState<Rect | null>(null);
  const [restartTick, setRestartTick] = useState(0);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [missingTargetId, setMissingTargetId] = useState<string | null>(null);
  const scrolledFor = useRef<string | null>(null);

  useEffect(() => {
    const onRestart = (): void => {
      clearTutorialSkip();
      setProgress(resetTutorial(seed, empireId));
      setRestartTick((value) => value + 1);
    };
    window.addEventListener('hs:tutorial-restart', onRestart);
    return () => window.removeEventListener('hs:tutorial-restart', onRestart);
  }, [seed, empireId]);

  const next = useMemo(
    () => (progress.replay === true ? progress.step : nextStepIndex(progress, view)),
    [progress, view],
  );
  // Ajustement d'état pendant le rendu (pattern React documenté) : on avance
  // seulement vers l'avant. Une file terminée ne fait donc jamais régresser
  // le tutoriel vers une consigne déjà validée.
  if (!progress.done && !progress.skipped && next > progress.step) {
    const jumped = next - progress.step;
    setProgress({
      ...progress,
      step: next,
      done: next >= TUTORIAL_STEPS.length,
      autoSkipped: jumped > 1 ? jumped : progress.autoSkipped,
    });
  }

  useEffect(() => {
    saveTutorial(seed, empireId, progress);
  }, [progress, seed, empireId]);

  useEffect(() => {
    const onOverlay = (event: Event): void => {
      setOverlayOpen((event as CustomEvent<boolean>).detail === true);
    };
    window.addEventListener('hs:overlay', onOverlay);
    return () => window.removeEventListener('hs:overlay', onOverlay);
  }, []);
  const disabled = progress.done || progress.skipped || tutorialDisabledByQuery();
  const replay = progress.replay === true;
  useEffect(() => {
    setTutorialAssist(!disabled && !replay);
    window.dispatchEvent(new CustomEvent('hs:tutorial-active', { detail: !disabled }));
    return () => {
      setTutorialAssist(false);
      window.dispatchEvent(new CustomEvent('hs:tutorial-active', { detail: false }));
    };
  }, [disabled, replay]);
  // Un panneau plein écran (carte 3D, rejeu de combat) masque le tutoriel :
  // il réapparaît à la fermeture plutôt que de recouvrir la scène.
  const hidden = disabled || progress.step >= TUTORIAL_STEPS.length || overlayOpen;
  const stepIndex = Math.min(progress.step, TUTORIAL_STEPS.length);
  const step = hidden ? undefined : TUTORIAL_STEPS[stepIndex];

  useEffect(() => {
    if (step === undefined) return;
    const update = (): void => {
      const element = document.querySelector(step.target);
      if (!(element instanceof HTMLElement)) {
        setRect(null);
        return;
      }
      const box = element.getBoundingClientRect();
      setRect({ top: box.top, left: box.left, width: box.width, height: box.height });
      if (scrolledFor.current !== step.id) {
        scrolledFor.current = step.id;
        if (box.top < 40 || box.bottom > window.innerHeight - 20) {
          if (typeof element.scrollIntoView === 'function') {
            element.scrollIntoView({ block: 'center', behavior: 'smooth' });
          }
        }
      }
    };
    update();
    elementScrollIntoView(step.target);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    const timer = window.setInterval(update, 500);
    const missingTimer = window.setTimeout(() => {
      if (!(document.querySelector(step.target) instanceof HTMLElement)) {
        setMissingTargetId(step.id);
      }
    }, 2_000);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      window.clearInterval(timer);
      window.clearTimeout(missingTimer);
    };
  }, [step, route, restartTick]);

  if (hidden || step === undefined) return null;

  const onRoute = step.route === route;
  const last = stepIndex >= TUTORIAL_STEPS.length - 1;
  const targetMissingFallback = onRoute && rect === null && missingTargetId === step.id;
  const placeTop =
    rect !== null &&
    (rect.top + rect.height > window.innerHeight - 240 ||
      rect.top + rect.height / 2 > window.innerHeight / 2);

  const goNext = (): void => {
    const target = Math.min(progress.step + 1, TUTORIAL_STEPS.length);
    setProgress({
      ...progress,
      step: target,
      done: target >= TUTORIAL_STEPS.length,
    });
  };

  const finish = (): void => {
    setProgress({ step: TUTORIAL_STEPS.length, done: true, skipped: false, replay: false });
  };

  const skip = (): void => {
    setConfirmSkip(true);
  };

  const confirmSkipNow = (): void => {
    setConfirmSkip(false);
    setProgress({ ...progress, skipped: true, replay: false });
  };

  return (
    <div className="tour">
      {rect === null || !onRoute ? null : (
        <div
          className="tour__spotlight"
          style={{
            top: Math.max(4, rect.top - 6),
            left: Math.max(4, rect.left - 6),
            width: rect.width + 12,
            height: rect.height + 12,
          }}
          aria-hidden="true"
        />
      )}
      <div
        className={`tour__card${collapsed ? ' tour__card--collapsed' : ''}`}
        role="region"
        aria-label="Tutoriel"
        data-placement={placeTop ? 'top' : 'bottom'}
      >
        <div className="tour__head">
          <div className="tour__step">
            Étape {Math.min(stepIndex + 1, TUTORIAL_STEPS.length)} / {TUTORIAL_STEPS.length}
            {progress.autoSkipped !== undefined && progress.autoSkipped > 1
              ? ` · ${progress.autoSkipped} étapes déjà accomplies`
              : ''}
          </div>
          <button
            type="button"
            className="btn btn--ghost small tour__toggle"
            onClick={() => setCollapsed((value) => !value)}
            aria-expanded={!collapsed}
          >
            <span>{collapsed ? 'Afficher' : 'Réduire'}</span>
            <span className="tour__chevron" aria-hidden="true">
              ▾
            </span>
          </button>
        </div>
        <h2>{step.title}</h2>
        {collapsed ? null : (
          <div className="tour__body">
            <p>{step.text}</p>
            <p className="tour__hint muted small">
              {replay
                ? 'Relecture : avancez avec « Suivant », rien ne sera modifié.'
                : !onRoute
                  ? 'Ouvrez l’écran de cette étape avec le bouton ci-dessous.'
                  : rect === null
                    ? targetMissingFallback
                      ? 'Élément hors vue : faites défiler la page ou suivez la consigne ci-dessus.'
                      : 'Recherche de l’élément à utiliser sur cet écran…'
                    : step.manual
                      ? last
                        ? 'Lisez cette étape, puis cliquez sur « J’ai compris, terminer » ci-dessous.'
                        : 'Lisez cette étape, puis cliquez sur « Suivant » ci-dessous.'
                      : 'L’élément entouré en bleu est à utiliser. Le tutoriel avance tout seul quand l’action est faite.'}
            </p>
            {confirmSkip ? (
              <div className="tour__actions" role="alert">
                <span className="small muted">
                  Passer le tutoriel ? (Réactivable dans « Aide et glossaire »)
                </span>
                <button type="button" className="btn btn--primary" onClick={confirmSkipNow}>
                  Confirmer
                </button>
                <button type="button" className="btn btn--ghost" onClick={() => setConfirmSkip(false)}>
                  Annuler
                </button>
              </div>
            ) : (
              <div className="tour__actions">
                {onRoute ? null : (
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() =>
                      navigate(
                        step.route as Route,
                        step.id === 'reports' ? 'tab=missions' : undefined,
                      )
                    }
                  >
                    Aller à l’écran
                  </button>
                )}
                {step.manual || replay ? (
                  !last ? (
                    <button type="button" className="btn btn--primary" onClick={goNext}>
                      Suivant
                    </button>
                  ) : null
                ) : null}
                {last ? (
                  <button type="button" className="btn btn--primary" onClick={finish}>
                    J’ai compris, terminer
                  </button>
                ) : null}
                <button type="button" className="btn btn--ghost" onClick={skip}>
                  Passer le tutoriel
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function elementScrollIntoView(selector: string): void {
  const element = document.querySelector(selector);
  if (element instanceof HTMLElement && typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}
