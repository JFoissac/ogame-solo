import type { JSX } from 'react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
  formatDuration,
  formatDurationPrecise,
  formatExactResource,
  formatResource,
} from '../format.ts';
import { retentionOf } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { useToast } from './Toast.tsx';
import { EntityInfoButton } from './EntityInfoModal.tsx';
import type {
  BuildGain,
  BuildOption,
  RequirementRoute,
  RequirementStatus,
  ResourceKey,
  TechOption,
  UnitOption,
} from '../session/types.ts';
import { Icon, type IconName } from './icons.tsx';
import { Illustration } from './Illustration.tsx';
import {
  buildingIllustration,
  researchIllustration,
  screenIllustration,
  unitIllustration,
} from '../illustration.ts';

/**
 * Rangée d'actions unique des cartes de file (lot B, D123) : accélération à
 * gauche seulement s'il reste une cellule, annulation ghost à droite sur la
 * même largeur, sinon un statut non cliquable. Une seule rangée, jamais de
 * retour à la ligne.
 */
export function QueueActions({
  boost,
  onCancel,
  cancelLabel = 'Annuler',
  cancelTitle,
  status,
}: {
  boost?: { target: 'research' | 'building' | 'shipyard'; planetId?: number };
  onCancel?: () => void;
  cancelLabel?: string;
  cancelTitle?: string;
  /** Statut affiché quand aucune action n'est possible (« PRÊT DANS 39 MIN »). */
  status?: string;
}): JSX.Element | null {
  const { view, session } = useGame();
  const { notify } = useToast();
  const [pending, setPending] = useState(false);
  const cells = retentionOf(view.world)?.items.boostCell ?? 0;
  const showBoost = boost !== undefined && cells >= 1;
  if (!showBoost && onCancel === undefined && status === undefined) return null;
  const accelerate = (): void => {
    if (pending || boost === undefined) return;
    setPending(true);
    void session
      .command({ type: 'accelerate', target: boost.target, planetId: boost.planetId })
      .then((result) => {
        if (!result.ok) notify(result.message ?? 'Accélération refusée', 'error');
      })
      .finally(() => setPending(false));
  };
  return (
    <div className={`queue-actions${showBoost ? '' : ' queue-actions--single'}`}>
      {showBoost ? (
        <button
          type="button"
          className="btn btn--ghost small queue-actions__btn"
          disabled={pending}
          aria-busy={pending}
          title="Retirer 30 minutes"
          onClick={accelerate}
        >
          ⚡ −30 min
        </button>
      ) : null}
      {onCancel !== undefined ? (
        <button
          type="button"
          className="btn btn--ghost small queue-actions__btn"
          title={cancelTitle ?? cancelLabel}
          onClick={onCancel}
        >
          {cancelLabel}
        </button>
      ) : status !== undefined ? (
        <span className="queue-actions__status">{status}</span>
      ) : null}
    </div>
  );
}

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

export type ScreenHero =
  | 'common'
  | 'empire'
  | 'buildings'
  | 'research'
  | 'shipyard'
  | 'fleet'
  | 'galaxy'
  | 'settings'
  | 'help';

