import { useEffect, useState } from 'react';
import {
  adminFetch,
  formatBytes,
  formatDateMs,
  formatGameMs,
  formatInt,
  type AdminCommandRow,
  type AdminWorldDetail,
  type AdminWorldRow,
} from '../api.ts';
import { Badge, DataTable, Empty, ErrorBox, Spinner, Stat } from '../components/ui.tsx';
import { useWorldSelection } from '../worldContext.tsx';

const shortHash = (hash: string | null): string => (hash === null ? '—' : hash.slice(0, 10));

function commandStatus(result: unknown): { tone: 'ok' | 'danger' | 'muted'; label: string } {
  if (typeof result === 'object' && result !== null && 'ok' in result) {
    return result.ok === true ? { tone: 'ok', label: 'ok' } : { tone: 'danger', label: 'refusée' };
  }
  return { tone: 'muted', label: '—' };
}

export function WorldsTab() {
  const { worlds, loading, error, selected, select, reload } = useWorldSelection();
  const [filter, setFilter] = useState('');
  const needle = filter.trim().toLowerCase();
  const rows = needle === '' ? worlds : worlds.filter((world) => world.slug.toLowerCase().includes(needle));

  return (
    <div className="adm-stack">
      <section className="adm-panel" aria-labelledby="worlds-list">
        <header className="adm-panel__head">
          <h2 id="worlds-list" className="adm-h2">
            Mondes
          </h2>
          <label className="adm-field adm-field--inline">
            <span>Filtrer</span>
            <input
              type="search"
              className="adm-input"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="pseudo"
            />
          </label>
        </header>
        {error !== null ? (
          <ErrorBox error={error} onRetry={() => void reload()} />
        ) : loading && worlds.length === 0 ? (
          <Spinner />
        ) : (
          <DataTable<AdminWorldRow>
            caption="Mondes stockés ; sélectionnez une ligne pour voir son détail"
            rows={rows}
            rowKey={(row) => row.slug}
            selectedKey={selected}
            onRowSelect={(row) => select(row.slug)}
            empty={needle === '' ? 'Aucun monde stocké.' : 'Aucun monde ne correspond au filtre.'}
            columns={[
              { key: 'slug', header: 'Pseudo', render: (row) => <strong>{row.slug}</strong> },
              { key: 'size', header: 'Taille', align: 'right', mono: true, render: (row) => formatBytes(row.sizeBytes) },
              {
                key: 'started',
                header: 'Démarré',
                render: (row) => (row.started === null ? '—' : row.started ? 'oui' : 'non'),
              },
              { key: 'saveVersion', header: 'Version', mono: true, render: (row) => row.saveVersion ?? '—' },
              { key: 'seq', header: 'Seq', align: 'right', mono: true, render: (row) => formatInt(row.seq) },
              {
                key: 'hash',
                header: 'Hash',
                mono: true,
                render: (row) => <span title={row.hash ?? undefined}>{shortHash(row.hash)}</span>,
              },
              {
                key: 'open',
                header: 'Ouvert',
                render: (row) => <Badge tone={row.open ? 'info' : 'muted'}>{row.open ? 'oui' : 'non'}</Badge>,
              },
              { key: 'mtime', header: 'Modifié', render: (row) => formatDateMs(row.mtimeMs) },
            ]}
          />
        )}
      </section>
      {selected !== null && <WorldDetail key={selected} slug={selected} />}
    </div>
  );
}

function WorldDetail({ slug }: { slug: string }) {
  const [detail, setDetail] = useState<AdminWorldDetail | null>(null);
  const [commands, setCommands] = useState<AdminCommandRow[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    const base = `/api/admin/worlds/${encodeURIComponent(slug)}`;
    Promise.all([
      adminFetch<{ world: AdminWorldDetail }>(base),
      adminFetch<{ commands: AdminCommandRow[] }>(`${base}/commands?limit=50`),
    ])
      .then(([world, list]) => {
        if (!alive) return;
        setDetail(world.world);
        setCommands(list.commands);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (alive) setError(caught);
      });
    return () => {
      alive = false;
    };
  }, [slug, attempt]);

  return (
    <section className="adm-panel" aria-labelledby="world-detail">
      <h2 id="world-detail" className="adm-h2">
        Détail — {slug}
      </h2>
      {error !== null ? (
        <ErrorBox error={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : detail === null || commands === null ? (
        <Spinner />
      ) : (
        <>
          <dl className="adm-stats">
            <Stat label="Séquence" value={formatInt(detail.seq)} />
            <Stat label="Jour de jeu" value={formatGameMs(detail.gameMs)} />
            <Stat label="Version de sauvegarde" value={`v${detail.saveVersion}`} />
            <Stat label="Planètes" value={formatInt(detail.planets)} />
            <Stat label="Empires" value={formatInt(detail.empires)} />
            <Stat label="Cadeaux non réclamés" value={formatInt(detail.cadeauxNonReclames)} />
          </dl>
          <h3 className="adm-h3">50 dernières commandes</h3>
          {commands.length === 0 ? (
            <Empty message="Aucune commande enregistrée pour ce monde." />
          ) : (
            <DataTable<AdminCommandRow>
              caption="Dernières commandes"
              rows={commands}
              rowKey={(row) => row.id}
              columns={[
                { key: 'seq', header: 'Seq', align: 'right', mono: true, render: (row) => formatInt(row.seq) },
                { key: 'type', header: 'Type', mono: true, render: (row) => row.type ?? '—' },
                { key: 'date', header: 'Date', render: (row) => formatDateMs(row.appliedAtMs) },
                {
                  key: 'status',
                  header: 'Statut',
                  render: (row) => {
                    const status = commandStatus(row.result);
                    return <Badge tone={status.tone}>{status.label}</Badge>;
                  },
                },
              ]}
            />
          )}
        </>
      )}
    </section>
  );
}
