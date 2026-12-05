import { useEffect, useRef, useState, type JSX } from 'react';
import { businessDay, retentionOf } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { soundEngine } from '../audio/SoundEngine.ts';
import { captureEventPoint, emitFloatingPop } from './FloatingNumbers.tsx';
import { Modal } from './ui.tsx';
import { useToast } from './Toast.tsx';
import {
  loadTutorial,
  tutorialDisabledByQuery,
  type TutorialProgress,
} from '../tutorial.ts';

/** Le tutoriel guide encore le joueur (la relecture « Revoir » ne bloque pas). */
function tutorialBlocksGift(seed: number, empireId: number): boolean {
  if (tutorialDisabledByQuery()) return false;
  const progress = loadTutorial(seed, empireId);
  return !progress.done && !progress.skipped && progress.replay !== true;
}

function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function msUntilLocalMidnight(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0);
  return Math.max(1_000, next.getTime() - now.getTime());
}

type SignalRarity = 'standard' | 'rare' | 'epic' | 'jackpot';

const RARITY_LABEL: Record<SignalRarity, string> = {
  standard: 'STANDARD · Ravitaillement orbital',
  rare: 'RARE · Charge haute densité',
  epic: 'ÉPIQUE · Cache prioritaire',
  jackpot: 'JACKPOT · Cycle 7 jours complet',
};

function rarityForStreak(nextStreak: number): SignalRarity {
  const cyclePos = ((nextStreak - 1) % 7) + 1;
  if (cyclePos === 7) return 'jackpot';
  if (cyclePos >= 5) return 'epic';
  if (cyclePos >= 3) return 'rare';
  return 'standard';
}

const SCAN_TICK_DELAYS_MS = [90, 210, 380, 600, 880, 1_200] as const;

interface BurstParticle {
  readonly tx: string;
  readonly ty: string;
  readonly rot: string;
  readonly delay: string;
  readonly size: number;
  readonly colorIdx: number;
}

const RARITY_PARTICLE_COLORS: Record<SignalRarity, readonly [string, string, string]> = {
  standard: ['#38bdf8', '#7dd3fc', '#bae6fd'],
  rare: ['#22d3ee', '#67e8f9', '#a5f3fc'],
  epic: ['#a855f7', '#c084fc', '#e9d5ff'],
  jackpot: ['#f59e0b', '#ffb547', '#fde68a'],
};

