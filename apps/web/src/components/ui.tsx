import type { JSX } from 'react';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { formatDuration, formatDurationPrecise, formatExactResource, formatResource } from '../format.ts';
import type { BuildOption, TechOption, UnitOption } from '../session/types.ts';
import { Icon } from './icons.tsx';
import { Illustration } from './Illustration.tsx';
import {
  buildingIllustration,
  researchIllustration,
  screenIllustration,
  unitIllustration,
} from '../illustration.ts';

export function Panel({
  title,
  subtitle,
  action,
  children,
  className = '',
  tour,
}: {
  title?: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  tour?: string;
}): JSX.Element {
  return (
    <section className={`panel ${className}`} data-tour={tour}>
      {title === undefined ? null : (
        <header className="panel__head">
          <div>
            <h2 className="panel__title">{title}</h2>
            {subtitle === undefined ? null : <p className="panel__subtitle">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className="panel__body">{children}</div>
    </section>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'default' | 'good' | 'warn' | 'bad';
}): JSX.Element {
  return (
    <div className={`stat stat--${tone}`}>
      <span className="stat__label">{label}</span>
      <span className="stat__value">{value}</span>
      {sub === undefined ? null : <span className="stat__sub">{sub}</span>}
    </div>
  );
}

export function ProgressBar({
  value,
  tone = 'cyan',
  label,
}: {
  value: number;
  tone?: 'cyan' | 'amber' | 'red' | 'green';
  label?: string;
}): JSX.Element {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div
      className={`progress progress--${tone}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      aria-label={label ?? 'progression'}
    >
      <div className="progress__fill" style={{ width: `${clamped * 100}%` }} />
    </div>
  );
}

export interface CardQueue {
  /** Progression entre 0 et 1. */
  value: number;
  /** Temps restant en millisecondes. */
  remainingMs: number;
}

function QueueProgress({ label, queue }: { label: string; queue: CardQueue }): JSX.Element {
  return (
    <div className="card__queue">
      <div className="card__queue-head">
        <span>{label}</span>
        <span className="mono">{formatDurationPrecise(queue.remainingMs)}</span>
      </div>
      <ProgressBar value={queue.value} label={label} />
    </div>
  );
}

export function CostLine({
  cost,
}: {
  cost: { metal: number; crystal: number; deuterium: number };
}): JSX.Element {
  return (
    <div className="cost">
      <span title={`${formatExactResource(cost.metal)} métal`}>
        <Icon name="metal" /> {formatResource(cost.metal)}
      </span>
      <span title={`${formatExactResource(cost.crystal)} cristal`}>
        <Icon name="crystal" /> {formatResource(cost.crystal)}
      </span>
      <span title={`${formatExactResource(cost.deuterium)} deutérium`}>
        <Icon name="deuterium" /> {formatResource(cost.deuterium)}
      </span>
    </div>
  );
}

export function BuildCard({
  option,
  onBuild,
  actionLabel = 'Améliorer',
  tour,
  queue,
}: {
  option: BuildOption;
  onBuild: () => void | Promise<unknown>;
  actionLabel?: string;
  tour?: string;
  queue?: CardQueue;
}): JSX.Element {
  const [pending, setPending] = useState(false);
  const blocked = option.blockers.length > 0;
  const locked = !option.requirementsMet || !option.fieldsOk;
  const lockLabel = !option.requirementsMet
    ? 'Verrouillé'
    : !option.fieldsOk
      ? 'Champs insuffisants'
      : 'Indisponible';
  const run = (): void => {
    if (pending) return;
    setPending(true);
    void Promise.resolve(onBuild()).finally(() => {
      setPending(false);
    });
  };
  return (
    <article className={`card ${locked ? 'card--locked' : ''}`} data-tour={tour}>
      <Illustration src={buildingIllustration(option.id)} alt="" size="thumb" className="card__art" />
      <header className="card__head">
        <h3>{option.name}</h3>
        <span className="badge">
          Niv. {option.level} → {option.targetLevel}
        </span>
      </header>
      <p className="card__effect">{option.effect}</p>
      <CostLine cost={option.cost} />
      <div className="card__meta">
        Temps : {formatDuration(option.durationMs)}
        {option.id === 'metalMine'
          ? ' · dont +30/h de base'
          : option.id === 'crystalMine'
            ? ' · dont +15/h de base'
            : ''}
      </div>
      {blocked && queue === undefined ? (
        <p className="card__blocked">
          <b>{lockLabel}</b> — {option.blockers.join(' · ')}
        </p>
      ) : null}
      {queue === undefined ? null : (
        <QueueProgress label="Amélioration en cours" queue={queue} />
      )}
      <button
        type="button"
        className="btn"
        onClick={run}
        disabled={blocked || pending}
        aria-busy={pending}
        data-tour={tour === undefined ? undefined : `${tour}-btn`}
        aria-label={`${actionLabel} ${option.name}, niveau ${option.targetLevel}`}
      >
        {pending ? 'Envoi…' : actionLabel}
      </button>
    </article>
  );
}

export function TechCard({
  option,
  onResearch,
  tour,
  queue,
}: {
  option: TechOption;
  onResearch: () => void | Promise<unknown>;
  tour?: string;
  queue?: CardQueue;
}): JSX.Element {
  const [pending, setPending] = useState(false);
  const blocked = option.blockers.length > 0;
  const locked = !option.requirementsMet || !option.labOk;
  const lockLabel = !option.requirementsMet || !option.labOk ? 'Verrouillé' : 'Indisponible';
  const run = (): void => {
    if (pending) return;
    setPending(true);
    void Promise.resolve(onResearch()).finally(() => {
      setPending(false);
    });
  };
  return (
    <article className={`card ${locked ? 'card--locked' : ''}`} data-tour={tour}>
      <Illustration src={researchIllustration(option.id)} alt="" size="thumb" className="card__art" />
      <header className="card__head">
        <h3>{option.name}</h3>
        <span className="badge">
          Niv. {option.level} → {option.targetLevel}
        </span>
      </header>
      <p className="card__effect">{option.effect}</p>
      <CostLine cost={option.cost} />
      <div className="card__meta">
        {option.labOk
          ? `Temps : ${formatDuration(option.durationMs)} · Labo ${option.laboratory}`
          : `Temps : — (labo ${option.laboratory} requis)`}
      </div>
      {blocked && queue === undefined ? (
        <p className="card__blocked">
          <b>{lockLabel}</b> — {option.blockers.join(' · ')}
        </p>
      ) : null}
      {queue === undefined ? null : <QueueProgress label="Recherche en cours" queue={queue} />}
      <button
        type="button"
        className="btn"
        onClick={run}
        disabled={blocked || pending}
        aria-busy={pending}
        data-tour={tour === undefined ? undefined : `${tour}-btn`}
        aria-label={`Rechercher ${option.name}`}
      >
        {pending ? 'Envoi…' : 'Rechercher'}
      </button>
    </article>
  );
}

export function UnitCard({
  option,
  count,
  onCount,
  onBuild,
  stats,
  tour,
  queue,
}: {
  option: UnitOption;
  count: number;
  onCount: (value: number) => void;
  onBuild: () => void | Promise<unknown>;
  stats?: { structure: number; shield: number; attack: number; cargo: number; speed: number; fuel: number };
  tour?: string;
  queue?: CardQueue;
}): JSX.Element {
  const [pending, setPending] = useState(false);
  const blocked = option.blockers.length > 0;
  const lockedByRequirement = option.blockers.some(
    (blocker) => blocker.startsWith('Prérequis') || blocker.startsWith('Chantier'),
  );
  const run = (): void => {
    if (pending) return;
    setPending(true);
    void Promise.resolve(onBuild()).finally(() => {
      setPending(false);
    });
  };
  return (
    <article className={`card ${lockedByRequirement ? 'card--locked' : ''}`} data-tour={tour}>
      <Illustration src={unitIllustration(option.unitId)} alt="" size="thumb" className="card__art" />
      <header className="card__head">
        <h3>{option.name}</h3>
        <span className="badge">{option.kind === 'ship' ? 'Vaisseau' : 'Défense'}</span>
      </header>
      {stats === undefined ? null : (
        <dl className="stats-grid">
          <div>
            <dt>Structure</dt>
            <dd>{formatExactResource(stats.structure * 1000)}</dd>
          </div>
          <div>
            <dt>Bouclier</dt>
            <dd>{stats.shield}</dd>
          </div>
          <div>
            <dt>Attaque</dt>
            <dd>{stats.attack}</dd>
          </div>
          <div>
            <dt>Soute</dt>
            <dd>{formatExactResource(stats.cargo * 1000)}</dd>
          </div>
          <div>
            <dt>Vitesse</dt>
            <dd>{formatExactResource(stats.speed * 1000)}</dd>
          </div>
          <div>
            <dt>Carburant</dt>
            <dd>{stats.fuel}</dd>
          </div>
        </dl>
      )}
      <div className="qty">
        <button type="button" className="btn btn--ghost" onClick={() => onCount(Math.max(1, count - 1))} aria-label="Diminuer">
          −
        </button>
        <input
          aria-label={`Quantité de ${option.name}`}
          type="number"
          min={1}
          value={count}
          onChange={(event) => onCount(Math.max(1, Math.floor(Number(event.target.value) || 1)))}
        />
        <button type="button" className="btn btn--ghost" onClick={() => onCount(count + 1)} aria-label="Augmenter">
          +
        </button>
      </div>
      <CostLine cost={option.cost} />
      <div className="card__meta">Temps : {formatDuration(option.durationMs)}</div>
      {blocked && queue === undefined ? (
        <p className="card__blocked">
          <b>{lockedByRequirement ? 'Verrouillé' : 'Indisponible'}</b> — {option.blockers.join(' · ')}
        </p>
      ) : null}
      {queue === undefined ? null : <QueueProgress label="Construction en cours" queue={queue} />}
      <button
        type="button"
        className="btn"
        onClick={run}
        disabled={blocked || pending}
        aria-busy={pending}
        data-tour={tour === undefined ? undefined : `${tour}-btn`}
      >
        {pending ? 'Envoi…' : 'Construire'}
      </button>
    </article>
  );
}

export function EmptyState({
  title,
  children,
  art,
  action,
}: {
  title: string;
  children?: ReactNode;
  art?: string;
  action?: ReactNode;
}): JSX.Element {
  return (
    <div className="empty" role="status">
      <Illustration src={art ?? screenIllustration('emptyQueue')} alt="" size="thumb" />
      <h3>{title}</h3>
      {children === undefined ? null : <p>{children}</p>}
      {action === undefined ? null : <div className="chips empty__action">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }): JSX.Element {
  return (
    <div className="error-state" role="alert">
      <h3>Erreur</h3>
      <p>{message}</p>
      {onRetry === undefined ? null : (
        <button type="button" className="btn" onClick={onRetry}>
          Réessayer
        </button>
      )}
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: T; label: string }[];
  active: T;
  onChange: (id: T) => void;
}): JSX.Element {
  const move = (delta: number): void => {
    const index = tabs.findIndex((tab) => tab.id === active);
    if (index < 0) return;
    const next = tabs[(index + delta + tabs.length) % tabs.length];
    if (next === undefined) return;
    onChange(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      move(-tabs.findIndex((tab) => tab.id === active));
    } else if (event.key === 'End') {
      event.preventDefault();
      move(tabs.length - 1 - tabs.findIndex((tab) => tab.id === active));
    }
  };
  return (
    <div className="tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          id={`tab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={tab.id === active}
          tabIndex={tab.id === active ? 0 : -1}
          className={`tab ${tab.id === active ? 'tab--active' : ''}`}
          onClick={() => onChange(tab.id)}
          onKeyDown={onKeyDown}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}): JSX.Element | null {
  const closeRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const container = containerRef.current;
      if (container === null) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" role="presentation">
      <div
        ref={containerRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="modal__head">
          <h2>{title}</h2>
          <button
            ref={closeRef}
            type="button"
            className="btn btn--ghost"
            onClick={onClose}
            aria-label="Fermer"
          >
            ✕
          </button>
        </header>
        <div className="modal__body">{children}</div>
      </div>
    </div>
  );
}
