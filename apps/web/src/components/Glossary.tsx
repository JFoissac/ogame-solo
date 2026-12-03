import { useId, useMemo, useState, type JSX, type ReactNode } from 'react';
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

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** Glossaire filtrable : la recherche couvre le terme, la définition et les alias. */
export function GlossaryList(): JSX.Element {
  const [query, setQuery] = useState('');
  const needle = normalize(query);
  const entries = useMemo(() => {
    if (needle.length === 0) return GLOSSARY;
    return GLOSSARY.filter((entry) =>
      normalize(`${entry.term} ${entry.definition} ${(entry.aliases ?? []).join(' ')}`).includes(needle),
    );
  }, [needle]);

  return (
    <div className="glossary">
      <div className="glossary__search">
        <label htmlFor="glossary-filter">Filtrer le glossaire</label>
        <input
          id="glossary-filter"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Énergie, lune, soute, verrouillage…"
          autoComplete="off"
        />
        <span className="glossary__count" aria-live="polite">
          {entries.length} / {GLOSSARY.length} termes
        </span>
      </div>
      {entries.length === 0 ? (
        <p className="glossary__empty">Aucun terme ne correspond à « {query} ».</p>
      ) : (
        <dl className="glossary-list">
          {entries.map((entry) => (
            <div key={entry.id}>
              <dt>{entry.term}</dt>
              <dd>{entry.definition}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
