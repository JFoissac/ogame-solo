import { useRef, useState, type JSX } from 'react';
import type { Coord, WorldEvent, WorldEventOption } from '@ogame/sim';
import { formatDuration, formatResource } from '../format.ts';
import { buildingName, unitName } from '../labels.ts';
import type { Route } from './Shell.tsx';

export interface WorldEventText {
  title: string;
  description: string;
  optionLabels: Record<string, string>;
  source: 'llm' | 'fallback';
}

/** Ressources disponibles, en milli-unités (comme `planet.resources`). */
type Stock = { metal: number; crystal: number; deuterium: number };

const RES_LABELS = { metal: 'métal', crystal: 'cristal', deuterium: 'deutérium' } as const;
type ResKey = keyof typeof RES_LABELS;
const RES_KEYS: ResKey[] = ['metal', 'crystal', 'deuterium'];

export const coordLabel = (c: Coord): string => `${c.galaxy}:${c.system}:${c.position}`;

/** Ouvre la flotte en recyclage pré-rempli sur la coordonnée ; aucun envoi automatique. */
export function openRecycle(site: Coord, navigate: (route: Route) => void): void {
  window.location.hash = `#/fleet?mission=recycle&galaxy=${site.galaxy}&system=${site.system}&position=${site.position}`;
  navigate('fleet');
}

export function openGalaxy(site: Coord, navigate: (route: Route) => void): void {
  window.location.hash = `#/galaxy?galaxy=${site.galaxy}&system=${site.system}&position=${site.position}`;
  navigate('galaxy');
}

// Les montants de l'événement sont en unités ; formatResource attend des milli.
const fmt = (units: number): string => formatResource(units * 1000);

function costText(option: WorldEventOption): string | null {
  const parts = RES_KEYS.flatMap((key) => {
    const value = option.cost?.[key] ?? 0;
    return value > 0 ? [`${fmt(value)} ${RES_LABELS[key]}`] : [];
  });
  return parts.length > 0 ? `coût : ${parts.join(' · ')}` : null;
}

function gainText(option: WorldEventOption): string | null {
  const gain = option.gain;
  if (gain === undefined) return null;
  const parts = [
    ...RES_KEYS.flatMap((key) => ((gain[key] ?? 0) > 0 ? [`+${fmt(gain[key] ?? 0)} ${RES_LABELS[key]}`] : [])),
    ...((gain.fragments ?? 0) > 0 ? [`+${gain.fragments} fragment${(gain.fragments ?? 0) > 1 ? 's' : ''}`] : []),
    ...((gain.relics ?? 0) > 0 ? [`+${gain.relics} relique${(gain.relics ?? 0) > 1 ? 's' : ''}`] : []),
  ];
  return parts.length > 0 ? `gain : ${parts.join(' · ')}` : null;
}

function missing(option: WorldEventOption, stock: Stock | undefined): string | null {
  if (stock === undefined) return null;
  const short = RES_KEYS.filter((key) => (option.cost?.[key] ?? 0) * 1000 > stock[key]);
  return short.length > 0
    ? `Ressources insuffisantes sur la capitale (${short.map((key) => RES_LABELS[key]).join(', ')})`
    : null;
}

