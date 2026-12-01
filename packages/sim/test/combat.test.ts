import { shouldRollExplosion } from '../src/combat.ts';
import { describe, expect, it } from 'vitest';
import type { DefenseId, ShipId } from '@ogame/data';
import { catalog, DEFENSE_IDS, RESEARCH_IDS, SHIP_IDS } from '@ogame/data';
import type { CombatResult } from '../src/combat.ts';
import { resolveCombat } from '../src/combat.ts';
import type { RngState } from '../src/rng.ts';
import { createRng, nextInt } from '../src/rng.ts';
import type { DefenseCounts, ResearchLevels, ShipCounts } from '../src/types.ts';

interface CombatSetup {
  attacker: Partial<Record<ShipId, number>>;
  defender?: Partial<Record<ShipId, number>>;
  defenses?: Partial<Record<DefenseId, number>>;
  seed?: number;
  attackerResearch?: Partial<ResearchLevels>;
  defenderResearch?: Partial<ResearchLevels>;
  defenseReconstruction?: boolean;
}

function ships(counts: Partial<Record<ShipId, number>> = {}): ShipCounts {
  const out = {} as ShipCounts;
  for (const id of SHIP_IDS) out[id] = counts[id] ?? 0;
  return out;
}

function defenses(counts: Partial<Record<DefenseId, number>> = {}): DefenseCounts {
  const out = {} as DefenseCounts;
  for (const id of DEFENSE_IDS) out[id] = counts[id] ?? 0;
  return out;
}

function research(levels: Partial<ResearchLevels> = {}): ResearchLevels {
  const out = {} as ResearchLevels;
  for (const id of RESEARCH_IDS) out[id] = levels[id] ?? 0;
  return out;
}

function fight(setup: CombatSetup): CombatResult {
  const options =
    setup.defenseReconstruction === undefined
      ? undefined
      : { defenseReconstruction: setup.defenseReconstruction };
  return resolveCombat(
    catalog,
    { ships: ships(setup.attacker), research: research(setup.attackerResearch) },
    {
      ships: ships(setup.defender),
      defenses: defenses(setup.defenses),
      research: research(setup.defenderResearch),
    },
    createRng(setup.seed ?? 1),
    options,
  );
}

function totalShips(counts: ShipCounts): number {
  let total = 0;
  for (const id of SHIP_IDS) total += counts[id];
  return total;
}

function totalDefenses(counts: DefenseCounts): number {
  let total = 0;
  for (const id of DEFENSE_IDS) total += counts[id];
  return total;
}

function nonZero(counts: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, value] of Object.entries(counts)) {
    if (value > 0) out[id] = value;
  }
  return out;
}

