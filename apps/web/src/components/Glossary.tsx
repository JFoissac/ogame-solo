import { useId, type JSX, type ReactNode } from 'react';
import { GLOSSARY, glossary } from '../glossary.ts';

export function GlossaryTerm({
  id,
  children,
}: {
  id: string;
  children?: ReactNode;
}): JSX.Element {
  const entry = glossary(id);
  const tooltipId = useId();
  const label = children ?? entry?.term ?? id;
  if (entry === undefined) return <>{label}</>;
  return (
    <span className="glossary-term">
      <button type="button" className="glossary-trigger" aria-describedby={tooltipId}>
        {label}
      </button>
      <span className="glossary-tip" role="tooltip" id={tooltipId}>
        {entry.definition}
      </span>
    </span>
  );
}

export function GlossaryList(): JSX.Element {
  return (
    <dl className="glossary-list">
      {GLOSSARY.map((entry) => (
        <div key={entry.id}>
          <dt>{entry.term}</dt>
          <dd>{entry.definition}</dd>
        </div>
      ))}
    </dl>
  );
}
