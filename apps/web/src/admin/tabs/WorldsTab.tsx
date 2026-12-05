import { useCallback, useEffect, useState } from 'react';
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
      {selected !== null && <WorldDetail key={selected} slug={selected} notify={notify} />}
      <SessionsBlock notify={notify} />
      <Toast toast={toast} onClose={close} />
    </div>
  );
}

type WorldAction = 'reset' | 'delete';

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
          <header className="adm-panel__head">
            <h3 className="adm-h3">Sauvegardes</h3>
            <button type="button" className="adm-btn" onClick={() => void backupNow()} disabled={saving}>
              {saving ? 'Sauvegarde…' : 'Sauvegarder maintenant'}
            </button>
          </header>
          <DataTable<AdminBackup>
            caption={`Sauvegardes de ${slug}`}
            rows={backups}
            rowKey={(row) => row.name}
            empty="Aucune sauvegarde pour ce monde."
            columns={[
              { key: 'name', header: 'Fichier', mono: true, render: (row) => <span className="adm-wrap">{row.name}</span> },
              { key: 'size', header: 'Taille', align: 'right', mono: true, render: (row) => formatBytes(row.sizeBytes) },
              { key: 'date', header: 'Date', render: (row) => formatDateMs(row.mtimeMs) },
            ]}
          />
          <h3 className="adm-h3">Actions de monde</h3>
          {guard !== null && <p className="adm-meta">{guard}</p>}
          <div className="adm-actionbar">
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
        <button type="button" className="adm-btn adm-btn--danger" onClick={() => setConfirming(true)} disabled={revoked}>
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
            { key: 'created', header: 'Créée', render: (row) => formatDateMs(row.createdAtMs) },
            { key: 'expires', header: 'Expire', render: (row) => formatDateMs(row.expiresAtMs) },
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
