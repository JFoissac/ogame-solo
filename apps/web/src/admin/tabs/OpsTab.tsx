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
import { IconShieldCheck } from '../components/icons.tsx';
import { Badge, DataTable, Empty, ErrorBox, Spinner, Stat } from '../components/ui.tsx';
import { useWorldSelection } from '../worldContext.tsx';

const REFRESH_MS = 30_000;

/** Forme de `summaryView` (routes.ts), ressources en unités entières. */
interface Res {
  metal: number;
  crystal: number;
  deuterium: number;
}
interface SummaryPlanet {
  id: number;
  coord: { galaxy: number; system: number; position: number };
  name: string;
  ratesPerHour: Res | null;
  buildingQueue: unknown[];
}
interface WorldSummary {
  day: number;
  seq: number;
  hash: string;
  planets: SummaryPlanet[];
  fleetsEnVol: number;
  attaquesEntrantes: number;
  retention: { cadeauxNonReclames: number; evenementDuJour: unknown };
}

interface OpsData {
  health: AdminHealth;
  world: AdminWorldDetail | null;
  backups: AdminBackup[];
  summary: WorldSummary | null;
  loadedAtMs: number;
}

const invariantsOf = (base: string) => adminFetch<{ violations: string[] }>(`${base}/invariants`).then((r) => r.violations);

async function fetchOps(selected: string | null): Promise<OpsData> {
  const health = await adminFetch<AdminHealth>('/api/admin/health');
  if (selected === null) return { health, world: null, backups: [], summary: null, loadedAtMs: Date.now() };
  const base = `/api/admin/worlds/${encodeURIComponent(selected)}`;
  const [detail, list, summary] = await Promise.all([
    adminFetch<{ world: AdminWorldDetail }>(base),
    adminFetch<{ backups: AdminBackup[] }>(`${base}/backups`),
    adminFetch<WorldSummary>(`${base}/summary`),
  ]);
  return { health, world: detail.world, backups: list.backups, summary, loadedAtMs: Date.now() };
}

const coordText = (c: SummaryPlanet['coord']) => `${c.galaxy}:${c.system}:${c.position}`;

function eventLabel(event: unknown): string | null {
  if (event === null || event === undefined) return null;
  if (typeof event === 'string') return event;
  if (typeof event === 'object' && 'kind' in event && typeof event.kind === 'string') return event.kind;
  return JSON.stringify(event);
}

/** `stamp` change à chaque rafraîchissement de l'onglet : les invariants suivent la cadence de 30 s. */
function InvariantsBlock({ slug, stamp }: { slug: string | null; stamp: number }) {
  const [violations, setViolations] = useState<string[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [checking, setChecking] = useState(false);

  const recheck = () => {
    setChecking(true);
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    if (slug === null) return undefined;
    let alive = true;
    invariantsOf(`/api/admin/worlds/${encodeURIComponent(slug)}`).then(
      (list) => {
        if (!alive) return;
        setViolations(list);
        setError(null);
        setChecking(false);
      },
      (caught: unknown) => {
        if (!alive) return;
        setError(caught);
        setChecking(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [slug, stamp, attempt]);

  return (
    <section className="adm-panel" aria-labelledby="ops-invariants">
      <header className="adm-panel__head">
        <div>
          <h2 id="ops-invariants" className="adm-h2">
            Invariants
          </h2>
          <p className="adm-meta">Contrôle d’intégrité du monde actif.</p>
        </div>
        {slug !== null && (
          <button type="button" className="adm-btn adm-btn--sm" onClick={recheck} disabled={checking}>
            <IconShieldCheck />
            <span>Vérifier</span>
          </button>
        )}
      </header>
      {slug === null ? (
        <Empty message="Sélectionnez un monde pour vérifier ses invariants." />
      ) : error !== null && !checking ? (
        <ErrorBox error={error} onRetry={recheck} />
      ) : violations === null || checking ? (
        <Spinner />
      ) : violations.length === 0 ? (
        <Badge tone="ok">aucune violation</Badge>
      ) : (
        <>
          <Badge tone="danger">{`${formatInt(violations.length)} violation(s)`}</Badge>
          <ul className="adm-invariants-list">
            {violations.map((message, index) => (
              <li key={`${index}-${message}`}>{message}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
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
  const { health, world, backups, summary } = data;
  const event = summary === null ? null : eventLabel(summary.retention.evenementDuJour);

  return (
    <div className="adm-stack">
      {error !== null && <ErrorBox error={error} onRetry={() => void load()} />}

      <div className="adm-two-col">
        <section className="adm-panel" aria-labelledby="ops-server">
          <header className="adm-panel__head">
            <h2 id="ops-server" className="adm-h2">
              Santé serveur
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
            <Badge tone={health.allowAdminCommands ? 'warn' : 'muted'}>
              {health.allowAdminCommands ? 'commandes admin : autorisées' : 'commandes admin : interdites'}
            </Badge>
          </p>
        </section>

        <InvariantsBlock slug={world?.slug ?? null} stamp={data.loadedAtMs} />
      </div>

      <section className="adm-panel" aria-labelledby="ops-summary">
        <header className="adm-panel__head">
          <div>
            <h2 id="ops-summary" className="adm-h2">
              Résumé du monde
            </h2>
            {world !== null && (
              <p className="adm-meta">
                Monde actif <strong className="adm-mono">{world.slug}</strong> · sauvegarde v{world.saveVersion}
              </p>
            )}
          </div>
          {world !== null && (
            <span className="adm-meta adm-mono" title={world.hash}>
              Hash {world.hash.slice(0, 12)}
            </span>
          )}
        </header>
        {world === null ? (
          <Empty message="Aucun monde sélectionné." />
        ) : (
          <div className="adm-stack">
            <dl className="adm-stats">
              <Stat label="Séquence" value={formatInt(world.seq)} />
              <Stat label="Jour de jeu" value={formatGameMs(world.gameMs)} />
              <Stat label="Planètes" value={formatInt(world.planets)} />
              {summary !== null && (
                <>
                  <Stat label="Flottes en vol" value={formatInt(summary.fleetsEnVol)} />
                  <Stat label="Attaques entrantes" value={formatInt(summary.attaquesEntrantes)} />
                  <Stat label="Cadeaux non réclamés" value={formatInt(summary.retention.cadeauxNonReclames)} />
                  {event !== null && <Stat label="Événement du jour" value={event} />}
                </>
              )}
            </dl>
            {summary !== null && (
              <DataTable<SummaryPlanet>
                caption="Production horaire et file de bâtiment par planète"
                rows={summary.planets}
                rowKey={(row) => String(row.id)}
                empty="Aucune planète."
                columns={[
                  { key: 'coord', header: 'Coord', mono: true, render: (row) => coordText(row.coord) },
                  { key: 'm', header: 'Métal / h', align: 'right', mono: true, render: (row) => formatInt(row.ratesPerHour?.metal) },
                  { key: 'c', header: 'Cristal / h', align: 'right', mono: true, render: (row) => formatInt(row.ratesPerHour?.crystal) },
                  { key: 'd', header: 'Deutérium / h', align: 'right', mono: true, render: (row) => formatInt(row.ratesPerHour?.deuterium) },
                  {
                    key: 'queue',
                    header: 'File de bâtiment',
                    render: (row) => (row.buildingQueue.length === 0 ? 'vide' : `${formatInt(row.buildingQueue.length)} en file`),
                  },
                ]}
              />
            )}
          </div>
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
              { key: 'date', header: 'Date', mono: true, render: (row) => formatDateMs(row.mtimeMs) },
            ]}
          />
        )}
      </section>
    </div>
  );
}
