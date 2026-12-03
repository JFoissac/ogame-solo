import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Route } from './Shell.tsx';
import { useGame } from '../gameContext.ts';
import { savePinnedGoal, usePinnedGoal } from '../pinnedGoal.ts';
import { Illustration } from './Illustration.tsx';
import { buildingIllustration, researchIllustration, unitIllustration } from '../illustration.ts';
import { formatResource } from '../format.ts';
import {
  ancestorsOf,
  descendantsOf,
  KIND_LABELS,
  layoutTechGraph,
  searchTechNodes,
  TIER_LABELS,
  TIER_ROMANS,
  unlockingPlan,
  type TechActionRoute,
  type TechEdge,
  type TechGraph,
  type TechKind,
  type TechNode,
  type TechState,
} from '../techTree.ts';

type KindFilter = 'all' | TechKind;
type StateFilter = 'all' | 'unlocked' | 'available' | 'locked';
type EdgeMode = 'selection' | 'all';

const KIND_COLORS: Record<TechKind, string> = {
  building: '#f59e0b',
  research: '#38bdf8',
  ship: '#a78bfa',
  defense: '#fb7185',
};

const KIND_FILTERS: { value: KindFilter; label: string }[] = [
  { value: 'all', label: 'Tous' },
  { value: 'building', label: 'Bâtiments' },
  { value: 'research', label: 'Recherches' },
  { value: 'ship', label: 'Vaisseaux' },
  { value: 'defense', label: 'Défenses' },
];

const STATE_FILTERS: { value: StateFilter; label: string }[] = [
  { value: 'all', label: 'Tous états' },
  { value: 'unlocked', label: 'Débloqués' },
  { value: 'available', label: 'Prochains déblocables' },
  { value: 'locked', label: 'Verrouillés' },
];

const STATE_LABELS: Record<TechState, string> = {
  owned: 'Acquis',
  available: 'Déblocable',
  locked: 'Verrouillé',
};

const ACTION_LABELS: Record<TechActionRoute, string> = {
  buildings: 'Aller à Bâtiments',
  research: 'Aller à Recherche',
  shipyard: 'Aller à Chantier',
  fleet: 'Aller à Flotte',
};

function nodeIllustration(node: TechNode): string {
  if (node.kind === 'building') return buildingIllustration(node.id);
  if (node.kind === 'research') return researchIllustration(node.id);
  return unitIllustration(node.id);
}

function actionRoute(node: TechNode): TechActionRoute {
  if (node.kind === 'building') return 'buildings';
  if (node.kind === 'research') return 'research';
  return 'shipyard';
}

function currentLabel(node: TechNode): string {
  if (node.kind === 'building' || node.kind === 'research') {
    return `Niv. ${node.current}`;
  }
  return `× ${node.current}`;
}

