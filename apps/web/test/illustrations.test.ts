import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../public/assets/illustrations');
const files = readdirSync(dir).filter((file) => file.endsWith('.svg'));
const webps = readdirSync(dir).filter((file) => file.endsWith('.webp'));

describe('illustrations locales', () => {
  it('fournit une scène pour chaque ressource, bâtiment, vaisseau, défense et mission', () => {
    expect(files.length).toBeGreaterThanOrEqual(58);
    for (const prefix of ['resource-', 'building-', 'ship-', 'defense-', 'mission-', 'ui-']) {
      expect(files.some((file) => file.startsWith(prefix)), prefix).toBe(true);
    }
  });

  it('chaque source SVG est accessible et sans dépendance réseau', () => {
    for (const file of files) {
      const svg = readFileSync(resolve(dir, file), 'utf8');
      expect(svg, file).toContain('role="img"');
      expect(svg, file).toMatch(/<title[^>]*>[^<]+<\/title>/);
      expect(svg, file).toContain('viewBox="0 0 320 200"');
      const withoutNamespace = svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
      expect(withoutNamespace, file).not.toMatch(/https?:\/\//);
      expect(svg, file).not.toContain('<script');
      expect(svg.length, file).toBeLessThan(12_000);
    }
  });

  it('fournit un rendu WebP local léger pour chaque SVG', () => {
    // Les illustrations de recherche sont des rendus 3D 1280×720 : la limite
    // couvre leur poids photo (~30–70 Ko) tout en refusant les fichiers lourds.
    // La Sentinelle orbitale fournit un WebP sans SVG source : au moins une
    // vignette par SVG, les rendus fournis en plus sont acceptés.
    expect(webps.length).toBeGreaterThanOrEqual(files.length);
    for (const file of files) {
      const webp = resolve(dir, file.replace(/\.svg$/, '.webp'));
      expect(existsSync(webp), webp).toBe(true);
      expect(statSync(webp).size, webp).toBeGreaterThan(500);
      // Bannière d'accueil et rendus 3D de recherche : poids photo assumé,
      // les autres SVG restent des vignettes légères.
      const maxBytes = file === 'ui-welcome-banner.svg' ? 200_000 : 150_000;
      expect(statSync(webp).size, webp).toBeLessThan(maxBytes);
    }
  });
});
