/**
 * Contrats purs entre l'application React/Sim et le moteur Three.js.
 * Aucun import de packages/sim ni de Zustand ici : un adaptateur dédié traduit
 * le WorldSnapshot du serveur vers ces structures plates.
 */

import type { CombatReplayLog, ShipVisualClass } from '@ogame/sim';

export type SceneMode = 'galaxy' | 'system' | 'combat';
export type RenderQuality = 'high' | 'low';
export type GalaxyFilterMode = 'military' | 'economy' | 'relations' | 'activity';
export type CombatCameraMode = 'cinematic' | 'analysis' | 'tactical';
export type PlanetArchetype = 'terrestrial' | 'ocean' | 'desert' | 'ice' | 'gas';
export type EmpireRelationTone = 'player' | 'ally' | 'neutral' | 'hostile' | 'war' | 'pirate' | 'unknown';

export interface StarSystemNode {
  readonly systemIndex: number; // 1..80 (ou plus sur ancienne sauvegarde)
  readonly ownerEmpireId: number | null;
  readonly ownerName: string | null;
  readonly relation: EmpireRelationTone;
  readonly planetCount: number;
  /** Puissance militaire estimée (0 si brouillard de guerre) */
  readonly militaryPower: number;
  /** Puissance publique cumulée des propriétaires du système (milli-unités). */
  readonly publicPower: number;
  /** Score économique estimé */
  readonly economyScore: number;
  /** Activité récente [0..1] (combats, passages de flottes) */
  readonly recentActivity: number;
  /** true si le système n'a pas encore été scanné par le joueur */
  readonly fogged: boolean;
  readonly hasPlayerPlanet: boolean;
  readonly hasActiveWar: boolean;
  readonly hasDebris: boolean;
  readonly hasPirateNest: boolean;
  readonly sectorId?: 1 | 2 | 3 | 4;
  readonly sectorLocked?: boolean;
  readonly isDailySector?: boolean;
}

export interface Sector3DInfo {
  readonly id: 1 | 2 | 3 | 4;
  readonly code: string;
  readonly name: string;
  readonly minSystem: number;
  readonly maxSystem: number;
  readonly unlocked: boolean;
  readonly unlockHint: string;
  readonly accentHex: number;
  readonly accentCss: string;
}

/** Cible cliquable projetée à l'écran (pixels CSS du canvas). */
export interface ScreenTarget {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Rayon apparent de l'objet en pixels. */
  readonly r: number;
  readonly event: PickEvent;
}

export interface ProjectedLabel {
  readonly id: string;
  readonly kind: 'system' | 'sector' | 'planet' | 'slot' | 'expedition';
  readonly x: number;
  readonly y: number;
  readonly title: string;
  readonly subtitle?: string;
  readonly tone: EmpireRelationTone | 'sector' | 'daily' | 'locked';
  readonly systemIndex?: number;
  readonly position?: number;
  readonly locked?: boolean;
  readonly isDailySector?: boolean;
  readonly hasDebris?: boolean;
  readonly hasWar?: boolean;
  readonly selected?: boolean;
  readonly hovered?: boolean;
}

export interface Fleet3DNode {
  readonly fleetId: string;
  readonly relation: EmpireRelationTone;
  readonly mission: 'attack' | 'transport' | 'colonize' | 'espionage' | 'recycle' | 'expedition' | 'deploy';
  readonly originSystem: number;
  readonly targetSystem: number;
  readonly originPosition?: number;
  readonly targetPosition?: number;
  readonly departedAtMs: number;
  readonly arrivesAtMs: number;
  readonly shipCount: number;
  readonly returning: boolean;
}

export interface Galaxy3DSnapshot {
  readonly nowMs: number;
  readonly galaxyIndex: number;
  readonly playerHomeSystem: number;
  /** Portée maximale actuelle des flottes du joueur (en systèmes) */
  readonly playerRangeSystems: number;
  readonly systems: readonly StarSystemNode[];
  readonly fleets: readonly Fleet3DNode[];
  readonly sectors?: readonly Sector3DInfo[];
  readonly dailySectorSystem?: number | null;
}

export interface Planet3DNode {
  readonly planetId: string;
  readonly position: number; // 1..15
  readonly name: string;
  readonly ownerName: string | null;
  readonly relation: EmpireRelationTone;
  readonly archetype: PlanetArchetype;
  readonly hasMoon: boolean;
  readonly debrisTotal: number;
  readonly defensePower: number;
  readonly fleetPower: number;
  readonly fogged: boolean;
  readonly isPirateNest?: boolean;
  readonly minTemp?: number;
  readonly maxTemp?: number;
  readonly shipyardLevel?: number;
  readonly fields?: number;
}