/** Violations d'invariants d'un résultat, vide si tout est cohérent. */
function violations(
  result: CombatResult,
  attacker: ShipCounts,
  defenderShips: ShipCounts,
  defenderDefenses: DefenseCounts,
): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, message: string): void => {
    if (!ok) problems.push(message);
  };

  check(
    result.winner === 'attacker' || result.winner === 'defender' || result.winner === 'draw',
    `vainqueur invalide : ${String(result.winner)}`,
  );
  check(
    Number.isInteger(result.rounds) && result.rounds >= 0 && result.rounds <= 6,
    `rounds hors bornes : ${result.rounds}`,
  );
  check(
    Number.isInteger(result.shots) && result.shots >= 0,
    `tirs invalides : ${result.shots}`,
  );
  check(
    Number.isInteger(result.debris.metal) && result.debris.metal >= 0,
    `débris métal invalides : ${result.debris.metal}`,
  );
  check(
    Number.isInteger(result.debris.crystal) && result.debris.crystal >= 0,
    `débris cristal invalides : ${result.debris.crystal}`,
  );
  check(
    Number.isInteger(result.lossValue.attacker) && result.lossValue.attacker >= 0,
    `valeur de perte attaquant invalide : ${result.lossValue.attacker}`,
  );
  check(
    Number.isInteger(result.lossValue.defender) && result.lossValue.defender >= 0,
    `valeur de perte défenseur invalide : ${result.lossValue.defender}`,
  );

  for (const id of SHIP_IDS) {
    const surv = result.attackerSurvivors[id];
    const lost = result.attackerShipsLost[id];
    check(
      Number.isInteger(surv) && surv >= 0 && surv <= attacker[id],
      `survivants attaquant ${id} : ${surv} / ${attacker[id]}`,
    );
    check(
      Number.isInteger(lost) && lost >= 0 && lost === attacker[id] - surv,
      `pertes attaquant ${id} : ${lost}`,
    );

    const defSurv = result.defenderShipSurvivors[id];
    const defLost = result.defenderShipsLost[id];
    check(
      Number.isInteger(defSurv) && defSurv >= 0 && defSurv <= defenderShips[id],
      `survivants défenseur ${id} : ${defSurv} / ${defenderShips[id]}`,
    );
    check(
      Number.isInteger(defLost) && defLost >= 0 && defLost === defenderShips[id] - defSurv,
      `pertes défenseur ${id} : ${defLost}`,
    );
  }

  for (const id of DEFENSE_IDS) {
    const surv = result.defenderDefenseSurvivors[id];
    const lost = result.defenderDefensesLost[id];
    const rebuilt = result.defensesRebuilt[id];
    check(
      Number.isInteger(surv) && surv >= 0 && surv <= defenderDefenses[id],
      `survivants défense ${id} : ${surv} / ${defenderDefenses[id]}`,
    );
    check(Number.isInteger(lost) && lost >= 0, `défenses perdues ${id} : ${lost}`);
    check(Number.isInteger(rebuilt) && rebuilt >= 0 && rebuilt <= surv, `reconstruites ${id} : ${rebuilt}`);
    check(surv + lost === defenderDefenses[id], `bilan défense ${id} : ${surv} + ${lost}`);
  }

  if (result.winner === 'defender') {
    check(totalShips(result.attackerSurvivors) === 0, 'défenseur vainqueur avec des vaisseaux attaquants vivants');
  }
  if (result.winner === 'attacker') {
    check(totalShips(result.defenderShipSurvivors) === 0, 'attaquant vainqueur avec des vaisseaux défenseurs vivants');
    for (const id of DEFENSE_IDS) {
      check(
        result.defenderDefenseSurvivors[id] === result.defensesRebuilt[id],
        `attaquant vainqueur avec la défense ${id} encore debout`,
      );
    }
  }

  return problems;
}

function randomShips(rng: RngState): ShipCounts {
  const out = ships();
  const kinds = 1 + nextInt(rng, 4);
  for (let i = 0; i < kinds; i += 1) {
    const id = SHIP_IDS[nextInt(rng, SHIP_IDS.length)];
    if (id === undefined) continue;
    out[id] += nextInt(rng, 25);
  }
  return out;
}

function randomDefenses(rng: RngState): DefenseCounts {
  const out = defenses();
  const kinds = nextInt(rng, 4);
  for (let i = 0; i < kinds; i += 1) {
    const id = DEFENSE_IDS[nextInt(rng, DEFENSE_IDS.length)];
    if (id === undefined) continue;
    out[id] += nextInt(rng, 25);
  }
  return out;
}

describe('resolveCombat — invariants', () => {
  it('tient sur 2 000 combats aléatoires', () => {
    const gen = createRng(0xc0ffee);
    const problems: string[] = [];

    for (let i = 0; i < 10_000; i += 1) {
      const attacker = randomShips(gen);
      const defenderShips = randomShips(gen);
      const defenderDefenses = randomDefenses(gen);
      // Au moins une unité de chaque côté, sinon le combat est trivial.
      attacker.lightFighter += 1;
      defenderDefenses.rocketLauncher += 1;
      const attackerResearch = research({
        weaponsTechnology: nextInt(gen, 15),
        shieldingTechnology: nextInt(gen, 15),
        armourTechnology: nextInt(gen, 15),
      });
      const defenderResearch = research({
        weaponsTechnology: nextInt(gen, 15),
        shieldingTechnology: nextInt(gen, 15),
        armourTechnology: nextInt(gen, 15),
      });

      const result = resolveCombat(
        catalog,
        { ships: attacker, research: attackerResearch },
        { ships: defenderShips, defenses: defenderDefenses, research: defenderResearch },
        createRng(0x5eed + i),
      );

      const found = violations(result, attacker, defenderShips, defenderDefenses);
      if (found.length > 0) problems.push(`combat ${i} : ${found.join(' ; ')}`);
    }

    expect(problems).toEqual([]);
  });
});

