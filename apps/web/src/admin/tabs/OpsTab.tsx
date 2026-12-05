import { useCallback, useEffect, useState } from 'react';
import {
  adminFetch,
  formatBytes,
  formatDateMs,
  formatDurationMs,
  formatGameMs,
  formatInt,
  type AdminBackup,
  type AdminHealth,
  type AdminWorldDetail,
} from '../api.ts';
import { Badge, DataTable, Empty, ErrorBox, Spinner, Stat } from '../components/ui.tsx';
import { useWorldSelection } from '../worldContext.tsx';

const REFRESH_MS = 30_000;

interface OpsData {
  health: AdminHealth;
  world: AdminWorldDetail | null;
  backups: AdminBackup[];
  loadedAtMs: number;
}

async function fetchOps(selected: string | null): Promise<OpsData> {
  const health = await adminFetch<AdminHealth>('/api/admin/health');
  if (selected === null) return { health, world: null, backups: [], loadedAtMs: Date.now() };
  const base = `/api/admin/worlds/${encodeURIComponent(selected)}`;
  const [detail, list] = await Promise.all([
    adminFetch<{ world: AdminWorldDetail }>(base),
    adminFetch<{ backups: AdminBackup[] }>(`${base}/backups`),
  ]);
  return { health, world: detail.world, backups: list.backups, loadedAtMs: Date.now() };
}

export function OpsTab() {
  const { selected } = useWorldSelection();
  const [data, setData] = useState<OpsData | null>(null);
  const [error, setError] = useState<unknown>(null);

  const onData = useCallback((value: OpsData) => {
    setData(value);
    setError(null);
  }, []);
  const load = useCallback(() => {
    fetchOps(selected).then(onData, setError);
  }, [selected, onData]);

  useEffect(() => {
    fetchOps(selected).then(onData, setError);
    const timer = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [selected, onData, load]);

  if (data === null) return error !== null ? <ErrorBox error={error} onRetry={() => void load()} /> : <Spinner />;
  const { health, world, backups } = data;

  return (
    <div className="adm-stack">
      {error !== null && <ErrorBox error={error} onRetry={() => void load()} />}
      <section className="adm-panel" aria-labelledby="ops-server">
        <header className="adm-panel__head">
          <h2 id="ops-server" className="adm-h2">
            Serveur
          </h2>
          <p className="adm-meta">
            Chargé à {new Date(data.loadedAtMs).toLocaleTimeString('fr-FR')} · actualisation 30 s
          </p>
        </header>
        <dl className="adm-stats">
          <Stat label="Version" value={health.version} hint={health.env} />
          <Stat label="Uptime" value={formatDurationMs(health.uptimeMs)} />
          <Stat
            label="Mémoire (RSS)"
            value={formatBytes(health.memory.rssBytes)}
            hint={`tas ${formatBytes(health.memory.heapUsedBytes)}`}
          />
          <Stat
            label="Mondes ouverts"
            value={`${formatInt(health.worlds.open)} / ${formatInt(health.worlds.maxOpen)}`}
            hint={`défaut : ${health.worlds.defaultPseudo}`}
          />
          <Stat label="Sessions admin" value={formatInt(health.admin.sessions)} />
          <Stat label="Lignes d'audit" value={formatInt(health.admin.auditRows)} />
        </dl>
        <p className="adm-flags">
          <Badge tone={health.production ? 'danger' : 'warn'}>{health.production ? 'production' : 'hors production'}</Badge>
          <Badge tone={health.allowTimeWarp ? 'warn' : 'muted'}>
            {health.allowTimeWarp ? 'saut de temps autorisé' : 'saut de temps interdit'}
          </Badge>
        </p>
      </section>

      <section className="adm-panel" aria-labelledby="ops-world">
        <h2 id="ops-world" className="adm-h2">
          Monde sélectionné
        </h2>
        {world === null ? (
          <Empty message="Aucun monde sélectionné." />
        ) : (
          <dl className="adm-stats">
            <Stat label="Pseudo" value={world.slug} />
            <Stat label="Séquence" value={formatInt(world.seq)} />
            <Stat label="Jour de jeu" value={formatGameMs(world.gameMs)} />
            <Stat label="Version de sauvegarde" value={`v${world.saveVersion}`} />
            <Stat label="Planètes" value={formatInt(world.planets)} />
            <Stat label="Hash" value={<span className="adm-wrap">{world.hash}</span>} />
          </dl>
        )}
      </section>

      <section className="adm-panel" aria-labelledby="ops-backups">
        <h2 id="ops-backups" className="adm-h2">
          Sauvegardes
        </h2>
        {world === null ? (
          <Empty message="Sélectionnez un monde pour lister ses sauvegardes." />
        ) : (
          <DataTable<AdminBackup>
            caption="Sauvegardes du monde sélectionné"
            rows={backups}
            rowKey={(row) => row.name}
            empty="Aucune sauvegarde pour ce monde."
            columns={[
              {
                key: 'name',
                header: 'Fichier',
                mono: true,
                render: (row) => (
                  <a className="adm-link adm-wrap" href={`/api/admin/backups/${encodeURIComponent(row.name)}`} download>
                    {row.name}
                  </a>
                ),
              },
              { key: 'size', header: 'Taille', align: 'right', mono: true, render: (row) => formatBytes(row.sizeBytes) },
              { key: 'date', header: 'Date', render: (row) => formatDateMs(row.mtimeMs) },
            ]}
          />
        )}
      </section>
    </div>
  );
}
