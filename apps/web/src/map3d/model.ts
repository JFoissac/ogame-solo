import { type DefenseId, type ShipId } from '@ogame/data';
import {
  DEFAULT_CONFIG,
  playerObservationForPlanet,
  sumDefenses,
  type Coord,
  type Empire,
  type Fleet,
  type Planet,
  type ResourcesMilli,
  type World,
} from '@ogame/sim';

/**
 * Modèle de présentation de la carte 3D (phase 7, GN-09).
 *
 * Ce module ne contient aucune mutation et aucune règle de jeu : il projette
 * l'état autoritaire du serveur en positions et en libellés. Les positions sont
 * déterministes pour que deux clients affichent la même carte. Le brouillard
 * joueur passe par `playerObservationForPlanet` (B15/D73) et ne lit jamais
 * l'intel des IA.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const GOLDEN = 2.399_963_229_728_653;
export const GALAXY_RADIUS = 300;
export const SYSTEM_ORBIT_BASE = 6;
export const SYSTEM_ORBIT_STEP = 1.9;

export function systemCount(): number {
  return DEFAULT_CONFIG.galaxySystems;
}

/** Centre déterministe d'un système dans la galaxie (disque spiral). */
export function systemCenter(system: number): Vec3 {
  const count = Math.max(1, systemCount());
  const t = (Math.max(1, Math.min(count, system)) - 1) / Math.max(1, count - 1);
  const angle = system * GOLDEN;
  const radius = 18 + GALAXY_RADIUS * Math.sqrt(t);
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(system * 1.7) * 7,
    z: Math.sin(angle) * radius,
  };
}

/** Position orbitale locale d'une planète (position 1–15, lune incluse). */
export function planetOffset(coord: Coord): Vec3 {
  const position = Math.max(1, coord.position);
  const angle = position * GOLDEN + coord.system * 0.37;
  const radius = SYSTEM_ORBIT_BASE + position * SYSTEM_ORBIT_STEP;
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle * 1.3) * (radius * 0.18),
    z: Math.sin(angle) * radius,
  };
}

export function planetPosition(planet: Pick<Planet, 'coord' | 'isMoon'>): Vec3 {
  const center = systemCenter(planet.coord.system);
  const offset = planetOffset(planet.coord);
  // Une lune est une petite sphère décalée de sa planète parente ; le modèle
  // ne stocke pas l'id parent, on décale donc par la position.
  const moonShift = planet.isMoon ? { x: 2.6, y: 0.8, z: 1.8 } : { x: 0, y: 0, z: 0 };
  return {
    x: center.x + offset.x + moonShift.x,
    y: center.y + offset.y + moonShift.y,
    z: center.z + offset.z + moonShift.z,
  };
}

export function coordPosition(coord: Coord): Vec3 {
  return planetPosition({ coord, isMoon: false });
}

function bezier(a: Vec3, b: Vec3, t: number): Vec3 {
  const lift = 24 + Math.min(120, Math.hypot(a.x - b.x, a.z - b.z) * 0.12);
  const control = {
    x: (a.x + b.x) / 2,
    y: Math.max(a.y, b.y) + lift,
    z: (a.z + b.z) / 2,
  };
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * control.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * control.y + t * t * b.y,
    z: u * u * a.z + 2 * u * t * control.z + t * t * b.z,
  };
}

export type FleetPhase = 'outbound' | 'returning' | 'stationed';

export interface FleetView {
  fleet: Fleet;
  phase: FleetPhase;
  progress: number;
  position: Vec3;
  from: Vec3;
  to: Vec3;
  etaMs: number | null;
  originSystem: number;
  targetSystem: number;
}

function planetById(world: World, id: number | null): Planet | undefined {
  if (id === null) return undefined;
  return world.planets.find((planet) => planet.id === id);
}

/**
 * Position interpolée d'une flotte à partir de l'horloge de jeu. `nowMs` est
 * le temps de jeu interpolé (serveur + horloge locale), pas l'horloge murale.
 * Tout dépassement est borné : un retour d'onglet ne projette pas la flotte
 * au-delà de sa destination.
 */
