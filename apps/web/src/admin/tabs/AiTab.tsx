import { useCallback, useMemo, useState } from 'react';
import {
  memoryKindLabel,
  personalityLabel,
  planGoalLabel,
  postureLabel,
  researchLabel,
} from '../aiLabels.ts';
import {
  adminFetch,
  adminMutate,
  formatGameMs,
  formatInt,
  mutationErrorMessage,
  prodGuard,
  type AdminHealth,
} from '../api.ts';
import { IconChevronRight, IconClose, IconSearch } from '../components/icons.tsx';
import { Badge, ConfirmDialog, DataTable, Empty, ErrorBox, Spinner, Toast, type ToastData } from '../components/ui.tsx';
import { useWorldGet } from '../useWorldGet.ts';

/** Forme de `empiresView` (routes.ts). `llmDirective` et `aiLastError` n'y figurent pas encore : affichés s'ils arrivent. */
interface EmpireRow {
  id: number;
  name: string;
  alive: boolean;
  personality: string | null;
  posture: string;
  plan: { goal: string; since: number } | null;
  power: number;
  planets: number;
  resourcesMilli: { metal: number; crystal: number; deuterium: number };
  fleets: number;
  researchOrder: { researchId: string; targetLevel: number; finishAt: number } | null;
  memory: { at: number; kind: string; otherId: number | null; magnitude: number }[];
  llmDirective?: { goal: string; expiresAt: number } | null;
  aiLastError?: string | null;
}

const load = async (base: string) => {
  const [list, health] = await Promise.all([
    adminFetch<{ empires: EmpireRow[] }>(`${base}/ai/empires`),
    adminFetch<AdminHealth>('/api/admin/health'),
  ]);
  return { empires: list.empires, health };
};

type Cycle = 'strategy' | 'ops' | 'director';
type SortField = 'power' | 'resources' | 'fleets';
type SortDir = 'asc' | 'desc';

const CYCLES: [Cycle, string][] = [
  ['strategy', 'Stratégie'],
  ['ops', 'Opérations'],
  ['director', 'Directeur'],
];
const units = (milli: number) => formatInt(Math.floor(milli / 1000));
const totalResourcesMilli = (row: EmpireRow) =>
  row.resourcesMilli.metal + row.resourcesMilli.crystal + row.resourcesMilli.deuterium;

function translatedPlan(row: EmpireRow): { text: string; raw: string } {
  const posture = postureLabel(row.posture);
  if (row.plan === null) return { text: posture.label, raw: posture.raw };
  const goal = planGoalLabel(row.plan.goal);
  return {
    text: `${posture.label} / ${goal.label}`,
    raw: `${posture.raw} / ${goal.raw}`,
  };
}