describe('resolveCombat — déterminisme', () => {
  it('donne un résultat profondément égal pour un rng recréé à l’identique', () => {
    const attacker = ships({ lightFighter: 40, cruiser: 6, battleship: 2 });
    const defenderShips = ships({ heavyFighter: 12, cruiser: 3 });
    const defenderDefenses = defenses({ rocketLauncher: 25, heavyLaser: 6, smallShieldDome: 1 });
    const attackerResearch = research({ weaponsTechnology: 4, shieldingTechnology: 3, armourTechnology: 5 });
    const defenderResearch = research({ weaponsTechnology: 2, shieldingTechnology: 6, armourTechnology: 1 });

    const first = createRng(0xabcdef);
    const second = createRng(0xabcdef);
    const a = resolveCombat(
      catalog,
      { ships: attacker, research: attackerResearch },
      { ships: defenderShips, defenses: defenderDefenses, research: defenderResearch },
      first,
    );
    const b = resolveCombat(
      catalog,
      { ships: attacker, research: attackerResearch },
      { ships: defenderShips, defenses: defenderDefenses, research: defenderResearch },
      second,
    );

    expect(a).toEqual(b);
    expect(first.s).toBe(second.s);
  });

  it('ne mute aucune entrée', () => {
    const attacker = Object.freeze(ships({ cruiser: 3 }));
    const defenderShips = Object.freeze(ships({ lightFighter: 20 }));
    const defenderDefenses = Object.freeze(defenses({ rocketLauncher: 5, heavyLaser: 2 }));
    const attackerResearch = Object.freeze(research({ weaponsTechnology: 3 }));
    const defenderResearch = Object.freeze(research({ armourTechnology: 2 }));
    const snapshot = JSON.stringify([
      attacker,
      defenderShips,
      defenderDefenses,
      attackerResearch,
      defenderResearch,
    ]);

    resolveCombat(
      catalog,
      { ships: attacker, research: attackerResearch },
      { ships: defenderShips, defenses: defenderDefenses, research: defenderResearch },
      createRng(7),
    );

    expect(
      JSON.stringify([attacker, defenderShips, defenderDefenses, attackerResearch, defenderResearch]),
    ).toBe(snapshot);
  });
});