export function ScreenHead({
  eyebrow,
  title,
  subtitle,
  actions,
  tabs,
  hero,
  className,
  headingId,
}: {
  eyebrow?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  hero?: ScreenHero;
  className?: string;
  headingId?: string;
}): JSX.Element {
  return (
    <>
      <header
        className={[
          'screen-head',
          'screen-hero',
          hero ? `screen-hero--${hero}` : '',
          className ?? '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="screen-head__text">
          <p className="screen-head__eyebrow" aria-hidden={eyebrow === undefined}>
            {eyebrow ?? '\u00a0'}
          </p>
          <h1 id={headingId}>{title}</h1>
          {subtitle === undefined ? null : <p className="screen-head__sub">{subtitle}</p>}
        </div>
        {actions === undefined ? null : <div className="screen-head__actions">{actions}</div>}
      </header>
      {tabs === undefined ? null : <div className="screen-head__tabs">{tabs}</div>}
    </>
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
  /** Nombre d'ordres en file pour cet élément (>= 1). */
  count?: number;
  /** Temps restant total de la file en millisecondes. */
  totalRemainingMs?: number;
  /** Sens du premier ordre : libellé de progression adapté (D129). */
  mode?: 'upgrade' | 'copy' | 'modernize';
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
  available,
}: {
  cost: { metal: number; crystal: number; deuterium: number };
  /** Ressources du compte débité, pour colorer chaque manque. */
  available?: { metal: number; crystal: number; deuterium: number };
}): JSX.Element {
  const missing = (key: 'metal' | 'crystal' | 'deuterium'): boolean =>
    available !== undefined && cost[key] > available[key];
  return (
    <div className="cost">
      <span
        className={missing('metal') ? 'cost__missing' : undefined}
        title={`${formatExactResource(cost.metal)} métal`}
      >
        <Icon name="metal" /> {formatResource(cost.metal)}
      </span>
      <span
        className={missing('crystal') ? 'cost__missing' : undefined}
        title={`${formatExactResource(cost.crystal)} cristal`}
      >
        <Icon name="crystal" /> {formatResource(cost.crystal)}
      </span>
      <span
        className={missing('deuterium') ? 'cost__missing' : undefined}
        title={`${formatExactResource(cost.deuterium)} deutérium`}
      >
        <Icon name="deuterium" /> {formatResource(cost.deuterium)}
      </span>
    </div>
  );
}

export type CardFilter = 'available' | 'all';

export function CardFilterToggle({
  value,
  onChange,
}: {
  value: CardFilter;
  onChange: (value: CardFilter) => void;
}): JSX.Element {
  return (
    <div className="filter-toggle" role="group" aria-label="Filtrer les cartes">
      <button
        type="button"
        className={`filter-toggle__btn ${value === 'available' ? 'filter-toggle__btn--active' : ''}`}
        aria-pressed={value === 'available'}
        onClick={() => onChange('available')}
      >
        Disponibles
      </button>
      <button
        type="button"
        className={`filter-toggle__btn ${value === 'all' ? 'filter-toggle__btn--active' : ''}`}
        aria-pressed={value === 'all'}
        onClick={() => onChange('all')}
      >
        Tout afficher
      </button>
    </div>
  );
}

function InfoTip({
  text,
  label = 'Voir la formule exacte',
}: {
  text: string;
  label?: string;
}): JSX.Element {
  const id = useId();
  return (
    <span className="info-tip">
      <button type="button" className="info-tip__btn" aria-label={label} aria-describedby={id}>
        i
      </button>
      <span className="info-tip__bubble" role="tooltip" id={id}>
        {text}
      </span>
    </span>
  );
}

function RequirementChips({
  items,
  onNavigate,
}: {
  items: RequirementStatus[];
  onNavigate?: (route: RequirementRoute) => void;
}): JSX.Element {
  return (
    <div className="reqs" aria-label="Prérequis">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className={`req ${item.met ? 'req--met' : 'req--missing'}`}
          onClick={() => onNavigate?.(item.route)}
          title={
            item.met
              ? `${item.label} : acquis`
              : `${item.label} : manquant — aller à l’écran concerné`
          }
        >
          {item.met ? '✓' : '✕'} {item.label}
        </button>
      ))}
    </div>
  );
}

function RequirementBadges({
  items,
  onNavigate,
}: {
  items: RequirementStatus[];
  onNavigate?: (route: RequirementRoute) => void;
}): JSX.Element | null {
  if (items.length === 0) return null;
  // Jusqu'à 6 prérequis la pile reste lisible ; au-delà, une liste déroulante
  // native (clavier et aria gratuits) évite une carte interminable.
  if (items.length <= 6) return <RequirementChips items={items} onNavigate={onNavigate} />;
  const met = items.filter((item) => item.met).length;
  const missing = items.length - met;
  const buildings = items.filter((item) => !item.key.startsWith('r:'));
  const research = items.filter((item) => item.key.startsWith('r:'));
  const summary = `Prérequis · ${met}/${items.length}${
    missing > 0 ? ` · ${missing} manquant${missing > 1 ? 's' : ''}` : ''
  }`;
  return (
    <details
      className={`reqs-details ${missing === 0 ? 'reqs-details--met' : 'reqs-details--missing'}`}
    >
      <summary>
        <span>{summary}</span>
        <span className="reqs-details__chevron" aria-hidden="true">
          ▾
        </span>
      </summary>
      <div className="reqs-details__body">
        {buildings.length === 0 ? null : (
          <>
            <h4>Bâtiments</h4>
            <RequirementChips items={buildings} onNavigate={onNavigate} />
          </>
        )}
        {research.length === 0 ? null : (
          <>
            <h4>Recherches</h4>
            <RequirementChips items={research} onNavigate={onNavigate} />
          </>
        )}
      </div>
    </details>
  );
}