export function AiTab({ slug }: { slug: string }) {
  const { data, error, retry } = useWorldGet(slug, load);
  const [filter, setFilter] = useState('');
  const [sortField, setSortField] = useState<SortField>('power');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [pending, setPending] = useState<{ empire: EmpireRow; cycle: Cycle; label: string } | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [triggerError, setTriggerError] = useState<string | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const rows = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const factor = sortDir === 'desc' ? -1 : 1;
    return (data?.empires ?? [])
      .filter((row) => row.name.toLowerCase().includes(needle))
      .sort((a, b) => {
        const va = sortField === 'power' ? a.power : sortField === 'resources' ? totalResourcesMilli(a) : a.fleets;
        const vb = sortField === 'power' ? b.power : sortField === 'resources' ? totalResourcesMilli(b) : b.fleets;
        return (va - vb) * factor;
      });
  }, [data, filter, sortField, sortDir]);

  if (error !== null) return <ErrorBox error={error} onRetry={retry} />;
  if (data === null) return <Spinner />;
  const selected = data.empires.find((row) => row.id === selectedId) ?? null;
  const guard = prodGuard(data.health, 'allowTimeWarp');

  const trigger = async (target: { empire: EmpireRow; cycle: Cycle; label: string }) => {
    setPending(null);
    setTriggerError(null);
    try {
      await adminMutate<{ ok: true }>(`/api/admin/worlds/${encodeURIComponent(slug)}/ai/trigger`, 'POST', {
        empireId: target.empire.id,
        cycle: target.cycle,
      });
      setToast({ id: Date.now(), message: `Cycle ${target.label} exécuté pour ${target.empire.name}`, tone: 'ok' });
      retry();
    } catch (caught) {
      setTriggerError(mutationErrorMessage(caught));
    }
  };

  return (
    <div className={selected === null ? 'adm-stack' : 'adm-split'}>
      <section className="adm-panel" aria-labelledby="ai-head">
        <header className="adm-panel__head">
          <div>
            <h2 id="ai-head" className="adm-h2">
              Empires IA
            </h2>
            <p className="adm-meta">Cliquez sur un empire pour ouvrir l’inspecteur ou sur une colonne pour trier.</p>
          </div>
          <label className="adm-field adm-field--inline">
            <span>Filtrer par nom</span>
            <span className="adm-search-wrap">
              <IconSearch className="adm-search-wrap__icon" />
              <input
                type="search"
                className="adm-input"
                placeholder="Rechercher un empire…"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
            </span>
          </label>
        </header>
        <DataTable<EmpireRow>
          caption="Empires IA triables par puissance, ressources ou flottes"
          rows={rows}
          rowKey={(row) => String(row.id)}
          selectedKey={selectedId === null ? null : String(selectedId)}
          onRowSelect={(row) => setSelectedId(row.id)}
          empty="Aucun empire."
          columns={[
            {
              key: 'name',
              header: 'Nom',
              render: (row) => (
                <button
                  type="button"
                  className="adm-row-btn"
                  aria-current={row.id === selectedId ? 'true' : undefined}
                  onClick={(event) => {
                    event.stopPropagation();
                    setSelectedId(row.id);
                  }}
                >
                  {row.name}
                </button>
              ),
            },
            {
              key: 'personality',
              header: 'Personnalité',
              render: (row) => {
                const p = personalityLabel(row.personality);
                return p === null ? '—' : <span title={p.raw}>{p.label}</span>;
              },
            },
            {
              key: 'plan',
              header: 'Posture / plan',
              render: (row) => {
                const plan = translatedPlan(row);
                return <span title={plan.raw}>{plan.text}</span>;
              },
            },
            {
              key: 'power',
              header: 'Puissance',
              align: 'right',
              mono: true,
              sortActive: sortField === 'power' ? sortDir : null,
              onSort: () => toggleSort('power'),
              render: (row) => formatInt(row.power),
            },
            { key: 'planets', header: 'Planètes', align: 'right', mono: true },
            {
              key: 'res',
              header: 'Ressources (M / C / D)',
              mono: true,
              sortActive: sortField === 'resources' ? sortDir : null,
              onSort: () => toggleSort('resources'),
              render: (row) =>
                `${units(row.resourcesMilli.metal)} / ${units(row.resourcesMilli.crystal)} / ${units(row.resourcesMilli.deuterium)}`,
            },
            {
              key: 'fleets',
              header: 'Flottes en vol',
              align: 'right',
              mono: true,
              sortActive: sortField === 'fleets' ? sortDir : null,
              onSort: () => toggleSort('fleets'),
            },
            {
              key: 'research',
              header: 'Recherche',
              render: (row) => {
                if (row.researchOrder === null) return '—';
                const res = researchLabel(row.researchOrder.researchId);
                return (
                  <span title={res.raw}>
                    {res.label} {row.researchOrder.targetLevel} → {formatGameMs(row.researchOrder.finishAt)}
                  </span>
                );
              },
            },
            { key: 'memory', header: 'Mémoire', align: 'right', mono: true, render: (row) => formatInt(row.memory.length) },
            {
              key: 'directive',
              header: 'Directive LLM',
              render: (row) => {
                if (row.llmDirective === undefined || row.llmDirective === null) return '—';
                const g = planGoalLabel(row.llmDirective.goal);
                return <Badge tone="info" title={g.raw}>{g.label}</Badge>;
              },
            },
            {
              key: 'open',
              header: '',
              align: 'right',
              render: () => (
                <span className="adm-row-chevron" aria-hidden="true">
                  <IconChevronRight />
                </span>
              ),
            },
          ]}
        />
      </section>
      {selected !== null && (
        <aside className="adm-panel adm-inspector" aria-labelledby="ai-detail">
          <header className="adm-panel__head">
            <div>
              <h2 id="ai-detail" className="adm-h2">
                {selected.name}
              </h2>
              <p className="adm-meta" title={translatedPlan(selected).raw}>
                Plan : {translatedPlan(selected).text}
              </p>
            </div>
            <button
              type="button"
              className="adm-btn adm-btn--ghost adm-btn--icon"
              aria-label="Fermer l’inspecteur"
              onClick={() => setSelectedId(null)}
            >
              <IconClose />
            </button>
          </header>
          <div className="adm-inspector__actions">
            {CYCLES.map(([cycle, label]) => (
              <button
                key={cycle}
                type="button"
                className="adm-btn adm-btn--sm"
                disabled={guard !== null}
                aria-label={`Forcer le cycle ${label} de ${selected.name}`}
                onClick={() => setPending({ empire: selected, cycle, label })}
              >
                {label}
              </button>
            ))}
          </div>
          {guard !== null && <p className="adm-meta">{guard}</p>}
          {triggerError !== null && (
            <p className="adm-field__error" role="alert">
              {triggerError}
            </p>
          )}
          {selected.aiLastError !== undefined && selected.aiLastError !== null && (
            <p className="adm-error">Dernière erreur IA : {selected.aiLastError}</p>
          )}
          <div>
            <h3 className="adm-h3">Derniers souvenirs</h3>
            {selected.memory.length === 0 ? (
              <Empty message="Aucun souvenir." />
            ) : (
              <ul className="adm-memory-list">
                {selected.memory
                  .slice(-5)
                  .reverse()
                  .map((entry, index) => {
                    const mem = memoryKindLabel(entry.kind);
                    return (
                      <li key={`${entry.at}-${index}`}>
                        <span className="adm-memory-kind" title={mem.raw}>
                          {mem.label}
                        </span>{' '}
                        · autre {entry.otherId === null ? '—' : `#${entry.otherId}`} · magnitude{' '}
                        <span className="adm-mono">{formatInt(entry.magnitude)}</span> ·{' '}
                        <span className="adm-mono">{formatGameMs(entry.at)}</span>
                      </li>
                    );
                  })}
              </ul>
            )}
          </div>
        </aside>
      )}
      {pending !== null && (
        <ConfirmDialog
          title={`Forcer un cycle IA sur ${pending.empire.name} ?`}
          confirmLabel={`Lancer ${pending.label}`}
          onConfirm={() => void trigger(pending)}
          onCancel={() => setPending(null)}
        >
          <p>L'IA agira à cet instant.</p>
        </ConfirmDialog>
      )}
      <Toast toast={toast} onClose={closeToast} />
    </div>
  );
}
