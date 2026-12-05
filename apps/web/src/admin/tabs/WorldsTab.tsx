import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  adminFetch,
  adminMutate,
  formatBytes,
  formatDateMs,
  formatGameMs,
  formatInt,
  isAdminApiError,
  mutationErrorMessage,
  prodGuard,
  type AdminBackup,
  type AdminCommandRow,
  type AdminHealth,
  type AdminWorldDetail,
  type AdminWorldRow,
} from '../api.ts';
import { useAdminAuth } from '../auth.tsx';
import { commandLabel } from '../commandLabels.ts';
import { IconAlertTriangle, IconChevronRight, IconSave, IconSearch } from '../components/icons.tsx';
import { Badge, ConfirmDialog, DataTable, Empty, ErrorBox, Spinner, Stat, Toast, type ToastData } from '../components/ui.tsx';
import { useWorldSelection } from '../worldContext.tsx';

type Notify = (message: string) => void;

function useToast(): { toast: ToastData | null; notify: Notify; close: () => void } {
  const [toast, setToast] = useState<ToastData | null>(null);
  const notify = useCallback((message: string) => setToast({ id: Date.now(), message, tone: 'ok' }), []);
  const close = useCallback(() => setToast(null), []);
  return { toast, notify, close };
}

const shortHash = (hash: string | null): string => (hash === null ? '—' : hash.slice(0, 10));

function isCommandOk(result: unknown): boolean | null {
  if (typeof result === 'object' && result !== null && 'ok' in result) {
    return result.ok === true;
  }
  return null;
}

function commandStatus(result: unknown): { tone: 'ok' | 'danger' | 'muted'; label: string } {
  const ok = isCommandOk(result);
  if (ok === true) return { tone: 'ok', label: 'ok' };
  if (ok === false) return { tone: 'danger', label: 'refusée' };
  return { tone: 'muted', label: '—' };
}

export function WorldsTab() {
  const { worlds, loading, error, selected, select, reload } = useWorldSelection();
  const [filter, setFilter] = useState('');
  const needle = filter.trim().toLowerCase();
  const rows = needle === '' ? worlds : worlds.filter((world) => world.slug.toLowerCase().includes(needle));
  const { toast, notify, close } = useToast();

  return (
    <div className="adm-stack">
      <section className="adm-panel" aria-labelledby="worlds-list">
        <header className="adm-panel__head">
          <h2 id="worlds-list" className="adm-h2">
            Mondes
          </h2>
          <label className="adm-field adm-field--inline">
            <span>Filtrer</span>
            <span className="adm-search-wrap">
              <IconSearch className="adm-search-wrap__icon" />
              <input
                type="search"
                className="adm-input"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="pseudo"
              />
            </span>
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
              { key: 'mtime', header: 'Modifié', mono: true, render: (row) => formatDateMs(row.mtimeMs) },
              {
                key: 'nav',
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
        )}
      </section>
      {selected !== null && <WorldDetail key={selected} slug={selected} notify={notify} />}
      <SessionsBlock notify={notify} />
      <Toast toast={toast} onClose={close} />
    </div>
  );
}

type WorldAction = 'reset' | 'delete';
type CommandFilter = 'all' | 'ok' | 'failed';
const COMMAND_PAGE_SIZE = 15;

