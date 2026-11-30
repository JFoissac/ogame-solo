import { describe, expect, it } from 'vitest';
import { catalog, DEFENSE_IDS, SHIP_IDS } from '@ogame/data';
import { formationColumns, silhouetteForUnit } from '../src/combat3d/layout.ts';

describe('silhouettes du combat 3D', () => {
  it('chaque unité du catalogue a une silhouette issue de sa catégorie existante', () => {
    const rendered = new Set<string>();
    for (const id of SHIP_IDS) {
      const silhouette = silhouetteForUnit(catalog, id);
      rendered.add(silhouette);
      if (catalog.ships[id].kind === 'civil') expect(silhouette).toBe('utility');
      else expect(['screen', 'fighter', 'capital', 'siege']).toContain(silhouette);
    }
    for (const id of DEFENSE_IDS) {
      expect(silhouetteForUnit(catalog, id)).toBe('defense');
    }
    expect(rendered.size).toBeGreaterThan(1);
    expect(
      [...rendered].every((item) =>
        ['screen', 'fighter', 'capital', 'siege', 'utility', 'defense'].includes(item),
      ),
    ).toBe(true);
  });

  it('les colonnes d’escadron restent bornées et déterministes', () => {
    expect(formationColumns(0)).toBe(1);
    expect(formationColumns(1)).toBe(1);
    expect(formationColumns(4)).toBe(2);
    expect(formationColumns(100)).toBe(10);
    expect(formationColumns(1_000)).toBe(32);
  });
});
