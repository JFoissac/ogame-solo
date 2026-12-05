import { useCallback, useMemo, useState } from 'react';
import {
  adminFetch,
  adminMutate,
  formatGameMs,
  formatInt,
  mutationErrorMessage,
  prodGuard,
  type AdminHealth,
} from '../api.ts';
import { ConfirmDialog, DataTable, Empty, ErrorBox, Spinner, Toast, type ToastData } from '../components/ui.tsx';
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
const CYCLES: [Cycle, string][] = [
  ['strategy', 'Stratégie'],
  ['ops', 'Opérations'],
  ['director', 'Directeur'],
];
const units = (milli: number) => formatInt(Math.floor(milli / 1000));
const planText = (row: EmpireRow) => `${row.posture}${row.plan === null ? '' : ` / ${row.plan.goal}`}`;

export function AiTab({ slug }: { slug: string }) {
  const { data, error, retry } = useWorldGet(slug, load);
  const [filter, setFilter] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [pending, setPending] = useState<{ empire: EmpireRow; cycle: Cycle; label: string } | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [triggerError, setTriggerError] = useState<string | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const rows = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return (data?.empires ?? [])
      .filter((row) => row.name.toLowerCase().includes(needle))
      .sort((a, b) => b.power - a.power);
  }, [data, filter]);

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
          <h2 id="ai-head" className="adm-h2">
            Empires IA
          </h2>
          <label className="adm-field adm-field--inline">
            <span>Filtrer par nom</span>
            <input className="adm-input" value={filter} onChange={(event) => setFilter(event.target.value)} />
          </label>
        </header>
        <DataTable<EmpireRow>
          caption="Empires IA par puissance décroissante"
          rows={rows}
          rowKey={(row) => String(row.id)}
          empty="Aucun empire."
          columns={[
            {
              key: 'name',
              header: 'Nom',
              render: (row) => (
                <button
                  type="button"
                  className="adm-btn adm-btn--ghost"
                  aria-current={row.id === selectedId ? 'true' : undefined}
                  onClick={() => setSelectedId(row.id)}
                >
                  {row.name}
                </button>
              ),
            },
            { key: 'personality', header: 'Personnalité', render: (row) => row.personality ?? '—' },
            { key: 'plan', header: 'Posture / plan', render: planText },
            { key: 'power', header: 'Puissance', align: 'right', mono: true, render: (row) => formatInt(row.power) },
            { key: 'planets', header: 'Planètes', align: 'right', mono: true },
            {
              key: 'res',
              header: 'Ressources (M / C / D)',
              mono: true,
              render: (row) =>
                `${units(row.resourcesMilli.metal)} / ${units(row.resourcesMilli.crystal)} / ${units(row.resourcesMilli.deuterium)}`,
            },
            { key: 'fleets', header: 'Flottes en vol', align: 'right', mono: true },
            {
              key: 'research',
              header: 'Recherche',
              render: (row) =>
                row.researchOrder === null
                  ? '—'
                  : `${row.researchOrder.researchId} ${row.researchOrder.targetLevel} → ${formatGameMs(row.researchOrder.finishAt)}`,
            },
            { key: 'memory', header: 'Mémoire', align: 'right', mono: true, render: (row) => formatInt(row.memory.length) },
            {
              key: 'directive',
              header: 'Directive LLM',
              render: (row) => (row.llmDirective === undefined || row.llmDirective === null ? '—' : row.llmDirective.goal),
            },
          ]}
        />
      </section>
      {selected !== null && (
        <aside className="adm-panel" aria-labelledby="ai-detail">
          <h2 id="ai-detail" className="adm-h2">
            {selected.name}
          </h2>
          <p>Plan : {planText(selected)}</p>
          <div className="adm-actionbar">
            {CYCLES.map(([cycle, label]) => (
              <button
                key={cycle}
                type="button"
                className="adm-btn"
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
          <h3 className="adm-h3">Derniers souvenirs</h3>
          {selected.memory.length === 0 ? (
            <Empty message="Aucun souvenir." />
          ) : (
            <ul>
              {selected.memory
                .slice(-5)
                .reverse()
                .map((entry, index) => (
                  <li key={`${entry.at}-${index}`}>
                    {entry.kind} · autre {entry.otherId === null ? '—' : `#${entry.otherId}`} · magnitude{' '}
                    {formatInt(entry.magnitude)} · {formatGameMs(entry.at)}
                  </li>
                ))}
            </ul>
          )}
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
