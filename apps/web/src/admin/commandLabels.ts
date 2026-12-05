import { catalog } from '@ogame/data';

export interface CommandLabel {
  title: string;
  detail: string | null;
}

type Payload = Record<string, unknown>;

const MISSIONS: Record<string, string> = {
  attack: 'Attaque',
  transport: 'Transport',
  colonize: 'Colonisation',
  espionage: 'Espionnage',
  station: 'Stationnement',
  recycle: 'Recyclage',
  expedition: 'Expédition',
};
const DECREES: Record<string, string> = { production: 'production', research: 'recherche', fuel: 'carburant' };
const BOOSTS: Record<string, string> = { research: 'recherche', building: 'construction', shipyard: 'chantier' };

const num = (p: Payload, key: string): number | null => {
  const v = p[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};
const str = (p: Payload, key: string): string | null => {
  const v = p[key];
  return typeof v === 'string' && v !== '' ? v : null;
};
const ref = (p: Payload, key: string): string | null => {
  const v = num(p, key) ?? str(p, key);
  return v === null ? null : `#${v}`;
};

function nameIn(table: object, id: string | null): string | null {
  if (id === null || !Object.hasOwn(table, id)) return id;
  const entry: unknown = (table as Record<string, unknown>)[id];
  if (typeof entry === 'object' && entry !== null && 'name' in entry && typeof entry.name === 'string') return entry.name;
  return id;
}
const unitName = (id: string | null) => (id !== null && Object.hasOwn(catalog.ships, id) ? nameIn(catalog.ships, id) : nameIn(catalog.defenses, id));
const planet = (p: Payload) => {
  const id = num(p, 'planetId');
  return id === null ? null : `planète #${id}`;
};
const join = (...parts: (string | null)[]): string | null => {
  const kept = parts.filter((part): part is string => part !== null);
  return kept.length === 0 ? null : kept.join(' · ');
};
const empire = (p: Payload) => {
  const id = num(p, 'targetEmpireId');
  return id === null ? null : `empire #${id}`;
};
const times = (count: number | null, name: string | null) => (name === null ? null : count === null ? name : `${count} × ${name}`);

function coord(p: Payload): string | null {
  const target = p.target;
  if (typeof target !== 'object' || target === null || !('coord' in target)) return null;
  const c = target.coord;
  if (typeof c !== 'object' || c === null) return null;
  const g = num(c as Payload, 'galaxy');
  const s = num(c as Payload, 'system');
  const pos = num(c as Payload, 'position');
  return g === null || s === null || pos === null ? null : `${g}:${s}:${pos}`;
}

const LABELS: Record<string, [string, (p: Payload) => string | null]> = {
  selectPlanet: ['Sélection de planète', planet],
  enqueueBuilding: [
    'Construction',
    (p) => join(nameIn(catalog.buildings, str(p, 'buildingId')), planet(p), p.assist === true ? 'assisté' : null),
  ],
  copyBuilding: ['Copie d’exemplaire', (p) => times(num(p, 'count'), nameIn(catalog.buildings, str(p, 'buildingId')))],
  modernizeBuilding: ['Modernisation d’exemplaire', (p) => nameIn(catalog.buildings, str(p, 'buildingId'))],
  cancelBuilding: ['Annulation de construction', (p) => (ref(p, 'orderId') === null ? null : `ordre ${ref(p, 'orderId')}`)],
  queueBuildingPreorder: ['Pré-commande de construction', (p) => nameIn(catalog.buildings, str(p, 'buildingId'))],
  cancelBuildingPreorder: ['Annulation de pré-commande', (p) => ref(p, 'preorderId')],
  enqueueResearch: ['Recherche', (p) => nameIn(catalog.research, str(p, 'researchId'))],
  cancelResearch: ['Annulation de recherche', () => null],
  queueResearch: ['Recherche en file', (p) => nameIn(catalog.research, str(p, 'researchId'))],
  cancelQueuedResearch: ['Annulation de recherche en file', (p) => ref(p, 'queueId')],
  moveQueuedResearch: [
    'Réordonnancement de recherche',
    (p) => join(ref(p, 'queueId'), p.direction === -1 ? '↑' : p.direction === 1 ? '↓' : null),
  ],
  accelerate: ['Accélération', (p) => join(BOOSTS[str(p, 'target') ?? ''] ?? str(p, 'target'), planet(p))],
  enqueueUnit: ['Chantier naval', (p) => times(num(p, 'count'), unitName(str(p, 'unitId')))],
  cancelUnit: ['Annulation de chantier', (p) => (ref(p, 'orderId') === null ? null : `ordre ${ref(p, 'orderId')}`)],
  launchFleet: ['Lancement de flotte', (p) => join(MISSIONS[str(p, 'mission') ?? ''] ?? str(p, 'mission'), coord(p))],
  recallFleet: ['Rappel de flotte', (p) => ref(p, 'fleetId')],
  phalanxScan: ['Scan phalange', (p) => (num(p, 'system') === null ? null : `système ${num(p, 'system')}`)],
  jumpGate: [
    'Saut par porte spatiale',
    (p) => (num(p, 'fromMoonId') === null || num(p, 'toMoonId') === null ? null : `lune ${num(p, 'fromMoonId')} → ${num(p, 'toMoonId')}`),
  ],
  declareWar: ['Déclaration de guerre', empire],
  proposePeace: ['Proposition de paix', empire],
  proposeAlliance: ['Proposition d’alliance', empire],
  respondProposal: [
    'Réponse à une proposition',
    (p) => join(p.accept === true ? 'acceptée' : p.accept === false ? 'refusée' : null, empire(p)),
  ],
  claimDailyGift: ['Réclamation de cadeau quotidien', () => null],
  claimOrder: ['Réclamation d’ordre', (p) => ref(p, 'orderId')],
  replaceOrders: ['Remplacement des ordres', () => null],
  chooseDecree: ['Choix de décret', (p) => DECREES[str(p, 'buff') ?? ''] ?? str(p, 'buff')],
  claimReturnPack: ['Réclamation du pack de retour', () => null],
  claimEvent: ['Réclamation d’événement', () => null],
  raidPirateNest: ['Raid de nid pirate', planet],
  claimAdminGift: ['Réclamation de cadeau admin', (p) => str(p, 'giftId')],
  useItem: ['Utilisation d’objet', (p) => nameIn(catalog.items, str(p, 'itemId'))],
  forgeRelic: ['Forge de relique', (p) => str(p, 'recipe')],
  resolveWorldEvent: ['Résolution d’événement', (p) => join(str(p, 'eventId'), str(p, 'optionId'))],
};

/** Libellé lisible d'une commande journalisée ; ne lève jamais. */
export function commandLabel(type: string | null, payload: unknown): CommandLabel {
  const entry = type !== null && Object.hasOwn(LABELS, type) ? LABELS[type] : undefined;
  if (entry === undefined) return { title: 'Commande', detail: null };
  if (typeof payload !== 'object' || payload === null) return { title: 'Commande', detail: null };
  try {
    return { title: entry[0], detail: entry[1](payload as Payload) };
  } catch {
    return { title: entry[0], detail: null };
  }
}