describe('resolveCombat — cas ciblés', () => {
  it('1 croiseur vs 2 lance-missiles + 1 laser lourd (cas du doc)', () => {
    // Coque : croiseur 2 700 000, lance-missiles 200 000, laser lourd 800 000.
    // Un tir de croiseur (400 000) tue un lance-missiles et laisse 300 000 au
    // laser lourd ; le laser lourd riposte à 250 000 par round.
    const result = fight({
      attacker: { cruiser: 1 },
      defenses: { rocketLauncher: 2, heavyLaser: 1 },
      seed: 1,
    });

    expect(result.winner).toBe('attacker');
    expect(result.rounds).toBe(3);
    expect(result.shots).toBe(11);
    expect(nonZero(result.attackerShipsLost)).toEqual({});
    expect(nonZero(result.attackerSurvivors)).toEqual({ cruiser: 1 });
    expect(nonZero(result.defenderShipSurvivors)).toEqual({});
    // Deux lance-missiles et le laser lourd détruits, un lance-missiles et le
    // laser lourd reconstruits : une seule défense reste perdue.
    expect(nonZero(result.defensesRebuilt)).toEqual({ rocketLauncher: 1, heavyLaser: 1 });
    expect(nonZero(result.defenderDefensesLost)).toEqual({ rocketLauncher: 1 });
    expect(nonZero(result.defenderDefenseSurvivors)).toEqual({ rocketLauncher: 1, heavyLaser: 1 });
    expect(result.lossValue).toEqual({ attacker: 0, defender: 12_000 });
    expect(result.debris).toEqual({ metal: 0, crystal: 0 });
  });

  it('1 chasseur léger vs 1 laser lourd : le bouclier absorbe, aucune perte de coque', () => {
    // Chasseur léger : 50 000 d'attaque ; laser lourd : 100 000 de bouclier.
    // Chaque tir est absorbé par le bouclier (remis à fond à chaque round) :
    // le laser lourd n'est jamais détruit et ne laisse aucun débris.
    const result = fight({
      attacker: { lightFighter: 1 },
      defenses: { heavyLaser: 1 },
      seed: 42,
    });

    expect(result.winner).toBe('defender');
    expect(result.rounds).toBe(2);
    expect(nonZero(result.defenderDefensesLost)).toEqual({});
    expect(nonZero(result.defensesRebuilt)).toEqual({});
    expect(nonZero(result.defenderDefenseSurvivors)).toEqual({ heavyLaser: 1 });
    expect(nonZero(result.attackerShipsLost)).toEqual({ lightFighter: 1 });
    expect(result.debris).toEqual({ metal: 900, crystal: 300 });
    expect(result.lossValue).toEqual({ attacker: 4_000, defender: 0 });
  });

  it('ricochet pur : 100 chasseurs légers vs 1 grand dôme, zéro dégât', () => {
    // 50 000 d'attaque < 1 % du bouclier du dôme (10 000 000) : ricochet.
    // Le dôme (attaque 1) ricoche aussi sur les chasseurs : match nul intact.
    const result = fight({
      attacker: { lightFighter: 100 },
      defenses: { largeShieldDome: 1 },
      seed: 1,
    });

    expect(result.winner).toBe('draw');
    expect(result.rounds).toBe(6);
    expect(result.shots).toBe(606);
    expect(totalShips(result.attackerSurvivors)).toBe(100);
    expect(totalDefenses(result.defenderDefenseSurvivors)).toBe(1);
    expect(result.debris).toEqual({ metal: 0, crystal: 0 });
    expect(result.lossValue).toEqual({ attacker: 0, defender: 0 });
  });

  it('croiseur vs 10 chasseurs légers : les tirs rapides multiplient les tirs', () => {
    const result = fight({
      attacker: { cruiser: 1 },
      defender: { lightFighter: 10 },
      seed: 42,
    });

    // 11 unités au départ : sans tir rapide il y aurait au plus 11 tirs au
    // premier round. Le croiseur (RF 6) enchaîne et dépasse ce total.
    expect(result.shots).toBeGreaterThan(11);
    expect(result.winner).toBe('attacker');
    expect(nonZero(result.defenderShipsLost)).toEqual({ lightFighter: 10 });
    expect(result.debris).toEqual({ metal: 9_000, crystal: 3_000 });
  });

  it('reconstruit 70 % des défenses détruites, et rien si l’option est coupée', () => {
    const withRebuild = fight({
      attacker: { deathstar: 1 },
      defenses: { rocketLauncher: 100 },
      seed: 42,
    });
    const without = fight({
      attacker: { deathstar: 1 },
      defenses: { rocketLauncher: 100 },
      seed: 42,
      defenseReconstruction: false,
    });

    expect(withRebuild.winner).toBe('attacker');
    expect(withRebuild.rounds).toBe(1);
    expect(withRebuild.shots).toBe(200);
    // Les 100 lance-missiles sont détruits ; une partie est reconstruite.
    expect(withRebuild.defenderDefenseSurvivors.rocketLauncher).toBe(68);
    expect(withRebuild.defensesRebuilt.rocketLauncher).toBe(68);
    expect(withRebuild.defenderDefensesLost.rocketLauncher).toBe(32);
    expect(withRebuild.defensesRebuilt.rocketLauncher).toBeGreaterThan(0);
    expect(withRebuild.defenderDefenseSurvivors.rocketLauncher).toBeLessThanOrEqual(100);
    expect(
      withRebuild.defenderDefenseSurvivors.rocketLauncher +
        withRebuild.defenderDefensesLost.rocketLauncher,
    ).toBe(100);

    expect(without.rounds).toBe(withRebuild.rounds);
    expect(without.shots).toBe(withRebuild.shots);
    expect(nonZero(without.defensesRebuilt)).toEqual({});
    expect(without.defenderDefensesLost.rocketLauncher).toBe(100);
    expect(without.defenderDefenseSurvivors.rocketLauncher).toBe(0);
  });

  it('un laser léger détruit tire quand même au premier round', () => {
    // 1 cuirassé (1 000 000 d'attaque) one-shot le laser léger (200 000 de
    // coque) ; le tir de riposte du laser détruit a bien lieu : 2 tirs.
    const result = fight({
      attacker: { battleship: 1 },
      defenses: { lightLaser: 1 },
      seed: 1,
    });

    expect(result.winner).toBe('attacker');
    expect(result.rounds).toBe(1);
    expect(result.shots).toBe(2);
    expect(nonZero(result.attackerShipsLost)).toEqual({});
    expect(nonZero(result.defenderDefenseSurvivors)).toEqual({ lightLaser: 1 });
    expect(nonZero(result.defensesRebuilt)).toEqual({ lightLaser: 1 });
    expect(result.lossValue).toEqual({ attacker: 0, defender: 2_000 });
    expect(result.debris).toEqual({ metal: 0, crystal: 0 });
  });

  it('débris : 30 % métal/cristal des vaisseaux, jamais de deutérium ni de défense', () => {
    // 1 croiseur (20 000 / 7 000 / 2 000) détruit par 1 cuirassé :
    // débris = floor(20 000 × 30 %) et floor(7 000 × 30 %), deutérium exclu.
    const result = fight({
      attacker: { cruiser: 1 },
      defender: { battleship: 1 },
      seed: 5,
    });

    expect(result.winner).toBe('defender');
    expect(nonZero(result.attackerShipsLost)).toEqual({ cruiser: 1 });
    expect(result.debris).toEqual({ metal: 6_000, crystal: 2_100 });
    expect(result.lossValue).toEqual({ attacker: 29_000, defender: 0 });
  });

  it('le blindage double la coque : 10 niveaux retournent un combat', () => {
    // Cuirassé (1 000 000 d'attaque) contre canon Gauss (3 500 000 de coque) :
    // sans blindage le canon meurt en deux rounds ; avec 10 niveaux sa coque
    // passe à 7 000 000 et le cuirassé finit détruit.
    const bare = fight({
      attacker: { battleship: 1 },
      defenses: { gaussCannon: 1 },
      seed: 7,
    });
    const armoured = fight({
      attacker: { battleship: 1 },
      defenses: { gaussCannon: 1 },
      seed: 7,
      defenderResearch: { armourTechnology: 10 },
    });

    expect(bare.winner).toBe('attacker');
    expect(bare.rounds).toBe(2);
    expect(nonZero(bare.attackerShipsLost)).toEqual({});
    expect(nonZero(bare.defenderDefensesLost)).toEqual({ gaussCannon: 1 });

    expect(armoured.winner).toBe('defender');
    expect(armoured.rounds).toBe(3);
    expect(nonZero(armoured.attackerShipsLost)).toEqual({ battleship: 1 });
    expect(nonZero(armoured.defenderDefensesLost)).toEqual({});
    expect(nonZero(armoured.defenderDefenseSurvivors)).toEqual({ gaussCannon: 1 });
  });

  it('la technologie d’armes change la durée du combat', () => {
    const bare = fight({
      attacker: { battleship: 1 },
      defenses: { gaussCannon: 1 },
      seed: 42,
    });
    const armed = fight({
      attacker: { battleship: 1 },
      defenses: { gaussCannon: 1 },
      seed: 42,
      attackerResearch: { weaponsTechnology: 10 },
    });

    expect(bare.rounds).toBe(3);
    expect(armed.rounds).toBe(1);
    expect(armed.winner).toBe('attacker');
  });
});