function boardTransform(zoom: number, x: number, y: number): string {
  return `translate(${x}px, ${y}px) scale(${zoom})`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface ViewState {
  zoom: number;
  x: number;
  y: number;
}

function statusClass(state: TechState): string {
  return `tech-node tech-node--${state}`;
}

export function TechTree({
  graph,
  navigate,
  focusNodeKey = null,
}: {
  graph: TechGraph;
  navigate: (route: Route) => void;
  focusNodeKey?: string | null;
}): JSX.Element {
  const { view: gameView, session } = useGame();
  const scope = session.getTutorialScope?.() ?? session.getPlayerPseudo?.() ?? null;
  const seed = gameView.world.seed;
  const empireId = gameView.playerEmpireId;
  const layout = useMemo(() => layoutTechGraph(graph), [graph]);
  const [selectedKey, setSelectedKey] = useState<string | null>(() =>
    focusNodeKey !== null && graph.byKey.has(focusNodeKey) ? focusNodeKey : null,
  );
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [stateFilter, setStateFilter] = useState<StateFilter>('all');
  const [edgeMode, setEdgeMode] = useState<EdgeMode>('selection');
  const pinnedKey = usePinnedGoal(scope, seed, empireId);
  const [view, setView] = useState<ViewState>({ zoom: 0.7, x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef(new Map<string, HTMLButtonElement>());
  const layoutRef = useRef(layout);
  const viewRef = useRef(view);
  useEffect(() => {
    layoutRef.current = layout;
  }, [layout]);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const matches = useMemo(() => searchTechNodes(graph.nodes, query), [graph.nodes, query]);
  const matchKeys = useMemo(() => new Set(matches.map((node) => node.key)), [matches]);
  const focusKey = hoveredKey ?? selectedKey ?? (query.trim().length > 0 ? matches[0]?.key : undefined);
  const upstream = useMemo(
    () => (focusKey === undefined ? new Set<string>() : ancestorsOf(graph, focusKey)),
    [graph, focusKey],
  );
  const downstream = useMemo(
    () => (focusKey === undefined ? new Set<string>() : descendantsOf(graph, focusKey)),
    [graph, focusKey],
  );
  const focusVisible = focusKey !== undefined;

  const fit = useCallback(() => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    const currentLayout = layoutRef.current;
    if (currentLayout.items.length === 0) return;
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    const zoom = clamp(
      Math.min((width - 32) / currentLayout.width, (height - 32) / currentLayout.height, 1),
      0.22,
      1.1,
    );
    setView({
      zoom,
      x: (width - currentLayout.width * zoom) / 2,
      y: (height - currentLayout.height * zoom) / 2,
    });
  }, []);

  /** Première vue : lisible sur desktop, vue d'ensemble sur mobile. */
  const focusView = useCallback(() => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    const currentLayout = layoutRef.current;
    if (currentLayout.items.length === 0) return;
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    if (width < 900) {
      // Sur mobile, la vue d'ensemble est illisible : on garde un zoom
      // utilisable et l'utilisateur déplace le plateau.
      const fitZoom = Math.min((width - 24) / currentLayout.width, (height - 24) / currentLayout.height, 1);
      const zoom = clamp(Math.max(fitZoom, 0.58), 0.58, 0.72);
      setView({ zoom, x: 12, y: 10 });
      return;
    }
    const fitZoom = Math.min((width - 32) / currentLayout.width, (height - 32) / currentLayout.height, 1);
    const zoom = clamp(Math.max(fitZoom, 0.66), 0.66, 0.86);
    setView({ zoom, x: 20, y: 12 });
  }, []);

  useEffect(() => {
    focusView();
  }, [focusView]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const previous = viewRef.current;
      const factor = Math.exp(-event.deltaY * 0.0016);
      const zoom = clamp(previous.zoom * factor, 0.22, 1.6);
      const ratio = zoom / previous.zoom;
      setView({
        zoom,
        x: pointerX - (pointerX - previous.x) * ratio,
        y: pointerY - (pointerY - previous.y) * ratio,
      });
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, []);

  const zoomBy = (factor: number): void => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    const previous = viewRef.current;
    const zoom = clamp(previous.zoom * factor, 0.22, 1.6);
    const ratio = zoom / previous.zoom;
    setView({
      zoom,
      x: width / 2 - (width / 2 - previous.x) * ratio,
      y: height / 2 - (height / 2 - previous.y) * ratio,
    });
  };

  const centerOn = useCallback((key: string) => {
    const item = layoutRef.current.byKey.get(key);
    const viewport = viewportRef.current;
    if (item === undefined || viewport === null) return;
    const previous = viewRef.current;
    const zoom = Math.max(previous.zoom, 0.78);
    setView({
      zoom,
      x: viewport.clientWidth / 2 - (item.x + item.width / 2) * zoom,
      y: viewport.clientHeight / 2 - (item.y + item.height / 2) * zoom,
    });
  }, []);

  const selectNode = useCallback(
    (key: string, shouldCenter = false) => {
      setSelectedKey(key);
      if (shouldCenter) centerOn(key);
    },
    [centerOn],
  );

  useEffect(() => {
    if (focusNodeKey === null || !graph.byKey.has(focusNodeKey)) return;
    const raf = window.requestAnimationFrame(() => {
      setSelectedKey(focusNodeKey);
      centerOn(focusNodeKey);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [focusNodeKey, graph.byKey, centerOn]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input, select, a')) return;
    const viewport = viewportRef.current;
    if (viewport === null) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: viewRef.current.x,
      originY: viewRef.current.y,
    };
    viewport.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    setView((previous) => ({
      ...previous,
      x: drag.originX + event.clientX - drag.startX,
      y: drag.originY + event.clientY - drag.startY,
    }));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (drag === null) return;
    dragRef.current = null;
    setDragging(false);
    const viewport = viewportRef.current;
    if (viewport !== null && viewport.hasPointerCapture(event.pointerId)) {
      viewport.releasePointerCapture(event.pointerId);
    }
  };

  const moveFocus = (fromKey: string, direction: 'left' | 'right' | 'up' | 'down'): void => {
    const current = layoutRef.current.byKey.get(fromKey);
    if (current === undefined) return;
    const currentX = current.x + current.width / 2;
    const currentY = current.y + current.height / 2;
    let best: { key: string; score: number } | null = null;
    for (const item of layoutRef.current.items) {
      if (item.key === fromKey) continue;
      const x = item.x + item.width / 2;
      const y = item.y + item.height / 2;
      const dx = x - currentX;
      const dy = y - currentY;
      let primary: number;
      let secondary: number;
      if (direction === 'left') {
        if (dx >= -1) continue;
        primary = -dx;
        secondary = Math.abs(dy);
      } else if (direction === 'right') {
        if (dx <= 1) continue;
        primary = dx;
        secondary = Math.abs(dy);
      } else if (direction === 'up') {
        if (dy >= -1) continue;
        primary = -dy;
        secondary = Math.abs(dx);
      } else {
        if (dy <= 1) continue;
        primary = dy;
        secondary = Math.abs(dx);
      }
      const score = primary + secondary * 2.4;
      if (best === null || score < best.score) best = { key: item.key, score };
    }
    if (best !== null) nodeRefs.current.get(best.key)?.focus();
  };

  const onNodeKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, key: string): void => {
    const directions: Record<string, 'left' | 'right' | 'up' | 'down'> = {
      ArrowLeft: 'left',
      ArrowRight: 'right',
      ArrowUp: 'up',
      ArrowDown: 'down',
    };
    const direction = directions[event.key];
    if (direction === undefined) return;
    event.preventDefault();
    moveFocus(key, direction);
  };

  const selected = selectedKey === null ? undefined : graph.byKey.get(selectedKey);
  const plan = useMemo(
    () => (selected === undefined ? [] : unlockingPlan(graph, selected.key)),
    [graph, selected],
  );
  const unlocks = useMemo(() => {
    if (selected === undefined) return [];
    return (graph.dependents.get(selected.key) ?? [])
      .map((edge) => ({ edge, node: graph.byKey.get(edge.to) }))
      .filter((entry): entry is { edge: TechEdge; node: TechNode } => entry.node !== undefined)
      .sort((left, right) => left.node.name.localeCompare(right.node.name, 'fr'));
  }, [graph, selected]);

  const counts = useMemo(() => {
    let owned = 0;
    let available = 0;
    let locked = 0;
    for (const node of graph.nodes) {
      if (node.state === 'owned') owned += 1;
      else if (node.state === 'available') available += 1;
      else locked += 1;
    }
    return { owned, available, locked };
  }, [graph.nodes]);

  const availableNow = useMemo(
    () =>
      graph.nodes
        .filter((node) => node.state === 'available')
        .sort((left, right) => left.tier - right.tier || left.name.localeCompare(right.name, 'fr'))
        .slice(0, 6),
    [graph.nodes],
  );

  const nodeMatches = (node: TechNode): boolean => {
    if (kindFilter !== 'all' && node.kind !== kindFilter) return false;
    if (stateFilter === 'unlocked' && node.state === 'locked') return false;
    if (stateFilter === 'available' && node.state !== 'available') return false;
    if (stateFilter === 'locked' && node.state !== 'locked') return false;
    if (query.trim().length > 0 && !matchKeys.has(node.key)) return false;
    return true;
  };

  const edgePath = (fromKey: string, toKey: string): { d: string; labelX: number; labelY: number } | null => {
    const from = layout.byKey.get(fromKey);
    const to = layout.byKey.get(toKey);
    if (from === undefined || to === undefined) return null;
    const x1 = from.x + from.width;
    const y1 = from.y + from.height / 2;
    const x2 = to.x;
    const y2 = to.y + to.height / 2;
    const curve = Math.max(34, Math.abs(x2 - x1) * 0.42);
    return {
      d: `M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 - curve} ${y2}, ${x2} ${y2}`,
      labelX: (x1 + x2) / 2,
      labelY: (y1 + y2) / 2 - 7,
    };
  };

  const onSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter' && matches[0] !== undefined) {
      event.preventDefault();
      selectNode(matches[0].key, true);
    }
    if (event.key === 'Escape') {
      setQuery('');
    }
  };

  return (
    <div className="tech-layout">
      <div className="tech-main">
        <div className="tech-toolbar">
          <div className="tech-search">
            <label className="tech-search__label" htmlFor="tech-search-input">
              Rechercher
            </label>
            <div className="tech-search__field">
              <span className="tech-search__glyph" aria-hidden="true">
                ⌕
              </span>
              <input
                id="tech-search-input"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onSearchKeyDown}
                placeholder="Traqueur, Nanites, IA, Porte spatiale…"
                autoComplete="off"
                aria-controls={query.trim().length > 0 ? 'tech-search-results' : undefined}
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  className="tech-search__clear"
                  aria-label="Effacer la recherche"
                  onClick={() => setQuery('')}
                >
                  ×
                </button>
              ) : null}
            </div>
            {query.trim().length > 0 ? (
              <ul className="tech-search__results" id="tech-search-results">
                {matches.length === 0 ? (
                  <li className="tech-search__empty">Aucune entité ne correspond.</li>
                ) : (
                  matches.map((node) => (
                    <li key={node.key}>
                      <button
                        type="button"
                        className="tech-search__result"
                        onClick={() => {
                          selectNode(node.key, true);
                          setQuery('');
                        }}
                      >
                        <span className="tech-search__dot" style={{ background: KIND_COLORS[node.kind] }} />
                        <span>{node.name}</span>
                        <span className="tech-search__kind">{KIND_LABELS[node.kind]}</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            ) : null}
          </div>

          <div className="tech-filters" role="group" aria-label="Filtrer par catégorie">
            {KIND_FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                className={`tech-filter ${kindFilter === filter.value ? 'tech-filter--active' : ''}`}
                aria-pressed={kindFilter === filter.value}
                onClick={() => setKindFilter(filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </div>

          <div className="tech-filters tech-filters--state" role="group" aria-label="Filtrer par état">
            {STATE_FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                className={`tech-filter ${stateFilter === filter.value ? 'tech-filter--active' : ''}`}
                aria-pressed={stateFilter === filter.value}
                onClick={() => setStateFilter(filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </div>

          <div className="tech-view-actions">
            <button
              type="button"
              className={`tech-filter tech-edge-toggle ${edgeMode === 'all' ? 'tech-filter--active' : ''}`}
              aria-pressed={edgeMode === 'all'}
              title="Basculer entre les liens de la sélection uniquement et tous les liens"
              onClick={() =>
                setEdgeMode((current) => (current === 'selection' ? 'all' : 'selection'))
              }
            >
              {edgeMode === 'selection' ? 'Liens : Sélection' : 'Liens : Tous'}
            </button>
            <div className="tech-zoom" role="group" aria-label="Zoom de l’arbre">
              <button type="button" className="tech-zoom__btn" aria-label="Dézoomer" onClick={() => zoomBy(0.82)}>
                −
              </button>
              <span className="tech-zoom__value">{Math.round(view.zoom * 100)} %</span>
              <button type="button" className="tech-zoom__btn" aria-label="Zoomer" onClick={() => zoomBy(1.22)}>
                +
              </button>
              <button type="button" className="tech-zoom__btn tech-zoom__fit" onClick={fit}>
                Tout ajuster
              </button>
            </div>
          </div>
        </div>

        <div
          className={`tech-viewport ${dragging ? 'tech-viewport--dragging' : ''}`}
          ref={viewportRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          data-testid="tech-viewport"
        >
          <div
            className="tech-board"
            ref={boardRef}
            style={{
              width: layout.width,
              height: layout.height,
              transform: boardTransform(view.zoom, view.x, view.y),
            }}
            role="group"
            aria-label="Arbre technologique interactif"
          >
            <div className="tech-board__grid" aria-hidden="true" />
            {layout.columns.map((column) => (
              <div
                key={column.tier}
                className="tech-column"
                style={{ left: column.x, width: column.width }}
                aria-hidden="true"
              >
                <span className="tech-column__roman">{TIER_ROMANS[column.tier - 1]}</span>
                <span className="tech-column__label">{column.label}</span>
                <span className="tech-column__count">
                  {graph.nodes.filter((node) => node.tier === column.tier).length} entités
                </span>
              </div>
            ))}
            {layout.columns.map((column) => (
              <span
                key={`beam-${column.tier}`}
                className="tech-column__beam"
                style={{ left: column.x + column.width / 2 }}
                aria-hidden="true"
              />
            ))}
            <svg
              className="tech-edges"
              width={layout.width}
              height={layout.height}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              aria-hidden="true"
              focusable="false"
            >
              {graph.edges.map((edge) => {
                const path = edgePath(edge.from, edge.to);
                if (path === null) return null;
                const inUpstream = upstream.has(edge.from) && upstream.has(edge.to);
                const inDownstream = downstream.has(edge.from) && downstream.has(edge.to);
                const active = focusVisible && (inUpstream || inDownstream);
                const hidden = edgeMode === 'selection' && !active;
                const edgeClass = hidden
                  ? 'tech-edge is-hidden'
                  : !focusVisible
                    ? 'tech-edge'
                    : inUpstream
                      ? 'tech-edge is-upstream'
                      : inDownstream
                        ? 'tech-edge is-downstream'
                        : 'tech-edge is-muted';
                return (
                  <g key={`${edge.from}->${edge.to}`} className={edgeClass}>
                    <path d={path.d} />
                    {active ? (
                      <g className="tech-edge__tag">
                        <rect
                          x={path.labelX - 18}
                          y={path.labelY - 7}
                          width={36}
                          height={14}
                          rx={7}
                        />
                        <text x={path.labelX} y={path.labelY + 4} textAnchor="middle">
                          Niv. {edge.level}
                        </text>
                      </g>
                    ) : null}
                  </g>
                );
              })}
            </svg>

            {layout.items.map((item) => {
              const node = graph.byKey.get(item.key);
              if (node === undefined) return null;
              const isFocus = focusKey === node.key;
              const inChain = upstream.has(node.key) || downstream.has(node.key);
              const isDim = focusVisible && !inChain;
              const ghost = !nodeMatches(node);
              const classes = [
                statusClass(node.state),
                isFocus ? 'is-focus' : '',
                selectedKey === node.key ? 'is-selected' : '',
                upstream.has(node.key) && !isFocus ? 'is-upstream' : '',
                downstream.has(node.key) && !isFocus && !upstream.has(node.key) ? 'is-downstream' : '',
                isDim ? 'is-dim' : '',
                ghost ? 'is-ghost' : '',
                query.trim().length > 0 && matchKeys.has(node.key) ? 'is-match' : '',
              ]
                .filter((value) => value.length > 0)
                .join(' ');
              return (
                <button
                  key={node.key}
                  type="button"
                  ref={(element) => {
                    if (element === null) nodeRefs.current.delete(node.key);
                    else nodeRefs.current.set(node.key, element);
                  }}
                  data-tech-key={node.key}
                  data-testid={`tech-node-${node.key}`}
                  className={classes}
                  style={{
                    left: item.x,
                    top: item.y,
                    width: item.width,
                    height: item.height,
                    ['--tech-kind']: KIND_COLORS[node.kind],
                  } as CSSProperties}
                  aria-pressed={selectedKey === node.key}
                  onClick={() => selectNode(node.key)}
                  onDoubleClick={() => selectNode(node.key, true)}
                  onKeyDown={(event) => onNodeKeyDown(event, node.key)}
                  onMouseEnter={() => setHoveredKey(node.key)}
                  onMouseLeave={() => setHoveredKey((current) => (current === node.key ? null : current))}
                  onFocus={() => setHoveredKey(node.key)}
                  onBlur={() => setHoveredKey((current) => (current === node.key ? null : current))}
                >
                  <span className="tech-node__art">
                    <Illustration src={nodeIllustration(node)} alt="" size="icon" />
                  </span>
                  <span className="tech-node__body">
                    <span className="tech-node__kind">{KIND_LABELS[node.kind]}</span>
                    <span className="tech-node__name">{node.name}</span>
                    <span className="tech-node__meta">
                      <span className="tech-node__level">{currentLabel(node)}</span>
                      {node.state === 'locked' ? (
                        <span className="tech-node__lock" title={`${node.missing.length} prérequis manquant(s)`}>
                          <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                            <rect x="2.2" y="5" width="7.6" height="5.4" rx="1.2" />
                            <path d="M4 5V3.7a2 2 0 014 0V5" fill="none" />
                          </svg>
                          {node.missing.length}
                        </span>
                      ) : (
                        <span className="tech-node__status" aria-hidden="true" />
                      )}
                    </span>
                  </span>
                  <span className="tech-node__sr">
                    Palier {TIER_ROMANS[node.tier - 1]}, {STATE_LABELS[node.state]}
                    {node.state === 'locked'
                      ? `, ${node.missing.length} prérequis manquant${node.missing.length > 1 ? 's' : ''}`
                      : ''}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="tech-legend" aria-label="Légende">
            <span className="tech-legend__item">
              <i style={{ background: KIND_COLORS.building }} /> Bâtiment
            </span>
            <span className="tech-legend__item">
              <i style={{ background: KIND_COLORS.research }} /> Recherche
            </span>
            <span className="tech-legend__item">
              <i style={{ background: KIND_COLORS.ship }} /> Vaisseau
            </span>
            <span className="tech-legend__item">
              <i style={{ background: KIND_COLORS.defense }} /> Défense
            </span>
            <span className="tech-legend__sep" />
            <span className="tech-legend__item">
              <i className="tech-legend__state tech-legend__state--owned" /> Acquis
            </span>
            <span className="tech-legend__item">
              <i className="tech-legend__state tech-legend__state--available" /> Déblocable
            </span>
            <span className="tech-legend__item">
              <i className="tech-legend__state tech-legend__state--locked" /> Verrouillé
            </span>
          </div>
          <p className="tech-hint">Molette : zoom · glisser : déplacer · flèches : naviguer</p>
        </div>
      </div>

      <aside className="tech-inspector" aria-label="Plan de déblocage">
        {selected === undefined ? (
          <div className="tech-inspector__empty">
            <p className="tech-eyebrow">Plan de déblocage</p>
            <h2>Sélectionnez une entité</h2>
            <p className="tech-inspector__lead">
              Survoler illumine la chaîne amont et les déblocages ; cliquer ouvre le plan détaillé,
              avec les niveaux manquants et le bouton pour agir.
            </p>
            <div className="tech-stats">
              <div className="tech-stat tech-stat--owned">
                <span>{counts.owned}</span>
                <small>acquis</small>
              </div>
              <div className="tech-stat tech-stat--available">
                <span>{counts.available}</span>
                <small>déblocables</small>
              </div>
              <div className="tech-stat tech-stat--locked">
                <span>{counts.locked}</span>
                <small>verrouillés</small>
              </div>
            </div>
            <h3 className="tech-inspector__subhead">Déblocables maintenant</h3>
            {availableNow.length === 0 ? (
              <p className="tech-inspector__note">Aucun nouveau déblocage : montez les prérequis en tête de chaîne.</p>
            ) : (
              <ul className="tech-quicklist">
                {availableNow.map((node) => (
                  <li key={node.key}>
                    <button type="button" onClick={() => selectNode(node.key, true)}>
                      <span className="tech-search__dot" style={{ background: KIND_COLORS[node.kind] }} />
                      <span>{node.name}</span>
                      <span className="tech-quicklist__tier">{TIER_ROMANS[node.tier - 1]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="tech-inspector__note">
              Astuce : « Tout ajuster » affiche les sept paliers d’un coup ; la molette et le
              glisser gardent la carte lisible.
            </p>
            <p className="tech-inspector__note">
              Les 63 entités viennent du catalogue : aucun nœud n’est codé en dur.
            </p>
          </div>
        ) : (
          <div className="tech-detail">
            <div className="tech-detail__hero">
              <Illustration src={nodeIllustration(selected)} alt="" size="thumb" className="tech-detail__art" />
              <div className="tech-detail__head">
                <p className="tech-eyebrow" style={{ color: KIND_COLORS[selected.kind] }}>
                  {KIND_LABELS[selected.kind]} · Palier {TIER_ROMANS[selected.tier - 1]} · {TIER_LABELS[selected.tier - 1]}
                </p>
                <h2>{selected.name}</h2>
                <div className="tech-detail__chips">
                  <span className={`tech-status tech-status--${selected.state}`}>{STATE_LABELS[selected.state]}</span>
                  <span className="tech-chip">{currentLabel(selected)}</span>
                  {selected.cost === null ? null : (
                    <span className="tech-chip tech-chip--cost">
                      {formatResource(selected.cost.metal * 1000)} M ·{' '}
                      {formatResource(selected.cost.crystal * 1000)} C ·{' '}
                      {formatResource(selected.cost.deuterium * 1000)} D
                    </span>
                  )}
                </div>
              </div>
            </div>
            <p className="tech-detail__effect">{selected.description}</p>
            <div className="tech-detail__actions">
              <button
                type="button"
                className="btn btn--primary tech-detail__cta"
                onClick={() => navigate(actionRoute(selected))}
              >
                {ACTION_LABELS[actionRoute(selected)]}
              </button>
              <button
                type="button"
                className={`btn ${pinnedKey === selected.key ? 'btn--preorder' : 'btn--ghost'} tech-detail__pin`}
                aria-pressed={pinnedKey === selected.key}
                onClick={() =>
                  savePinnedGoal(
                    scope,
                    seed,
                    empireId,
                    pinnedKey === selected.key ? null : selected.key,
                  )
                }
              >
                {pinnedKey === selected.key ? 'Objectif épinglé · Retirer' : 'Épingler en objectif'}
              </button>
            </div>

            <section className="tech-plan" aria-labelledby="tech-plan-title">
              <div className="tech-plan__head">
                <h3 id="tech-plan-title">Plan de déblocage</h3>
                <span className="tech-plan__count">
                  {plan.length === 0 ? 'complet' : `${plan.length} étape${plan.length > 1 ? 's' : ''}`}
                </span>
              </div>
              {plan.length === 0 ? (
                <p className="tech-plan__done">
                  Tous les prérequis sont remplis. Vous pouvez lancer cette entité dès maintenant.
                </p>
              ) : (
                <ol className="tech-plan__steps">
                  {plan.map((step) => (
                    <li key={step.key} className="tech-step">
                      <div className="tech-step__line">
                        <span className="tech-step__name">{step.name}</span>
                        <span className="tech-step__numbers">
                          {step.current} / {step.required}
                        </span>
                      </div>
                      <div className="tech-step__bar" aria-hidden="true">
                        <span style={{ width: `${clamp(step.current / Math.max(1, step.required), 0, 1) * 100}%` }} />
                      </div>
                      <div className="tech-step__foot">
                        <span className="tech-step__gap">
                          {step.current === 0
                            ? step.kind === 'moon'
                              ? 'Lune à coloniser'
                              : step.kind === 'research'
                                ? 'À rechercher'
                                : step.kind === 'building'
                                  ? 'À construire'
                                  : 'À produire'
                            : `Manque ${step.gap} ${step.unit === 'niveaux' ? (step.gap > 1 ? 'niveaux' : 'niveau') : 'unité'}`}
                        </span>
                        <button
                          type="button"
                          className="tech-step__action"
                          onClick={() => navigate(step.route)}
                        >
                          {ACTION_LABELS[step.route]}
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section className="tech-unlocks" aria-labelledby="tech-unlocks-title">
              <div className="tech-plan__head">
                <h3 id="tech-unlocks-title">Débloque ensuite</h3>
                <span className="tech-plan__count">{unlocks.length}</span>
              </div>
              {unlocks.length === 0 ? (
                <p className="tech-plan__done">Fin de branche : aucun déblocage direct.</p>
              ) : (
                <ul className="tech-unlocklist">
                  {unlocks.map(({ edge, node }) => (
                    <li key={node.key}>
                      <button type="button" onClick={() => selectNode(node.key, true)}>
                        <span className="tech-search__dot" style={{ background: KIND_COLORS[node.kind] }} />
                        <span>{node.name}</span>
                        <span className="tech-unlocklist__level">Niv. {edge.level}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}
