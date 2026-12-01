import { useEffect, useState, type JSX } from 'react';
import { businessDay, retentionOf } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { soundEngine } from '../audio/SoundEngine.ts';
import { Modal } from './ui.tsx';
import { useToast } from './Toast.tsx';

function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function msUntilLocalMidnight(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0);
  return Math.max(1_000, next.getTime() - now.getTime());
}

/**
 * Popup automatique du Cadeau Quotidien :
 * - S'ouvre automatiquement à la première arrivée sur le jeu du jour si le cadeau n'est pas réclamé.
 * - Se redéclenche automatiquement au passage de minuit (heure locale) ou d'un nouveau jour métier
 *   si l'onglet est resté ouvert.
 */
export function DailyGiftModal(): JSX.Element | null {
  const { view, session } = useGame();
  const { notify } = useToast();
  const retention = retentionOf(view.world);
  const today = businessDay(view.world.nowMs);
  const giftReady = retention !== null && retention.lastClaimedDay !== today;

  const [midnightKey, setMidnightKey] = useState<string>(() => localDateKey());
  const [dismissedForKey, setDismissedForKey] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);

  // Déclencheur automatique à minuit si l'onglet reste ouvert
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleMidnight = (): void => {
      timer = setTimeout(() => {
        setMidnightKey(localDateKey());
        setDismissedForKey(null);
        scheduleMidnight();
      }, msUntilLocalMidnight());
    };
    scheduleMidnight();
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, []);

  const currentTriggerKey = `${today}:${midnightKey}`;
  const open = giftReady && !view.readOnly && dismissedForKey !== currentTriggerKey;

  if (!open || retention === null) return null;

  const nextStreak = retention.streak + 1;

  const claim = async (): Promise<void> => {
    if (claiming) return;
    setClaiming(true);
    try {
      const ok = await runCommand(session, { type: 'claimDailyGift' }, notify);
      if (ok) {
        soundEngine().play('dailyReward');
        notify('Cadeau quotidien réclamé !', 'success');
        setDismissedForKey(currentTriggerKey);
      }
    } finally {
      setClaiming(false);
    }
  };

  return (
    <Modal
      open={open}
      title="✦ Cadeau quotidien disponible"
      onClose={() => setDismissedForKey(currentTriggerKey)}
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <p>
          Bon retour, Commandant ! Votre ravitaillement quotidien du <strong>Jour {today}</strong> est
          prêt à être livré sur votre capitale.
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, 1fr)',
            gap: 6,
            textAlign: 'center',
          }}
        >
          {[1, 2, 3, 4, 5, 6, 7].map((daySlot) => {
            const cyclePos = ((nextStreak - 1) % 7) + 1;
            const reached = daySlot < cyclePos;
            const current = daySlot === cyclePos;
            return (
              <div
                key={daySlot}
                style={{
                  padding: '8px 4px',
                  borderRadius: 8,
                  border: `1px solid ${current ? '#4fd8ff' : reached ? 'rgba(93,255,168,0.45)' : 'rgba(139,163,191,0.2)'}`,
                  background: current
                    ? 'rgba(79, 216, 255, 0.16)'
                    : reached
                      ? 'rgba(93, 255, 168, 0.08)'
                      : 'rgba(15, 23, 42, 0.5)',
                  fontSize: 12,
                }}
              >
                <div className="muted">J{daySlot}</div>
                <div style={{ fontWeight: 700, marginTop: 2 }}>
                  {reached ? '✓' : current ? '★' : daySlot === 7 ? '🎁' : '•'}
                </div>
              </div>
            );
          })}
        </div>

        <dl className="kv">
          <dt>Série en cours</dt>
          <dd>
            {retention.streak} jour{retention.streak > 1 ? 's' : ''} → <strong>{nextStreak} j</strong>{' '}
            (record {Math.max(retention.bestStreak, nextStreak)} j)
          </dd>
          <dt>Contenu du coffre</dt>
          <dd>30 min de production capitale + 1 fragment de blueprint + 10 % d’objet</dd>
          <dt>Sceaux de continuité</dt>
          <dd>{retention.seals} / 2 (protège votre série en cas d’absence)</dd>
        </dl>

        <div className="chips" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => setDismissedForKey(currentTriggerKey)}
          >
            Plus tard
          </button>
          <button
            type="button"
            className="btn btn--primary btn--hero"
            disabled={claiming}
            onClick={() => void claim()}
          >
            {claiming ? 'Livraison…' : 'Réclamer le cadeau'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
