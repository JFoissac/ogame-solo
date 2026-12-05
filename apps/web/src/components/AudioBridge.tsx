import { useEffect, useRef, useState, type JSX } from 'react';
import { soundEngine } from '../audio/SoundEngine.ts';
import { useGame } from '../gameContext.ts';
import { retentionOf } from '@ogame/sim';
import type { World } from '../session/types.ts';
import { buildingName, researchName } from '../labels.ts';
import { emitFloatingPop } from './FloatingNumbers.tsx';
import { useToast } from './Toast.tsx';

interface Snapshot {
  claims: number;
  combats: number;
  buildings: Map<string, number>;
  research: Map<string, number>;
  planetCount: number;
  nanite: number;
  deathstar: number;
  incomingHostileIds: Set<number>;
  overclockEntries: Map<string, string>;
}

function capture(world: World, playerId: number): Snapshot {
  const buildings = new Map<string, number>();
  const research = new Map<string, number>();
  const ownPlanetIds = new Set<number>();
  let planetCount = 0;
  let nanite = 0;
  let deathstar = 0;
  for (const planet of world.planets) {
    if (planet.ownerId !== playerId) continue;
    ownPlanetIds.add(planet.id);
    planetCount += 1;
    nanite = Math.max(nanite, planet.buildings.naniteFactory);
    deathstar += planet.ships.deathstar;
    for (const [id, level] of Object.entries(planet.buildings)) {
      buildings.set(`${planet.id}:${id}`, level);
    }
  }
  const empire = world.empires[playerId];
  if (empire !== undefined) {
    for (const [id, level] of Object.entries(empire.research)) {
      research.set(id, level);
    }
  }
  const incomingHostileIds = new Set<number>();
  for (const fleet of world.fleets) {
    if (
      fleet.ownerId !== playerId &&
      fleet.mission === 'attack' &&
      fleet.status === 'outbound' &&
      fleet.targetPlanetId !== null &&
      ownPlanetIds.has(fleet.targetPlanetId)
    ) {
      incomingHostileIds.add(fleet.id);
    }
  }
  const overclockEntries = new Map<string, string>();
  for (const entry of world.journal) {
    if (entry.empireId === playerId && entry.text.startsWith('⚡ SURCHARGE DE CHANTIER')) {
      overclockEntries.set(`${entry.at}:${entry.text}`, entry.text);
    }
  }
  return {
    claims: retentionOf(world)?.totalClaims ?? 0,
    combats: world.combats.length,
    buildings,
    research,
    planetCount,
    nanite,
    deathstar,
    incomingHostileIds,
    overclockEntries,
  };
}

function grownKey(previous: Map<string, number>, current: Map<string, number>): string | null {
  for (const [key, value] of current) {
    const before = previous.get(key);
    if (before !== undefined && value > before) return key;
  }
  return null;
}

interface Milestone {
  title: string;
  text: string;
}

function detectMilestone(before: Snapshot, current: Snapshot): Milestone | null {
  if (current.deathstar > before.deathstar) {
    return {
      title: 'Étoile de la mort',
      text: 'Votre chantier vient d’achever l’arme ultime de la galaxie.',
    };
  }
  const graviton = current.research.get('gravitonTechnology') ?? 0;
  const gravitonBefore = before.research.get('gravitonTechnology') ?? 0;
  if (graviton >= 1 && gravitonBefore < 1) {
    return {
      title: 'Graviton maîtrisée',
      text: 'Les chantiers lourds et les étoiles de la mort sont désormais accessibles.',
    };
  }
  if (current.nanite >= 1 && before.nanite < 1) {
    return {
      title: 'Nanites opérationnelles',
      text: 'Les temps de construction et de chantier sont désormais divisés.',
    };
  }
  if (current.planetCount > before.planetCount) {
    return {
      title: before.planetCount <= 1 ? 'Première colonie' : 'Nouvelle colonie',
      text: 'Votre empire étend son influence au-delà de sa capitale.',
    };
  }
  return null;
}

/**
 * Traduit les transitions d'état en retours sensoriels riches (18 cues SoundEngine) :
 * alertes raid entrant, fins de files simultanées, récompenses et jalons.
 * Le premier rendu ne joue rien (rattrapage initial).
 */