function BuildGainView({ gain }: { gain: BuildGain }): JSX.Element {
  const labels = { metal: 'métal', crystal: 'cristal', deuterium: 'deutérium', energy: 'énergie' };
  const icons = { metal: 'metal', crystal: 'crystal', deuterium: 'deuterium', energy: 'energy' } as const;
  return (
    <div className="card__gain">
      {gain.production === undefined ? (
        <span className={`gain gain--${gain.tone}`}>{gain.headline}</span>
      ) : (
        <span
          className={`prod-badge prod-badge--${gain.production.resource}${
            gain.production.blocked ? ' prod-badge--blocked' : ''
          }${gain.production.perHour <= 0 ? ' prod-badge--muted' : ''}`}
          aria-label={`Produit ${Math.abs(gain.production.perHour)} ${labels[gain.production.resource]} par heure`}
          title={
            gain.production.blocked
              ? 'Production réduite : énergie insuffisante'
              : undefined
          }
        >
          <Icon name={icons[gain.production.resource]} />
          {gain.production.perHour >= 0 ? '+' : '−'}
          {Math.abs(gain.production.perHour)} {labels[gain.production.resource]}/h
          {gain.production.blocked ? ' · énergie insuffisante' : ''}
        </span>
      )}
      {gain.detail === undefined ? null : <span className="gain__detail">{gain.detail}</span>}
      {gain.side === undefined ? null : (
        <span className={`gain__side gain__side--${gain.side.tone}`}>{gain.side.text}</span>
      )}
    </div>
  );
}

type CardState = 'available' | 'waiting' | 'locked';

function cardState(
  locked: boolean,
  affordable: boolean,
  blockers: string[],
  queued: boolean,
): CardState {
  void queued;
  if (locked) return 'locked';
  // Une file existante n'empêche plus d'empiler : seule l'accessibilité compte.
  if (affordable && blockers.length === 0) return 'available';
  return 'waiting';
}

const WAIT_RESOURCE_LABELS: Record<ResourceKey, string> = {
  metal: 'métal',
  crystal: 'cristal',
  deuterium: 'deutérium',
};

function waitingLabel(
  blockers: string[],
  readyInMs: number | null,
  waitingFor: ResourceKey | null,
): string {
  const resourceBlocked = blockers.some((blocker) => blocker.startsWith('Ressources'));
  if (resourceBlocked || blockers.length === 0) {
    if (waitingFor !== null) return `Production ${WAIT_RESOURCE_LABELS[waitingFor]} requise`;
    return readyInMs === null || readyInMs <= 0
      ? 'Ressources insuffisantes'
      : `Prêt dans ${formatDurationPrecise(readyInMs)}`;
  }
  return blockers[0] ?? 'Indisponible';
}

function nonRequirementBlockers(blockers: string[]): string[] {
  return blockers.filter(
    (blocker) =>
      !blocker.startsWith('Prérequis') &&
      !blocker.startsWith('Laboratoire niveau') &&
      !blocker.startsWith('Ressources'),
  );
}

export function FutureCards({
  count,
  label,
  lockedLabel = 'verrouillés',
  children,
}: {
  count: number;
  label: string;
  lockedLabel?: 'verrouillés' | 'verrouillées';
  children: ReactNode;
}): JSX.Element | null {
  if (count === 0) return null;
  const agreement = count > 1 ? lockedLabel : lockedLabel.replace(/s$/, '');
  return (
    <details className="future-cards">
      <summary>
        {label} ({count} {agreement})
      </summary>
      <div className="grid future-cards__grid">{children}</div>
    </details>
  );
}