export interface SystemDebris3DNode {
  readonly position: number;
  readonly metal: number;
  readonly crystal: number;
}

export interface System3DSnapshot {
  readonly nowMs: number;
  readonly galaxyIndex: number;
  readonly systemIndex: number;
  readonly starColorHex: number;
  readonly planets: readonly Planet3DNode[];
  readonly fleets: readonly Fleet3DNode[];
  readonly debrisFields?: readonly SystemDebris3DNode[];
}

export interface CombatGroupSummary {
  readonly groupId: string;
  readonly unitId: string;
  readonly side: 'attacker' | 'defender';
  readonly initialCount: number;
  readonly aliveCount: number;
  readonly lostCount: number;
}

export interface CombatPlaybackState {
  readonly playing: boolean;
  readonly speed: 1 | 2 | 4;
  readonly currentRound: number;
  readonly totalRounds: number;
  readonly roundProgress: number; // [0..1]
  readonly attackerPowerRatio: number; // [0..1]
  readonly defenderPowerRatio: number; // [0..1]
  readonly cameraMode: CombatCameraMode;
  readonly selectedGroupId: string | null;
  readonly winner: CombatReplayLog['winner'];
  readonly attackerLostUnits: number;
  readonly defenderLostUnits: number;
  readonly selectedGroupSummary: CombatGroupSummary | null;
}

export type PickEvent =
  | { readonly kind: 'system'; readonly systemIndex: number; readonly node: StarSystemNode }
  | { readonly kind: 'planet'; readonly position: number; readonly node: Planet3DNode }
  | { readonly kind: 'slot'; readonly position: number; readonly isExpedition: boolean }
  | { readonly kind: 'fleet'; readonly fleetId: string; readonly node: Fleet3DNode }
  | { readonly kind: 'combatGroup'; readonly groupId: string; readonly unitId: string; readonly visualClass: ShipVisualClass }
  | { readonly kind: 'none' };

export interface EngineStats {
  readonly fps: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
}

/** Puissance en milli-unités → unités de jeu lisibles (432 000 → 432). */
export function powerLabel(milli: number): string {
  return Math.round(milli / 1_000).toLocaleString('fr-FR');
}

/** Légende de la Heatmap : maximum public en unités de jeu. */
export function heatmapCaption(maxPowerMilli: number): string {
  return `Puissance publique par système, maximum ${powerLabel(maxPowerMilli)}.`;
}

/** Plus forte puissance publique d'un snapshot, pour normaliser les couleurs. */
export function maxPublicPower(snapshot: Galaxy3DSnapshot): number {
  let max = 0;
  for (const system of snapshot.systems) {
    if (system.publicPower > max) max = system.publicPower;
  }
  return max;
}

/**
 * Palette 3D : trois teintes saturées seulement (cyan joueur, ambre allié,
 * rouge menace) ; tout le reste en neutres gris-bleu. Pirate = rouge sombre.
 */
export const RELATION_COLORS: Record<EmpireRelationTone, number> = {
  player: 0x4fd8ff,
  ally: 0xf0b45a,
  neutral: 0x7d8ea3,
  hostile: 0xc9736a,
  war: 0xff5a5f,
  pirate: 0x9e3a43,
  unknown: 0x3a4658,
};

/**
 * Générateurs de démo déterministes pour tester le rendu 3D isolément
 * avant même de brancher le serveur autoritaire.
 */