function WorldDetail({ slug, notify }: { slug: string; notify: Notify }) {
  const { reload: reloadWorlds } = useWorldSelection();
  const [detail, setDetail] = useState<AdminWorldDetail | null>(null);
  const [commands, setCommands] = useState<AdminCommandRow[] | null>(null);
  const [backups, setBackups] = useState<AdminBackup[]>([]);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [action, setAction] = useState<WorldAction | null>(null);
  const [typed, setTyped] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [cmdSearch, setCmdSearch] = useState('');
  const [cmdStatusFilter, setCmdStatusFilter] = useState<CommandFilter>('all');
  const [cmdLimit, setCmdLimit] = useState(COMMAND_PAGE_SIZE);
  const base = `/api/admin/worlds/${encodeURIComponent(slug)}`;

  useEffect(() => {
    let alive = true;
    Promise.all([
      adminFetch<{ world: AdminWorldDetail }>(base),
      adminFetch<{ commands: AdminCommandRow[] }>(`${base}/commands?limit=50`),
      adminFetch<{ backups: AdminBackup[] }>(`${base}/backups`),
      adminFetch<AdminHealth>('/api/admin/health'),
    ])
      .then(([world, list, saved, server]) => {
        if (!alive) return;
        setDetail(world.world);
        setCommands(list.commands);
        setBackups(saved.backups);
        setHealth(server);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (alive) setError(caught);
      });
    return () => {
      alive = false;
    };
  }, [base, attempt]);

  const filteredCommands = useMemo(() => {
    if (commands === null) return [];
    const q = cmdSearch.trim().toLowerCase();
    return commands.filter((row) => {
      const ok = isCommandOk(row.result);
      if (cmdStatusFilter === 'ok' && ok !== true) return false;
      if (cmdStatusFilter === 'failed' && ok !== false) return false;
      if (q === '') return true;
      const label = commandLabel(row.type, row.payload);
      const haystack = `${label.title} ${label.detail ?? ''} ${row.type ?? ''} ${row.seq}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [commands, cmdSearch, cmdStatusFilter]);

  const visibleCommands = useMemo(() => filteredCommands.slice(0, cmdLimit), [filteredCommands, cmdLimit]);

  const backupNow = async () => {
    setSaving(true);
    try {
      const saved = await adminMutate<{ file: string; sizeBytes: number }>(`${base}/backup`, 'POST', {});
      notify(`Sauvegarde créée : ${saved.file} (${formatBytes(saved.sizeBytes)})`);
      const list = await adminFetch<{ backups: AdminBackup[] }>(`${base}/backups`);
      setBackups(list.backups);
    } catch (caught) {
      notify(`Échec de la sauvegarde : ${mutationErrorMessage(caught)}`);
    } finally {
      setSaving(false);
    }
  };

  const closeAction = () => {
    setAction(null);
    setTyped('');
  };

  const runAction = async (kind: WorldAction) => {
    closeAction();
    setActionError(null);
    try {
      if (kind === 'reset') {
        const result = await adminMutate<{ backup: string }>(`${base}/reset`, 'POST', { confirm: slug });
        notify(`Monde ${slug} réinitialisé (sauvegarde ${result.backup})`);
        setAttempt((n) => n + 1);
      } else {
        await adminMutate<{ removed: unknown }>(`${base}/delete`, 'DELETE', { confirm: slug });
        notify(`Monde ${slug} supprimé`);
      }
      void reloadWorlds();
    } catch (caught) {
      // 403 FORBIDDEN = monde par défaut (message serveur) ; les autres 403 = garde production.
      setActionError(
        isAdminApiError(caught) && caught.status === 403
          ? caught.code === 'FORBIDDEN'
            ? caught.message
            : 'Action refusée en production (ALLOW_WORLD_DELETE=1 requis).'
          : mutationErrorMessage(caught),
      );
    }
  };

  const guard = health === null ? null : prodGuard(health, 'allowWorldDelete');

  return (
    <section className="adm-panel" aria-labelledby="world-detail">
      <header className="adm-panel__head">
        <div>
          <h2 id="world-detail" className="adm-h2">
            Détail — {slug}
          </h2>
          {detail !== null && (
            <p className="adm-meta adm-mono" title={detail.hash}>
              Hash {detail.hash.slice(0, 12)}
            </p>
          )}
        </div>
        {detail !== null && (
          <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" onClick={() => void backupNow()} disabled={saving}>
            <IconSave />
            <span>{saving ? 'Sauvegarde…' : 'Sauvegarder maintenant'}</span>
          </button>
        )}
      </header>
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

          <div className="adm-panel__head" style={{ marginTop: 'var(--admin-sp-4)' }}>
            <h3 className="adm-h3" style={{ margin: 0 }}>
              50 dernières commandes
            </h3>
            {commands.length > 0 && (
              <div className="adm-panel__tools">
                <label className="adm-search-wrap">
                  <span className="adm-sr-only">Filtrer les commandes</span>
                  <IconSearch className="adm-search-wrap__icon" />
                  <input
                    type="search"
                    className="adm-input"
                    placeholder="Rechercher une commande…"
                    aria-label="Filtrer les commandes"
                    value={cmdSearch}
                    onChange={(event) => {
                      setCmdSearch(event.target.value);
                      setCmdLimit(COMMAND_PAGE_SIZE);
                    }}
                  />
                </label>
                <div className="adm-pill-group" role="group" aria-label="Filtrer par statut">
                  {(
                    [
                      ['all', 'Toutes'],
                      ['ok', 'OK'],
                      ['failed', 'Refusées'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className="adm-pill"
                      aria-pressed={cmdStatusFilter === value}
                      onClick={() => {
                        setCmdStatusFilter(value);
                        setCmdLimit(COMMAND_PAGE_SIZE);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {commands.length === 0 ? (
            <Empty message="Aucune commande enregistrée pour ce monde." />
          ) : (
            <>
              <DataTable<AdminCommandRow>
                caption="Dernières commandes"
                rows={visibleCommands}
                rowKey={(row) => row.id}
                empty="Aucune commande ne correspond au filtre."
                columns={[
                  { key: 'seq', header: 'Seq', align: 'right', mono: true, render: (row) => formatInt(row.seq) },
                  {
                    key: 'action',
                    header: 'Action',
                    render: (row) => {
                      const label = commandLabel(row.type, row.payload);
                      return (
                        <div>
                          <span title={row.type ?? '—'}>{label.title}</span>
                          {label.detail !== null && <div className="adm-meta adm-wrap">{label.detail}</div>}
                        </div>
                      );
                    },
                  },
                  { key: 'date', header: 'Date', mono: true, render: (row) => formatDateMs(row.appliedAtMs) },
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
              {filteredCommands.length > visibleCommands.length && (
                <div className="adm-pagination">
                  <span className="adm-meta">
                    Affichage de {visibleCommands.length} sur {filteredCommands.length} commandes
                  </span>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    onClick={() => setCmdLimit((prev) => prev + COMMAND_PAGE_SIZE)}
                  >
                    Afficher plus
                  </button>
                </div>
              )}
            </>
          )}

          <h3 className="adm-h3">Sauvegardes</h3>
          <DataTable<AdminBackup>
            caption={`Sauvegardes de ${slug}`}
            rows={backups}
            rowKey={(row) => row.name}
            empty="Aucune sauvegarde pour ce monde."
            columns={[
              { key: 'name', header: 'Fichier', mono: true, render: (row) => <span className="adm-wrap">{row.name}</span> },
              { key: 'size', header: 'Taille', align: 'right', mono: true, render: (row) => formatBytes(row.sizeBytes) },
              { key: 'date', header: 'Date', mono: true, render: (row) => formatDateMs(row.mtimeMs) },
            ]}
          />

          <div className="adm-danger-zone" aria-labelledby="world-danger-head">
            <div className="adm-danger-zone__head">
              <IconAlertTriangle />
              <h3 id="world-danger-head" className="adm-h3" style={{ margin: 0, color: '#fda4af' }}>
                Zone de danger
              </h3>
            </div>
            <p className="adm-meta">
              Actions destructives sur la base SQLite du monde <strong>{slug}</strong>.
            </p>
            {guard !== null && <p className="adm-meta">{guard}</p>}
            <div className="adm-danger-zone__actions">
              <button type="button" className="adm-btn" disabled={guard !== null} onClick={() => setAction('reset')}>
                Réinitialiser
              </button>
              <button type="button" className="adm-btn adm-btn--danger" disabled={guard !== null} onClick={() => setAction('delete')}>
                Supprimer
              </button>
            </div>
            {actionError !== null && (
              <p className="adm-field__error" role="alert">
                {actionError}
              </p>
            )}
          </div>

          {action !== null && (
            <ConfirmDialog
              title={action === 'reset' ? `Réinitialiser ${slug} ?` : `Supprimer ${slug} ?`}
              confirmLabel={action === 'reset' ? 'Réinitialiser' : 'Supprimer définitivement'}
              danger
              confirmDisabled={typed !== slug}
              onConfirm={() => void runAction(action)}
              onCancel={closeAction}
            >
              <p>
                {action === 'reset'
                  ? 'Le monde repart en attente ; une sauvegarde est faite avant.'
                  : 'Suppression irréversible, la base et ses fichiers -wal/-shm sont supprimés, les sauvegardes sont conservées.'}
              </p>
              <label className="adm-field">
                <span>
                  Saisissez <code>{slug}</code> pour confirmer
                </span>
                <input className="adm-input" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
              </label>
            </ConfirmDialog>
          )}
        </>
      )}
    </section>
  );
}

interface AdminSessionRow {
  createdAtMs: number;
  expiresAtMs: number;
  userAgent: string | null;
  ipHash: string | null;
}
interface SessionLine {
  id: string;
  type: 'admin' | 'joueur';
  createdAtMs: number | null;
  expiresAtMs: number;
  userAgent: string | null;
  ipHash: string | null;
}

/** Les jetons hachés (`tokenHash`, `key`) restent hors de l'état : seules les colonnes affichées sont gardées. */
async function loadSessions(): Promise<SessionLine[]> {
  const data = await adminFetch<{ adminSessions: AdminSessionRow[]; playerSessions: { expiresAt: number }[] }>(
    '/api/admin/sessions',
  );
  return [
    ...data.adminSessions.map((s, i) => ({
      id: `a${i}`,
      type: 'admin' as const,
      createdAtMs: s.createdAtMs,
      expiresAtMs: s.expiresAtMs,
      userAgent: s.userAgent,
      ipHash: s.ipHash,
    })),
    ...data.playerSessions.map((s, i) => ({
      id: `p${i}`,
      type: 'joueur' as const,
      createdAtMs: null,
      expiresAtMs: s.expiresAt,
      userAgent: null,
      ipHash: null,
    })),
  ];
}

function SessionsBlock({ notify }: { notify: Notify }) {
  const { dropSession } = useAdminAuth();
  const [rows, setRows] = useState<SessionLine[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);

  useEffect(() => {
    let alive = true;
    loadSessions().then(
      (list) => {
        if (!alive) return;
        setRows(list);
        setError(null);
      },
      (caught: unknown) => {
        if (alive) setError(caught);
      },
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  const revokeAll = async () => {
    setConfirming(false);
    setRevokeError(null);
    try {
      await adminMutate<{ revoked: unknown }>('/api/admin/sessions', 'DELETE', {});
      notify('Sessions révoquées ; reconnexion nécessaire');
      setRevoked(true);
      // Notre propre cookie est révoqué : laisser lire le message, puis retour au login.
      window.setTimeout(dropSession, 1_500);
    } catch (caught) {
      setRevokeError(mutationErrorMessage(caught));
    }
  };

  return (
    <section className="adm-panel" aria-labelledby="worlds-sessions">
      <header className="adm-panel__head">
        <h2 id="worlds-sessions" className="adm-h2">
          Sessions
        </h2>
        <button type="button" className="adm-btn adm-btn--danger adm-btn--sm" onClick={() => setConfirming(true)} disabled={revoked}>
          Révoquer toutes les sessions
        </button>
      </header>
      {revoked && (
        <p className="adm-meta" role="alert">
          Sessions révoquées ; reconnexion nécessaire
        </p>
      )}
      {revokeError !== null && (
        <p className="adm-field__error" role="alert">
          {revokeError}
        </p>
      )}
      {error !== null ? (
        <ErrorBox error={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : rows === null ? (
        <Spinner />
      ) : (
        <DataTable<SessionLine>
          caption="Sessions admin et joueur actives"
          rows={rows}
          rowKey={(row) => row.id}
          empty="Aucune session active."
          columns={[
            { key: 'type', header: 'Type', render: (row) => <Badge tone={row.type === 'admin' ? 'info' : 'muted'}>{row.type}</Badge> },
            { key: 'created', header: 'Créée', mono: true, render: (row) => formatDateMs(row.createdAtMs) },
            { key: 'expires', header: 'Expire', mono: true, render: (row) => formatDateMs(row.expiresAtMs) },
            { key: 'agent', header: 'Agent', render: (row) => row.userAgent ?? '—' },
            { key: 'ip', header: 'IP hachée', mono: true, render: (row) => row.ipHash ?? '—' },
          ]}
        />
      )}
      {confirming && (
        <ConfirmDialog
          title="Révoquer toutes les sessions ?"
          confirmLabel="Révoquer"
          danger
          onConfirm={() => void revokeAll()}
          onCancel={() => setConfirming(false)}
        >
          <p>Toutes les sessions admin et joueur sont supprimées, y compris la vôtre.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
