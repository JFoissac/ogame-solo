import { useEffect, useRef, useState, type JSX, type MouseEvent } from 'react';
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

function missingRequirements(items: readonly RequirementStatus[]): RequirementStatus[] {
  return items.filter((item) => !item.met);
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

function CardRequirements({ items }: { items: readonly RequirementStatus[] }): JSX.Element | null {
  const missing = missingRequirements(items);
  if (missing.length === 0) return null;
  return (
    <div className="reqs" aria-label="Prérequis manquants">
      {missing.map((item) => (
        <span key={item.key} className="req req--missing" title={`${item.label} : manquant`}>
          ✕ {item.label}
        </span>
      ))}
    </div>
  );
}

export function BuildingCard({
  option,
  onBuild,
  onProgram,
  onCopy,
  onModernize,
  actionLabel = 'Améliorer',
  tour,
  queue,
  available,
  energyDeficit,
}: BuildingCardProps): JSX.Element {
  const [pending, setPending] = useState(false);
  const [programPending, setProgramPending] = useState(false);
  const [copyPending, setCopyPending] = useState(false);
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
  const primaryLabel = isMulti ? 'Améliorer' : actionLabel;
  const modernizeBlocked = isMulti && multi.modernize !== null && !multi.modernize.affordable;
  const modernizing = queue?.mode === 'modernize';
  const buttonLabel = pending
    ? 'Envoi…'
    : modernizing
      ? 'En cours'
      : state === 'available' && !modernizeBlocked
        ? primaryLabel
        : modernizeBlocked
          ? (multi.modernize?.reason ?? 'Indisponible')
          : waitingLabel(option.blockers, option.readyInMs, option.waitingFor);
  const actionName = isMulti
    ? `Améliorer ${option.name}, exemplaire ${(multi.modernize?.exemplar ?? 0) + 1}, niveau ${multi.modernize?.targetLevel ?? option.targetLevel}`
    : `${primaryLabel} ${option.name}, niveau ${option.targetLevel}`;
  const primary = isMulti && onModernize !== undefined ? onModernize : onBuild;

  const run = (event: MouseEvent<HTMLButtonElement>): void => {
    if (pending || state !== 'available' || modernizeBlocked) return;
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

  const copyOne = (event: MouseEvent<HTMLButtonElement>): void => {
    if (
      copyPending ||
      onCopy === undefined ||
      state === 'locked' ||
      multi === undefined ||
      multi.copyMax < 1
    ) {
      return;
    }
    setCopyPending(true);
    const point = captureEventPoint(event);
    void Promise.resolve(onCopy(1))
      .then((ok) => {
        if (ok !== false) {
          triggerFlash();
          soundEngine().playComboPurchase(false);
          emitFloatingPop({ ...point, text: '+1 ex.', tone: 'amber' });
        }
      })
      .finally(() => setCopyPending(false));
  };

  const program = option.preorder;
  const canProgram = program !== null && state === 'waiting' && onProgram !== undefined;
  const programNow = canProgram && program !== null && program.available;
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
        } · ×${multi.count}`;

  const queueLabel =
    queue === undefined
      ? ''
      : queue.mode === 'copy'
        ? 'Construction en cours'
        : 'Amélioration en cours';

  const queuePct = queue === undefined ? 0 : Math.min(100, Math.max(0, queue.value * 100));
  const energyDelta = option.gain?.energyDelta;
  const prod = option.gain?.production;
  const missingReqs = missingRequirements(option.requirements);

  let conditionalNote: JSX.Element | null = null;
  if (queue === undefined) {
    if (missingReqs.length > 0) {
      conditionalNote = <CardRequirements items={missingReqs} />;
    } else if (energyWarning && energyDeficit !== undefined) {
      conditionalNote = (
        <p className="hs-bcard__note" role="status">
          ⚠ Déficit −{energyDeficit} ⚡
        </p>
      );
    } else if (multi?.stopped !== null && multi?.stopped !== undefined) {
      conditionalNote = (
        <p className="hs-bcard__stopped" role="status">
          Exemplaire {multi.stopped + 1} à l’arrêt (amélioration) : production et consommation à 0.
        </p>
      );
    } else if (otherBlockers.length > 0 && state !== 'available') {
      conditionalNote = <p className="hs-bcard__note">{otherBlockers.join(' · ')}</p>;
    }
  }

  const copyCost = multi === undefined
    ? 0
    : multi.copyCost.metal + multi.copyCost.crystal + multi.copyCost.deuterium;
  const copyTitle =
    multi === undefined
      ? ''
      : multi.copyReason !== null
        ? `${multi.copyReason} · Coût : ${formatResource(copyCost)}`
        : `Construire 1 exemplaire de plus · Coût : ${formatResource(copyCost)}`;

  return (
    <article
      className={`hs-bcard card--${state}${queue === undefined ? '' : ' is-busy'}${flashing ? ' is-flash' : ''}`}
      data-tour={tour}
    >
      {/* ZONE 1 : VISUEL + BOUTON INFO (BÂTIMENT UNIQUE) + BADGE UNIQUE + TITRE */}
      <div className="hs-bcard__media">
        <Illustration
          src={buildingIllustration(option.id)}
          alt=""
          size="thumb"
          className="hs-bcard__img"
        />
        <div className="hs-bcard__scrim" />

        {isMulti ? null : (
          <EntityInfoButton
            kind="building"
            id={option.id}
            label="i"
            ariaLabel={`Formule de ${option.name}`}
            title="Détails et formules"
            className="hs-bcard__info"
          />
        )}

        <div className="hs-bcard__badges">
          <span className="hs-bcard__badge">{levelBadgeText}</span>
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

      {/* ZONE 3 : COÛTS COMPACTS (> 0 UNIQUEMENT), NOTE CONDITIONNELLE & ACTIONS */}
      <div className="hs-bcard__footer">
        <div className="hs-bcard__cost-row">
          <CardCosts cost={option.cost} available={available} />
          <span className="hs-bcard__time">⏱ {formatDuration(option.durationMs)}</span>
        </div>

        {conditionalNote}

        {canProgram && program !== null && !program.available ? (
          <p
            className="card__preorder-note"
            title={program.reason ?? 'Pré-commande indisponible'}
          >
            <Icon name="tokens" />
            <span>Pré-commande : {program.reason ?? 'indisponible'}</span>
          </p>
        ) : null}

        <div className="hs-bcard__actions">
          {state !== 'locked' ? (
            programNow && program !== null ? (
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
            ) : (
              <button
                type="button"
                className={`btn ${state === 'available' && !energyWarning && !modernizing && !modernizeBlocked ? 'btn--primary' : ''}`}
                onClick={run}
                disabled={state !== 'available' || pending || modernizing || modernizeBlocked}
                aria-busy={pending}
                data-tour={tour === undefined ? undefined : `${tour}-btn`}
                aria-label={
                  buttonLabel === primaryLabel ? actionName : `${buttonLabel} — ${actionName}`
                }
              >
                {buttonLabel}
              </button>
            )
          ) : null}

          {isMulti && multi !== undefined ? (
            <button
              type="button"
              className="btn btn--ghost small hs-bcard__copy-btn"
              disabled={state === 'locked' || multi.copyMax < 1 || copyPending}
              aria-busy={copyPending}
              title={copyTitle}
              aria-label="Construire 1 exemplaire de plus"
              onClick={copyOne}
            >
              +1 exemplaire
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}
