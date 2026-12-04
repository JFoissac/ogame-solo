import { useMemo, type JSX } from 'react';
import { catalog } from '@ogame/data';
import type { CombatJournal, CombatRecord } from '@ogame/sim';
import { combatOutcomeHash, replayCombatJournal } from '@ogame/sim';
import { formatResource } from '../format.ts';
import { unitName, winnerLabel } from '../labels.ts';

const EVENTS_PER_ROUND = 250;

export default function CombatViewer({
  journal,
  record,
}: {
  journal: CombatJournal;
  record: CombatRecord;
}): JSX.Element {
  const replay = useMemo(() => {
    try {
      return replayCombatJournal(catalog, journal);
    } catch {
      return null;
    }
  }, [journal]);

  const recordedHash = useMemo(
    () =>
      safeHash(() =>
        combatOutcomeHash({
        winner: record.winner,
        rounds: record.rounds,
        attackerSurvivors: subtract(record.attackerShipsBefore, record.attackerShipLosses),
        defenderShipSurvivors: subtract(record.defenderShipsBefore, record.defenderShipLosses),
        defenderDefenseSurvivors: subtract(
          record.defenderDefensesBefore,
          record.defenderDefenseLosses,
        ),
          debris: record.debris,
        }),
      ),
    [record],
  );

  const replayHash =
    replay === null
      ? null
      : safeHash(() =>
          combatOutcomeHash({
          winner: replay.winner,
          rounds: replay.rounds,
          attackerSurvivors: replay.attackerSurvivors,
          defenderShipSurvivors: replay.defenderShipSurvivors,
          defenderDefenseSurvivors: replay.defenderDefenseSurvivors,
            debris: replay.debris,
          }),
        );

  const rounds = useMemo(() => {
    const grouped = new Map<number, CombatJournal['events']>();
    for (const event of journal.events) {
      const list = grouped.get(event.round) ?? [];
      list.push(event);
      grouped.set(event.round, list);
    }
    return [...grouped.entries()].sort((a, b) => a[0] - b[0]);
  }, [journal]);

  return (
    <div className="combat-viewer">
      <dl className="kv">
        <dt>Vainqueur</dt>
        <dd>{winnerLabel(record.winner)}</dd>
        <dt>Rounds</dt>
        <dd>{record.rounds}</dd>
        <dt>Tirs journalisés</dt>
        <dd>
          {journal.events.length} / {journal.totalShots}
          {journal.truncated ? ' (journal tronqué)' : ''}
        </dd>
        <dt>Rejeu du journal</dt>
        <dd>
          {replay === null
            ? 'Impossible : journal tronqué.'
            : replayHash === recordedHash
              ? 'Identique ✓'
              : 'Divergent ✗'}
        </dd>
      </dl>

      {journal.truncated ? (
        <p className="warn small">
          Ce combat dépasse la borne du journal ; seuls les premiers tirs sont conservés. Le
          résultat détaillé par type reste disponible ci-dessus.
        </p>
      ) : null}

      {rounds.map(([round, events]) => {
        const kills = events.filter((event) => event.killed).length;
        const explosions = events.filter((event) => event.exploded).length;
        const absorbed = events.reduce((total, event) => total + event.shieldAbsorbed, 0);
        const damage = events.reduce((total, event) => total + event.hullDamage, 0);
        return (
          <details key={round} className="combat-round" open={round === 1}>
            <summary>
              Round {round} · {events.length} tir(s) · {kills} destruction(s) · {explosions}{' '}
              explosion(s) · bouclier {formatResource(absorbed)} · coque {formatResource(damage)}
            </summary>
            {/* Liste défilable mais focusable pour les lecteurs d’écran. */}
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
            <ol className="combat-events" tabIndex={0} aria-label={`Tirs du round ${round}`}>
              {events.slice(0, EVENTS_PER_ROUND).map((event, index) => (
                <li key={index} className={event.killed ? 'combat-event--kill' : undefined}>
                  <span className={event.side === 'attacker' ? 'tag tag--atk' : 'tag tag--def'}>
                    {event.side === 'attacker' ? 'Attaquant' : 'Défenseur'}
                  </span>{' '}
                  {unitName(event.shooter)} → {unitName(event.target)}
                  {event.rapid ? ' · tir rapide' : ''}
                  {event.shieldAbsorbed > 0
                    ? ` · bouclier −${formatResource(event.shieldAbsorbed)}`
                    : ''}
                  {event.hullDamage > 0 ? ` · coque −${formatResource(event.hullDamage)}` : ''}
                  {event.exploded ? ' · explosion' : ''}
                  {event.killed ? ' · détruit' : ''}
                </li>
              ))}
            </ol>
            {events.length > EVENTS_PER_ROUND ? (
              <p className="muted small">
                {events.length - EVENTS_PER_ROUND} tir(s) supplémentaire(s) non listés ; le résumé
                du round les compte.
              </p>
            ) : null}
          </details>
        );
      })}
    </div>
  );
}

/**
 * Empreinte tolérante : un journal ancien ou incomplet ne doit pas faire
 * tomber l'écran Rapports (des valeurs non finies suffisaient à planter).
 */
function safeHash(build: () => string): string | null {
  try {
    return build();
  } catch {
    return null;
  }
}

function subtract<T extends Record<string, number>>(before: T, losses: T): T {
  const out = {} as T;
  for (const key of Object.keys(before) as (keyof T)[]) {
    out[key] = ((before[key] ?? 0) - (losses[key] ?? 0)) as T[keyof T];
  }
  return out;
}
