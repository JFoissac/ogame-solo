import type { BuildingId, Catalog, ShipId } from '@ogame/data';
import { buildPirateNest } from './admin.ts';
import { COMBAT_SHIPS } from './ai/combatShips.ts';
import { debrisOf } from './combat.ts';
import { planetCapacity, planetPowerMilli, resourcesAtLeast, subtractResources } from './economy.ts';
import { removeEvents, schedule } from './events.ts';
import { addDebris, findDebrisField } from './flight/debris.ts';
import { launchFleet } from './flight/launch.ts';
import { recordMission } from './flight/reports.ts';
import { buildingCost, totalShips } from './formulas.ts';
import { log } from './journal.ts';
import { accruePlanetWithRetention, grantReward, productionForMinutes, retentionOf } from './retention.ts';
import { deriveRng, mix32, nextInt, nextRange, weightedIndex } from './rng.ts';
import { capitalPlanet } from './rules.ts';
import type {
  Coord,
  GameMs,
  Planet,
  ResourcesMilli,
  World,
  WorldEvent,
  WorldEventDamage,
  WorldEventKind,
  WorldEventOption,
} from './types.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const WORLD_EVENT_MIN_DAY = 2;
export const WORLD_EVENT_PENDING_MAX = 1;
export const WORLD_EVENT_HISTORY_MAX = 20;
export const WORLD_EVENT_TTL_MS = 24 * HOUR;
export const WORLD_EVENT_FIRST_MIN_MS = 6 * HOUR;
export const WORLD_EVENT_FIRST_MAX_MS = 12 * HOUR;
export const WORLD_EVENT_GAP_MIN_MS = 2 * DAY;
export const WORLD_EVENT_GAP_MAX_MS = 5 * DAY;
const PIRATE_NEST_MS = 12 * HOUR;

/** Poids de tirage ; les types sans cible physique sont retirés et le tirage refait. */
export const WORLD_EVENT_WEIGHTS: Readonly<Record<WorldEventKind, number>> = {
  wreck: 18,
  meteorShower: 18,
  pirateNest: 12,
  solarStorm: 10,
  warpRift: 8,
  confederationRaid: 8,
  warSalvage: 8,
  refugees: 12,
  convoy: 12,
  distressCall: 12,
};
const KINDS = Object.keys(WORLD_EVENT_WEIGHTS) as WorldEventKind[];

export const DESTRUCTIBLE_BUILDINGS: readonly BuildingId[] = [
  'metalMine',
  'crystalMine',
  'deuteriumSynthesizer',
  'solarPlant',
  'metalStorage',
  'crystalStorage',
  'deuteriumTank',
  'roboticsFactory',
  'shipyard',
  'researchLab',
];