describe('resolveCombat — entrées invalides', () => {
  it('refuse un effectif négatif ou fractionnaire', () => {
    expect(() => fight({ attacker: { lightFighter: -1 } })).toThrow(/effectif invalide/);
    expect(() => fight({ attacker: { lightFighter: 1.5 } })).toThrow(/effectif invalide/);
    expect(() => fight({ attacker: { cruiser: 1 }, defenses: { rocketLauncher: -3 } })).toThrow(
      /effectif invalide/,
    );
  });

  it('refuse un identifiant inconnu du catalogue', () => {
    const unknownShip = { ...ships({ cruiser: 1 }), superVaisseau: 1 } as unknown as ShipCounts;
    expect(() =>
      resolveCombat(
        catalog,
        { ships: unknownShip, research: research() },
        { ships: ships(), defenses: defenses(), research: research() },
        createRng(1),
      ),
    ).toThrow(/vaisseau inconnu du catalogue/);
  });

  it('refuse une recherche négative, inconnue ou absente', () => {
    const negative = { ...research(), weaponsTechnology: -1 };
    expect(() =>
      resolveCombat(
        catalog,
        { ships: ships({ cruiser: 1 }), research: negative },
        { ships: ships(), defenses: defenses(), research: research() },
        createRng(1),
      ),
    ).toThrow(/niveau de recherche invalide/);

    const unknown = { ...research(), magieNoire: 3 } as unknown as ResearchLevels;
    expect(() =>
      resolveCombat(
        catalog,
        { ships: ships({ cruiser: 1 }), research: unknown },
        { ships: ships(), defenses: defenses(), research: research() },
        createRng(1),
      ),
    ).toThrow(/recherche inconnue du catalogue/);

    const missing = { ...research() } as Partial<ResearchLevels>;
    delete missing.armourTechnology;
    expect(() =>
      resolveCombat(
        catalog,
        { ships: ships({ cruiser: 1 }), research: missing as ResearchLevels },
        { ships: ships(), defenses: defenses(), research: research() },
        createRng(1),
      ),
    ).toThrow(/recherche « armourTechnology » absente ou invalide/);
  });
});

