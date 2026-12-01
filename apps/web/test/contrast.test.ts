import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blend, contrastRatio, parseColorTokens } from '../src/contrast.ts';

const css = readFileSync(resolve(process.cwd(), 'apps/web/src/styles/tokens.css'), 'utf8');
const tokens = parseColorTokens(css);
const MIN = 4.5;

describe('contraste des tokens UI.md §13', () => {
  it('chaque texte atteint 4,5:1 sur les trois fonds', () => {
    for (const bgName of ['bg-950', 'bg-900', 'bg-800']) {
      const bg = tokens[bgName];
      expect(bg, bgName).toBeDefined();
      for (const fgName of ['text', 'muted', 'cyan', 'amber', 'red', 'green']) {
        const fg = tokens[fgName];
        expect(fg, fgName).toBeDefined();
        expect(contrastRatio(fg ?? '#000000', bg ?? '#000000'), `${fgName}/${bgName}`).toBeGreaterThanOrEqual(
          MIN,
        );
      }
    }
  });

  it('le texte des boutons primaires et dangereux reste lisible', () => {
    expect(contrastRatio(tokens['bg-950'] ?? '#000', tokens['cyan'] ?? '#000')).toBeGreaterThanOrEqual(
      MIN,
    );
    expect(contrastRatio(tokens['bg-950'] ?? '#000', tokens['red'] ?? '#000')).toBeGreaterThanOrEqual(
      MIN,
    );
  });

  it('le rendu disabled ne descend pas sous 4,5:1', () => {
    const muted = tokens['muted'] ?? '#000000';
    for (const bgName of ['bg-950', 'bg-900', 'bg-800']) {
      const bg = tokens[bgName] ?? '#000000';
      expect(contrastRatio(muted, bg), `muted/${bgName}`).toBeGreaterThanOrEqual(MIN);
      // L'ancien opacité 0.4 tombait sous le seuil : le CSS ne doit plus
      // réduire l'opacité des boutons désactivés.
      expect(blend(muted, bg, 0.4)).toBeTruthy();
    }
    expect(css).not.toMatch(/\.btn:disabled\s*\{[^}]*opacity:\s*0?\.[0-9]/);
  });
});