const TEMPLATES: Record<WorldEventKind, WorldEvent['template']> = {
  wreck: {
    title: 'Épave dérivante',
    description: 'Un cargo éventré dérive sur le site. Ses débris attendent des recycleurs.',
    optionLabels: { recover: 'Fouiller l’épave', leave: 'Laisser filer' },
  },
  pirateNest: {
    title: 'Repaire pirate repéré',
    description: 'Un nid pirate s’est installé sur le site. Il ne restera pas longtemps à découvert.',
    optionLabels: { raid: 'Marquer le nid', ignore: 'Ignorer' },
  },
  refugees: {
    title: 'Réfugiés aux portes',
    description: 'Une colonie en fuite demande asile. Les accueillir coûte des vivres, mais ils apportent leurs archives.',
    optionLabels: { welcome: 'Accueillir les réfugiés', refuse: 'Refuser l’asile' },
  },
  convoy: {
    title: 'Convoi marchand',
    description: 'Un convoi d’un empire voisin traverse le site. Escorté, il largue une part de ses soutes ; pillé, il les perd.',
    optionLabels: { escort: 'Escorter le convoi', plunder: 'Piller le convoi' },
  },
  meteorShower: {
    title: 'Pluie de météores',
    description: 'Un essaim de météores riches en minerai s’est déposé sur le site. Les recycleurs peuvent le collecter.',
    optionLabels: { harvest: 'Analyser les météores', wait: 'Attendre' },
  },
  distressCall: {
    title: 'Appel de détresse',
    description: 'Un vaisseau en panne lance un appel. L’aider demande du carburant ; son équipage saura s’en souvenir.',
    optionLabels: { help: 'Porter secours', ignore: 'Ignorer l’appel' },
  },
  solarStorm: {
    title: 'Tempête solaire',
    description: 'Une éruption a frappé une de nos planètes : vaisseaux au sol détruits, débris en orbite.',
    optionLabels: { secure: 'Sécuriser les débris', leave: 'Laisser aux recycleurs' },
  },
  warpRift: {
    title: 'Faille de distorsion',
    description: 'Une de nos flottes a traversé une faille. Une partie des vaisseaux et de la cargaison est perdue.',
    optionLabels: { secure: 'Sécuriser les débris', leave: 'Laisser aux recycleurs' },
  },
  confederationRaid: {
    title: 'Raid confédéré',
    description: 'Un empire voisin a lancé une flotte d’attaque contre notre planète la plus faible.',
    optionLabels: { brace: 'Tenir la position', evacuate: 'Évacuer vers la lune' },
  },
  warSalvage: {
    title: 'Champ de bataille',
    description: 'Le dernier combat a laissé un champ de débris. Il est encore à récupérer.',
    optionLabels: { inspect: 'Inspecter le site', ignore: 'Ignorer' },
  },
};

const units = (milli: number): number => Math.floor(milli / 1000);

export function worldEventOf(world: World, eventId: string): WorldEvent | undefined {
  return world.worldEvents.find((event) => event.id === eventId);
}

export function pendingWorldEvent(world: World): WorldEvent | undefined {
  return world.worldEvents.find((event) => event.resolvedAtMs === null);
}

/** Tick de file : déclenche le traitement au bon instant, quel que soit le découpage des sauts. */
function scheduleTick(world: World, at: GameMs): void {
  schedule(world, { kind: 'worldEvent' }, Math.max(at, world.nowMs));
}

export function scheduleNextWorldEvent(world: World, fromMs: GameMs = world.nowMs): void {
  if (world.humanEmpireId === null) {
    world.nextWorldEventAtMs = null;
    return;
  }
  const rng = deriveRng(world.seed, 8120, world.nextWorldEventSeq);
  const first = world.worldEvents.length === 0;
  const draw = first
    ? nextRange(rng, WORLD_EVENT_FIRST_MIN_MS, WORLD_EVENT_FIRST_MAX_MS)
    : nextRange(rng, WORLD_EVENT_GAP_MIN_MS, WORLD_EVENT_GAP_MAX_MS);
  world.nextWorldEventAtMs = Math.max(WORLD_EVENT_MIN_DAY * DAY, fromMs) + Math.floor(draw);
  scheduleTick(world, world.nextWorldEventAtMs);
}

/** Non résolus d'abord, puis l'historique du plus récent au plus ancien ; 20 entrées au plus. */
function trimHistory(world: World): void {
  const pending = world.worldEvents.filter((event) => event.resolvedAtMs === null);
  const done = world.worldEvents
    .filter((event) => event.resolvedAtMs !== null)
    .sort((a, b) => (b.resolvedAtMs ?? 0) - (a.resolvedAtMs ?? 0) || b.createdAtMs - a.createdAtMs);
  world.worldEvents = [...pending, ...done].slice(0, WORLD_EVENT_HISTORY_MAX);
}

/** Coordonnée de secteur libre : galaxie 1, système 1..80 tiré, position 8 ou 9 libre. */
function freeSectorCoord(world: World, salt: number): Coord {
  const start = mix32(world.seed, 8122, salt) % 80;
  for (let offset = 0; offset < 80; offset += 1) {
    const system = 1 + ((start + offset) % 80);
    for (const position of [8, 9]) {
      const taken = world.planets.some(
        (planet) => planet.coord.galaxy === 1 && planet.coord.system === system && planet.coord.position === position,
      );
      if (!taken) return { galaxy: 1, system, position };
    }
  }
  throw new Error('événement de monde : aucune coordonnée libre');
}

