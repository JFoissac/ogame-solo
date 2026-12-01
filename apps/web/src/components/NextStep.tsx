import type { JSX } from 'react';
import { useAdviceCompletion } from './useAdviceCompletion.ts';
import { recommendedAction } from '../advisor.ts';
import { useGame } from '../gameContext.ts';
import { screenIllustration } from '../illustration.ts';
import type { Route } from './Shell.tsx';
import { Illustration } from './Illustration.tsx';

export function NextStep({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, previews } = useGame();
  const advice = recommendedAction(view, previews);
  const adviceCompleted = useAdviceCompletion(advice.title);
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
      <button type="button" className="btn btn--primary" onClick={() => navigate(advice.route)}>
        {advice.action}
      </button>
    </section>
  );
}
