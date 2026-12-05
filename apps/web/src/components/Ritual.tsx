import { useEffect, useRef, useState, type JSX, type MouseEvent } from 'react';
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
  type AdminGift,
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
import { tutorialIsGuiding } from './ReturnRecap.tsx';
import { captureEventPoint, emitFloatingPop } from './FloatingNumbers.tsx';

const GIFT_BURST_RAYS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2;
  const dist = 42 + (i % 2) * 14;
  return {
    tx: `${Math.round(Math.cos(angle) * dist)}px`,
    ty: `${Math.round(Math.sin(angle) * dist)}px`,
    rot: `${Math.round((angle * 180) / Math.PI)}deg`,
    delay: `${(i % 4) * 15}ms`,
  };
});

function isReducedMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.dataset['motion'] === 'reduced') {
    return true;
  }
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export type RitualPart =
  | 'gift'
  | 'adminGift'
  | 'return'
  | 'decree'
  | 'orders'
  | 'sector'
  | 'event'
  | 'collection';

const ALL_RITUAL_PARTS: RitualPart[] = [
  'gift',
  'adminGift',
  'return',
  'decree',
  'orders',
  'sector',
  'event',
  'collection',
];

export function Ritual({
  bento = false,
  parts = ALL_RITUAL_PARTS,
  dense = false,
}: { bento?: boolean; parts?: RitualPart[]; dense?: boolean } = {}): JSX.Element | null {
  const { view, session } = useGame();
  const { notify } = useToast();
  const seed = view.world.seed;
  const empireId = view.playerEmpireId;
  const [tutorialGuiding, setTutorialGuiding] = useState(() => tutorialIsGuiding(seed, empireId));
  const [claimingGift, setClaimingGift] = useState<string | null>(null);
  const [ejectingGiftId, setEjectingGiftId] = useState<string | null>(null);
  const openingGiftRef = useRef<string | null>(null);
  const giftTimersRef = useRef<number[]>([]);
  useEffect(() => {
    const timers = giftTimersRef.current;
    return () => {
      for (const id of timers) window.clearTimeout(id);
      timers.length = 0;
    };
  }, []);
  // Le tutoriel peut se terminer sans rechargement : même signal que DailyGiftModal.
  useEffect(() => {
    const refresh = (): void => setTutorialGuiding(tutorialIsGuiding(seed, empireId));
    refresh();
    window.addEventListener('hs:tutorial-progress', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('hs:tutorial-progress', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [seed, empireId]);
  const retention = retentionOf(view.world);
  if (retention === null) return null;
  const today = businessDay(view.world.nowMs);
  const giftReady = retention.lastClaimedDay !== today;
  const decree = activeDecree(retention, view.world.nowMs);
  const orders = orderProgress(view.world, retention);
  const report = returnReport(view.world, catalog, view.world.nowMs);
  const event = retention.event;
  const show = (part: RitualPart): boolean => parts.includes(part);
  const giftLabel = giftReady ? 'Cadeau disponible' : 'Cadeau réclamé';
  const returnLabel = report.packAvailable
    ? `${plural(report.daysAbsent, 'jour')} · pack prêt`
    : report.daysAbsent === 0
      ? 'Aucune absence'
      : `${plural(report.daysAbsent, 'jour')} · aucun pack`;
  const decreeLabel = decree === null ? 'Aucun décret actif' : DECREE_LABELS[decree];
  const readyOrders = orders.filter((progress) => progress?.done ?? false).length;
  const ordersLabel = `${readyOrders}/${retention.orders.length} prêts`;
  const sectorLabel =
    retention.sector === null
      ? 'Secteur inconnu'
      : `Système ${retention.sector.coord.galaxy}:${retention.sector.coord.system}:16`;
  const eventLabel = event === null ? 'Aucun événement' : event.title;
  const itemEntries = Object.entries(retention.items).filter(([, count]) => (count ?? 0) > 0);
  const collectionLabel = `${plural(retention.relics, 'relique')} · ${itemEntries.length} objet${
    itemEntries.length > 1 ? 's' : ''
  } · ${retention.achievements.length}/${ACHIEVEMENTS.length} succès`;
  const itemName = (id: string): string =>
    ITEMS.find((item) => item.id === id)?.name ?? id;
  const pendingGifts = tutorialGuiding
    ? []
    : retention.adminGifts.filter((gift) => gift.claimedAtMs === null);
  // Le serveur stocke les ressources du cadeau en unités, formatResource attend des milli.
  const giftSummary = (payload: AdminGift['payload']): string[] => {
    const res = payload.resources;
    return [
      res?.metal ? `${formatResource(res.metal * 1000)} métal` : '',
      res?.crystal ? `${formatResource(res.crystal * 1000)} cristal` : '',
      res?.deuterium ? `${formatResource(res.deuterium * 1000)} deutérium` : '',
      payload.hoursOfProduction ? `${plural(payload.hoursOfProduction, 'heure')} de production` : '',
      payload.tokens ? `${payload.tokens} Tokens` : '',
      ...(payload.items ?? []).map((entry) => `${entry.count} × ${itemName(entry.itemId)}`),
      payload.relics ? plural(payload.relics, 'relique') : '',
      payload.fragments ? plural(payload.fragments, 'fragment') : '',
    ].filter(Boolean);
  };
  const openGift = async (gift: AdminGift, event: MouseEvent<HTMLButtonElement>): Promise<void> => {
    if (openingGiftRef.current !== null || claimingGift !== null) return;
    openingGiftRef.current = gift.id;
    setClaimingGift(gift.id);
    const point = captureEventPoint(event);
    const lines = giftSummary(gift.payload).slice(0, 3);
    const pops = lines.length > 0 ? lines : [gift.title];
    try {
      if (!isReducedMotion()) {
        setEjectingGiftId(gift.id);
        pops.forEach((line, idx) => {
          const timerId = window.setTimeout(() => {
            emitFloatingPop({
              x: point.x + (idx - 1) * 18,
              y: point.y - idx * 8,
              text: `+${line}`,
              tone: idx === 0 ? 'amber' : 'cyan',
            });
          }, idx * 90);
          giftTimersRef.current.push(timerId);
        });
        await new Promise<void>((resolve) => {
          const id = window.setTimeout(resolve, 340);
          giftTimersRef.current.push(id);
        });
      }
      await send({ type: 'claimAdminGift', giftId: gift.id }, `Colis ouvert : ${gift.title}`);
    } finally {
      openingGiftRef.current = null;
      setEjectingGiftId(null);
      setClaimingGift(null);
    }
  };
  const decreeChoices: DecreeBuff[] = ['production', 'research', 'fuel'];
  const send = async (
    command: Parameters<typeof runCommand>[1],
    success: string,
  ): Promise<void> => {
    const ok = await runCommand(session, command, notify);
    if (ok) {
      if (command.type === 'chooseDecree') soundEngine().play('decreeActivate');
      else if (command.type === 'claimDailyGift' || command.type === 'claimAdminGift' || command.type === 'claimOrder' || command.type === 'claimReturnPack') {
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
  const forgeBlock = (
    <div style={{ marginTop: 8 }}>
      <h4>Forge à reliques ({retention.relics} reliques)</h4>
      <div className="chips" style={{ marginTop: 4 }}>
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
  );
  const chronicleBlock = (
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
  );
  const cards = (
    <div
      className={['ritual', bento ? 'ritual--bento' : '', dense ? 'ritual--dense' : '']
        .filter(Boolean)
        .join(' ')}
    >
        {show('gift') ? (
        <section
          className="ritual__card"
          data-ritual="gift"
          aria-labelledby="ritual-gift"
          title={dense ? `Cadeau du jour · ${giftLabel}` : undefined}
        >
          <h3 id="ritual-gift">Cadeau du jour</h3>
          {dense ? <span className="ritual__progress">{giftLabel}</span> : null}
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
        ) : null}

        {show('adminGift') && pendingGifts.length > 0 ? (
          <section
            className={`ritual__card hs-gift-card${ejectingGiftId !== null ? ' hs-gift--ejecting' : ''}`}
            data-ritual="admin-gift"
            aria-labelledby="ritual-admin-gift"
          >
            {ejectingGiftId !== null ? (
              <svg className="hs-gift-burst" viewBox="-60 -60 120 120" aria-hidden="true">
                {GIFT_BURST_RAYS.map((ray, idx) => (
                  <rect
                    key={idx}
                    x={-3}
                    y={-3}
                    width={6}
                    height={6}
                    rx={1.5}
                    fill={idx % 2 === 0 ? '#f5b942' : '#fde68a'}
                    className="hs-gift-burst__particle"
                    style={
                      {
                        '--tx': ray.tx,
                        '--ty': ray.ty,
                        '--rot': ray.rot,
                        '--delay': ray.delay,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </svg>
            ) : null}
            <h3 id="ritual-admin-gift">Colis spécial reçu</h3>
            {pendingGifts.length > 1 ? (
              <span className="ritual__progress">{pendingGifts.length} colis</span>
            ) : null}
            {pendingGifts.map((gift) => (
              <div key={gift.id} style={{ marginTop: 8 }}>
                <h4>{gift.title}</h4>
                {gift.message ? <p>{gift.message}</p> : null}
                <div className="chips small muted">
                  {giftSummary(gift.payload).map((line) => (
                    <span key={line}>{line}</span>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={disabled || claimingGift !== null}
                  onClick={(event) => void openGift(gift, event)}
                >
                  Ouvrir
                </button>
              </div>
            ))}
          </section>
        ) : null}

        {show('return') ? report.packAvailable ? (
          <section
            className="ritual__card"
            data-ritual="return"
            aria-labelledby="ritual-return"
            title={dense ? `Rapport de retour · ${returnLabel}` : undefined}
          >
            <h3 id="ritual-return">Rapport de retour</h3>
            {dense ? <span className="ritual__progress">{returnLabel}</span> : null}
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
          <section
            className="ritual__card"
            data-ritual="return"
            aria-labelledby="ritual-return"
            title={dense ? `Pendant votre absence · ${returnLabel}` : undefined}
          >
            <h3 id="ritual-return">Pendant votre absence</h3>
            {dense ? <span className="ritual__progress">{returnLabel}</span> : null}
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
        ) : null}

        {show('decree') ? (
        <section
          className="ritual__card"
          data-ritual="decree"
          aria-labelledby="ritual-decree"
          title={dense ? `Décret du jour · ${decreeLabel}` : undefined}
        >
          <h3 id="ritual-decree">Décret du jour</h3>
          {dense ? <span className="ritual__progress">{decreeLabel}</span> : null}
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
        ) : null}

        {show('orders') ? (
        <section
          className="ritual__card ritual__card--wide"
          data-ritual="orders"
          aria-labelledby="ritual-orders"
          title={dense ? `Ordres du jour · ${ordersLabel}` : undefined}
        >
          <div className="ritual__head">
            <h3 id="ritual-orders">Ordres du jour</h3>
            {dense ? <span className="ritual__progress">{ordersLabel}</span> : null}
            <button
              type="button"
              className="btn btn--ghost"
              disabled={disabled || retention.ordersReplacedDay === today}
              title={dense ? 'Remplacer les ordres (1 fois/jour)' : undefined}
              onClick={() => void send({ type: 'replaceOrders' }, 'Ordres remplacés.')}
            >
              {dense ? 'Remplacer' : 'Remplacer (1 fois/jour)'}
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
        ) : null}

        {show('sector') ? (
        <section
          className="ritual__card"
          data-ritual="sector"
          aria-labelledby="ritual-sector"
          title={dense ? `Secteur du jour · ${sectorLabel}` : undefined}
        >
          <h3 id="ritual-sector">Secteur du jour</h3>
          {dense ? <span className="ritual__progress">{sectorLabel}</span> : null}
          {retention.sector === null ? (
            <p className="muted">Secteur inconnu.</p>
          ) : (
            <p>
              Système {retention.sector.coord.galaxy}:{retention.sector.coord.system}:16 · +50 % de
              butin d’expédition jusqu’à 04:00.
            </p>
          )}
        </section>
        ) : null}

        {show('event') ? (
        <section
          className="ritual__card"
          data-ritual="event"
          aria-labelledby="ritual-event"
          title={dense ? `Événement · ${eventLabel}` : undefined}
        >
          <h3 id="ritual-event">Événement</h3>
          {dense ? <span className="ritual__progress">{eventLabel}</span> : null}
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
        ) : null}

        {show('collection') ? (
        <section
          className="ritual__card"
          data-ritual="collection"
          aria-labelledby="ritual-collection"
          title={dense ? `Collection · ${collectionLabel}` : undefined}
        >
          <h3 id="ritual-collection">Collection</h3>
          {dense ? <span className="ritual__progress">{collectionLabel}</span> : null}
          {dense ? (
            <details className="ritual__more">
              <summary>Forge et chronique</summary>
              {forgeBlock}
              {chronicleBlock}
            </details>
          ) : null}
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
            {itemEntries.map(([id, count]) => `${itemName(id)} ×${count}`).join(', ') || 'aucun'}
          </p>
          {itemEntries.length > 0 ? (
            <ul className="ritual__items">
              {itemEntries.map(([id, count]) => {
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
          {dense ? null : (
            <>
              {forgeBlock}
              {chronicleBlock}
            </>
          )}
        </section>
        ) : null}
      </div>
  );
  if (dense) return cards;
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