describe('resolveCombat — performance', () => {
  it('résout 500 unités en moins de 100 ms', () => {
    const attacker = ships({ lightFighter: 120, heavyFighter: 60, cruiser: 40, battleship: 30 });
    const defenderShips = ships({ lightFighter: 60, heavyFighter: 40, cruiser: 30, battleship: 20 });
    const defenderDefenses = defenses({
      rocketLauncher: 50,
      lightLaser: 30,
      heavyLaser: 15,
      gaussCannon: 5,
    });
    const attackerResearch = research({
      weaponsTechnology: 6,
      shieldingTechnology: 6,
      armourTechnology: 6,
    });
    const defenderResearch = research({
      weaponsTechnology: 6,
      shieldingTechnology: 6,
      armourTechnology: 6,
    });
    expect(totalShips(attacker) + totalShips(defenderShips) + totalDefenses(defenderDefenses)).toBe(
      500,
    );

    let best = Number.POSITIVE_INFINITY;
    let shots = 0;
    for (let run = 0; run < 3; run += 1) {
      const started = performance.now();
      const result = resolveCombat(
        catalog,
        { ships: attacker, research: attackerResearch },
        { ships: defenderShips, defenses: defenderDefenses, research: defenderResearch },
        createRng(0x1234 + run),
      );
      best = Math.min(best, performance.now() - started);
      shots = result.shots;
      expect(result.rounds).toBeLessThanOrEqual(6);
    }

    expect(shots).toBeGreaterThan(0);
    expect(best).toBeLessThan(100);
  });
});

describe('explosion uniquement sur dégâts de coque (BUG #1)', () => {
  it('aucun jet quand le tir est absorbé ou ricoche', () => {
    expect(shouldRollExplosion(0, 60, 100)).toBe(false);
    expect(shouldRollExplosion(0, 1, 100)).toBe(false);
  });

  it('jet quand la coque est entamée sous 70 %', () => {
    expect(shouldRollExplosion(10, 60, 100)).toBe(true);
    expect(shouldRollExplosion(1, 69, 100)).toBe(true);
  });

  it('aucun jet au-dessus de 70 % de coque même entamée', () => {
    expect(shouldRollExplosion(5, 75, 100)).toBe(false);
    expect(shouldRollExplosion(5, 100, 100)).toBe(false);
  });

  it('le ricochet (< 1 % du bouclier) s’applique sur le bouclier max, pas le bouclier entamé', () => {
    // 1 Étoile de la mort (bouclier max 50 000) vs 1 chasseur lourd + 50 sondes (attaque 0.01)
    // Une sonde ne doit jamais entamer le bouclier d'un grand dôme même après un tir préalable
    const result = resolveCombat(
      catalog,
      { ships: ships({ cruiser: 1, espionageProbe: 100 }), research: research() },
      { ships: ships(), defenses: defenses({ largeShieldDome: 1 }), research: research() },
      createRng(42),
      { defenseReconstruction: false },
    );
    expect(result.defenderDefenseSurvivors.largeShieldDome).toBe(1);
  });
});
