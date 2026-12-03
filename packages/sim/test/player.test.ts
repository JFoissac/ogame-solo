import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  createWorld,
  DEFAULT_CONFIG,
  empirePlanets,
  hashWorld,
  Simulation,
  simulate,
  DAY_MS,
} from '../src/index.ts';

function worldWith(humanEmpireId: number | null, ships = 0): ReturnType<typeof createWorld> {
  const world = createWorld(
    { ...DEFAULT_CONFIG, seed: 42, empireCount: 10, humanEmpireId },
    catalog,
  );
  const planet = empirePlanets(world, 0)[0];
  if (planet !== undefined) planet.ships.lightFighter = ships;
  return world;
}

describe('empire joueur', () => {
  it('aucun événement IA planifié pour l’empire joueur', () => {
    const world = worldWith(0);
    const forPlayer = world.queue.filter(
      (event) =>
        (event.kind === 'aiOps' || event.kind === 'aiStrategy' || event.kind === 'aiDiplomacy') &&
        event.empireId === 0,
    );
    expect(forPlayer).toHaveLength(0);
    expect(world.humanEmpireId).toBe(0);
    expect(world.saveVersion).toBe(12);
  });

  it('30 jours sans commande : l’empire joueur ne construit rien, ne recherche rien, n’attaque pas', () => {
    const run = simulate({ seed: 42, days: 30, empires: 10, humanEmpireId: 0, snapshots: false });
    const player = run.world.empires[0];
    expect(player).toBeDefined();
    if (player === undefined) return;
    expect(player.stats.shipsBuilt).toBe(0);
    expect(player.stats.defensesBuilt).toBe(0);
    expect(player.stats.attacksLaunched).toBe(0);
    for (const planet of empirePlanets(run.world, 0)) {
      expect(planet.buildingQueue).toHaveLength(0);
      expect(planet.shipyardQueue).toHaveLength(0);
      expect(planet.buildingQueue).toHaveLength(0);
    }
    expect(Object.values(player.research).every((level) => level === 0)).toBe(true);
    expect(player.researchOrder).toBeNull();
    const playerJournal = run.world.journal.filter(
      (entry) =>
        entry.empireId === 0 && (entry.kind === 'construction' || entry.kind === 'research'),
    );
    expect(playerJournal).toHaveLength(0);
    expect(run.world.stats.aiDecisionErrors).toBe(0);
    // Au moins une IA a bougé (bâtiment, recherche ou vaisseau).
    const aiMoved = run.world.empires.some(
      (empire) =>
        empire.id !== 0 &&
        (empire.stats.shipsBuilt > 0 ||
          Object.values(empire.research).some((level) => level > 0) ||
          empirePlanets(run.world, empire.id).some((planet) =>
            Object.values(planet.buildings).some((level) => level > 3),
          )),
    );
    expect(aiMoved).toBe(true);
  });

  it('le hash dépend de humanEmpireId et un id invalide est refusé', () => {
    const ai = worldWith(null);
    const human = worldWith(0);
    expect(hashWorld(ai)).not.toBe(hashWorld(human));
    expect(() =>
      createWorld({ ...DEFAULT_CONFIG, seed: 1, empireCount: 10, humanEmpireId: 10 }, catalog),
    ).toThrow(/hors bornes/);
    expect(() =>
      createWorld({ ...DEFAULT_CONFIG, seed: 1, empireCount: 10, humanEmpireId: -1 }, catalog),
    ).toThrow(/hors bornes/);
  });

  it('la puissance du joueur est recalculée après settle', () => {
    const empty = worldWith(0, 0);
    new Simulation(empty, catalog).advanceTo(1_000);
    const armed = worldWith(0, 10_000);
    new Simulation(armed, catalog).advanceTo(1_000);
    expect(armed.empires[0]?.lastPower ?? 0).toBeGreaterThan(empty.empires[0]?.lastPower ?? 0);
    expect(armed.empires[0]?.lastPower ?? 0).toBeGreaterThan(0);
    expect(armed.empires[0]?.stats.peakPower ?? 0).toBe(armed.empires[0]?.lastPower ?? 0);
  });

  it('les IA ne reçoivent pas d’ordre pour le joueur même avec un événement hérité', () => {
    const world = worldWith(0);
    // Événement artificiel d'une sauvegarde antérieure.
    world.queue.push({ kind: 'aiOps', empireId: 0, at: 1_000, seq: 999_999 });
    world.nextEventSeq = 1_000_000;
    new Simulation(world, catalog).advanceTo(DAY_MS);
    expect(world.empires[0]?.stats.shipsBuilt).toBe(0);
    expect(world.empires[0]?.stats.attacksLaunched).toBe(0);
    expect(world.empires[0]?.researchOrder).toBeNull();
    expect(
      world.queue.filter(
        (event) => event.kind === 'aiOps' && event.empireId === 0,
      ),
    ).toHaveLength(0);
  });
});
