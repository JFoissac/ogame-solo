import { describe, expect, it } from 'vitest';
import {
  heatmapCaption,
  maxPublicPower,
  powerLabel,
  RELATION_COLORS,
  type Galaxy3DSnapshot,
  type StarSystemNode,
} from '../src/render/contracts.ts';
import { GalaxyScene, heatColorHex } from '../src/render/scenes/GalaxyScene.ts';

function system(
  systemIndex: number,
  publicPower: number,
  relation: StarSystemNode['relation'] = 'neutral',
): StarSystemNode {
  return {
    systemIndex,
    ownerEmpireId: relation === 'neutral' ? null : 0,
    ownerName: relation === 'neutral' ? null : 'Empire test',
    relation,
    planetCount: 1,
    militaryPower: 0,
    publicPower,
    economyScore: 0,
    recentActivity: 0,
    fogged: false,
    hasPlayerPlanet: relation === 'player',
    hasActiveWar: false,
    hasDebris: false,
    hasPirateNest: false,
  };
}

const snapshot: Galaxy3DSnapshot = {
  nowMs: 0,
  galaxyIndex: 1,
  playerHomeSystem: 1,
  playerRangeSystems: 10,
  systems: [system(1, 432_000, 'player'), system(2, 1_000), system(3, 0)],
  fleets: [],
};

describe('Heatmap de la galaxie 3D', () => {
  it('affiche la puissance en unités de jeu, sans facteur 1 000', () => {
    expect(powerLabel(432_000)).toBe('432');
    expect(heatmapCaption(432_000)).toContain('maximum 432');
    expect(heatmapCaption(432_000)).not.toContain('lastPower');
  });

  it('normalise les couleurs sur le maximum public du snapshot', () => {
    expect(maxPublicPower(snapshot)).toBe(432_000);
    expect(heatColorHex(1)).not.toBe(heatColorHex(0));
  });

  it('aligne les bornes de couleur sur la légende bleu → ambre → rouge', () => {
    expect(heatColorHex(0)).toBe(0x5ad1ff);
    expect(heatColorHex(0.5)).toBe(0xffb547);
    expect(heatColorHex(1)).toBe(0xff5d6c);
  });

  it('colore réellement les systèmes en Heatmap et restaure les relations', () => {
    const scene = new GalaxyScene('low');
    try {
      scene.setSnapshot(snapshot);
      scene.setHeatmap(true);
      expect(scene.isHeatmapEnabled()).toBe(true);
      const strong = scene.getSystemColor(1);
      const weak = scene.getSystemColor(3);
      expect(strong).not.toBeNull();
      expect(weak).not.toBeNull();
      expect(strong).not.toBe(weak);

      scene.setHeatmap(false);
      expect(scene.getSystemColor(1)).toBe(RELATION_COLORS['player']);
    } finally {
      scene.dispose();
    }
  });
});