export function fleetView(world: World, fleet: Fleet, nowMs: number): FleetView {
  const origin = planetById(world, fleet.originPlanetId);
  const target = planetById(world, fleet.targetPlanetId);
  const originPos = origin === undefined ? systemCenter(1) : planetPosition(origin);
  const targetPos =
    target === undefined ? coordPosition(fleet.targetCoord) : planetPosition(target);
  const originSystem = origin?.coord.system ?? fleet.targetCoord.system;
  const targetSystem = target?.coord.system ?? fleet.targetCoord.system;

  if (fleet.status === 'stationed') {
    return {
      fleet,
      phase: 'stationed',
      progress: 1,
      position: targetPos,
      from: targetPos,
      to: targetPos,
      etaMs: null,
      originSystem,
      targetSystem,
    };
  }

  if (fleet.status === 'returning') {
    const end = fleet.returnAt ?? fleet.arriveAt;
    // La flotte ne stocke pas l'instant du rappel. On estime le début du
    // retour par la durée du trajet aller : exact pour un retour normal
    // (`end = arriveAt + même durée`), monotone et borné pour un rappel.
    const travel = Math.max(1, fleet.arriveAt - fleet.departAt);
    const start = Math.min(end - 1, end - travel);
    const span = Math.max(1, end - start);
    const raw = (nowMs - start) / span;
    const progress = Math.max(0, Math.min(1, raw));
    return {
      fleet,
      phase: 'returning',
      progress,
      position: bezier(targetPos, originPos, progress),
      from: targetPos,
      to: originPos,
      etaMs: Math.max(0, (fleet.returnAt ?? fleet.arriveAt) - nowMs),
      originSystem,
      targetSystem,
    };
  }

  const span = Math.max(1, fleet.arriveAt - fleet.departAt);
  const raw = (nowMs - fleet.departAt) / span;
  const progress = Math.max(0, Math.min(1, raw));
  return {
    fleet,
    phase: 'outbound',
    progress,
    position: bezier(originPos, targetPos, progress),
    from: originPos,
    to: targetPos,
    etaMs: Math.max(0, fleet.arriveAt - nowMs),
    originSystem,
    targetSystem,
  };
}

export interface SystemNode {
  system: number;
  coord: Coord;
  planets: Planet[];
  inhabited: boolean;
  ownerIds: number[];
  power: number;
  control: { ownerId: number; planets: number }[];
}

/** Systèmes réels du monde : 250 emplacements du modèle, habités ou non. */
export function galaxySystems(world: World): SystemNode[] {
  const bySystem = new Map<number, Planet[]>();
  for (const planet of world.planets) {
    const key = planet.coord.system;
    const list = bySystem.get(key);
    if (list === undefined) bySystem.set(key, [planet]);
    else list.push(planet);
  }
  const result: SystemNode[] = [];
  for (let system = 1; system <= systemCount(); system += 1) {
    const planets = bySystem.get(system) ?? [];
    const counts = new Map<number, number>();
    for (const planet of planets) {
      counts.set(planet.ownerId, (counts.get(planet.ownerId) ?? 0) + 1);
    }
    const ownerIds = [...counts.keys()].sort((a, b) => a - b);
    const control = ownerIds
      .map((ownerId) => ({ ownerId, planets: counts.get(ownerId) ?? 0 }))
      .sort((a, b) => b.planets - a.planets || a.ownerId - b.ownerId);
    // D81/Q47 : la puissance d'un système est la somme des `lastPower`
    // publiques de ses propriétaires, chaque propriétaire compté une fois.
    // Le nombre de planètes ne sert qu'au contrôle (présence), pas à pondérer
    // la puissance.
    const power = ownerIds.reduce(
      (total, ownerId) => total + (world.empires[ownerId]?.lastPower ?? 0),
      0,
    );
    result.push({
      system,
      coord: { galaxy: 1, system, position: 1 },
      planets,
      inhabited: planets.length > 0,
      ownerIds,
      power,
      control,
    });
  }
  return result;
}

export interface Heatmap {
  available: boolean;
  reason?: string;
  /** Puissance publique par système (somme des `lastPower` des propriétaires). */
  power: Map<number, number>;
  /** Contrôle = nombre de planètes par propriétaire (présentation, pas une règle). */
  control: Map<number, { ownerId: number; planets: number }[]>;
}

export function systemHeatmap(world: World): Heatmap {
  const systems = galaxySystems(world);
  const inhabited = systems.filter((system) => system.inhabited);
  if (inhabited.length === 0) {
    return {
      available: false,
      reason: 'Aucune planète habitée : pas de puissance ni de contrôle à cartographier.',
      power: new Map(),
      control: new Map(),
    };
  }
  return {
    available: true,
    power: new Map(inhabited.map((system) => [system.system, system.power])),
    control: new Map(inhabited.map((system) => [system.system, system.control])),
  };
}

export function maxSystemPower(world: World): number {
  let max = 0;
  for (const system of galaxySystems(world)) {
    if (system.power > max) max = system.power;
  }
  return max;
}