export function createDemoGalaxySnapshot(nowMs = 1_000_000): Galaxy3DSnapshot {
  const systems: StarSystemNode[] = [];
  const relations: EmpireRelationTone[] = ['player', 'ally', 'neutral', 'hostile', 'war', 'pirate', 'unknown'];

  for (let s = 1; s <= 80; s += 1) {
    const isCapital = s <= 64 && (s - 1) % 7 === 0;
    const isPlayer = s === 1;
    const hash = (s * 2654435761) >>> 0;
    const fogged = s > 75 && hash % 3 !== 0;
    const relation: EmpireRelationTone = isPlayer
      ? 'player'
      : isCapital
        ? (relations[1 + ((s / 7) | 0) % 5] ?? 'neutral')
        : fogged
          ? 'unknown'
          : hash % 9 === 0
            ? 'pirate'
            : hash % 5 === 0
              ? 'neutral'
              : 'unknown';

    systems.push({
      systemIndex: s,
      ownerEmpireId: relation === 'unknown' ? null : (hash % 10),
      ownerName: isPlayer ? 'Dominion Aldébaran' : relation === 'unknown' ? null : `Empire ${(hash % 9) + 1}`,
      relation,
      planetCount: relation === 'unknown' ? 0 : 1 + (hash % 4),
      militaryPower: fogged ? 0 : isCapital ? 25_000 + (hash % 80_000) : hash % 15_000,
      publicPower: fogged ? 0 : isCapital ? 200_000 + (hash % 300_000) : hash % 80_000,
      economyScore: fogged ? 0 : isCapital ? 40_000 + (hash % 60_000) : hash % 12_000,
      recentActivity: isCapital && hash % 2 === 0 ? 0.85 : (hash % 100) / 300,
      fogged,
      hasPlayerPlanet: isPlayer || s === 12 || s === 28,
      hasActiveWar: relation === 'war',
      hasDebris: hash % 17 === 0,
      hasPirateNest: relation === 'pirate',
    });
  }

  const fleets: Fleet3DNode[] = [
    {
      fleetId: 'flt-1',
      relation: 'player',
      mission: 'attack',
      originSystem: 1,
      targetSystem: 22,
      departedAtMs: nowMs - 120_000,
      arrivesAtMs: nowMs + 180_000,
      shipCount: 42,
      returning: false,
    },
    {
      fleetId: 'flt-2',
      relation: 'war',
      mission: 'attack',
      originSystem: 29,
      targetSystem: 12,
      departedAtMs: nowMs - 60_000,
      arrivesAtMs: nowMs + 240_000,
      shipCount: 28,
      returning: false,
    },
    {
      fleetId: 'flt-3',
      relation: 'ally',
      mission: 'transport',
      originSystem: 8,
      targetSystem: 1,
      departedAtMs: nowMs - 90_000,
      arrivesAtMs: nowMs + 90_000,
      shipCount: 15,
      returning: false,
    },
  ];

  return {
    nowMs,
    galaxyIndex: 1,
    playerHomeSystem: 1,
    playerRangeSystems: 45,
    systems,
    fleets,
  };
}

export function createDemoSystemSnapshot(systemIndex = 1, nowMs = 1_000_000): System3DSnapshot {
  const archetypes: PlanetArchetype[] = ['desert', 'desert', 'terrestrial', 'ocean', 'terrestrial', 'gas', 'ice'];
  const planets: Planet3DNode[] = [1, 3, 6, 8, 9, 12, 14].map((pos, idx) => ({
    planetId: `1:${systemIndex}:${pos}`,
    position: pos,
    name: pos === 9 ? 'Dominion Aldébaran' : `Aldébaran ${pos}`,
    ownerName: pos === 9 ? 'Dominion Aldébaran' : pos === 6 ? 'Xenar' : null,
    relation: pos === 9 ? 'player' : pos === 6 ? 'war' : 'unknown',
    archetype: archetypes[idx % archetypes.length] ?? 'terrestrial',
    hasMoon: pos === 9 || pos === 6,
    debrisTotal: pos === 6 ? 180_000 : 0,
    defensePower: pos === 9 ? 14_000 : pos === 6 ? 9_500 : 0,
    fleetPower: pos === 9 ? 32_000 : pos === 6 ? 21_000 : 0,
    fogged: false,
  }));

  return {
    nowMs,
    galaxyIndex: 1,
    systemIndex,
    starColorHex: 0xffc875,
    planets,
    fleets: [
      {
        fleetId: 'sys-flt-1',
        relation: 'player',
        mission: 'attack',
        originSystem: systemIndex,
        targetSystem: systemIndex,
        originPosition: 9,
        targetPosition: 6,
        departedAtMs: nowMs - 40_000,
        arrivesAtMs: nowMs + 60_000,
        shipCount: 35,
        returning: false,
      },
    ],
  };
}

