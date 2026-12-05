import { describe, expect, it } from 'vitest';
import type { ProjectedLabel } from '../src/render/contracts.ts';
import { estimateLabelWidth, placeLabels } from '../src/render/labelLayout.ts';

function label(id: string, x: number, y: number, extra: Partial<ProjectedLabel> = {}): ProjectedLabel {
  return { id, kind: 'system', x, y, title: `1:${id} · Empire`, tone: 'neutral', ...extra };
}

function overlaps(list: readonly ProjectedLabel[]): number {
  let n = 0;
  for (let i = 0; i < list.length; i += 1)
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      if (a === undefined || b === undefined) continue;
      const wa = estimateLabelWidth(a) / 2;
      const wb = estimateLabelWidth(b) / 2;
      if (Math.abs(a.x - b.x) < wa + wb && Math.abs(a.y - b.y) < 24) n += 1;
    }
  return n;
}

describe('placement des étiquettes 3D', () => {
  it('plafonne, ne chevauche pas et garde la priorité', () => {
    const candidates = Array.from({ length: 40 }, (_, i) => ({
      priority: i === 7 ? 100 : 1,
      label: label(String(i), 200 + (i % 5) * 30, 200 + Math.floor(i / 5) * 10),
    }));
    const out = placeLabels(candidates, 1200, 800, 10);
    expect(out.length).toBeLessThanOrEqual(10);
    expect(out[0]?.id).toBe('7');
    expect(overlaps(out)).toBe(0);
  });

  it('laisse passer la sélection au-delà du plafond et rejette hors cadre', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ priority: 50, label: label(`a${i}`, 100 + i * 200, 300) }));
    const out = placeLabels(
      [...many, { priority: 1, label: label('sel', 100, 600, { selected: true }) }, { priority: 1, label: label('top', 500, 10) }],
      3000,
      800,
      10,
    );
    expect(out.some((l) => l.id === 'sel')).toBe(true);
    expect(out.some((l) => l.id === 'top')).toBe(false);
  });
});