export function BuildCard({
  option,
  onBuild,
  onProgram,
  onCopy,
  onModernize,
  actionLabel = 'Améliorer',
  tour,
  queue,
  onNavigate,
  available,
  energyDeficit,
  satellitesNeeded,
  onSatellites,
}: {
  option: BuildOption;
  onBuild: () => void | Promise<unknown>;
  onProgram?: () => void | Promise<unknown>;
  /** Achat de `count` exemplaires supplémentaires (bâtiments multi). */
  onCopy?: (count: number) => void | Promise<unknown>;
  /** Modernisation de l'exemplaire au niveau le plus bas. */
  onModernize?: () => void | Promise<unknown>;
  actionLabel?: string;
  tour?: string;
  queue?: CardQueue;
  onNavigate?: (route: RequirementRoute) => void;
  /** Ressources de la planète, pour le rouge des coûts manquants. */
  available?: { metal: number; crystal: number; deuterium: number };
  /** Déficit d'énergie après l'amélioration, en E/h (0 ou absent = aucun). */
  energyDeficit?: number;
  /** Satellites solaires nécessaires pour couvrir ce déficit. */
  satellitesNeeded?: number;
  onSatellites?: () => void | Promise<unknown>;
}): JSX.Element {
  const [pending, setPending] = useState(false);
  const [programPending, setProgramPending] = useState(false);
  const [copyPending, setCopyPending] = useState<number | null>(null);
  const multi = option.multi;
  const isMulti = multi !== undefined && onCopy !== undefined;
  const locked = !option.requirementsMet || !option.fieldsOk;
  const state = cardState(locked, option.affordable, option.blockers, queue !== undefined);
  const otherBlockers = nonRequirementBlockers(option.blockers);
  const energyWarning =
    state === 'available' && energyDeficit !== undefined && energyDeficit > 0;
  const primaryLabel = isMulti ? 'Moderniser' : actionLabel;
  const modernizeBlocked = isMulti && multi.modernize !== null && !multi.modernize.affordable;
  // Un exemplaire déjà en modernisation ne doit pas garder un bouton actif (TUTO-12).
  const modernizing = queue?.mode === 'modernize';
  const buttonLabel = pending
    ? 'Envoi…'
    : modernizing
      ? 'En modernisation'
      : state === 'available' && !modernizeBlocked
        ? primaryLabel
        : modernizeBlocked
          ? (multi.modernize?.reason ?? 'Indisponible')
          : waitingLabel(option.blockers, option.readyInMs, option.waitingFor);
  const actionName = isMulti
    ? `Moderniser ${option.name}, exemplaire ${(multi.modernize?.exemplar ?? 0) + 1}, niveau ${multi.modernize?.targetLevel ?? option.targetLevel}`
    : `${actionLabel} ${option.name}, niveau ${option.targetLevel}`;
  const primary = isMulti && onModernize !== undefined ? onModernize : onBuild;
  const run = (): void => {
    if (pending || state !== 'available') return;
    setPending(true);
    void Promise.resolve(primary()).finally(() => {
      setPending(false);
    });
  };
  const copy = (count: number): void => {
    if (copyPending !== null || onCopy === undefined) return;
    setCopyPending(count);
    void Promise.resolve(onCopy(count)).finally(() => setCopyPending(null));
  };
  const program = option.preorder;
  const canProgram = program !== null && state !== 'available' && onProgram !== undefined;
  const runProgram = (): void => {
    if (programPending || program === null || !program.available || onProgram === undefined) return;
    setProgramPending(true);
    void Promise.resolve(onProgram()).finally(() => {
      setProgramPending(false);
    });
  };
  return (
    <article className={`card card--${state}${queue === undefined ? '' : ' card--queued'}`} data-tour={tour}>
      <div className="card__media">
        <Illustration
          src={buildingIllustration(option.id)}
          alt=""
          size="thumb"
          className="card__art"
        />
        <div className="card__badges">
          <span className="badge">
            {multi === undefined
              ? `Niv. ${option.level} → ${option.targetLevel}`
              : multi.minLevel === multi.maxLevel
                ? `Niv. ${multi.minLevel}`
                : `Niv. ${multi.minLevel}–${multi.maxLevel}`}
          </span>
          {multi === undefined ? null : (
            <span
              className="badge badge--copies"
              title={`${multi.count} exemplaires sur ${multi.max}`}
            >
              ×{multi.count}
            </span>
          )}
        </div>
        {queue === undefined ? null : (
          <span className="card__status">
            <span className="card__status-dot" aria-hidden="true" />
            En cours…
          </span>
        )}
      </div>
      <div className="card__body">
      <header className="card__head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h3>{option.name}</h3>
        <EntityInfoButton kind="building" id={option.id} />
      </header>
      <div className="card__gain-row">
        {option.gain === null ? (
          <p className="card__effect">{option.effect}</p>
        ) : (
          <BuildGainView gain={option.gain} />
        )}
        <InfoTip text={option.effect} label={`Formule de ${option.name}`} />
      </div>
      {multi === undefined ? null : (
        <div className="park">
          <div className="park__line">
            <span className="small">
              Exemplaires {multi.count}/{multi.max}
              {multi.pending > 0 ? ` · ${multi.pending} en construction` : ''}
            </span>
            <span className="mono small">
              {formatResource(multi.productionPerHour * 1000)}
              {option.id === 'solarPlant' ? ' E/h' : '/h'}
              {' · +'}
              {formatResource(multi.marginalPerHour * 1000)} / exemplaire
            </span>
          </div>
          <ProgressBar
            value={multi.count / multi.max}
            tone={multi.count >= multi.max ? 'amber' : 'cyan'}
            label={`Exemplaires de ${option.name}`}
          />
          {multi.stopped === null ? null : (
            <p className="small warn" role="status">
              Exemplaire {multi.stopped + 1} à l’arrêt (modernisation) : production et
              consommation à 0.
            </p>
          )}
        </div>
      )}
      <CostLine cost={option.cost} available={available} />
      <div className="card__meta">Temps : {formatDuration(option.durationMs)}</div>
      <RequirementBadges items={option.requirements} onNavigate={onNavigate} />
      {otherBlockers.length > 0 && queue === undefined ? (
        <p className="card__blocked">{otherBlockers.join(' · ')}</p>
      ) : null}
      {energyWarning ? (
        <p className="card__blocked" role="status">
          ⚠ Déficit d’énergie après amélioration : −{energyDeficit} E/h ·{' '}
          {satellitesNeeded ?? 1} satellite{(satellitesNeeded ?? 1) > 1 ? 's' : ''} solaire
          {(satellitesNeeded ?? 1) > 1 ? 's' : ''} requis.
        </p>
      ) : null}
      {queue === undefined ? null : (
        <>
          <QueueProgress
            label={
              queue.mode === 'copy'
                ? 'Construction en cours'
                : queue.mode === 'modernize'
                  ? 'Modernisation en cours'
                  : 'Amélioration en cours'
            }
            queue={queue}
          />
          {queue.count === undefined || queue.count < 2 ? null : (
            <p className="small muted">
              File : {queue.count} ordres · reste{' '}
              {formatDuration(queue.totalRemainingMs ?? queue.remainingMs)}
            </p>
          )}
        </>
      )}
      {canProgram && program !== null && program.available ? (
        <button
          type="button"
          className="btn btn--preorder"
          onClick={runProgram}
          disabled={programPending}
          aria-busy={programPending}
          title={`Réserve la construction avec ${program.tokensCost} Tokens ; les ressources seront débitées au démarrage réel.`}
        >
          {`Programmer (${program.tokensCost} Tokens)`}
        </button>
      ) : state === 'locked' ? null : (
        <>
          {canProgram && program !== null ? (
            <p
              className="card__preorder-note"
              title={program.reason ?? 'Pré-commande indisponible'}
            >
              <Icon name="tokens" />
              <span>Pré-commande : {program.reason ?? 'indisponible'}</span>
            </p>
          ) : null}
          <button
            type="button"
            className={`btn ${state === 'available' && !energyWarning ? 'btn--primary' : ''}`}
            onClick={run}
            disabled={state !== 'available' || pending || modernizing}
            aria-busy={pending}
            data-tour={tour === undefined ? undefined : `${tour}-btn`}
            aria-label={buttonLabel === actionLabel ? actionName : `${buttonLabel} — ${actionName}`}
          >
            {buttonLabel}
          </button>
        </>
      )}
      {isMulti && multi !== undefined ? (
        <div className="park__actions">
          <span className="park__label">
            Nouvel exemplaire (niv. 1) ·{' '}
            {formatResource(
              multi.copyCost.metal + multi.copyCost.crystal + multi.copyCost.deuterium,
            )}
          </span>
          <div className="chips">
            {[1, 5].map((count) => (
              <button
                key={count}
                type="button"
                className="btn btn--ghost small"
                disabled={state === 'locked' || multi.copyMax < count || copyPending !== null}
                aria-busy={copyPending === count}
                title={
                  multi.copyReason !== null
                    ? multi.copyReason
                    : `Construire ${count} exemplaire${count > 1 ? 's' : ''} de plus`
                }
                aria-label={`Construire ${count} exemplaire${count > 1 ? 's' : ''} de plus`}
                onClick={() => copy(count)}
              >
                +{count} ex.
              </button>
            ))}
            <button
              type="button"
              className="btn btn--ghost small"
              disabled={state === 'locked' || multi.copyMax < 1 || copyPending !== null}
              aria-busy={copyPending === -1}
              title={multi.copyReason ?? 'Construire le maximum possible'}
              aria-label="Construire le maximum d'exemplaires"
              onClick={() => copy(Math.max(1, multi.copyMax))}
            >
              MAX
            </button>
          </div>
          {multi.copyReason === null ? null : <p className="small muted">{multi.copyReason}</p>}
        </div>
      ) : null}
      {energyWarning && onSatellites !== undefined ? (
        <button
          type="button"
          className="btn btn--ghost small"
          title={`Construire ${satellitesNeeded ?? 1} satellites solaires pour couvrir le déficit d'énergie`}
          onClick={() => void onSatellites()}
        >
          Couvrir le déficit : {satellitesNeeded ?? 1} satellite
          {(satellitesNeeded ?? 1) > 1 ? 's solaires' : ' solaire'}
        </button>
      ) : null}
      </div>
    </article>
  );
}