/** Puissance en milli-unités → unités de jeu lisibles (432 000 → 432). */
export function powerLabel(milli: number): string {
  return Math.round(milli / 1_000).toLocaleString('fr-FR');
}

/** Phrase du panneau Heatmap, sans jargon interne. */
export function heatmapCaption(maxPowerMilli: number): string {
  return `Puissance publique par système, maximum ${powerLabel(maxPowerMilli)}. Le contrôle affiché est le nombre de planètes par propriétaire.`;
}

/** Couleur stable par empire, lisible sur fond nuit. */
export function empireColor(empireId: number): string {
  const palette = ['#57d7ff', '#ffb347', '#7ee787', '#ff7b9c', '#c792ea', '#f2e06b', '#6ee7d6', '#ff9f6e', '#9db4ff', '#d4a5ff'];
  return palette[empireId % palette.length] ?? '#57d7ff';
}

export type PlanetKnowledgeKind = 'own' | 'observed' | 'unknown';

export interface PlanetKnowledge {
  kind: PlanetKnowledgeKind;
  planet: Planet;
  owner?: Empire;
  ships?: Partial<Record<ShipId, number>>;
  defenses?: Partial<Record<DefenseId, number>>;
  resources?: ResourcesMilli;
  observedAt?: number;
  ageMs?: number;
  label: string;
}

/**
 * Données de panneau pour une planète, strictement filtrées par le brouillard
 * joueur : une planète étrangère jamais sondée n'expose ni flotte, ni défense,
 * ni ressource.
 */
export function planetKnowledge(
  world: World,
  playerEmpireId: number,
  planet: Planet,
  nowMs: number = world.nowMs,
): PlanetKnowledge {
  const owner = world.empires[planet.ownerId];
  if (planet.ownerId === playerEmpireId) {
    return {
      kind: 'own',
      planet,
      owner,
      ships: planet.ships,
      defenses: planet.defenses,
      resources: planet.resources,
      label: 'Vision directe',
    };
  }
  const observation = playerObservationForPlanet(world, playerEmpireId, planet.id, nowMs);
  if (observation === null) {
    return { kind: 'unknown', planet, owner, label: 'Jamais observée' };
  }
  return {
    kind: 'observed',
    planet,
    owner,
    ships: observation.detail.ships,
    defenses: observation.detail.defenses,
    resources: observation.detail.resources,
    observedAt: observation.detail.observedAt,
    ageMs: observation.ageMs,
    label: 'Sonde d’espionnage',
  };
}

/**
 * Nombre de défenses que le joueur peut légitimement afficher : vision directe
 * pour ses propres planètes, capture de la dernière sonde pour une planète
 * étrangère, zéro si elle n'a jamais été observée. Ne lit jamais les défenses
 * vivantes d'une planète étrangère (D74/D81).
 */
export function knownDefenseCount(
  world: World,
  playerEmpireId: number,
  planet: Planet,
  nowMs: number = world.nowMs,
): number {
  const knowledge = planetKnowledge(world, playerEmpireId, planet, nowMs);
  if (knowledge.kind === 'unknown') return 0;
  return sumDefenses(knowledge.defenses ?? {});
}

export interface RelationLink {
  a: number;
  b: number;
  state: string;
  color: string;
}

/** Liens lisibles entre empires à partir des relations du joueur. */
export function relationLinks(world: World, playerEmpireId: number): RelationLink[] {
  const player = world.empires[playerEmpireId];
  if (player === undefined) return [];
  const links: RelationLink[] = [];
  for (const empire of world.empires) {
    if (empire.id === playerEmpireId) continue;
    const relation = player.relations[String(empire.id)];
    if (relation === undefined) continue;
    const color =
      relation.state === 'war'
        ? '#ff6b6b'
        : relation.state === 'alliance'
          ? '#7ee787'
          : relation.state === 'peace'
            ? '#57d7ff'
            : relation.state === 'hostile'
              ? '#ffb347'
              : '#5b6478';
    links.push({ a: playerEmpireId, b: empire.id, state: relation.state, color });
  }
  return links;
}

export interface FleetFilterOptions {
  military: boolean;
  economic: boolean;
  relations: boolean;
  activity: boolean;
}

export function fleetVisible(fleet: Fleet, filters: FleetFilterOptions): boolean {
  if (filters.activity) return true;
  if (filters.military) {
    return fleet.mission === 'attack' || fleet.mission === 'station' || fleet.mission === 'espionage';
  }
  if (filters.economic) {
    return fleet.mission === 'transport' || fleet.mission === 'recycle' || fleet.mission === 'colonize';
  }
  return false;
}
