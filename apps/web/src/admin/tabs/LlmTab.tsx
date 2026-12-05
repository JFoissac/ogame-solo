import { useCallback, useState } from 'react';
import { llmKindLabel } from '../aiLabels.ts';
import {
  adminFetch,
  adminMutate,
  formatDateMs,
  formatGameMs,
  formatInt,
  mutationErrorMessage,
  prodGuard,
  type AdminHealth,
} from '../api.ts';
import { Badge, ConfirmDialog, DataTable, Empty, ErrorBox, Spinner, Stat, Toast, type ToastData } from '../components/ui.tsx';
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

const load = async (base: string) => {
  const [llm, health] = await Promise.all([
    adminFetch<LlmResponse>(`${base}/llm`),
    adminFetch<AdminHealth>('/api/admin/health'),
  ]);
  return { ...llm, health };
};
const usd = (value: number) => `${value.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} $`;
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const empire = (id: number | null) => (id === null ? '—' : `#${id}`);

export function LlmTab({ slug }: { slug: string }) {
  const { data, error, retry } = useWorldGet(slug, load);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [pending, setPending] = useState<boolean | null>(null);
  const [draining, setDraining] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  if (error !== null) return <ErrorBox error={error} onRetry={retry} />;
  if (data === null) return <Spinner />;
  const switchLabel = data.worldLlm === null ? 'absent' : data.worldLlm ? 'actif' : 'inactif';
  const base = `/api/admin/worlds/${encodeURIComponent(slug)}`;
  const drainBlocked = prodGuard(data.health, 'allowTimeWarp') !== null;

  const write = async (path: string, body: unknown, done: string) => {
    setWriteError(null);
    try {
      await adminMutate<{ ok: true }>(path, 'POST', body);
      setToast({ id: Date.now(), message: done, tone: 'ok' });
      retry();
    } catch (caught) {
      setWriteError(mutationErrorMessage(caught));
    }
  };
  const setLlm = (enabled: boolean) => {
    setPending(null);
    void write(`${base}/llm`, { enabled }, enabled ? 'LLM du monde activé' : 'LLM du monde désactivé');
  };
  const drain = async () => {
    setDraining(true);
    await write(`${base}/llm/drain`, {}, 'File LLM vidée (drainOnce)');
    setDraining(false);
  };

  return (
    <div className="adm-stack">
      <section className="adm-panel" aria-labelledby="llm-head">
        <header className="adm-panel__head">
          <div>
            <h2 id="llm-head" className="adm-h2">
              Pilotage LLM
            </h2>
            <p className="adm-meta">Activation par monde, consommation 24 h et file de traitement.</p>
          </div>
          <div className="adm-panel__tools">
            <label className="adm-switch">
              <span className="adm-switch__control">
                <input
                  type="checkbox"
                  role="switch"
                  className="adm-switch__input"
                  checked={data.worldLlm === true}
                  aria-checked={data.worldLlm === true}
                  onChange={(event) => setPending(event.target.checked)}
                />
                <span className="adm-switch__track" aria-hidden="true" />
                <span className="adm-switch__thumb" aria-hidden="true" />
              </span>
              <span>LLM du monde ({switchLabel})</span>
            </label>
            {drainBlocked ? (
              <span className="adm-meta">drain réservé au staging</span>
            ) : (
              <button type="button" className="adm-btn adm-btn--sm" onClick={() => void drain()} disabled={draining}>
                Vider la file (drainOnce)
              </button>
            )}
          </div>
        </header>
        {writeError !== null && (
          <p className="adm-field__error" role="alert">
            {writeError}
          </p>
        )}
        {pending !== null && (
          <ConfirmDialog
            title={pending ? 'Activer le LLM du monde ?' : 'Désactiver le LLM du monde ?'}
            confirmLabel={pending ? 'Activer' : 'Désactiver'}
            onConfirm={() => setLlm(pending)}
            onCancel={() => setPending(null)}
          >
            <p>Monde {slug} : l'état passe de « {switchLabel} » à « {pending ? 'actif' : 'inactif'} ».</p>
          </ConfirmDialog>
        )}
        <Toast toast={toast} onClose={closeToast} />
        <dl className="adm-stats">
          <Stat label="Interrupteur LLM du monde" value={switchLabel} />
          <Stat label="llm_enabled (base)" value={data.llmEnabledMeta ?? '—'} title="Clé technique : llm_enabled" />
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
            { key: 'decisionKey', header: 'Clé de décision', mono: true },
            {
              key: 'kind',
              header: 'Type',
              render: (row) => {
                const k = llmKindLabel(row.kind);
                return <span title={k.raw}>{k.label}</span>;
              },
            },
            { key: 'empire', header: 'Empire', mono: true, render: (row) => empire(row.empireId) },
            { key: 'attempts', header: 'Tentatives', align: 'right', mono: true },
            { key: 'next', header: 'Prochaine tentative', mono: true, render: (row) => formatDateMs(row.nextAttemptWallMs) },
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
            { key: 'at', header: 'Temps de jeu', mono: true, render: (row) => formatGameMs(row.atGameMs) },
            {
              key: 'kind',
              header: 'Type',
              render: (row) => {
                const k = llmKindLabel(row.kind);
                return <span title={k.raw}>{k.label}</span>;
              },
            },
            { key: 'empire', header: 'Empire', mono: true, render: (row) => empire(row.empireId) },
            {
              key: 'source',
              header: 'Source',
              render: (row) => (
                <Badge
                  tone={row.source === 'llm' ? 'info' : 'muted'}
                  title={row.source === 'llm' ? 'Généré par le modèle IA' : 'Réponse de repli sans LLM'}
                >
                  {row.source}
                </Badge>
              ),
            },
            { key: 'text', header: 'Message', render: (row) => <span title={row.text}>{cut(row.text, 120)}</span> },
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
