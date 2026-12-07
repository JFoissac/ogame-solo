import type { Mission } from '@ogame/sim';
import type { ShipId } from '@ogame/data';

export interface FleetDraft {
  mission: Mission;
  targetId: number | null;
  coords: { galaxy: number; system: number; position: number };
  debrisTarget: string;
  ships: Partial<Record<ShipId, number>>;
  speed: number;
  cargoUnits: { metal: number; crystal: number; deuterium: number };
}

export interface SavedFleetTemplate {
  mission: Mission;
  ships: Partial<Record<ShipId, number>>;
  speed: number;
  cargoUnits: { metal: number; crystal: number; deuterium: number };
}

const DRAFT_PREFIX = 'hs-fleet-draft-v1';
const TEMPLATE_PREFIX = 'hs-fleet-template-v1';
export const TEMPLATE_SLOTS = 3;

const MISSIONS: readonly Mission[] = [
  'transport',
  'attack',
  'espionage',
  'station',
  'colonize',
  'recycle',
  'expedition',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseShips(value: unknown): Partial<Record<ShipId, number>> {
  const result: Partial<Record<ShipId, number>> = {};
  if (!isRecord(value)) return result;
  for (const [id, count] of Object.entries(value)) {
    if (typeof count === 'number' && Number.isInteger(count) && count > 0) {
      result[id as ShipId] = count;
    }
  }
  return result;
}

function parseCargo(value: unknown): { metal: number; crystal: number; deuterium: number } {
  if (!isRecord(value)) return { metal: 0, crystal: 0, deuterium: 0 };
  return {
    metal: Math.max(0, numberOr(value['metal'], 0)),
    crystal: Math.max(0, numberOr(value['crystal'], 0)),
    deuterium: Math.max(0, numberOr(value['deuterium'], 0)),
  };
}

function parseMission(value: unknown): Mission {
  return typeof value === 'string' && (MISSIONS as readonly string[]).includes(value)
    ? (value as Mission)
    : 'attack';
}

function parseCoords(value: unknown): { galaxy: number; system: number; position: number } {
  if (!isRecord(value)) return { galaxy: 1, system: 1, position: 4 };
  return {
    galaxy: Math.max(1, numberOr(value['galaxy'], 1)),
    system: Math.min(250, Math.max(1, numberOr(value['system'], 1))),
    position: Math.min(16, Math.max(1, numberOr(value['position'], 4))),
  };
}

export function loadFleetDraft(seed: number, empireId: number): FleetDraft | null {
  try {
    const raw = sessionStorage.getItem(`${DRAFT_PREFIX}-${seed}-${empireId}`);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    return {
      mission: parseMission(parsed['mission']),
      targetId:
        typeof parsed['targetId'] === 'number' && Number.isInteger(parsed['targetId'])
          ? parsed['targetId']
          : null,
      coords: parseCoords(parsed['coords']),
      debrisTarget: typeof parsed['debrisTarget'] === 'string' ? parsed['debrisTarget'] : '',
      ships: parseShips(parsed['ships']),
      speed: Math.min(100, Math.max(10, numberOr(parsed['speed'], 100))),
      cargoUnits: parseCargo(parsed['cargoUnits']),
    };
  } catch {
    return null;
  }
}

export function saveFleetDraft(seed: number, empireId: number, draft: FleetDraft): void {
  try {
    sessionStorage.setItem(`${DRAFT_PREFIX}-${seed}-${empireId}`, JSON.stringify(draft));
  } catch {
    /* stockage indisponible : la composition reste en mémoire */
  }
}

export function clearFleetDraft(seed: number, empireId: number): void {
  try {
    sessionStorage.removeItem(`${DRAFT_PREFIX}-${seed}-${empireId}`);
  } catch {
    /* stockage indisponible */
  }
}

function parseTemplate(value: unknown): SavedFleetTemplate | null {
  if (!isRecord(value)) return null;
  return {
    mission: parseMission(value['mission']),
    ships: parseShips(value['ships']),
    speed: Math.min(100, Math.max(10, numberOr(value['speed'], 100))),
    cargoUnits: parseCargo(value['cargoUnits']),
  };
}

export function loadFleetTemplates(
  seed: number,
  empireId: number,
): (SavedFleetTemplate | null)[] {
  const slots: (SavedFleetTemplate | null)[] = Array.from(
    { length: TEMPLATE_SLOTS },
    () => null,
  );
  try {
    const raw = localStorage.getItem(`${TEMPLATE_PREFIX}-${seed}-${empireId}`);
    if (raw === null) return slots;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return slots;
    for (let index = 0; index < TEMPLATE_SLOTS; index += 1) {
      slots[index] = parseTemplate(parsed[index]);
    }
  } catch {
    /* stockage indisponible : emplacements vides */
  }
  return slots;
}

export function saveFleetTemplate(
  seed: number,
  empireId: number,
  slot: number,
  template: SavedFleetTemplate,
): void {
  const slots = loadFleetTemplates(seed, empireId);
  if (slot < 0 || slot >= TEMPLATE_SLOTS) return;
  slots[slot] = template;
  try {
    localStorage.setItem(`${TEMPLATE_PREFIX}-${seed}-${empireId}`, JSON.stringify(slots));
  } catch {
    /* stockage indisponible */
  }
}

export function deleteFleetTemplate(seed: number, empireId: number, slot: number): void {
  const slots = loadFleetTemplates(seed, empireId);
  if (slot < 0 || slot >= TEMPLATE_SLOTS) return;
  slots[slot] = null;
  try {
    localStorage.setItem(`${TEMPLATE_PREFIX}-${seed}-${empireId}`, JSON.stringify(slots));
  } catch {
    /* stockage indisponible */
  }
}
