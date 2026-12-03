import { useEffect, useMemo, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useGame } from '../gameContext.ts';
import type { Route } from '../components/Shell.tsx';
import { TechTree } from '../components/TechTree.tsx';
import { GlossaryList } from '../components/Glossary.tsx';
import { Panel } from '../components/ui.tsx';
import { buildTechGraph } from '../techTree.ts';
import { routeLabel, routeLock, UNLOCK_GUIDE } from '../unlocks.ts';
import { formatGameDate } from '../format.ts';
import { CHANGELOG } from '../changelog.ts';

type HelpTab = 'tree' | 'guide' | 'glossary' | 'news';

const TABS: { id: HelpTab; label: string; hint: string }[] = [
  { id: 'tree', label: 'Arbre technologique', hint: 'Les 60 entités et leurs dépendances' },
  { id: 'guide', label: 'Guide & Raccourcis', hint: 'Progression, tutoriel et clavier' },
  { id: 'glossary', label: 'Glossaire', hint: 'Les mots du jeu, en une phrase' },
  { id: 'news', label: 'Nouveautés', hint: 'Le journal des mises à jour' },
];

function currentParams(): { tab: HelpTab; node: string | null } {
  if (typeof window === 'undefined') return { tab: 'tree', node: null };
  const query = window.location.hash.split('?')[1] ?? '';
  const params = new URLSearchParams(query);
  const tabRaw = params.get('tab');
  const tab: HelpTab =
    tabRaw === 'guide' || tabRaw === 'glossary' || tabRaw === 'news' ? tabRaw : 'tree';
  const node = params.get('node');
  return { tab, node: node !== null && node.length > 0 ? node : null };
}

function tabHash(tab: HelpTab): string {
  return `#/help?tab=${tab}`;
}

