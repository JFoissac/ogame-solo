import { useState, type JSX, type MouseEvent } from 'react';
import { runCommand } from '../actions.ts';
import { soundEngine } from '../audio/SoundEngine.ts';
import { formatResource } from '../format.ts';
import { useGame } from '../gameContext.ts';
import type { ModulePreview } from '../session/types.ts';
import { captureEventPoint, emitFloatingPop } from './FloatingNumbers.tsx';
import { useToast } from './Toast.tsx';

function formatModuleCost(mod: ModulePreview): string {
  const parts: string[] = [];
  if (mod.cost.metal > 0) parts.push(`${formatResource(mod.cost.metal)} M`);
  if (mod.cost.crystal > 0) parts.push(`${formatResource(mod.cost.crystal)} C`);
  if (mod.cost.deuterium > 0) parts.push(`${formatResource(mod.cost.deuterium)} D`);
  return parts.join(' · ');
}

function formatModuleReason(reason: string | null): string {
  if (reason === null) return 'Indisponible';
  const trimmed = reason.trim();
  if (trimmed.length === 0) return 'Indisponible';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Rangée compacte de micro-modules instantanés en 1 clic (sans file d'attente).
 */
export function MicroModulesBar({
  screen,
  planetId,
}: {
  readonly screen: 'buildings' | 'research';
  readonly planetId?: number;
}): JSX.Element | null {
  const { previews, session } = useGame();
  const { notify } = useToast();
  const [pendingId, setPendingId] = useState<string | null>(null);

  const items = (previews.modules ?? []).filter((mod) => mod.screen === screen);
  if (items.length === 0) return null;

  const allMaxed = items.every((mod) => mod.level >= mod.maxLevel);
  if (allMaxed) {
    return (
      <section
        className="hs-modules-bar is-all-maxed"
        role="status"
        aria-label="Micro-optimisations au maximum"
      >
        <p className="hs-modules-bar__status">
          <span className="hs-modules-bar__status-check">✓</span>{' '}
          <span>
            Micro-optimisations au maximum :{' '}
            {items.map((mod, index) => (
              <span key={mod.id}>
                {index > 0 ? ' · ' : ''}
                {mod.name} ({mod.level}/{mod.maxLevel} · {mod.bonusLabel})
              </span>
            ))}
          </span>
        </p>
      </section>
    );
  }

  const activate = (mod: ModulePreview, event: MouseEvent<HTMLButtonElement>): void => {
    if (pendingId !== null || !mod.affordable) return;
    setPendingId(mod.id);
    const point = captureEventPoint(event);
    void runCommand(
      session,
      {
        type: 'buyModule',
        moduleId: mod.id,
        ...(mod.scope === 'planet' && planetId !== undefined ? { planetId } : {}),
      },
      notify,
    )
      .then((ok) => {
        if (ok) {
          soundEngine().playComboPurchase(false);
          emitFloatingPop({
            ...point,
            text: `${mod.name} Niv. ${mod.level + 1}`,
            tone: 'cyan',
          });
        }
      })
      .finally(() => setPendingId(null));
  };

  return (
    <section className="hs-modules-bar" aria-label="Micro-modules instantanés">
      <div className="hs-modules-bar__head">
        <span className="hs-modules-bar__eyebrow">Micro-optimisations (1 clic · instantané)</span>
      </div>
      <div className="hs-modules-bar__list">
        {items.map((mod) => {
          const maxed = mod.level >= mod.maxLevel;
          if (maxed) {
            return (
              <div key={mod.id} className="hs-module-chip is-maxed" role="status">
                <span className="hs-module-chip__title">
                  <strong>{mod.name}</strong>
                  <span className="hs-module-chip__lvl">
                    ✓ Max ({mod.level}/{mod.maxLevel})
                  </span>
                </span>
                <span className="hs-module-chip__meta">
                  <span>{mod.bonusLabel}</span>
                </span>
              </div>
            );
          }
          const reason = mod.affordable ? null : formatModuleReason(mod.reason);
          return (
            <button
              key={mod.id}
              type="button"
              className={`hs-module-chip ${mod.affordable ? 'is-ready' : 'is-unaffordable'}`}
              disabled={!mod.affordable || pendingId !== null}
              aria-busy={pendingId === mod.id}
              title={
                mod.reason !== null
                  ? `${mod.name} (${mod.bonusLabel}) — ${mod.reason}`
                  : `Installer ${mod.name} (${mod.bonusLabel})`
              }
              onClick={(event) => activate(mod, event)}
            >
              <span className="hs-module-chip__title">
                <strong>{mod.name}</strong>
                <span className="hs-module-chip__lvl">
                  Palier {mod.level}/{mod.maxLevel}
                </span>
              </span>
              <span className="hs-module-chip__meta">
                <span>{mod.bonusLabel}</span>
                <span className="hs-module-chip__cost">{formatModuleCost(mod)}</span>
              </span>
              {reason === null ? null : (
                <span className="hs-module-chip__reason">{reason}</span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
