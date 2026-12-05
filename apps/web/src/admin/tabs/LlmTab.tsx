import { adminFetch, formatDateMs, formatGameMs, formatInt } from '../api.ts';
import { Badge, DataTable, Empty, ErrorBox, Spinner, Stat } from '../components/ui.tsx';
import { useWorldGet } from '../useWorldGet.ts';

/** Formes de `apps/server/src/llm/types.ts` et `service.ts` (copie locale : le web n'importe pas le serveur). */
interface LlmJob {
  decisionKey: string;
  kind: string;
  empireId: number | null;
  attempts: number;
  nextAttemptWallMs: number;
  lastError: string | null;
}
interface LlmMessage {
  decisionKey: string;
  kind: string;
  empireId: number | null;
  atGameMs: number;
  text: string;
  source: 'llm' | 'fallback';
}
interface LlmUsage {
  calls: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  invalid: number;
}
interface LlmState {
  enabled: boolean;
  counters: {
    dayCalls: number;
    monthCalls: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    budgetUsd: number | null;
    invalid: number;
  };
}
interface LlmResponse {
  llmEnabledMeta: string | null;
  worldLlm: boolean | null;
  usage24h: LlmUsage;
  pendingJobs: LlmJob[];
  messages: LlmMessage[];
  state: LlmState | null;
}

const load = (base: string) => adminFetch<LlmResponse>(`${base}/llm`);
const usd = (value: number) => `${value.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} $`;
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const empire = (id: number | null) => (id === null ? '—' : `#${id}`);

export function LlmTab({ slug }: { slug: string }) {
  const { data, error, retry } = useWorldGet(slug, load);
  if (error !== null) return <ErrorBox error={error} onRetry={retry} />;
  if (data === null) return <Spinner />;
  const switchLabel = data.worldLlm === null ? 'absent' : data.worldLlm ? 'actif' : 'inactif';

  return (
    <div className="adm-stack">
      <section className="adm-panel" aria-labelledby="llm-head">
        <header className="adm-panel__head">
          <h2 id="llm-head" className="adm-h2">
            LLM
          </h2>
          <p className="adm-flags">
            <Badge tone="muted">Lecture seule</Badge>
            <span className="adm-meta">Interrupteur, drainOnce et déclencheurs : phase 5</span>
          </p>
        </header>
        <dl className="adm-stats">
          <Stat label="Interrupteur LLM du monde" value={switchLabel} />
          <Stat label="llm_enabled (base)" value={data.llmEnabledMeta ?? '—'} />
          <Stat
            label="Coût 24 h"
            value={usd(data.usage24h.costUsd)}
            hint={`${formatInt(data.usage24h.calls)} appels · ${formatInt(data.usage24h.tokensIn)} / ${formatInt(data.usage24h.tokensOut)} tokens · ${formatInt(data.usage24h.invalid)} invalides`}
          />
          <Stat label="Jobs en attente" value={formatInt(data.pendingJobs.length)} />
        </dl>
      </section>

      <section className="adm-panel" aria-labelledby="llm-jobs">
        <h2 id="llm-jobs" className="adm-h2">
          Jobs en attente
        </h2>
        <DataTable<LlmJob>
          caption="Jobs LLM en attente"
          rows={data.pendingJobs}
          rowKey={(row) => row.decisionKey}
          empty="Aucun job en attente."
          columns={[
            { key: 'decisionKey', header: 'Décision', mono: true },
            { key: 'kind', header: 'Genre' },
            { key: 'empire', header: 'Empire', render: (row) => empire(row.empireId) },
            { key: 'attempts', header: 'Tentatives', align: 'right', mono: true },
            { key: 'next', header: 'Prochaine tentative', render: (row) => formatDateMs(row.nextAttemptWallMs) },
            {
              key: 'error',
              header: 'Dernière erreur',
              render: (row) =>
                row.lastError === null ? '—' : <span title={row.lastError}>{cut(row.lastError, 80)}</span>,
            },
          ]}
        />
      </section>

      <section className="adm-panel" aria-labelledby="llm-messages">
        <h2 id="llm-messages" className="adm-h2">
          Derniers messages
        </h2>
        <DataTable<LlmMessage>
          caption="Derniers messages LLM"
          rows={data.messages}
          rowKey={(row) => row.decisionKey}
          empty="Aucun message."
          columns={[
            { key: 'at', header: 'Heure', render: (row) => formatGameMs(row.atGameMs) },
            { key: 'kind', header: 'Genre' },
            { key: 'empire', header: 'Empire', render: (row) => empire(row.empireId) },
            {
              key: 'source',
              header: 'Source',
              render: (row) => <Badge tone={row.source === 'llm' ? 'info' : 'muted'}>{row.source}</Badge>,
            },
            { key: 'text', header: 'Texte', render: (row) => <span title={row.text}>{cut(row.text, 120)}</span> },
          ]}
        />
      </section>

      <section className="adm-panel" aria-labelledby="llm-worker">
        <h2 id="llm-worker" className="adm-h2">
          État du worker
        </h2>
        {data.state === null ? (
          <Empty message="Aucun état public du worker." />
        ) : (
          <dl className="adm-stats">
            <Stat label="Worker" value={data.state.enabled ? 'actif' : 'inactif'} />
            <Stat
              label="Budget mensuel"
              value={data.state.counters.budgetUsd === null ? '—' : usd(data.state.counters.budgetUsd)}
              hint={`dépensé ${usd(data.state.counters.costUsd)}`}
            />
            <Stat
              label="Appels jour / mois"
              value={`${formatInt(data.state.counters.dayCalls)} / ${formatInt(data.state.counters.monthCalls)}`}
            />
            <Stat
              label="Tokens entrée / sortie"
              value={`${formatInt(data.state.counters.tokensIn)} / ${formatInt(data.state.counters.tokensOut)}`}
            />
            <Stat label="Réponses invalides" value={formatInt(data.state.counters.invalid)} />
          </dl>
        )}
      </section>
    </div>
  );
}