export function Help({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view } = useGame();
  const [tab, setTab] = useState<HelpTab>(() => currentParams().tab);
  const [focusNodeKey, setFocusNodeKey] = useState<string | null>(() => currentParams().node);
  const planet =
    view.world.planets.find((item) => item.id === view.selectedPlanetId) ??
    view.world.planets.find((item) => item.ownerId === view.playerEmpireId);
  const graph = useMemo(
    () => buildTechGraph(view.world, view.playerEmpireId, view.selectedPlanetId),
    [view.world, view.playerEmpireId, view.selectedPlanetId],
  );

  useEffect(() => {
    const onHash = (): void => {
      const next = currentParams();
      setTab(next.tab);
      setFocusNodeKey(next.node);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const selectTab = (next: HelpTab, shouldFocus = false): void => {
    setTab(next);
    if (typeof window !== 'undefined' && window.location.hash !== tabHash(next)) {
      window.history.replaceState(null, '', tabHash(next));
    }
    if (shouldFocus) {
      window.requestAnimationFrame(() => {
        document.getElementById(`help-tab-${next}`)?.focus();
      });
    }
  };

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number): void => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = TABS.length - 1;
    const next = nextIndex === null ? undefined : TABS[nextIndex];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(next.id, true);
  };

  const counts = graph.nodes.reduce(
    (accumulator, node) => {
      accumulator[node.kind] += 1;
      return accumulator;
    },
    { building: 0, research: 0, ship: 0, defense: 0 },
  );

  return (
    <div className="help-screen">
      <header className="screen-head screen-hero screen-hero--help">
        <div>
          <p className="help-kicker">Héritage Stellaire · Centre de connaissances</p>
          <h1>Aide &amp; Glossaire</h1>
          <p>
            Arbre technologique complet, guide de progression et glossaire. Contexte :{' '}
            <strong>{planet?.name ?? 'planète inconnue'}</strong>
            {planet === undefined
              ? null
              : ` · ${planet.coord.galaxy}:${planet.coord.system}:${planet.coord.position}${planet.isMoon ? ' · lune' : ''}`}{' '}
            · {formatGameDate(view.world.nowMs)}
          </p>
        </div>
        <div className="help-orbit" aria-hidden="true">
          <span>{graph.nodes.length}</span>
          <small>entités cartographiées</small>
          <em>
            {counts.building} bât. · {counts.research} rech. · {counts.ship} vais. · {counts.defense} déf.
          </em>
        </div>
      </header>

      <div className="help-tabs" role="tablist" aria-label="Aide">
        {TABS.map((entry, index) => (
          <button
            key={entry.id}
            id={`help-tab-${entry.id}`}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            aria-controls={`help-panel-${entry.id}`}
            tabIndex={tab === entry.id ? 0 : -1}
            className={`help-tab ${tab === entry.id ? 'help-tab--active' : ''}`}
            onClick={() => selectTab(entry.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            <span className="help-tab__label">{entry.label}</span>
            <span className="help-tab__hint">
              {entry.id === 'tree' ? `${graph.nodes.length} entités et leurs dépendances` : entry.hint}
            </span>
          </button>
        ))}
      </div>

      {tab === 'tree' ? (
        <section
          id="help-panel-tree"
          role="tabpanel"
          aria-labelledby="help-tab-tree"
          className="help-panel"
        >
          <TechTree graph={graph} navigate={navigate} focusNodeKey={focusNodeKey} />
        </section>
      ) : null}

      {tab === 'guide' ? (
        <section
          id="help-panel-guide"
          role="tabpanel"
          aria-labelledby="help-tab-guide"
          className="help-panel help-guide"
        >
          <Panel
            className="help-guide__tutoriel"
            title="Revoir le tutoriel"
            subtitle="Les 10 étapes reprennent depuis le début, sans perdre la partie."
          >
            <p className="help-guide__lead">
              Le tutoriel reste disponible à tout moment. Vous pouvez aussi le passer : il ne
              verrouille aucun écran et cette aide garde les seuils à jour.
            </p>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                window.dispatchEvent(new Event('hs:tutorial-restart'));
                navigate('today');
              }}
            >
              Revoir le tutoriel
            </button>
          </Panel>

          <Panel
            className="help-guide__unlocks"
            title="Déblocage des écrans"
            subtitle="L’état est lu en direct sur la partie ; chaque ligne mène à l’écran où agir."
          >
            <div className="help-unlocks">
              {UNLOCK_GUIDE.map((entry) => {
                const lock = routeLock(view, entry.route);
                return (
                  <article key={entry.route} className={`help-unlock ${lock.locked ? 'is-locked' : 'is-open'}`}>
                    <div className="help-unlock__body">
                      <div className="help-unlock__head">
                        <h3>{routeLabel(entry.route)}</h3>
                        <span className={`tech-status ${lock.locked ? 'tech-status--locked' : 'tech-status--owned'}`}>
                          {lock.locked ? 'Verrouillé' : 'Débloqué'}
                        </span>
                      </div>
                      <p>{entry.requirement}</p>
                      <small>
                        {lock.locked
                          ? `À remplir dans ${routeLabel(entry.where)}${lock.requirement === undefined ? '' : ` — ${lock.requirement}`}`
                          : 'Écran accessible depuis le menu.'}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="btn btn--ghost small"
                      onClick={() => navigate(lock.locked ? entry.where : entry.route)}
                    >
                      {lock.locked ? `Aller à ${routeLabel(entry.where)}` : `Ouvrir ${routeLabel(entry.route)}`}
                    </button>
                  </article>
                );
              })}
            </div>
          </Panel>

          <Panel
            className="help-guide__shortcuts"
            title="Raccourcis clavier"
            subtitle="Hors champ de saisie."
          >
            <dl className="kv help-shortcuts">
              <dt>1 – 9, 0</dt>
              <dd>Écrans de gauche, dans l’ordre où ils se débloquent</dd>
              <dt>S</dt>
              <dd>Réglages</dd>
              <dt>?</dt>
              <dd>Ouvre cette aide ; depuis cette aide, revient à l’écran précédent</dd>
              <dt>Échap</dt>
              <dd>Ferme un panneau ou un menu ouvert</dd>
              <dt>← ↑ ↓ →</dt>
              <dd>Dans l’arbre technologique, passe de nœud en nœud</dd>
              <dt>Molette</dt>
              <dd>Zoome l’arbre ; glisser le fond le déplace</dd>
            </dl>
          </Panel>

          <Panel
            className="help-guide__tree"
            title="Ce que contient l’arbre"
            subtitle="Source unique : le catalogue du jeu."
          >
            <ul className="help-checks">
              <li>
                <strong>{graph.nodes.length} entités</strong> : {counts.building} bâtiments,{' '}
                {counts.research} recherches, {counts.ship} vaisseaux et {counts.defense} défenses.
              </li>
              <li>Chaque lien affiche le niveau requis ; les seuils implicites (laboratoire, chantier) sont inclus.</li>
              <li>Les paliers I à VII viennent de la profondeur réelle des prérequis, pas d’une liste manuelle.</li>
              <li>Le plan de déblocage remonte toute la chaîne et mène directement à l’écran d’action.</li>
            </ul>
          </Panel>
        </section>
      ) : null}

      {tab === 'news' ? (
        <section
          id="help-panel-news"
          role="tabpanel"
          aria-labelledby="help-tab-news"
          className="help-panel"
        >
          <Panel title="Nouveautés" subtitle="Chaque mise à jour ajoute une entrée en tête.">
            <div className="changelog changelog--list">
              {CHANGELOG.map((entry) => (
                <article key={entry.version} className="changelog__entry">
                  <header>
                    <h3>{entry.title}</h3>
                    <span className="mono small muted">{entry.version}</span>
                  </header>
                  {entry.sections.map((section) => (
                    <section key={section.title} className="changelog__section">
                      <h4>{section.title}</h4>
                      <ul>
                        {section.items.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </article>
              ))}
            </div>
          </Panel>
        </section>
      ) : null}

      {tab === 'glossary' ? (
        <section
          id="help-panel-glossary"
          role="tabpanel"
          aria-labelledby="help-tab-glossary"
          className="help-panel"
        >
          <Panel title="Glossaire" subtitle="Les mots réellement affichés, expliqués en une phrase.">
            <GlossaryList />
          </Panel>
        </section>
      ) : null}
    </div>
  );
}
