import { describe, expect, it } from 'vitest';
import { RESEARCH_IDS } from '@ogame/data';
import { RESEARCH_GROUPS } from '../src/screens/Research.tsx';

describe('groupes de recherche', () => {
  it('affiche chaque technologie du catalogue exactement une fois', () => {
    const listed = RESEARCH_GROUPS.flatMap((group) => group.ids);
    expect(listed.slice().sort()).toEqual(RESEARCH_IDS.slice().sort());
    expect(new Set(listed).size).toBe(listed.length);
    expect(RESEARCH_GROUPS.every((group) => group.ids.length > 0)).toBe(true);
  });

  it('range la Diplomatie artificielle dans son propre groupe', () => {
    const diplomacy = RESEARCH_GROUPS.find((group) => group.title === 'Diplomatie');
    expect(diplomacy?.ids).toEqual(['artificialDiplomacy']);
  });
});