export function TechCard({
  option,
  onResearch,
  onQueue,
  tour,
  queue,
  onNavigate,
  available,
  canQueue = false,
}: {
  option: TechOption;
  onResearch: () => void | Promise<unknown>;
  onQueue?: () => void | Promise<unknown>;
  tour?: string;
  queue?: CardQueue;
  onNavigate?: (route: RequirementRoute) => void;
  /** Ressources de la capitale, qui paie la recherche. */
  available?: { metal: number; crystal: number; deuterium: number };
  /** La mise en file n'a de sens que si une recherche est en cours. */
  canQueue?: boolean;
}): JSX.Element {
  const [pending, setPending] = useState(false);
  const [queuePending, setQueuePending] = useState(false);
  const locked = !option.requirementsMet || !option.labOk;
  const state = cardState(locked, option.affordable, option.blockers, queue !== undefined);
  const otherBlockers = nonRequirementBlockers(option.blockers);
  const buttonLabel = pending
    ? 'Envoi…'
    : state === 'available'
      ? 'Rechercher'
      : waitingLabel(option.blockers, option.readyInMs, option.waitingFor);
  const run = (): void => {
    if (pending || state !== 'available') return;
    setPending(true);
    void Promise.resolve(onResearch()).finally(() => {
      setPending(false);
    });
  };
  return (
    <article className={`card card--${state}${queue === undefined ? '' : ' card--queued'}`} data-tour={tour}>
      <div className="card__media">
        <Illustration
          src={researchIllustration(option.id)}
          alt=""
          size="thumb"
          className="card__art"
        />
        <span className="badge">
          Niv. {option.level} → {option.targetLevel}
        </span>
        {queue === undefined ? null : (
          <span className="card__status">
            <span className="card__status-dot" aria-hidden="true" />
            En cours…
          </span>
        )}
      </div>
      <div className="card__body">
      <header className="card__head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h3>{option.name}</h3>
        <EntityInfoButton kind="research" id={option.id} />
      </header>
      <p className="card__effect">{option.effect}</p>
      <CostLine cost={option.cost} available={available} />
      <div className="card__meta">
        {option.labOk
          ? `Temps : ${formatDuration(option.durationMs)} · Labo ${option.laboratory}`
          : `Temps : — (labo ${option.laboratory} requis)`}
      </div>
      <RequirementBadges items={option.requirements} onNavigate={onNavigate} />
      {otherBlockers.length > 0 && queue === undefined ? (
        <p className="card__blocked">{otherBlockers.join(' · ')}</p>
      ) : null}
      {queue === undefined ? null : (
        <>
          <QueueProgress label="Recherche en cours" queue={queue} />
          {queue.count === undefined || queue.count < 2 ? null : (
            <p className="small muted">File : {queue.count} recherches en attente</p>
          )}
        </>
      )}
      {state === 'locked' ? null : (
        <button
          type="button"
          className={`btn ${state === 'available' ? 'btn--primary' : ''}`}
          onClick={run}
          disabled={state !== 'available' || pending}
          aria-busy={pending}
          data-tour={tour === undefined ? undefined : `${tour}-btn`}
          aria-label={
            buttonLabel === 'Rechercher'
              ? `Rechercher ${option.name}`
              : `${buttonLabel} — Rechercher ${option.name}`
          }
        >
          {buttonLabel}
        </button>
      )}
      {onQueue === undefined || locked || !canQueue ? null : (
        <button
          type="button"
          className="btn btn--ghost"
          disabled={queuePending}
          aria-busy={queuePending}
          onClick={() => {
            if (queuePending) return;
            setQueuePending(true);
            void Promise.resolve(onQueue()).finally(() => setQueuePending(false));
          }}
        >
          {queuePending ? 'Ajout…' : 'Ajouter à la file'}
        </button>
      )}
      </div>
    </article>
  );
}