/** Effet physique appliqué à la création ; null = type sans cible, à retirer du tirage. */
interface Spawned {
  site: Coord;
  options: WorldEventOption[];
  damage?: WorldEventDamage;
  /** true : `event.debris` décrit le dépôt de cet événement. */
  debris?: boolean;
  /** Montant réellement déposé par CET événement (unités), jamais le total du champ. */
  debrisAmount?: { metal: number; crystal: number };
}

interface Ctx {
  world: World;
  cat: Catalog;
  human: number;
  capital: Planet;
  seq: number;
  at: GameMs;
  prod: (minutes: number) => ResourcesMilli;
}

function shipsLostText(lost: Partial<Record<ShipId, number>>): string {
  const parts = Object.entries(lost).map(([id, count]) => `${count} ${id}`);
  return parts.length === 0 ? 'aucun vaisseau' : parts.join(', ');
}

/** Retire `pct` % de chaque type (au moins 1 au total) ; renvoie les pertes. */
function cutShips(ships: Record<ShipId, number>, ids: readonly ShipId[], pct: number): Partial<Record<ShipId, number>> {
  const lost: Partial<Record<ShipId, number>> = {};
  let total = 0;
  for (const id of ids) {
    const count = Math.floor((ships[id] * pct) / 100);
    if (count > 0) {
      lost[id] = count;
      total += count;
    }
  }
  if (total === 0) {
    const first = ids.find((id) => ships[id] > 0);
    if (first !== undefined) lost[first] = 1;
  }
  for (const [id, count] of Object.entries(lost) as [ShipId, number][]) ships[id] -= count;
  return lost;
}

function shipDebris(cat: Catalog, lost: Partial<Record<ShipId, number>>): { metal: number; crystal: number } {
  let metal = 0;
  let crystal = 0;
  for (const [id, count] of Object.entries(lost) as [ShipId, number][]) {
    metal += debrisOf(cat.ships[id].cost.metal) * count;
    crystal += debrisOf(cat.ships[id].cost.crystal) * count;
  }
  return { metal, crystal };
}

/** Retire un niveau d'un bâtiment destructible > 1, hors bâtiment en file ; exemplaire 1 = `buildings`. */
function damageBuilding(ctx: Ctx, planet: Planet, rngSeq: number): WorldEventDamage['building'] {
  const candidates = DESTRUCTIBLE_BUILDINGS.filter(
    (id) =>
      !planet.buildingQueue.some((order) => order.buildingId === id) &&
      (planet.buildings[id] > 1 || (planet.buildingsExtra?.[id] ?? []).some((level) => level > 1)),
  );
  if (candidates.length === 0) return undefined;
  const id = candidates[nextInt(deriveRng(ctx.world.seed, 8125, rngSeq), candidates.length)];
  if (id === undefined) return undefined;
  const extra = planet.buildingsExtra?.[id] ?? [];
  let index = -1;
  for (let i = 0; i < extra.length; i += 1) {
    const level = extra[i] ?? 0;
    if (level > 1 && (index < 0 || level >= (extra[index] ?? 0))) index = i;
  }
  if (index >= 0) {
    const fromLevel = extra[index] ?? 0;
    extra[index] = fromLevel - 1;
    return { id, exemplar: index + 2, fromLevel, toLevel: fromLevel - 1 };
  }
  const fromLevel = planet.buildings[id];
  planet.buildings[id] = fromLevel - 1;
  return { id, exemplar: 1, fromLevel, toLevel: fromLevel - 1 };
}

const SECURE_OPTIONS = (ctx: Ctx): WorldEventOption[] => {
  const cost = ctx.prod(10);
  return [
    { id: 'secure', cost: { metal: units(cost.metal), crystal: units(cost.crystal) } },
    { id: 'leave', isDefault: true },
  ];
};

