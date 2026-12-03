import type { JSX } from 'react';
import { catalog } from '@ogame/data';
import {
  ACHIEVEMENTS,
  DECREE_LABELS,
  ITEMS,
  ORDER_LABELS,
  activeDecree,
  businessDay,
  orderProgress,
  retentionOf,
  returnReport,
  type DecreeBuff,
} from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { useToast } from './Toast.tsx';
import { runCommand } from '../actions.ts';
import { soundEngine } from '../audio/SoundEngine.ts';
import { formatDuration, formatGameDate, formatResource, plural } from '../format.ts';
import { Panel } from './ui.tsx';
import { GlossaryTerm } from './Glossary.tsx';
import { Illustration } from './Illustration.tsx';
import { itemIllustration } from '../illustration.ts';

export function Ritual({ bento = false }: { bento?: boolean } = {}): JSX.Element | null {
  const { view, session } = useGame();
  const { notify } = useToast();
  const retention = retentionOf(view.world);
  if (retention === null) return null;
  const today = businessDay(view.world.nowMs);
  const giftReady = retention.lastClaimedDay !== today;
  const decree = activeDecree(retention, view.world.nowMs);
  const orders = orderProgress(view.world, retention);
  const report = returnReport(view.world, catalog, view.world.nowMs);
  const event = retention.event;
  const itemName = (id: string): string =>
    ITEMS.find((item) => item.id === id)?.name ?? id;
  const decreeChoices: DecreeBuff[] = ['production', 'research', 'fuel'];
  const send = async (
    command: Parameters<typeof runCommand>[1],
    success: string,
  ): Promise<void> => {
    const ok = await runCommand(session, command, notify);
    if (ok) {
      if (command.type === 'chooseDecree') soundEngine().play('decreeActivate');
      else if (command.type === 'claimDailyGift' || command.type === 'claimOrder' || command.type === 'claimReturnPack') {
        soundEngine().play('dailyReward');
      }
      notify(success, 'success');
    }
  };
  const disabled = view.readOnly;

  const subtitle = `Jour ${today} · ${giftReady ? 'cadeau disponible' : 'cadeau réclamé'} · série ${retention.streak} j (record ${retention.bestStreak})`;
  const footer = (
    <p className="small muted" style={{ marginTop: 'var(--space-2)' }}>
      Dernière activité&nbsp;: {formatGameDate(retention.lastActiveAt)}. Le rituel se fait en
      quelques clics ; l’empire continue sans vous.
    </p>
  );
  const cards = (
    <div className={bento ? 'ritual ritual--bento' : 'ritual'}>
        <section className="ritual__card" data-ritual="gift" aria-labelledby="ritual-gift">
          <h3 id="ritual-gift">Cadeau du jour</h3>
          <p className="muted">30 min de production de la capitale, 1 fragment garanti, 10 % d’objet.</p>
          {giftReady ? (
            <button
              type="button"
              className="btn btn--primary btn--hero"
              disabled={disabled}
              onClick={() => void send({ type: 'claimDailyGift' }, 'Cadeau réclamé.')}
            >
              Réclamer le cadeau
            </button>
          ) : (
            <p className="good">Cadeau déjà réclamé aujourd’hui.</p>
          )}
          <p className="small muted">
            Sceaux&nbsp;: {retention.seals}/2 · <GlossaryTerm id="serie">série</GlossaryTerm> protégée
            par un sceau si un jour manque.
          </p>
        </section>

        {report.packAvailable ? (
          <section className="ritual__card" data-ritual="return" aria-labelledby="ritual-return">
            <h3 id="ritual-return">Rapport de retour</h3>
            <p>
              {plural(report.daysAbsent, 'jour')} d’absence · {plural(report.combats, 'combat')} ·{' '}
              {plural(report.losses, 'vaisseau', 'vaisseaux')} perdu
              {report.losses > 1 ? 's' : ''}.
            </p>
            <p className="small muted">
              Pack&nbsp;: {formatResource(report.reward.metal ?? 0)} métal,{' '}
              {formatResource(report.reward.crystal ?? 0)} cristal,{' '}
              {formatResource(report.reward.deuterium ?? 0)} deutérium,{' '}
              {plural(report.reward.fragments ?? 0, 'fragment')}. Protection{' '}
              {report.protectionHours} h.
            </p>
            <button
              type="button"
              className="btn btn--primary"
              disabled={disabled}
              onClick={() => void send({ type: 'claimReturnPack' }, 'Pack de retour réclamé.')}
            >
              Tout réclamer
            </button>
          </section>
        ) : (
          <section className="ritual__card" data-ritual="return" aria-labelledby="ritual-return">
            <h3 id="ritual-return">Pendant votre absence</h3>
            <p className="muted">
              {report.daysAbsent === 0
                ? 'Aucune absence longue depuis votre dernière visite.'
                : `${plural(report.daysAbsent, 'jour')} d’absence, aucun nouveau pack disponible.`}
            </p>
            <p className="small muted">
              Production estimée&nbsp;: {formatResource(report.productionEstimate.metal)} métal,{' '}
              {formatResource(report.productionEstimate.crystal)} cristal.
            </p>
          </section>
        )}

        <section className="ritual__card" data-ritual="decree" aria-labelledby="ritual-decree">
          <h3 id="ritual-decree">Décret du jour</h3>
          {decree === null ? (
            <div className="chips">
              {decreeChoices.map((buff) => (
                <button
                  key={buff}
                  type="button"
                  className="btn"
                  disabled={disabled}
                  onClick={() => void send({ type: 'chooseDecree', buff }, DECREE_LABELS[buff])}
                >
                  {DECREE_LABELS[buff]}
                </button>
              ))}
            </div>
          ) : (
            <p className="good">
              {DECREE_LABELS[decree]} · expire dans{' '}
              {formatDuration(Math.max(0, (retention.decree?.expiresAt ?? 0) - view.world.nowMs))}
            </p>
          )}
          <p className="small muted">Aucun cumul : un seul décret actif à la fois.</p>
        </section>

        <section className="ritual__card ritual__card--wide" data-ritual="orders" aria-labelledby="ritual-orders">
          <div className="ritual__head">
            <h3 id="ritual-orders">Ordres du jour</h3>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={disabled || retention.ordersReplacedDay === today}
              onClick={() => void send({ type: 'replaceOrders' }, 'Ordres remplacés.')}
            >
              Remplacer (1 fois/jour)
            </button>
          </div>
          {retention.orders.length === 0 ? (
            <p className="muted">Aucun ordre généré.</p>
          ) : (
            <ul className="ritual__orders">
              {retention.orders.map((order, index) => {
                const progress = orders[index];
                return (
                  <li key={order.id}>
                    <span>{ORDER_LABELS[order.kind]}</span>
                    <span className="small muted">
                      {progress?.current ?? 0}/{progress?.target ?? order.target} ·{' '}
                      {plural(order.reward.fragments ?? 0, 'fragment')}
                      {order.reward.relics === undefined
                        ? ''
                        : ` · ${plural(order.reward.relics, 'relique')}`}
                    </span>
                    {order.claimed ? (
                      <span className="good">Réclamé</span>
                    ) : (
                      <button
                        type="button"
                        className={
                          progress?.done === true && !disabled
                            ? 'btn btn--primary'
                            : 'btn btn--ghost'
                        }
                        disabled={disabled || !(progress?.done ?? false)}
                        onClick={() =>
                          void send({ type: 'claimOrder', orderId: order.id }, 'Ordre réclamé.')
                        }
                      >
                        Réclamer
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="ritual__card" data-ritual="sector" aria-labelledby="ritual-sector">
          <h3 id="ritual-sector">Secteur du jour</h3>
          {retention.sector === null ? (
            <p className="muted">Secteur inconnu.</p>
          ) : (
            <p>
              Système {retention.sector.coord.galaxy}:{retention.sector.coord.system}:16 · +50 % de
              butin d’expédition jusqu’à 04:00.
            </p>
          )}
        </section>

        <section className="ritual__card" data-ritual="event" aria-labelledby="ritual-event">
          <h3 id="ritual-event">Événement</h3>
          {event === null ? (
            <p className="muted">Aucun événement.</p>
          ) : (
            <>
              <p>
                <strong>{event.title}</strong> — {event.text}
              </p>
              {event.kind === 'pirateNest' && event.nest !== null ? (
                event.nest.defeated ? (
                  <p className="good">Nid détruit.</p>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    disabled={disabled}
                    onClick={() =>
                      void send(
                        { type: 'raidPirateNest', planetId: view.selectedPlanetId },
                        'Raid du nid pirate résolu.',
                      )
                    }
                  >
                    Attaquer le nid ({event.nest.coord.system}:{event.nest.coord.position})
                  </button>
                )
              ) : event.kind !== 'quiet' && !event.rewardClaimed ? (
                <button
                  type="button"
                  className="btn"
                  disabled={disabled}
                  onClick={() => void send({ type: 'claimEvent' }, 'Événement réclamé.')}
                >
                  Réclamer l’événement
                </button>
              ) : null}
            </>
          )}
        </section>

        <section className="ritual__card" data-ritual="collection" aria-labelledby="ritual-collection">
          <h3 id="ritual-collection">Collection</h3>
          <p className="small">
            {plural(retention.relics, 'relique')} · {retention.items.blueprintFragment ?? 0}/10
            fragments · {plural(retention.blueprints.length, 'blueprint', 'blueprints')} ·{' '}
            {plural(retention.titles.length, 'titre')} · {retention.achievements.length}/
            {ACHIEVEMENTS.length} succès.
          </p>
          {retention.achievements.length === 0 ? (
            <p className="muted">Les succès se débloquent en jouant et en revenant.</p>
          ) : (
            <p className="small muted">
              Dernier succès&nbsp;:{' '}
              {ACHIEVEMENTS.find((item) => item.id === retention.achievements.at(-1))?.label ??
                'inconnu'}
            </p>
          )}
          <p className="small muted">
            Objets possédés&nbsp;:{' '}
            {Object.entries(retention.items)
              .filter(([, count]) => (count ?? 0) > 0)
              .map(([id, count]) => `${itemName(id)} ×${count}`)
              .join(', ') || 'aucun'}
          </p>
          {Object.entries(retention.items).some(([, count]) => (count ?? 0) > 0) ? (
            <ul className="ritual__items">
              {Object.entries(retention.items)
                .filter(([, count]) => (count ?? 0) > 0)
                .map(([id, count]) => {
                  const usable =
                    id === 'terraformSeed' ||
                    id === 'fuelCell' ||
                    id === 'colonyPack' ||
                    id === 'repairKit' ||
                    id === 'researchCatalyst';
                  return (
                    <li key={id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Illustration src={itemIllustration(id)} alt="" size="thumb" />
                      <span>
                        {itemName(id)} ×{count}
                      </span>
                      {usable ? (
                        <button
                          type="button"
                          className="btn btn--ghost small"
                          disabled={disabled}
                          onClick={() =>
                            void send(
                              {
                                type: 'useItem',
                                itemId: id,
                                planetId: view.selectedPlanetId,
                              },
                              `${itemName(id)} utilisé.`,
                            )
                          }
                        >
                          Utiliser
                        </button>
                      ) : null}
                    </li>
                  );
                })}
            </ul>
          ) : null}
          <div style={{ marginTop: 8 }}>
            <h4>Forge à reliques ({retention.relics} reliques)</h4>
            <div className="chips" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="btn btn--ghost small"
                disabled={disabled || retention.relics < 2}
                onClick={() =>
                  void send({ type: 'forgeRelic', recipe: 'boostCell' }, 'Cellule d’accélération forgée.')
                }
              >
                ⚡ Cellule (2 rel.)
              </button>
              <button
                type="button"
                className="btn btn--ghost small"
                disabled={disabled || retention.relics < 3}
                onClick={() =>
                  void send(
                    { type: 'forgeRelic', recipe: 'researchCatalyst' },
                    'Catalyseur de recherche forgé.',
                  )
                }
              >
                🔬 Catalyseur (3 rel.)
              </button>
              <button
                type="button"
                className="btn btn--ghost small"
                disabled={disabled || retention.relics < 5}
                onClick={() =>
                  void send({ type: 'forgeRelic', recipe: 'terraformSeed' }, 'Graine terraformée forgée.')
                }
              >
                🌍 Graine +3 champs (5 rel.)
              </button>
            </div>
          </div>
          <div>
            <h4>Chronique</h4>
            {retention.chronicle.length === 0 && (view.llm?.news.length ?? 0) === 0 ? (
              <p className="muted">Les grands événements apparaîtront ici.</p>
            ) : (
              <ul className="ritual__chronicle">
                {retention.chronicle.slice(-5).map((entry, index) => (
                  <li key={`${entry.at}-${index}`}>
                    <span className="muted">{formatGameDate(entry.at)}</span> · {entry.text}
                  </li>
                ))}
                {(view.llm?.news ?? []).slice(-3).map((news) => (
                  <li key={news.key}>
                    <span className="muted">{formatGameDate(news.atGameMs)}</span> · {news.text}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
  );
  if (bento) {
    return (
      <>
        <header className="dash-bento__section">
          <h2>Rituel du jour</h2>
          <p>{subtitle}</p>
          <p>Cadeau, absence, décret, ordres, secteur, événement et collection du jour.</p>
        </header>
        {cards}
        <div className="dash-bento__note">{footer}</div>
      </>
    );
  }
  return (
    <Panel title="Rituel du jour" subtitle={subtitle}>
      {cards}
      {footer}
    </Panel>
  );
}