export function AudioBridge(): JSX.Element {
  const { view } = useGame();
  const { notify } = useToast();
  const previous = useRef<Snapshot | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [burst, setBurst] = useState<number | null>(null);
  const [milestone, setMilestone] = useState<Milestone | null>(null);
  const [milestoneClosing, setMilestoneClosing] = useState(false);
  const milestoneDismissTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const current = capture(view.world, view.playerEmpireId);
    const before = previous.current;
    previous.current = current;
    if (before === null) return;

    const sfx = soundEngine();

    // Détection immédiate de tout nouveau raid hostile entrant
    let newHostile = false;
    for (const fleetId of current.incomingHostileIds) {
      if (!before.incomingHostileIds.has(fleetId)) {
        newHostile = true;
        break;
      }
    }
    if (newHostile) {
      sfx.play('incomingAttack');
      notify('Alerte : une flotte hostile approche de votre empire !', 'error');
      setAnnouncement('Alerte raid hostile entrant.');
    }

    if (current.claims > before.claims) {
      sfx.play('dailyReward');
      setBurst(Date.now());
      setAnnouncement('Récompense réclamée.');
    }
    if (current.combats > before.combats) {
      sfx.play('combatExplosion');
      setAnnouncement('Nouveau rapport de combat.');
    }
    const grownResearch = grownKey(before.research, current.research);
    if (grownResearch !== null) {
      sfx.play('researchComplete');
      notify(`Recherche terminée : ${researchName(grownResearch)}.`, 'success');
      setAnnouncement('Recherche terminée.');
    }
    const grownBuilding = grownKey(before.buildings, current.buildings);
    if (grownBuilding !== null) {
      sfx.play('buildComplete');
      const buildingId = grownBuilding.split(':')[1] ?? grownBuilding;
      notify(`Construction terminée : ${buildingName(buildingId)}.`, 'success');
      setAnnouncement('Construction terminée.');
    }
    const nextMilestone = detectMilestone(before, current);
    if (nextMilestone !== null) {
      sfx.play('milestoneUnlock');
      if (milestoneDismissTimerRef.current !== null) {
        window.clearTimeout(milestoneDismissTimerRef.current);
        milestoneDismissTimerRef.current = null;
      }
      setMilestoneClosing(false);
      setMilestone(nextMilestone);
    }
    for (const [key, text] of current.overclockEntries) {
      if (before.overclockEntries.has(key)) continue;
      sfx.playCoinCascade(6);
      notify(text, 'success');
      emitFloatingPop({
        x: typeof window !== 'undefined' ? window.innerWidth / 2 : 300,
        y: 110,
        text: '⚡ SURCHARGE DE CHANTIER',
        tone: 'amber',
      });
      setAnnouncement(text);
    }
  }, [view, notify]);

  useEffect(() => {
    if (burst === null) return;
    const timer = window.setTimeout(() => setBurst(null), 700);
    return () => window.clearTimeout(timer);
  }, [burst]);

  useEffect(() => {
    if (milestone === null) return;
    const closeTimer = window.setTimeout(() => setMilestoneClosing(true), 4_780);
    const unmountTimer = window.setTimeout(() => {
      setMilestone(null);
      setMilestoneClosing(false);
    }, 5_000);
    return () => {
      window.clearTimeout(closeTimer);
      window.clearTimeout(unmountTimer);
    };
  }, [milestone]);

  useEffect(
    () => () => {
      if (milestoneDismissTimerRef.current !== null) {
        window.clearTimeout(milestoneDismissTimerRef.current);
      }
    },
    [],
  );

  const dismissMilestone = (): void => {
    const reduced =
      document.documentElement.dataset['motion'] === 'reduced' ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduced) {
      setMilestone(null);
      setMilestoneClosing(false);
      return;
    }
    setMilestoneClosing(true);
    if (milestoneDismissTimerRef.current !== null) {
      window.clearTimeout(milestoneDismissTimerRef.current);
    }
    milestoneDismissTimerRef.current = window.setTimeout(() => {
      milestoneDismissTimerRef.current = null;
      setMilestone(null);
      setMilestoneClosing(false);
    }, 220);
  };

  return (
    <>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
      {burst === null ? null : (
        <div className="reward-burst" key={burst} aria-hidden="true">
          <span>✓</span>
        </div>
      )}
      {milestone === null ? null : (
        <div
          className={`milestone-banner${milestoneClosing ? ' milestone-banner--closing' : ''}`}
          role="status"
        >
          <div className="milestone-banner__text">
            <span className="milestone-banner__eyebrow">Jalon atteint</span>
            <strong>{milestone.title}</strong>
            <span className="small muted">{milestone.text}</span>
          </div>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={dismissMilestone}
            aria-label="Fermer le jalon"
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
}
