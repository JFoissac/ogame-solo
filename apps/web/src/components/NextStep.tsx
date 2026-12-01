import { useState, type JSX } from 'react';
import { useAdviceCompletion } from './useAdviceCompletion.ts';
import { recommendedAction } from '../advisor.ts';
import { useGame } from '../gameContext.ts';
import { screenIllustration } from '../illustration.ts';
import type { Route } from './Shell.tsx';
import { Illustration } from './Illustration.tsx';
import { useToast } from './Toast.tsx';

export function NextStep({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const advice = recommendedAction(view, previews);
  const adviceCompleted = useAdviceCompletion(advice.title);
  const [pending, setPending] = useState(false);

  // Cible de construction : le bandeau exécute la commande, il ne navigue pas.
  const buildTargetId =
    advice.command?.type === 'enqueueBuilding' ? advice.command.buildingId : undefined;
  const target =
    buildTargetId === undefined
      ? undefined
      : previews.buildings.find((option) => option.id === buildTargetId);
  const queueBusy =
    (view.world.planets.find((planet) => planet.id === view.selectedPlanetId)?.buildingQueue
      .length ?? 0) > 0;
  const blocker = target !== undefined && target.blockers.length > 0 ? target.blockers[0] : null;
  const disabled = pending || blocker !== null || (advice.command !== undefined && queueBusy);
  const label = pending
    ? 'Envoi…'
    : blocker !== null
      ? blocker
      : advice.command !== undefined && queueBusy
        ? 'File occupée'
        : advice.action;

  const run = async (): Promise<void> => {
    if (disabled) return;
    if (advice.command === undefined) {
      navigate(advice.route);
      return;
    }
    setPending(true);
    const result = await session.command(advice.command);
    setPending(false);
    if (!result.ok) notify(result.message, 'error');
  };

  return (
    <section className={`next-step next-step--${advice.tone}`} aria-label="Prochaine étape conseillée">
      <Illustration src={screenIllustration('empire')} alt="" size="icon" />
      <div className="next-step__text">
        <span className={`next-step__label${adviceCompleted ? ' is-done' : ''}`}>
          {adviceCompleted ? '✓ Étape complétée !' : 'Prochaine étape conseillée'}
        </span>
        <strong>{advice.title}</strong>
        <span className="muted small">{advice.text}</span>
      </div>
      <button
        type="button"
        className="btn btn--primary"
        onClick={() => void run()}
        disabled={disabled}
        aria-busy={pending}
        title={blocker ?? undefined}
      >
        {label}
      </button>
    </section>
  );
}
