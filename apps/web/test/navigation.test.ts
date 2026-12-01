import { describe, expect, it } from 'vitest';
import { routeHash } from '../src/navigation.ts';

describe('navigation avec query', () => {
  it('conserve ?target quand on va vers la route déjà demandée', () => {
    expect(routeHash('fleet', '#/fleet?target=42')).toBe('#/fleet?target=42');
  });

  it('ignore la query des autres routes', () => {
    expect(routeHash('fleet', '#/galaxy?target=42')).toBe('#/fleet');
    expect(routeHash('galaxy', '#/fleet?target=42')).toBe('#/galaxy');
  });

  it('route simple sans query', () => {
    expect(routeHash('reports', '')).toBe('#/reports');
  });
});