const BURST_PARTICLES: readonly BurstParticle[] = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2 + (i % 2 === 0 ? 0.12 : -0.08);
  const dist = 54 + (i % 4) * 18;
  return {
    tx: `${Math.round(Math.cos(angle) * dist)}px`,
    ty: `${Math.round(Math.sin(angle) * dist * 0.72)}px`,
    rot: `${(i % 2 === 0 ? 1 : -1) * (90 + (i % 5) * 45)}deg`,
    delay: `${(i % 6) * 10}ms`,
    size: 5 + (i % 3) * 2,
    colorIdx: i % 3,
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

/**
 * Popup automatique du Cadeau Quotidien :
 * - S'ouvre automatiquement à la première arrivée sur le jeu du jour si le cadeau n'est pas réclamé.
 * - Reste fermée tant que le tutoriel guide le joueur ; elle s'ouvre à sa fin sans rechargement.
 * - Se redéclenche automatiquement au passage de minuit (heure locale) ou d'un nouveau jour métier
 *   si l'onglet est resté ouvert.
 */
export function DailyGiftModal({ blocked = false }: { blocked?: boolean } = {}): JSX.Element | null {
  const { view, session } = useGame();
  const { notify } = useToast();
  const retention = retentionOf(view.world);
  const today = businessDay(view.world.nowMs);
  const giftReady = retention !== null && retention.lastClaimedDay !== today;
  const seed = view.world.seed;
  const empireId = view.playerEmpireId;

  const [tutorialActive, setTutorialActive] = useState<boolean>(() =>
    tutorialBlocksGift(seed, empireId),
  );
  const [midnightKey, setMidnightKey] = useState<string>(() => localDateKey());
  const [dismissedForKey, setDismissedForKey] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [scanPhase, setScanPhase] = useState<'idle' | 'scanning' | 'revealed'>('idle');
  const [capsuleFlipped, setCapsuleFlipped] = useState(false);
  const scanTimersRef = useRef<number[]>([]);

  // Le tutoriel peut se terminer sans rechargement : on écoute ses sauvegardes.
  useEffect(() => {
    const refresh = (): void => setTutorialActive(tutorialBlocksGift(seed, empireId));
    const onProgress = (event: Event): void => {
      const progress = (event as CustomEvent<TutorialProgress>).detail;
      if (progress === undefined) {
        refresh();
        return;
      }
      setTutorialActive(
        !progress.done &&
          !progress.skipped &&
          progress.replay !== true &&
          !tutorialDisabledByQuery(),
      );
    };
    window.addEventListener('hs:tutorial-progress', onProgress);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('hs:tutorial-progress', onProgress);
      window.removeEventListener('storage', refresh);
    };
  }, [seed, empireId]);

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

  useEffect(() => {
    const timers = scanTimersRef.current;
    return () => {
      for (const id of timers) window.clearTimeout(id);
      timers.length = 0;
    };
  }, []);

  const currentTriggerKey = `${today}:${midnightKey}`;
  const open =
    giftReady &&
    !blocked &&
    !view.readOnly &&
    !tutorialActive &&
    dismissedForKey !== currentTriggerKey;

  if (!open || retention === null) return null;

  const nextStreak = retention.streak + 1;
  const rarity = rarityForStreak(nextStreak);

  const clearScanTimers = (): void => {
    for (const id of scanTimersRef.current) window.clearTimeout(id);
    scanTimersRef.current.length = 0;
  };

  const startDecrypt = (): void => {
    if (scanPhase !== 'idle') return;
    clearScanTimers();
    if (isReducedMotion()) {
      setCapsuleFlipped(true);
      setScanPhase('revealed');
      soundEngine().playCoinCascade(rarity === 'jackpot' ? 8 : 5);
      return;
    }
    setCapsuleFlipped(false);
    setScanPhase('scanning');
    for (const delay of SCAN_TICK_DELAYS_MS) {
      const id = window.setTimeout(() => {
        soundEngine().play('uiClick', { force: true });
      }, delay);
      scanTimersRef.current.push(id);
    }
    const flipId = window.setTimeout(() => {
      setCapsuleFlipped(true);
    }, 1_200);
    scanTimersRef.current.push(flipId);
    const finishId = window.setTimeout(() => {
      setScanPhase('revealed');
      soundEngine().playCoinCascade(rarity === 'jackpot' ? 8 : 5);
    }, 1_400);
    scanTimersRef.current.push(finishId);
  };

  const claim = async (event?: React.MouseEvent<HTMLButtonElement>): Promise<void> => {
    if (claiming) return;
    setClaiming(true);
    const point = event !== undefined ? captureEventPoint(event) : null;
    try {
      const ok = await runCommand(session, { type: 'claimDailyGift' }, notify);
      if (ok) {
        soundEngine().play('dailyReward');
        soundEngine().playCoinCascade(rarity === 'jackpot' ? 8 : 5);
        if (point !== null) {
          emitFloatingPop({ ...point, text: `Jour ${today} réclamé`, tone: 'amber' });
        }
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
          {retention.streak === 0 && today <= 1
            ? 'Bienvenue, Commandant !'
            : 'Bon retour, Commandant !'}{' '}
          Votre ravitaillement quotidien du <strong>Jour {today}</strong> est prêt à être livré sur
          votre capitale.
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

        <div className={`hs-reveal-box hs-reveal-box--${rarity}`}>
          {scanPhase === 'idle' ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span className="small muted">Signal chiffré détecté en orbite haute.</span>
              <button
                type="button"
                className="btn btn--ghost small"
                onClick={startDecrypt}
              >
                Décrypter le signal
              </button>
            </div>
          ) : scanPhase === 'scanning' ? (
            <div className="hs-capsule-stage">
              <div className="hs-capsule-scene" aria-hidden="true">
                <div className="hs-capsule__halo" />
                {capsuleFlipped ? (
                  <>
                    <span className="hs-capsule__ring hs-capsule__ring--1" />
                    <span className="hs-capsule__ring hs-capsule__ring--2" />
                  </>
                ) : null}
                <div
                  className={`hs-capsule ${capsuleFlipped ? 'hs-capsule--flipped' : 'hs-capsule--charging'}`}
                >
                  <div className="hs-capsule__face hs-capsule__face--front">✦</div>
                  <div className={`hs-capsule__face hs-capsule__face--back hs-capsule__face--${rarity}`}>
                    ★
                  </div>
                </div>
              </div>
              <span className="small" aria-live="polite">
                Analyse télémétrique du signal en cours…
              </span>
              <div className="hs-reveal__scan-track" aria-hidden="true">
                <div className="hs-reveal__scan-fill" />
              </div>
            </div>
          ) : (
            <>
              <div className="hs-reveal__burst-layer" aria-hidden="true">
                <span className="hs-capsule__ring hs-capsule__ring--1" />
                <span className="hs-capsule__ring hs-capsule__ring--2" />
                <svg className="hs-reveal__burst-svg" viewBox="-100 -80 200 160">
                  {BURST_PARTICLES.map((p, idx) => (
                    <rect
                      key={idx}
                      x={-p.size / 2}
                      y={-p.size / 2}
                      width={p.size}
                      height={p.size * 1.4}
                      rx={1.5}
                      fill={RARITY_PARTICLE_COLORS[rarity][p.colorIdx]}
                      className="hs-reveal__burst-particle"
                      style={
                        {
                          '--tx': p.tx,
                          '--ty': p.ty,
                          '--rot': p.rot,
                          '--delay': p.delay,
                        } as React.CSSProperties
                      }
                    />
                  ))}
                </svg>
              </div>
              <span className={`hs-reveal__rarity hs-reveal__rarity--${rarity}`}>
                {RARITY_LABEL[rarity]}
              </span>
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
            </>
          )}
        </div>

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
            onClick={(event) => void claim(event)}
          >
            {claiming ? 'Livraison…' : 'Réclamer le cadeau'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