export function WorldEventCard({
  event,
  nowMs,
  llmText = null,
  onResolve,
  readOnly = false,
  available,
  navigate,
}: {
  event: WorldEvent;
  nowMs: number;
  llmText?: WorldEventText | null;
  onResolve: (optionId: string) => Promise<boolean>;
  readOnly?: boolean;
  /** Ressources de la capitale (milli) ; absent = pas de contrôle de coût. */
  available?: Stock;
  navigate?: (route: Route) => void;
}): JSX.Element {
  const [busy, setBusy] = useState(false);
  // Garde synchrone : deux clics dans le même tick ne voient pas encore `busy`.
  const sending = useRef(false);
  const useLlm = llmText?.source === 'llm';
  const title = useLlm ? llmText.title : event.template.title;
  const description = useLlm ? llmText.description : event.template.description;
  const label = (id: string): string =>
    (useLlm ? llmText.optionLabels[id] : undefined) || (event.template.optionLabels[id] ?? id);
  const remaining = Math.max(0, event.expiresAtMs - nowMs);
  const headingId = `world-event-${event.id}`;
  const site = coordLabel(event.site);
  const go = navigate ?? ((): void => undefined);

  const choose = async (optionId: string): Promise<void> => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      await onResolve(optionId);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const ships = Object.entries(event.damage?.ships ?? {}).filter(([, n]) => (n ?? 0) > 0);
  const building = event.damage?.building;
  const debris = event.debris !== undefined && event.debris.metal + event.debris.crystal > 0 ? event.debris : null;

  return (
    <section
      className="ritual__card world-event"
      data-world-event={event.id}
      aria-labelledby={headingId}
    >
      <h3 id={headingId}>{title}</h3>
      <p>{description}</p>
      <p className="small muted">
        Site :{' '}
        <button type="button" className="btn btn--ghost small" onClick={() => openGalaxy(event.site, go)}>
          {site}
        </button>
        {event.resolvedAtMs === null ? (
          <> · {remaining > 0 ? `Expire dans ${formatDuration(remaining)}` : 'Expiré'}</>
        ) : null}
      </p>
      {ships.length > 0 || building !== undefined || event.damage?.fleetId !== undefined ? (
        <ul className="small muted world-event__damage" aria-label="Dégâts">
          {ships.length > 0 ? (
            <li>
              Vaisseaux détruits : {ships.map(([id, n]) => `${n} × ${unitName(id)}`).join(', ')}
            </li>
          ) : null}
          {building !== undefined ? (
            <li>
              Bâtiment endommagé : {buildingName(building.id)} niv. {building.fromLevel} → {building.toLevel}
            </li>
          ) : null}
          {event.damage?.fleetId !== undefined ? <li>Flotte touchée : #{event.damage.fleetId}</li> : null}
        </ul>
      ) : null}
      {debris !== null ? (
        <p className="small muted">
          {`Débris estimés : ${fmt(debris.metal)} métal · ${fmt(debris.crystal)} cristal — à recycler sur place`}
        </p>
      ) : null}

      {event.resolvedAtMs !== null ? (
        <p className="good">
          {event.expired
            ? 'Expiré : option par défaut appliquée'
            : `Résolu : ${label(event.resolvedOptionId ?? '')}`}
        </p>
      ) : (
        <>
          <div className="world-event__options" aria-busy={busy}>
            {event.options.map((option) => {
              const lack = missing(option, available);
              const why = readOnly ? 'Partie en lecture seule' : lack;
              const details = [
                costText(option),
                gainText(option),
                option.relation !== undefined
                  ? `relation : ${option.relation.delta > 0 ? '+' : ''}${option.relation.delta}`
                  : null,
              ].filter((line): line is string => line !== null);
              return (
                <div key={option.id} className="world-event__option">
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busy || why !== null}
                    title={why ?? undefined}
                    aria-busy={busy}
                    onClick={() => void choose(option.id)}
                  >
                    {label(option.id)}
                  </button>
                  {details.length > 0 || option.isDefault ? (
                    <span className="chips small muted">
                      {details.map((line) => (
                        <span key={line}>{line}</span>
                      ))}
                      {option.isDefault ? <span>par défaut à l’expiration</span> : null}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div className="chips">
            {debris !== null ? (
              <button type="button" className="btn btn--ghost" onClick={() => openRecycle(event.site, go)}>
                Envoyer un recycleur
              </button>
            ) : null}
            <button type="button" className="btn btn--ghost" onClick={() => openGalaxy(event.site, go)}>
              Cibler
            </button>
          </div>
        </>
      )}
    </section>
  );
}
