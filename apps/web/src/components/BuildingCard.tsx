import { useEffect, useId, useRef, useState, type JSX, type MouseEvent } from 'react';
import { formatDuration, formatDurationPrecise, formatExactResource, formatResource } from '../format.ts';
import { buildingIllustration } from '../illustration.ts';
import { soundEngine } from '../audio/SoundEngine.ts';
import { captureEventPoint, emitFloatingPop } from './FloatingNumbers.tsx';
import { EntityInfoButton } from './EntityInfoModal.tsx';
import { Illustration } from './Illustration.tsx';
import { Icon } from './icons.tsx';
import type {
  BuildOption,
  RequirementRoute,
  RequirementStatus,
  ResourceKey,
} from '../session/types.ts';
import './BuildingCard.css';

export interface BuildingCardQueue {
  readonly value: number;
  readonly remainingMs: number;
  readonly count?: number;
  readonly totalRemainingMs?: number;
  readonly mode?: 'upgrade' | 'copy' | 'modernize';
}

export interface BuildingCardProps {
  readonly option: BuildOption;
  readonly onBuild: () => void | Promise<unknown>;
  readonly onProgram?: () => void | Promise<unknown>;
  readonly onCopy?: (count: number) => void | Promise<unknown>;
  readonly onModernize?: () => void | Promise<unknown>;
  readonly onModernizeWave?: () => void | Promise<unknown>;
  readonly actionLabel?: string;
  readonly tour?: string;
  readonly queue?: BuildingCardQueue;
  readonly onNavigate?: (route: RequirementRoute) => void;
  readonly available?: { readonly metal: number; readonly crystal: number; readonly deuterium: number };
  readonly energyDeficit?: number;
  readonly satellitesNeeded?: number;
  readonly onSatellites?: () => void | Promise<unknown>;
}

const HEAVY_BUILDINGS = new Set(['naniteFactory', 'terraformer', 'llmCore', 'jumpGate']);

const PROD_LABELS = {
  metal: 'métal',
  crystal: 'cristal',
  deuterium: 'deutérium',
  energy: 'énergie',
} as const;

const WAIT_RESOURCE_LABELS: Record<ResourceKey, string> = {
  metal: 'métal',
  crystal: 'cristal',
  deuterium: 'deutérium',
};

function formatAmount(value: number): string {
  return formatResource(value * 1000);
}

