import { useEffect, useRef, type ReactNode } from 'react';
import { errorMessage } from '../api.ts';

export type Tone = 'ok' | 'warn' | 'danger' | 'muted' | 'info';

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`adm-badge adm-badge--${tone}`}>{children}</span>;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="adm-stat">
      <dt className="adm-stat__label">{label}</dt>
      <dd className="adm-stat__value">{value}</dd>
      {hint !== undefined && <dd className="adm-stat__hint">{hint}</dd>}
    </div>
  );
}

export interface Column<T> {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  mono?: boolean;
}

function plainCell(row: unknown, key: string): string {
  const value = typeof row === 'object' && row !== null ? (row as Record<string, unknown>)[key] : undefined;
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '—';
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  onRowSelect,
  selectedKey,
  caption,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty?: string;
  /** Rend chaque ligne activable (clic, Entrée, Espace). */
  onRowSelect?: (row: T) => void;
  selectedKey?: string | null;
  caption?: string;
}) {
  if (rows.length === 0) return <Empty message={empty ?? 'Aucune donnée.'} />;
  return (
    <div className="adm-table-wrap">
      <table className="adm-table">
        {caption !== undefined && <caption className="adm-sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" style={{ textAlign: column.align ?? 'left' }}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = rowKey(row);
            const selectable = onRowSelect !== undefined;
            return (
              <tr
                key={key}
                className={selectable ? 'adm-row--selectable' : undefined}
                aria-selected={selectable ? key === selectedKey : undefined}
                tabIndex={selectable ? 0 : undefined}
                onClick={selectable ? () => onRowSelect(row) : undefined}
                onKeyDown={
                  selectable
                    ? (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onRowSelect(row);
                        }
                      }
                    : undefined
                }
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    data-label={column.header}
                    className={column.mono === true ? 'adm-mono' : undefined}
                    style={{ textAlign: column.align ?? 'left' }}
                  >
                    {column.render !== undefined ? column.render(row) : plainCell(row, column.key)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Empty({ message }: { message: string }) {
  return <p className="adm-empty">{message}</p>;
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="adm-error" role="alert">
      <span>{errorMessage(error)}</span>
      {onRetry !== undefined && (
        <button type="button" className="adm-btn" onClick={onRetry}>
          Réessayer
        </button>
      )}
    </div>
  );
}

export interface ToastData {
  id: number;
  message: string;
  tone?: Tone;
}

export function Toast({ toast, onClose }: { toast: ToastData | null; onClose: () => void }) {
  useEffect(() => {
    if (toast === null) return undefined;
    const timer = window.setTimeout(onClose, 4_000);
    return () => window.clearTimeout(timer);
  }, [toast, onClose]);
  return (
    <div className="adm-toast-zone" role="status" aria-live="polite">
      {toast !== null && (
        <div className={`adm-toast adm-toast--${toast.tone ?? 'info'}`}>
          <span>{toast.message}</span>
          <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose} aria-label="Fermer la notification">
            Fermer
          </button>
        </div>
      )}
    </div>
  );
}

export function Spinner({ label = 'Chargement…' }: { label?: string }) {
  return (
    <p className="adm-spinner" role="status">
      {label}
    </p>
  );
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  danger = false,
  confirmDisabled = false,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
  confirmDisabled?: boolean;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <div className="adm-dialog-backdrop">
      <div className="adm-dialog" role="dialog" aria-modal="true" aria-labelledby="adm-dialog-title">
        <h2 id="adm-dialog-title" className="adm-h2">
          {title}
        </h2>
        <div className="adm-dialog__body">{children}</div>
        <div className="adm-dialog__actions">
          <button ref={cancelRef} type="button" className="adm-btn" onClick={onCancel}>
            Annuler
          </button>
          <button type="button" className={danger ? 'adm-btn adm-btn--danger' : 'adm-btn adm-btn--primary'} onClick={onConfirm} disabled={confirmDisabled}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