export function createDemoCombatLog(): CombatReplayLog {
  return {
    schemaVersion: 1,
    combatId: 'demo-battle-1',
    seed: 42,
    occurredAtMs: 1_000_000,
    location: {
      galaxy: 1,
      system: 22,
      position: 6,
      planetName: 'Bastion Xenar',
      planetArchetype: 'terrestrial',
    },
    attackerName: 'Dominion Aldébaran',
    defenderName: 'Hégémonie Xenar',
    winner: 'attacker',
    groups: [
      { groupId: 'atk:lightFighter', side: 'attacker', unitId: 'lightFighter', visualClass: 'fighter', initialCount: 60, squadronScale: 2, unitPower: 460 },
      { groupId: 'atk:cruiser', side: 'attacker', unitId: 'cruiser', visualClass: 'cruiser', initialCount: 18, squadronScale: 1, unitPower: 1510 },
      { groupId: 'atk:battleship', side: 'attacker', unitId: 'battleship', visualClass: 'battleship', initialCount: 8, squadronScale: 1, unitPower: 3520 },
      { groupId: 'atk:deathstar', side: 'attacker', unitId: 'deathstar', visualClass: 'deathstar', initialCount: 1, squadronScale: 1, unitPower: 590000 },
      { groupId: 'def:lightFighter', side: 'defender', unitId: 'lightFighter', visualClass: 'fighter', initialCount: 45, squadronScale: 2, unitPower: 460 },
      { groupId: 'def:cruiser', side: 'defender', unitId: 'cruiser', visualClass: 'cruiser', initialCount: 12, squadronScale: 1, unitPower: 1510 },
      { groupId: 'def:plasmaTurret', side: 'defender', unitId: 'plasmaTurret', visualClass: 'defense', initialCount: 6, squadronScale: 1, unitPower: 7180 },
    ],
    rounds: [
      { round: 1, attackerPowerStart: 672_000, defenderPowerStart: 82_000, attackerPowerEnd: 660_000, defenderPowerEnd: 46_000, attackerLost: { lightFighter: 8 }, defenderLost: { lightFighter: 20, cruiser: 4 }, shotsFired: 140, rapidFires: 32 },
      { round: 2, attackerPowerStart: 660_000, defenderPowerStart: 46_000, attackerPowerEnd: 654_000, defenderPowerEnd: 14_000, attackerLost: { lightFighter: 5 }, defenderLost: { lightFighter: 25, cruiser: 5, plasmaTurret: 3 }, shotsFired: 112, rapidFires: 28 },
      { round: 3, attackerPowerStart: 654_000, defenderPowerStart: 14_000, attackerPowerEnd: 653_000, defenderPowerEnd: 0, attackerLost: { lightFighter: 1 }, defenderLost: { cruiser: 3, plasmaTurret: 3 }, shotsFired: 84, rapidFires: 18 },
    ],
    events: [
      { t: 100, round: 1, type: 'shot', fromGroup: 'atk:cruiser', toGroup: 'def:lightFighter', fromSlot: 2, toSlot: 3, damage: 400, shieldAbsorbed: 10, hullDamage: 390, rapidFire: true },
      { t: 180, round: 1, type: 'shot', fromGroup: 'atk:deathstar', toGroup: 'def:plasmaTurret', fromSlot: 0, toSlot: 1, damage: 200000, shieldAbsorbed: 300, hullDamage: 199700, rapidFire: true },
      { t: 220, round: 1, type: 'explode', groupId: 'def:lightFighter', slot: 3, countLost: 2 },
      { t: 350, round: 1, type: 'shot', fromGroup: 'def:plasmaTurret', toGroup: 'atk:battleship', fromSlot: 0, toSlot: 1, damage: 3000, shieldAbsorbed: 200, hullDamage: 2800, rapidFire: false },
      { t: 520, round: 1, type: 'shot', fromGroup: 'atk:battleship', toGroup: 'def:cruiser', fromSlot: 0, toSlot: 2, damage: 1000, shieldAbsorbed: 50, hullDamage: 950, rapidFire: false },
      { t: 680, round: 1, type: 'explode', groupId: 'def:cruiser', slot: 2, countLost: 1 },
      { t: 1000, round: 1, type: 'roundEnd', attackerAlive: 79, defenderAlive: 39, attackerPower: 660_000, defenderPower: 46_000 },
      { t: 150, round: 2, type: 'shot', fromGroup: 'atk:deathstar', toGroup: 'def:cruiser', fromSlot: 0, toSlot: 0, damage: 200000, shieldAbsorbed: 50, hullDamage: 199950, rapidFire: true },
      { t: 240, round: 2, type: 'explode', groupId: 'def:cruiser', slot: 0, countLost: 1 },
      { t: 480, round: 2, type: 'shot', fromGroup: 'atk:cruiser', toGroup: 'def:lightFighter', fromSlot: 4, toSlot: 8, damage: 400, shieldAbsorbed: 10, hullDamage: 390, rapidFire: true },
      { t: 550, round: 2, type: 'explode', groupId: 'def:plasmaTurret', slot: 1, countLost: 1 },
      { t: 1000, round: 2, type: 'roundEnd', attackerAlive: 74, defenderAlive: 6, attackerPower: 654_000, defenderPower: 14_000 },
      { t: 250, round: 3, type: 'shot', fromGroup: 'atk:deathstar', toGroup: 'def:plasmaTurret', fromSlot: 0, toSlot: 0, damage: 200000, shieldAbsorbed: 300, hullDamage: 199700, rapidFire: false },
      { t: 420, round: 3, type: 'explode', groupId: 'def:plasmaTurret', slot: 0, countLost: 1 },
      { t: 1000, round: 3, type: 'roundEnd', attackerAlive: 73, defenderAlive: 0, attackerPower: 653_000, defenderPower: 0 },
    ],
    sampled: false,
    loot: { metal: 420_000, crystal: 260_000, deuterium: 85_000 },
    debris: { metal: 190_000, crystal: 94_000 },
    moonCreated: true,
  };
}