function waitingLabel(
  blockers: readonly string[],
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

function nonRequirementBlockers(blockers: readonly string[]): string[] {
  return blockers.filter(
    (blocker) =>
      !blocker.startsWith('Prérequis') &&
      !blocker.startsWith('Laboratoire niveau') &&
      !blocker.startsWith('Ressources'),
  );
}

function CardCosts({
  cost,
  available,
}: {
  cost: { readonly metal: number; readonly crystal: number; readonly deuterium: number };
  available?: { readonly metal: number; readonly crystal: number; readonly deuterium: number };
}): JSX.Element {
  const missing = (key: ResourceKey): boolean =>
    available !== undefined && cost[key] > available[key];
  const hasAny = cost.metal > 0 || cost.crystal > 0 || cost.deuterium > 0;
  if (!hasAny) {
    return <div className="cost"><span className="muted">Gratuit</span></div>;
  }
  return (
    <div className="cost">
      {cost.metal > 0 ? (
        <span
          className={missing('metal') ? 'cost__missing' : undefined}
          title={`${formatExactResource(cost.metal)} métal`}
        >
          <Icon name="metal" /> {formatResource(cost.metal)}
        </span>
      ) : null}
      {cost.crystal > 0 ? (
        <span
          className={missing('crystal') ? 'cost__missing' : undefined}
          title={`${formatExactResource(cost.crystal)} cristal`}
        >
          <Icon name="crystal" /> {formatResource(cost.crystal)}
        </span>
      ) : null}
      {cost.deuterium > 0 ? (
        <span
          className={missing('deuterium') ? 'cost__missing' : undefined}
          title={`${formatExactResource(cost.deuterium)} deutérium`}
        >
          <Icon name="deuterium" /> {formatResource(cost.deuterium)}
        </span>
      ) : null}
    </div>
  );
}

function CardRequirements({
  items,
  onNavigate,
}: {
  items: readonly RequirementStatus[];
  onNavigate?: (route: RequirementRoute) => void;
}): JSX.Element | null {
  const summaryId = useId();
  if (items.length === 0) return null;
  if (items.length <= 6) {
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
  const met = items.filter((item) => item.met).length;
  const missing = items.length - met;
  return (
    <details
      id={summaryId}
      className={`reqs-details ${missing === 0 ? 'reqs-details--met' : 'reqs-details--missing'}`}
    >
      <summary>
        <span>
          Prérequis · {met}/{items.length}
          {missing > 0 ? ` · ${missing} manquant${missing > 1 ? 's' : ''}` : ''}
        </span>
        <span className="reqs-details__chevron" aria-hidden="true">
          ▾
        </span>
      </summary>
      <div className="reqs-details__body">
        <div className="reqs">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`req ${item.met ? 'req--met' : 'req--missing'}`}
              onClick={() => onNavigate?.(item.route)}
            >
              {item.met ? '✓' : '✕'} {item.label}
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}

export function BuildingCard({
  option,
  onBuild,
  onProgram,
  onCopy,
  onModernize,
  onModernizeWave,
  actionLabel = 'Améliorer',
  tour,
  queue,
  onNavigate,
  available,
  energyDeficit,
  satellitesNeeded,
  onSatellites,
}: BuildingCardProps): JSX.Element {
  const [pending, setPending] = useState(false);
  const [wavePending, setWavePending] = useState(false);
  const [programPending, setProgramPending] = useState(false);
  const [copyPending, setCopyPending] = useState<number | null>(null);
  const [flashing, setFlashing] = useState(false);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const triggerFlash = (): void => {
    setFlashing(true);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null;
      setFlashing(false);
    }, 560);
  };

  const multi = option.multi;
  const isMulti = multi !== undefined && onCopy !== undefined;
  const locked = !option.requirementsMet || !option.fieldsOk;
  const state = locked ? 'locked' : option.affordable && option.blockers.length === 0 ? 'available' : 'waiting';
  const otherBlockers = nonRequirementBlockers(option.blockers);
  const energyWarning = state === 'available' && energyDeficit !== undefined && energyDeficit > 0;
  const primaryLabel = isMulti ? 'Moderniser' : actionLabel;
  const modernizeBlocked = isMulti && multi.modernize !== null && !multi.modernize.affordable;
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

  const run = (event: MouseEvent<HTMLButtonElement>): void => {
    if (pending || state !== 'available') return;
    setPending(true);
    const point = captureEventPoint(event);
    const popLabel = isMulti
      ? `Ex. ${(multi.modernize?.exemplar ?? 0) + 1} → Niv. ${multi.modernize?.targetLevel ?? option.targetLevel}`
      : `Niv. ${option.targetLevel}`;
    void Promise.resolve(primary())
      .then((ok) => {
        if (ok !== false) {
          triggerFlash();
          soundEngine().playComboPurchase(HEAVY_BUILDINGS.has(option.id));
          emitFloatingPop({ ...point, text: popLabel, tone: 'cyan' });
        }
      })
      .finally(() => {
        setPending(false);
      });
  };

  const copy = (count: number, event: MouseEvent<HTMLButtonElement>): void => {
    if (copyPending !== null || onCopy === undefined) return;
    setCopyPending(count);
    const point = captureEventPoint(event);
    void Promise.resolve(onCopy(count))
      .then((ok) => {
        if (ok !== false) {
          triggerFlash();
          soundEngine().playComboPurchase(false);
          emitFloatingPop({ ...point, text: `+${count} ex.`, tone: 'amber' });
        }
      })
      .finally(() => setCopyPending(null));
  };

  const runWave = (event: MouseEvent<HTMLButtonElement>): void => {
    if (wavePending || onModernizeWave === undefined || multi?.wave === null || multi?.wave === undefined) {
      return;
    }
    const wave = multi.wave;
    if (!wave.affordable) return;
    setWavePending(true);
    const point = captureEventPoint(event);
    void Promise.resolve(onModernizeWave())
      .then((ok) => {
        if (ok !== false) {
          triggerFlash();
          soundEngine().playComboPurchase(false);
          emitFloatingPop({
            ...point,
            text: `Vague ×${wave.count} → Niv. ${wave.targetLevel}`,
            tone: 'amber',
          });
        }
      })
      .finally(() => setWavePending(false));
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

  const levelBadgeText =
    multi === undefined
      ? `Niv. ${option.level} → ${option.targetLevel}`
      : `Niv. ${
          multi.minLevel === multi.maxLevel ? multi.minLevel : `${multi.minLevel}–${multi.maxLevel}`
        }`;

  const queueLabel =
    queue === undefined
      ? ''
      : queue.mode === 'copy'
        ? 'Construction en cours'
        : queue.mode === 'modernize'
          ? 'Modernisation en cours'
          : 'Amélioration en cours';

  const queuePct = queue === undefined ? 0 : Math.min(100, Math.max(0, queue.value * 100));
  const energyDelta = option.gain?.energyDelta;
  const prod = option.gain?.production;

  return (
    <article
      className={`hs-bcard card--${state}${queue === undefined ? '' : ' is-busy'}${flashing ? ' is-flash' : ''}`}
      data-tour={tour}
    >
      {/* ZONE 1 : VISUEL + BOUTON INFO UNIQUE + BADGE + TITRE + PROGRESSION EN BAS DE L'IMAGE */}
      <div className="hs-bcard__media">
        <Illustration
          src={buildingIllustration(option.id)}
          alt=""
          size="thumb"
          className="hs-bcard__img"
        />
        <div className="hs-bcard__scrim" />

        <EntityInfoButton
          kind="building"
          id={option.id}
          label="i"
          ariaLabel={`Formule de ${option.name}`}
          title="Détails et formules"
          className="hs-bcard__info"
        />

        <div className="hs-bcard__badges">
          <span className="hs-bcard__badge">{levelBadgeText}</span>
          {multi === undefined ? null : (
            <span
              className="hs-bcard__badge hs-bcard__badge--copies"
              title={`${multi.count} exemplaires sur ${multi.max}`}
            >
              ×{multi.count}
            </span>
          )}
        </div>

        <h3 className="hs-bcard__title">{option.name}</h3>

        {queue === undefined ? null : (
          <div
            className="hs-bcard__progress"
            role="progressbar"
            aria-label={queueLabel}
            aria-valuenow={Math.round(queuePct)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="hs-bcard__progress-fill" style={{ width: `${queuePct}%` }} />
            <span className="hs-bcard__progress-label">{queueLabel}</span>
            <span className="hs-bcard__progress-time">
              {queue.count !== undefined && queue.count > 1 ? `×${queue.count} · ` : ''}
              {formatDurationPrecise(queue.remainingMs)}
            </span>
          </div>
        )}
      </div>

      {/* ZONE 2 : ÉCONOMIE SUR 1 SEULE LIGNE (JAMAIS DE /h SUR L'ÉNERGIE) */}
      <div className="hs-bcard__stats">
        {prod !== undefined ? (
          <>
            {multi !== undefined ? (
              <span className="hs-bcard__prod-now">
                {formatResource(multi.productionPerHour * 1000)}
                {option.id === 'solarPlant' ? ' ⚡' : '/h'}
              </span>
            ) : option.gain?.detail !== undefined ? (
              <span className="hs-bcard__prod-now">{option.gain.detail}</span>
            ) : null}
            <span
              className="hs-bcard__prod-delta"
              aria-label={`Produit ${Math.abs(prod.perHour)} ${PROD_LABELS[prod.resource]} par heure`}
              title={prod.blocked ? 'Production réduite : énergie insuffisante' : undefined}
            >
              {prod.perHour >= 0 ? '+' : '−'}
              {Math.abs(prod.perHour)}{' '}
              {prod.resource === 'energy' ? '⚡' : `${PROD_LABELS[prod.resource]}/h`}
            </span>
          </>
        ) : option.gain !== null ? (
          <>
            <span className="hs-bcard__prod-now">{option.gain.headline}</span>
            {option.gain.detail === undefined ? null : (
              <span className="hs-bcard__prod-delta">{option.gain.detail}</span>
            )}
          </>
        ) : (
          <span className="hs-bcard__prod-now">{option.effect}</span>
        )}

        {energyDelta !== undefined && energyDelta !== 0 ? (
          <span
            className={`hs-bcard__energy ${energyWarning ? 'is-deficit' : ''}`}
            title={energyWarning ? 'Énergie insuffisante sur la planète' : 'Impact énergétique'}
          >
            {energyWarning ? '⚠ ' : ''}
            {energyDelta > 0 ? `−${formatAmount(energyDelta)}` : `+${formatAmount(-energyDelta)}`} ⚡
          </span>
        ) : null}
      </div>

      {/* ZONE 3 : BARRE DE SLOTS CASCADE (MULTI-EXEMPLAIRES) */}
      {multi === undefined ? null : (
        <>
          <div
            className="hs-bcard__slots"
            aria-label={`${multi.count} sur ${multi.max} exemplaires`}
          >
            {Array.from({ length: multi.max }, (_, idx) => {
              let slotClass = 'is-empty';
              if (idx === multi.stopped) {
                slotClass = 'is-refitting';
              } else if (idx < multi.count) {
                const level = multi.levels?.[idx];
                const queuedForRefit = multi.queuedModernize?.includes(idx) ?? false;
                if (level !== undefined) {
                  slotClass =
                    queuedForRefit || (multi.minLevel < multi.maxLevel && level < multi.maxLevel)
                      ? 'is-base'
                      : 'is-upgraded';
                } else {
                  const isLowest =
                    multi.minLevel < multi.maxLevel && idx === multi.modernize?.exemplar;
                  slotClass = isLowest ? 'is-base' : 'is-upgraded';
                }
              } else if (idx < multi.count + multi.pending) {
                slotClass = 'is-pending';
              }
              return <span key={idx} className={`hs-bcard__slot ${slotClass}`} />;
            })}
          </div>
          {multi.stopped === null ? null : (
            <p className="hs-bcard__stopped" role="status">
              Exemplaire {multi.stopped + 1} à l’arrêt (modernisation) : production et
              consommation à 0.
            </p>
          )}
        </>
      )}

      {/* ZONE 4 : COÛTS COMPACTS (> 0 UNIQUEMENT) & ACTIONS */}
      <div className="hs-bcard__footer">
        <div className="hs-bcard__cost-row">
          <CardCosts cost={option.cost} available={available} />
          <span className="hs-bcard__time">⏱ {formatDuration(option.durationMs)}</span>
        </div>

        <CardRequirements items={option.requirements} onNavigate={onNavigate} />

        {otherBlockers.length > 0 && queue === undefined ? (
          <p className="hs-bcard__note">{otherBlockers.join(' · ')}</p>
        ) : null}

        {energyWarning ? (
          <p className="hs-bcard__note" role="status">
            ⚠ Déficit d’énergie après amélioration : −{energyDeficit} ⚡ ·{' '}
            {satellitesNeeded ?? 1} satellite{(satellitesNeeded ?? 1) > 1 ? 's' : ''} solaire
            {(satellitesNeeded ?? 1) > 1 ? 's' : ''} requis.
          </p>
        ) : null}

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
              className={`btn ${state === 'available' && !energyWarning && !modernizing ? 'btn--primary' : ''}`}
              onClick={run}
              disabled={state !== 'available' || pending || modernizing}
              aria-busy={pending}
              data-tour={tour === undefined ? undefined : `${tour}-btn`}
              aria-label={
                buttonLabel === actionLabel ? actionName : `${buttonLabel} — ${actionName}`
              }
            >
              {buttonLabel}
            </button>
            {isMulti &&
            multi !== undefined &&
            multi.wave !== undefined &&
            multi.wave !== null &&
            multi.wave.count > 1 &&
            onModernizeWave !== undefined ? (
              <button
                type="button"
                className="btn hs-btn--amber"
                disabled={!multi.wave.affordable || wavePending}
                aria-busy={wavePending}
                title={
                  multi.wave.reason !== null
                    ? `Vague en cascade (${multi.wave.count} ex. → niv. ${multi.wave.targetLevel}) : ${multi.wave.reason}`
                    : `Moderniser ${multi.wave.count} exemplaires en cascade → niv. ${multi.wave.targetLevel} (${formatDuration(multi.wave.durationMs)})`
                }
                onClick={runWave}
              >
                {wavePending
                  ? 'Vague…'
                  : `Vague ×${multi.wave.count} (→ Niv. ${multi.wave.targetLevel})`}
              </button>
            ) : null}
          </>
        )}

        {isMulti && multi !== undefined ? (
          <div className="hs-bcard__copies">
            <span className="hs-bcard__copies-label">
              +Ex. (niv. 1) ·{' '}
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
                  onClick={(event) => copy(count, event)}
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
                onClick={(event) => copy(Math.max(1, multi.copyMax), event)}
              >
                MAX
              </button>
            </div>
            {multi.copyReason === null ? null : (
              <p className="small muted" style={{ width: '100%', margin: 0 }}>
                {multi.copyReason}
              </p>
            )}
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