export function UnitCard({
  option,
  count,
  onCount,
  onBuild,
  stats,
  energyPerUnit,
  tour,
  queue,
  onNavigate,
  available,
  limit,
  note,
}: {
  option: UnitOption;
  /** Plafond par planète affiché (Sentinelle orbitale). */
  limit?: { label: string; owned: number; max: number };
  energyPerUnit?: number;
  /** Note informative propre à une unité (ex. portée du radar). */
  note?: string;
  count: number;
  onCount: (value: number) => void;
  onBuild: () => void | Promise<unknown>;
  stats?: {
    structure: number;
    shield: number;
    attack: number;
    cargo: number;
    speed: number;
    fuel: number;
  };
  tour?: string;
  queue?: CardQueue;
  onNavigate?: (route: RequirementRoute) => void;
  /** Ressources de la planète, pour le rouge des coûts manquants. */
  available?: { metal: number; crystal: number; deuterium: number };
}): JSX.Element {
  const [pending, setPending] = useState(false);
  const locked = !option.requirementsMet;
  const state = cardState(locked, option.affordable, option.blockers, queue !== undefined);
  const otherBlockers = nonRequirementBlockers(option.blockers);
  const reason = waitingLabel(option.blockers, option.readyInMs, option.waitingFor);
  const buttonLabel = pending
    ? 'Envoi…'
    : state === 'available'
      ? 'Construire'
      : reason;
  const run = (): void => {
    if (pending || state !== 'available') return;
    setPending(true);
    void Promise.resolve(onBuild()).finally(() => {
      setPending(false);
    });
  };
  return (
    <article className={`card card--${state}${queue === undefined ? '' : ' card--queued'}`} data-tour={tour}>
      <div className="card__media">
        <Illustration
          src={unitIllustration(option.unitId)}
          alt=""
          size="thumb"
          className="card__art"
        />
        <span className="badge">{option.kind === 'ship' ? 'Vaisseau' : 'Défense'}</span>
        {limit === undefined ? null : (
          <span className="badge badge--limit">
            {limit.label} : {limit.owned} / {limit.max}
          </span>
        )}
        {queue === undefined ? null : (
          <span className="card__status">
            <span className="card__status-dot" aria-hidden="true" />
            En cours…
          </span>
        )}
      </div>
      <div className="card__body">
      <header className="card__head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h3>{option.name}</h3>
        <EntityInfoButton kind={option.kind} id={option.unitId} energyPerUnit={energyPerUnit} />
      </header>
      {energyPerUnit === undefined ? null : (
        <p className="card__effect">
          Énergie : +{energyPerUnit} E par satellite
        </p>
      )}
      {note === undefined ? null : <p className="small muted card__note">{note}</p>}
      {locked || stats === undefined ? null : (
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
      {locked ? null : (
        <>
          <div className="qty">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => onCount(Math.max(1, count - 1))}
              aria-label="Diminuer"
            >
              −
            </button>
            <input
              aria-label={`Quantité de ${option.name}`}
              type="number"
              min={1}
              max={option.maxCount}
              value={count}
              onChange={(event) =>
                onCount(
                  Math.min(
                    option.maxCount,
                    Math.max(1, Math.floor(Number(event.target.value) || 1)),
                  ),
                )
              }
            />
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => onCount(count + 1)}
              aria-label="Augmenter"
            >
              +
            </button>
          </div>
          <div className="qty qty--quick">
            <button type="button" className="btn btn--ghost" onClick={() => onCount(count + 10)}>
              +10
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => onCount(count + 100)}>
              +100
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => onCount(Math.max(1, option.maxCount))}
            >
              Max
            </button>
          </div>
        </>
      )}
      <CostLine cost={option.cost} available={available} />
      <div className="card__meta">Temps : {formatDuration(option.durationMs)}</div>
      <RequirementBadges items={option.requirements} onNavigate={onNavigate} />
      {otherBlockers.length > 0 && queue === undefined && !locked ? (
        <p className="card__blocked">{otherBlockers.join(' · ')}</p>
      ) : null}
      {queue === undefined ? null : (
        <>
          <QueueProgress label="Construction en cours" queue={queue} />
          {queue.count === undefined || queue.count < 2 ? null : (
            <p className="small muted">
              File : {queue.count} lots · reste {formatDuration(queue.totalRemainingMs ?? queue.remainingMs)}
            </p>
          )}
        </>
      )}
      {locked || state === 'available' ? null : (
        <p className={`card__availability card__availability--${state}`}>{reason}</p>
      )}
      {locked ? null : (
        <button
          type="button"
          className={`btn ${state === 'available' ? 'btn--primary' : ''}`}
          onClick={run}
          disabled={state !== 'available' || pending}
          aria-busy={pending}
          data-tour={tour === undefined ? undefined : `${tour}-btn`}
          aria-label={
            buttonLabel === 'Construire'
              ? `Construire ${option.name}`
              : `${buttonLabel} — Construire ${option.name}`
          }
        >
          {buttonLabel}
        </button>
      )}
      </div>
    </article>
  );
}

export function EmptyState({
  title,
  children,
  art,
  icon,
  action,
}: {
  title: string;
  children?: ReactNode;
  art?: string;
  icon?: IconName;
  action?: ReactNode;
}): JSX.Element {
  return (
    <div className="empty" role="status">
      {icon === undefined ? (
        <Illustration src={art ?? screenIllustration('emptyQueue')} alt="" size="thumb" />
      ) : (
        <span className="empty__icon" aria-hidden="true">
          <Icon name={icon} width={32} height={32} />
        </span>
      )}
      <h3>{title}</h3>
      {children === undefined ? null : <p>{children}</p>}
      {action === undefined ? null : <div className="chips empty__action">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}): JSX.Element {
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
  className = '',
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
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
        className={`modal ${className}`.trim()}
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
