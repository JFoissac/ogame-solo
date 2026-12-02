import type { Catalog } from '@ogame/data';
import { previewFlight, type Coord, type ResearchLevels, type World } from '@ogame/sim';

/**
 * Découpage tactique de la galaxie en 4 secteurs débloquables (80 systèmes par défaut).
 * Compatible avec les sauvegardes antérieures (> 80 systèmes) en étendant le secteur IV.
 */
export const DEFAULT_GALAXY_SYSTEMS = 80;

export type SectorId = 1 | 2 | 3 | 4;

export interface SectorDefinition {
  readonly id: SectorId;
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly minSystem: number;
  readonly maxSystem: number;
  readonly minComputer: number;
  readonly minAstrophysics: number;
  readonly accentHex: number;
  readonly accentCss: string;
}

export interface QuickEtaSummary {
  readonly distance: number;
  readonly probeTravelMs: number;
  readonly probeFuelUnits: number;
  readonly fighterTravelMs: number;
  readonly cargoTravelMs: number;
}

export interface ColonizeSlotProfile {
  readonly label: string;
  readonly bonus: string;
  readonly tone: 'hot' | 'temperate' | 'cold';
}

const BASE_SECTORS: readonly SectorDefinition[] = [
  {
    id: 1,
    code: 'I',
    name: 'Noyau Solarien',
    description: 'Voisinage immédiat : premiers voisins et cibles de raid accessibles.',
    minSystem: 1,
    maxSystem: 20,
    minComputer: 0,
    minAstrophysics: 0,
    accentHex: 0x4fd8ff,
    accentCss: '#4fd8ff',
  },
  {
    id: 2,
    code: 'II',
    name: 'Ceinture Intérieure',
    description: 'Routes commerciales et trois puissances intermédiaires.',
    minSystem: 21,
    maxSystem: 40,
    minComputer: 1,
    minAstrophysics: 1,
    accentHex: 0x5dffa8,
    accentCss: '#5dffa8',
  },
  {
    id: 3,
    code: 'III',
    name: 'Bordure Extérieure',
    description: 'Territoires disputés, guerres IA et zones de colonisation avancée.',
    minSystem: 41,
    maxSystem: 60,
    minComputer: 3,
    minAstrophysics: 3,
    accentHex: 0xffb547,
    accentCss: '#ffb547',
  },
  {
    id: 4,
    code: 'IV',
    name: 'Confins Inconnus',
    description: 'Espace profond, expéditions à haut risque et dernier empire majeur.',
    minSystem: 61,
    maxSystem: DEFAULT_GALAXY_SYSTEMS,
    minComputer: 5,
    minAstrophysics: 5,
    accentHex: 0xc084fc,
    accentCss: '#c084fc',
  },
];

/** Nombre de systèmes actifs dans cette galaxie (80 par défaut, étendu si sauvegarde > 80). */
export function getGalaxySystemCount(world: World): number {
  let max = DEFAULT_GALAXY_SYSTEMS;
  for (const planet of world.planets) {
    if (planet.coord.system > max) max = planet.coord.system;
  }
  return max;
}

/** Retourne les 4 secteurs couvrant 1..maxSystem. */
export function getSectors(maxSystem = DEFAULT_GALAXY_SYSTEMS): readonly SectorDefinition[] {
  const effectiveMax = Math.max(DEFAULT_GALAXY_SYSTEMS, maxSystem);
  return BASE_SECTORS.map((sector) =>
    sector.id === 4 ? { ...sector, maxSystem: effectiveMax } : sector,
  );
}

/** Trouve le secteur contenant le système donné. */
export function sectorForSystem(
  systemIndex: number,
  maxSystem = DEFAULT_GALAXY_SYSTEMS,
): SectorDefinition {
  const sectors = getSectors(maxSystem);
  for (const sector of sectors) {
    if (systemIndex >= sector.minSystem && systemIndex <= sector.maxSystem) {
      return sector;
    }
  }
  return sectors[sectors.length - 1] ?? BASE_SECTORS[3] ?? {
    id: 4,
    code: 'IV',
    name: 'Confins Inconnus',
    description: 'Espace profond.',
    minSystem: 61,
    maxSystem: maxSystem,
    minComputer: 5,
    minAstrophysics: 5,
    accentHex: 0xc084fc,
    accentCss: '#c084fc',
  };
}

/** Un secteur est débloqué dès que l'empire atteint Ordinateur OU Astrophysique requis. */
export function isSectorUnlocked(sector: SectorDefinition, research: ResearchLevels): boolean {
  if (sector.minComputer <= 0 && sector.minAstrophysics <= 0) return true;
  return (
    research.computerTechnology >= sector.minComputer ||
    research.astrophysics >= sector.minAstrophysics
  );
}

/** Texte explicite d'état ou de prérequis de déblocage pour l'UI et le HUD 3D. */
export function sectorUnlockHint(sector: SectorDefinition): string {
  if (sector.minComputer <= 0 && sector.minAstrophysics <= 0) return 'Débloqué';
  return `Requis : Ordinateur Niv. ${sector.minComputer} ou Astrophysique Niv. ${sector.minAstrophysics}`;
}

/** Portée tactique visuelle (en systèmes) autour du monde natal selon les capteurs/moteurs. */
export function computePlayerRangeSystems(
  research: ResearchLevels,
  maxSystem = DEFAULT_GALAXY_SYSTEMS,
): number {
  const raw = 22 + research.computerTechnology * 8 + research.astrophysics * 4;
  return Math.min(Math.max(DEFAULT_GALAXY_SYSTEMS, maxSystem), raw);
}

/** Calcule les temps de trajet réels Sonde / Chasseur / Transporteur depuis la planète active. */
export function estimateQuickEtas(
  cat: Catalog,
  research: ResearchLevels,
  origin: Coord,
  target: Coord,
): QuickEtaSummary {
  const probe = previewFlight(cat, research, origin, target, { espionageProbe: 1 }, 100);
  const fighter = previewFlight(cat, research, origin, target, { lightFighter: 1 }, 100);
  const cargo = previewFlight(cat, research, origin, target, { smallCargo: 1 }, 100);
  return {
    distance: probe.distance,
    probeTravelMs: probe.travelMs,
    probeFuelUnits: Math.max(1, Math.ceil(probe.fuelMilli / 1000)),
    fighterTravelMs: fighter.travelMs,
    cargoTravelMs: cargo.travelMs,
  };
}

/** Profil climatique / économique d'une position orbitale libre (1..15). */
export function colonizeSlotProfile(position: number): ColonizeSlotProfile {
  if (position <= 3) {
    return { label: 'Orbite chaude', bonus: 'Bonus énergie solaire & cristal', tone: 'hot' };
  }
  if (position <= 12) {
    return { label: 'Orbite tempérée', bonus: 'Grands champs constructibles', tone: 'temperate' };
  }
  return { label: 'Orbite froide', bonus: 'Production maximale de deutérium', tone: 'cold' };
}