function spawnKind(ctx: Ctx, kind: WorldEventKind): Spawned | null {
  const { world, cat, human, seq, at, prod } = ctx;
  const free = (): Coord => freeSectorCoord(world, seq);
  switch (kind) {
    case 'wreck':
    case 'meteorShower': {
      const loot = prod(kind === 'wreck' ? 120 : 90);
      const site = free();
      const deposited = { metal: units(loot.metal), crystal: units(loot.crystal) };
      addDebris(world, site, deposited.metal, deposited.crystal);
      const options: WorldEventOption[] =
        kind === 'wreck'
          ? [{ id: 'recover', gain: { fragments: 1 } }, { id: 'leave', isDefault: true }]
          : [{ id: 'harvest', gain: { fragments: 2 } }, { id: 'wait', isDefault: true }];
      return { site, options, debris: true, debrisAmount: deposited };
    }
    case 'pirateNest': {
      const site = free();
      const empire = world.empires[human];
      if (empire === undefined) return null;
      const ids = world.adminEvents.map((item) => Number.parseInt(item.id.slice(4), 10)).filter(Number.isInteger);
      world.adminEvents.push({
        id: `evt-${Math.max(0, ...ids) + 1}`,
        kind: 'sectorPirateNest',
        title: TEMPLATES.pirateNest.title,
        description: TEMPLATES.pirateNest.description,
        startsAtMs: at,
        endsAtMs: at + PIRATE_NEST_MS,
        targetCoord: site,
        journal: false,
        spawned: false,
        nest: buildPirateNest(world, cat, site, empire.research, ctx.capital),
      });
      world.adminEvents.sort((a, b) => a.startsAtMs - b.startsAtMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      return { site, options: [{ id: 'raid' }, { id: 'ignore', isDefault: true }] };
    }
    case 'refugees': {
      const cost = prod(30);
      return {
        site: free(),
        options: [
          { id: 'welcome', cost: { metal: units(cost.metal), crystal: units(cost.crystal) }, gain: { fragments: 2, relics: 1 } },
          { id: 'refuse', isDefault: true },
        ],
      };
    }
    case 'convoy': {
      const others = world.empires.filter((other) => other.id !== human && other.alive);
      const one = prod(60);
      const two = prod(120);
      const third = others[nextInt(deriveRng(world.seed, 8123, seq), Math.max(1, others.length))];
      // Les gains de ressources d'une option sont déposés en débris au site, jamais crédités.
      const escort: WorldEventOption = { id: 'escort', gain: { metal: units(one.metal), crystal: units(one.crystal) }, isDefault: true };
      const plunder: WorldEventOption = { id: 'plunder', gain: { metal: units(two.metal), crystal: units(two.crystal) } };
      if (third !== undefined) {
        escort.relation = { empireId: third.id, delta: 5 };
        plunder.relation = { empireId: third.id, delta: -10 };
      }
      return { site: free(), options: [escort, plunder] };
    }
    case 'distressCall':
      return {
        site: free(),
        options: [
          { id: 'help', cost: { deuterium: units(prod(20).deuterium) }, gain: { relics: 1 } },
          { id: 'ignore', isDefault: true },
        ],
      };
    case 'solarStorm': {
      const planets = world.planets.filter(
        (planet) =>
          planet.ownerId === human &&
          planet.ruined !== true &&
          COMBAT_SHIPS.some((id) => planet.ships[id] > 0),
      );
      const planet = planets[nextInt(deriveRng(world.seed, 8124, seq), Math.max(1, planets.length))];
      if (planet === undefined) return null;
      const ships = { ...planet.ships };
      const lost = cutShips(ships, COMBAT_SHIPS, 20);
      planet.ships = ships;
      const debris = shipDebris(cat, lost);
      const damage: WorldEventDamage = { planetId: planet.id, ships: lost };
      if (nextInt(deriveRng(world.seed, 8126, seq), 2) === 0) {
        const building = damageBuilding(ctx, planet, seq);
        if (building !== undefined) {
          damage.building = building;
          const cost = buildingCost(cat, building.id, building.fromLevel);
          debris.metal += debrisOf(cost.metal);
          debris.crystal += debrisOf(cost.crystal);
        }
      }
      addDebris(world, planet.coord, debris.metal, debris.crystal);
      const stormDeposit = { metal: debris.metal, crystal: debris.crystal };
      const lostBuilding = damage.building === undefined ? '' : `, ${damage.building.id} ${damage.building.fromLevel}→${damage.building.toLevel}`;
      const report = recordMission(world, {
        empireId: human,
        fleetId: 0,
        mission: 'station',
        originPlanetId: planet.id,
        targetCoord: planet.coord,
        outcome: 'partial',
        text: `Tempête solaire sur ${planet.name} : ${shipsLostText(lost)} détruits${lostBuilding}.`,
        shipsLost: lost,
      });
      report.title = TEMPLATES.solarStorm.title;
      return {
        site: { ...planet.coord },
        options: SECURE_OPTIONS(ctx),
        damage,
        debris: true,
        debrisAmount: stormDeposit,
      };
    }
    case 'warpRift': {
      const fleets = world.fleets.filter(
        (fleet) => fleet.ownerId === human && fleet.status === 'outbound' && totalShips(fleet.ships) > 0,
      );
      const fleet = fleets[nextInt(deriveRng(world.seed, 8127, seq), Math.max(1, fleets.length))];
      if (fleet === undefined) return null;
      const before = totalShips(fleet.ships);
      const ships = { ...fleet.ships };
      const ids = Object.keys(ships) as ShipId[];
      const lost = cutShips(ships, ids, 60);
      fleet.ships = ships;
      const after = totalShips(ships);
      const destroyed = (value: number): number => Math.floor((value * (before - after)) / before);
      const gone = { metal: destroyed(fleet.cargo.metal), crystal: destroyed(fleet.cargo.crystal), deuterium: destroyed(fleet.cargo.deuterium) };
      subtractResources(fleet.cargo, gone);
      // Moitié de la cargaison détruite en débris ; le deutérium ne fait pas de débris (perdu).
      const riftDeposit = { metal: Math.floor(gone.metal / 2000), crystal: Math.floor(gone.crystal / 2000) };
      addDebris(world, fleet.targetCoord, riftDeposit.metal, riftDeposit.crystal);
      const damage: WorldEventDamage = { fleetId: fleet.id, ships: lost };
      if (fleet.targetPlanetId !== null) damage.planetId = fleet.targetPlanetId;
      if (after === 0) {
        world.fleets = world.fleets.filter((item) => item.id !== fleet.id);
        removeEvents(world, (event) => (event.kind === 'fleetArrive' || event.kind === 'fleetReturn') && event.fleetId === fleet.id);
      }
      const report = recordMission(world, {
        empireId: human,
        fleetId: fleet.id,
        mission: fleet.mission,
        originPlanetId: fleet.originPlanetId,
        targetCoord: fleet.targetCoord,
        outcome: after === 0 ? 'destroyed' : 'partial',
        text: `Faille de distorsion : ${shipsLostText(lost)} détruits, cargaison perdue ${units(gone.metal)} M / ${units(gone.crystal)} C / ${units(gone.deuterium)} D.`,
        shipsLost: lost,
      });
      report.title = TEMPLATES.warpRift.title;
      return {
        site: { ...fleet.targetCoord },
        options: SECURE_OPTIONS(ctx),
        damage,
        debris: true,
        debrisAmount: riftDeposit,
      };
    }
    case 'confederationRaid': {
      const raiders = world.empires
        .filter((empire) => empire.alive && empire.id !== human)
        .map((empire) =>
          world.planets.find(
            (planet) => planet.ownerId === empire.id && !planet.isMoon && planet.ruined !== true,
          ),
        )
        .filter((planet): planet is Planet => planet !== undefined && COMBAT_SHIPS.some((id) => planet.ships[id] > 0));
      const origin = raiders[nextInt(deriveRng(world.seed, 8128, seq), Math.max(1, raiders.length))];
      const research = world.empires[human]?.research;
      if (origin === undefined || research === undefined) return null;
      let target: Planet | undefined;
      let weakest = Infinity;
      for (const planet of world.planets) {
        if (planet.ownerId !== human || planet.isMoon || planet.ruined === true) continue;
        const power = planetPowerMilli(cat, planet, research);
        if (power < weakest) {
          weakest = power;
          target = planet;
        }
      }
      if (target === undefined) return null;
      const ships: Partial<Record<ShipId, number>> = {};
      for (const id of COMBAT_SHIPS) if (origin.ships[id] > 0) ships[id] = origin.ships[id];
      let fleetId: number;
      try {
        fleetId = launchFleet(world, cat, origin.ownerId, origin.id, { planetId: target.id, coord: target.coord }, 'attack', ships).id;
      } catch {
        return null; // carburant ou slot manquant : tirage de secours
      }
      return {
        site: { ...target.coord },
        options: [{ id: 'brace', isDefault: true }, { id: 'evacuate' }],
        damage: { planetId: target.id, fleetId },
      };
    }
    case 'warSalvage': {
      for (let index = world.combats.length - 1; index >= 0; index -= 1) {
        const combat = world.combats[index];
        if (combat === undefined || combat.at < at - DAY) break;
        if (combat.attackerId !== human && combat.defenderId !== human) continue;
        const planet = world.planets.find((item) => item.id === combat.planetId);
        const field = planet === undefined ? undefined : findDebrisField(world, planet.coord);
        if (planet === undefined || field === undefined || field.metal + field.crystal <= 0) continue;
        return {
          site: { ...planet.coord },
          options: [{ id: 'inspect' }, { id: 'ignore', isDefault: true }],
          damage: { combatId: combat.id },
          debris: true,
          // `warSalvage` ne dépose rien : il rapporte le contenu réel du champ.
          debrisAmount: { metal: field.metal, crystal: field.crystal },
        };
      }
      return null;
    }
  }
}

export function maybeSpawnWorldEvent(world: World, cat: Catalog): boolean {
  const human = world.humanEmpireId;
  if (human === null) return false;
  const empire = world.empires[human];
  if (empire === undefined) return false;
  if (pendingWorldEvent(world) !== undefined) return false;
  if (world.nextWorldEventAtMs === null) scheduleNextWorldEvent(world);
  const at = world.nextWorldEventAtMs;
  if (at === null || world.nowMs < at) return false;
  if (world.nowMs > at) {
    // L'échéance a été manquée (sauvegarde sans son tick de file) : on
    // replanifie au lieu de fabriquer un événement rétroactif, dont les effets
    // (débris, pertes) seraient calculés sur un état plus tardif.
    scheduleNextWorldEvent(world, world.nowMs);
    return false;
  }
  // `world.nowMs === at` : le tick de file a été livré à l'instant exact, donc
  // les effets physiques sont calculés sur l'état de cet instant, quel que soit
  // le découpage des sauts.
  return createWorldEvent(world, cat, at, KINDS) !== null;
}

/** Crée immédiatement un événement d'un type donné (tests, admin) ; null si ce type n'a aucune cible. */
export function spawnWorldEventOfKind(world: World, cat: Catalog, kind: WorldEventKind): WorldEvent | null {
  if (pendingWorldEvent(world) !== undefined) throw new Error('un événement est déjà en attente');
  return createWorldEvent(world, cat, world.nowMs, [kind]);
}

function createWorldEvent(world: World, cat: Catalog, at: GameMs, kinds: readonly WorldEventKind[]): WorldEvent | null {
  const human = world.humanEmpireId;
  const empire = human === null ? undefined : world.empires[human];
  if (human === null || empire === undefined) return null;
  const seq = world.nextWorldEventSeq;
  const capital = capitalPlanet(world, human);
  const ctx: Ctx = {
    world,
    cat,
    human,
    capital,
    seq,
    at,
    prod: (minutes) => productionForMinutes(cat, capital, empire.research, minutes, world.tuning, world.adminEvents, at),
  };
  const rng = deriveRng(world.seed, 8121, seq);
  const pool = [...kinds];
  let kind: WorldEventKind = 'wreck';
  let spawned: Spawned | null = null;
  while (spawned === null && pool.length > 0) {
    const index = weightedIndex(rng, pool.map((item) => WORLD_EVENT_WEIGHTS[item]));
    kind = pool[index] ?? 'wreck';
    spawned = spawnKind(ctx, kind);
    pool.splice(index, 1);
  }
  if (spawned === null) {
    if (kinds.length === 1) return null;
    throw new Error('événement de monde : aucun type applicable');
  }
  const event: WorldEvent = {
    id: `we-${seq}`,
    kind,
    createdAtMs: at,
    expiresAtMs: at + WORLD_EVENT_TTL_MS,
    options: spawned.options,
    template: { ...TEMPLATES[kind], optionLabels: { ...TEMPLATES[kind].optionLabels } },
    resolvedAtMs: null,
    resolvedOptionId: null,
    expired: false,
    site: spawned.site,
  };
  // `debris` décrit ce que CET événement a déposé (delta), jamais le contenu
  // total du champ : un site réutilisé ne doit pas dépendre de son historique.
  if (spawned.debris === true && spawned.debrisAmount !== undefined) {
    event.debris = { metal: spawned.debrisAmount.metal, crystal: spawned.debrisAmount.crystal };
  }
  if (spawned.damage !== undefined) event.damage = spawned.damage;
  world.worldEvents.unshift(event);
  world.nextWorldEventSeq += 1;
  trimHistory(world);
  scheduleNextWorldEvent(world, at);
  scheduleTick(world, event.expiresAtMs);
  log(world, at, 'incident', event.template.title);
  return event;
}

export interface WorldEventCredited {
  metal: number;
  crystal: number;
  deuterium: number;
  relics: number;
  fragments: number;
}

/** Planète qui reçoit les débris sécurisés ; lève avant toute mutation si le site est hors de portée. */
function securePlanet(world: World, event: WorldEvent, human: number): Planet {
  const planet = world.planets.find((item) => item.id === event.damage?.planetId);
  if (planet === undefined || planet.ownerId !== human) throw new Error('site inaccessible');
  return planet;
}

/** Applique coût puis effet d'une option. Lève si le coût n'est pas couvert, sans rien modifier. */
function applyOption(world: World, cat: Catalog, event: WorldEvent, option: WorldEventOption, nowMs: GameMs): WorldEventCredited {
  const credited: WorldEventCredited = { metal: 0, crystal: 0, deuterium: 0, relics: 0, fragments: 0 };
  const human = world.humanEmpireId;
  const empire = human === null ? undefined : world.empires[human];
  const state = retentionOf(world);
  if (human === null || empire === undefined || state === null) throw new Error('événement de monde réservé au joueur');
  const secured = option.id === 'secure' ? securePlanet(world, event, human) : undefined;
  const capital = capitalPlanet(world, human);
  accruePlanetWithRetention(world, cat, capital, empire.research, nowMs);
  const cost: ResourcesMilli = {
    metal: (option.cost?.metal ?? 0) * 1000,
    crystal: (option.cost?.crystal ?? 0) * 1000,
    deuterium: (option.cost?.deuterium ?? 0) * 1000,
  };
  if (!resourcesAtLeast(capital.resources, cost)) throw new Error('coût non couvert');
  subtractResources(capital.resources, cost);

  const gain = option.gain ?? {};
  if ((gain.relics ?? 0) > 0 || (gain.fragments ?? 0) > 0) {
    grantReward(world, cat, state, capital, { relics: gain.relics ?? 0, fragments: gain.fragments ?? 0 });
  }
  credited.relics = gain.relics ?? 0;
  credited.fragments = gain.fragments ?? 0;
  // Épave : 50 % d'objet (DATA-ITEMS §6.1). Le kit de réparation est le seul
  // objet dont la source est l'épave ; tirage déterministe par événement.
  if (event.kind === 'wreck' && option.id === 'recover') {
    const seq = Number.parseInt(event.id.slice(3), 10);
    const roll = nextInt(deriveRng(world.seed, 742, Number.isNaN(seq) ? 0 : seq), 100);
    if (roll < 50) {
      grantReward(world, cat, state, capital, { itemId: 'repairKit', itemCount: 1 });
    }
  }
  // Aucune ressource n'est créditée à la capitale : un gain de ressources devient des débris au site.
  addDebris(world, event.site, gain.metal ?? 0, gain.crystal ?? 0);

  if (secured !== undefined) {
    accruePlanetWithRetention(world, cat, secured, empire.research, nowMs);
    const field = findDebrisField(world, event.site);
    if (field !== undefined) {
      const caps = planetCapacity(cat, secured);
      const take = (amount: number, cap: number, stock: number): number =>
        Math.max(0, Math.min(Math.floor(amount / 2), Math.floor((cap - stock) / 1000)));
      const metal = take(field.metal, caps.metal, secured.resources.metal);
      const crystal = take(field.crystal, caps.crystal, secured.resources.crystal);
      field.metal -= metal;
      field.crystal -= crystal;
      secured.resources.metal += metal * 1000;
      secured.resources.crystal += crystal * 1000;
      credited.metal = metal * 1000;
      credited.crystal = crystal * 1000;
    }
  }
  if (option.id === 'evacuate') {
    const planet = world.planets.find((item) => item.id === event.damage?.planetId);
    const moon =
      planet === undefined
        ? undefined
        : world.planets.find(
            (item) =>
              item.isMoon &&
              item.ownerId === planet.ownerId &&
              item.coord.galaxy === planet.coord.galaxy &&
              item.coord.system === planet.coord.system &&
              item.coord.position === planet.coord.position,
          );
    if (planet !== undefined && moon !== undefined) {
      accruePlanetWithRetention(world, cat, planet, empire.research, nowMs);
      accruePlanetWithRetention(world, cat, moon, empire.research, nowMs);
      const caps = planetCapacity(cat, moon);
      for (const key of ['metal', 'crystal', 'deuterium'] as const) {
        const moved = Math.max(0, Math.min(Math.floor((planet.resources[key] * 20) / 100), caps[key] - moon.resources[key]));
        planet.resources[key] -= moved;
        moon.resources[key] += moved;
      }
    }
  }
  if (option.relation !== undefined) {
    const relation = empire.relations[String(option.relation.empireId)];
    if (relation !== undefined) {
      relation.score = Math.max(-100, Math.min(100, relation.score + option.relation.delta));
      relation.lastChangeAt = nowMs;
    }
  }
  return credited;
}

export function expireWorldEvents(world: World, cat: Catalog): number {
  let count = 0;
  for (const event of world.worldEvents) {
    if (event.resolvedAtMs !== null || event.expiresAtMs > world.nowMs) continue;
    const option = event.options.find((item) => item.isDefault === true);
    if (option !== undefined) applyOption(world, cat, event, option, world.nowMs);
    event.resolvedAtMs = event.expiresAtMs;
    event.resolvedOptionId = option?.id ?? null;
    event.expired = true;
    const label = option === undefined ? '' : ` : ${event.template.optionLabels[option.id] ?? option.id}`;
    log(world, event.expiresAtMs, 'incident', `${event.template.title} — sans réponse${label}`);
    count += 1;
  }
  if (count > 0) trimHistory(world);
  return count;
}

export function resolveWorldEventChoice(
  world: World,
  cat: Catalog,
  eventId: string,
  optionId: string,
  nowMs: GameMs = world.nowMs,
): { ok: true; optionId: string; credited: WorldEventCredited } {
  const event = worldEventOf(world, eventId);
  if (event === undefined) throw new Error('événement inconnu');
  if (event.resolvedAtMs !== null) throw new Error('événement déjà résolu');
  const option = event.options.find((item) => item.id === optionId);
  if (option === undefined) throw new Error('option inconnue');
  const credited = applyOption(world, cat, event, option, nowMs);
  event.resolvedAtMs = nowMs;
  event.resolvedOptionId = option.id;
  event.expired = false;
  trimHistory(world);
  log(world, nowMs, 'incident', `${event.template.title} : ${event.template.optionLabels[option.id] ?? option.id}`);
  return { ok: true, optionId: option.id, credited };
}
