import { useId, useMemo, useState, type JSX, type ReactNode } from 'react';
import { GLOSSARY, GLOSSARY_THEMES, glossary, type GlossaryTheme } from '../glossary.ts';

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

type ThemeFilter = 'all' | GlossaryTheme;

/** Glossaire filtrable par recherche et par thème, groupé en cartes lisibles. */
export function GlossaryList(): JSX.Element {
  const [query, setQuery] = useState('');
  const [themeFilter, setThemeFilter] = useState<ThemeFilter>('all');
  const needle = normalize(query);

  const searchMatches = useMemo(() => {
    if (needle.length === 0) return GLOSSARY;
    return GLOSSARY.filter((entry) =>
      normalize(`${entry.term} ${entry.definition} ${(entry.aliases ?? []).join(' ')}`).includes(needle),
    );
  }, [needle]);

  const entries = useMemo(() => {
    if (themeFilter === 'all') return searchMatches;
    return searchMatches.filter((entry) => entry.theme === themeFilter);
  }, [searchMatches, themeFilter]);

  const groups = useMemo(() => {
    return GLOSSARY_THEMES.map((theme) => ({
      ...theme,
      items: entries.filter((entry) => entry.theme === theme.id),
    })).filter((group) => group.items.length > 0);
  }, [entries]);

  return (
    <div className="glossary">
      <div className="glossary__controls">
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

        <div className="glossary__themes" role="group" aria-label="Filtrer par thème">
          <button
            type="button"
            className={`tech-filter ${themeFilter === 'all' ? 'tech-filter--active' : ''}`}
            aria-pressed={themeFilter === 'all'}
            onClick={() => setThemeFilter('all')}
          >
            Tous les thèmes ({searchMatches.length})
          </button>
          {GLOSSARY_THEMES.map((theme) => {
            const count = searchMatches.filter((entry) => entry.theme === theme.id).length;
            return (
              <button
                key={theme.id}
                type="button"
                className={`tech-filter ${themeFilter === theme.id ? 'tech-filter--active' : ''}`}
                aria-pressed={themeFilter === theme.id}
                onClick={() => setThemeFilter(theme.id)}
              >
                {theme.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="glossary__empty">
          Aucun terme ne correspond à « {query.trim() || GLOSSARY_THEMES.find((t) => t.id === themeFilter)?.label} ».
        </p>
      ) : (
        <div className="glossary-groups">
          {groups.map((group) => (
            <section key={group.id} className="glossary-group" aria-labelledby={`glossary-theme-${group.id}`}>
              <header className="glossary-group__head">
                <h3 id={`glossary-theme-${group.id}`}>{group.label}</h3>
                <span className="glossary-group__count">{group.items.length}</span>
              </header>
              <dl className="glossary-cards">
                {group.items.map((entry) => (
                  <div key={entry.id} className="glossary-card">
                    <dt>{entry.term}</dt>
                    <dd>{entry.definition}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
