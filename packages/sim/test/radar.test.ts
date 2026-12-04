import { describe, expect, it } from 'vitest';
import { detectedRaids, isRaidDetected, radarRange, type Fleet } from '../src/index.ts';
import { home, testWorld } from './helpers.ts';

function raid(
  world: ReturnType<typeof testWorld>,
  ownerId: number,
  originId: number,
  targetId: number,
  arriveAt = 1_000,
): Fleet {
  return {
    id: 900,
    ownerId,
    originPlanetId: originId,
    targetPlanetId: targetId,
    targetCoord: world.planets.find((planet) => planet.id === targetId)!.coord,
    mission: 'attack',
    status: 'outbound',
    arriveAt,
  } as unknown as Fleet;
}

describe('radar de détection', () => {
  it('borne la portée entre 0 et 5', () => {
    expect(radarRange(-2)).toBe(0);
    expect(radarRange(0)).toBe(0);
    expect(radarRange(3)).toBe(3);
    expect(radarRange(5)).toBe(5);
    expect(radarRange(9)).toBe(5);
  });

  it('détecte un raid à 3 systèmes au radar 3, pas au radar 2, pas sans radar', () => {
    const world = testWorld(2);
    const target = home(world, 0);
    const origin = home(world, 1);
    target.coord = { galaxy: 1, system: 10, position: 4 };
    origin.coord = { galaxy: 1, system: 7, position: 5 };
    const fleet = raid(world, 1, origin.id, target.id);
    world.fleets.push(fleet);

    target.defenses.radar = 0;
    expect(detectedRaids(world, 0)).toHaveLength(0);
    expect(isRaidDetected(world, fleet)).toBe(false);

    target.defenses.radar = 2;
    expect(detectedRaids(world, 0)).toHaveLength(0);
    expect(isRaidDetected(world, fleet)).toBe(false);

    target.defenses.radar = 3;
    expect(detectedRaids(world, 0)).toHaveLength(1);
    expect(isRaidDetected(world, fleet)).toBe(true);
  });

  it('ne détecte jamais un raid hors galaxie', () => {
    const world = testWorld(2);
    const target = home(world, 0);
    const origin = home(world, 1);
    target.coord = { galaxy: 1, system: 10, position: 4 };
    origin.coord = { galaxy: 2, system: 10, position: 5 };
    target.defenses.radar = 5;

    expect(isRaidDetected(world, raid(world, 1, origin.id, target.id))).toBe(false);
    expect(detectedRaids(world, 0)).toHaveLength(0);
  });

  it('le radar d’une autre planète ne détecte pas le raid', () => {
    const world = testWorld(2);
    const target = home(world, 0);
    const origin = home(world, 1);
    target.coord = { galaxy: 1, system: 10, position: 4 };
    origin.coord = { galaxy: 1, system: 7, position: 5 };
    target.defenses.radar = 0;

    world.planets.push({
      ...JSON.parse(JSON.stringify(target)),
      id: world.nextEntityId,
      coord: { galaxy: 1, system: 40, position: 6 },
      defenses: { ...target.defenses, radar: 5 },
    });
    world.nextEntityId += 1;
    world.fleets.push(raid(world, 1, origin.id, target.id));

    expect(detectedRaids(world, 0)).toHaveLength(0);
  });

  it('conserve le filtre du bandeau et trie par arrivée', () => {
    const world = testWorld(2);
    const target = home(world, 0);
    const origin = home(world, 1);
    target.coord = { galaxy: 1, system: 10, position: 4 };
    origin.coord = { galaxy: 1, system: 9, position: 5 };
    target.defenses.radar = 1;

    world.fleets.push(raid(world, 1, origin.id, target.id, 5_000));
    world.fleets.push(raid(world, 1, origin.id, target.id, 2_000));
    world.fleets.push({
      ...raid(world, 0, target.id, origin.id, 1_000),
      ownerId: 0,
    });
    world.fleets.push({
      ...raid(world, 1, origin.id, target.id, 3_000),
      mission: 'transport',
    });

    const detected = detectedRaids(world, 0);
    expect(detected.map((fleet) => fleet.arriveAt)).toEqual([2_000, 5_000]);
  });
});
