import type { Catalog, DefenseId, ShipId } from '@ogame/data';
import type { Empire, ResearchLevels, ShipCounts } from '../types.ts';

/**
 * Puissance d'une flotte, même formule que les planètes (DATA-ITEMS §7.2),
 * en milli-unités entières.
 */
export function fleetPowerMilli(
  cat: Catalog,
  ships: Partial<Record<ShipId, number>>,
  research: ResearchLevels,
): number {
  const weapons = research.weaponsTechnology;
  const shielding = research.shieldingTechnology;
  const armour = research.armourTechnology;
  let total = 0n;
  for (const [id, count] of Object.entries(ships) as [ShipId, number][]) {
    if (count === undefined || count <= 0) continue;
    const def = cat.ships[id];
    const attackMilli = BigInt(Math.round(def.attack * 100)) * BigInt(10 + weapons);
    const shieldMilli = BigInt(Math.round(def.shield * 100)) * BigInt(10 + shielding);
    const hullMilli = BigInt(def.structure) * BigInt(10 + armour) * 10n;
    total += (attackMilli + (6n * shieldMilli) / 10n + (4n * hullMilli) / 10n) * BigInt(count);
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('fleetPowerMilli: dépassement');
  return Number(total);
}

export function defenseValueMilli(
  cat: Catalog,
  defenses: Partial<Record<DefenseId, number>>,
  research: ResearchLevels,
): number {
  let total = 0n;
  for (const [id, count] of Object.entries(defenses) as [DefenseId, number][]) {
    if (count === undefined || count <= 0) continue;
    const def = cat.defenses[id];
    const attackMilli = BigInt(Math.round(def.attack * 100)) * BigInt(10 + research.weaponsTechnology);
    const shieldMilli = BigInt(Math.round(def.shield * 100)) * BigInt(10 + research.shieldingTechnology);
    const hullMilli = BigInt(def.structure) * BigInt(10 + research.armourTechnology) * 10n;
    total += (attackMilli + (6n * shieldMilli) / 10n + (4n * hullMilli) / 10n) * BigInt(count);
  }
  return Number(total);
}

export function shipCountsEmpty(ships: ShipCounts): boolean {
  for (const count of Object.values(ships)) if (count > 0) return false;
  return true;
}

/** Score militaire total d'un empire (planètes + flottes en vol). */
export function empirePowerMilli(
  cat: Catalog,
  empire: Empire,
  world: { planets: { ownerId: number; ships: ShipCounts; defenses: Record<string, number>; ruined?: boolean }[]; fleets: { ownerId: number; ships: ShipCounts }[] },
): number {
  let total = 0n;
  for (const planet of world.planets) {
    if (planet.ownerId !== empire.id || planet.ruined === true) continue;
    total += BigInt(fleetPowerMilli(cat, planet.ships, empire.research));
    total += BigInt(defenseValueMilli(cat, planet.defenses, empire.research));
  }
  for (const fleet of world.fleets) {
    if (fleet.ownerId !== empire.id) continue;
    total += BigInt(fleetPowerMilli(cat, fleet.ships, empire.research));
  }
  return Number(total);
}
