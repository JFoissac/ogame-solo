import { describe, expect, it } from 'vitest';
import {
  clearPlayerCookie,
  normalizePseudo,
  PLAYER_COOKIE,
  playerCookie,
} from '../src/players.ts';

describe('pseudos solo', () => {
  it('normalise les accents, la casse et les espaces de bord', () => {
    expect(normalizePseudo('  Jéff  ')).toBe('jeff');
    expect(normalizePseudo('Capitaine-42')).toBe('capitaine-42');
    expect(normalizePseudo('_test_')).toBe('_test_');
  });

  it('refuse les pseudos trop courts, trop longs ou hors alphabet', () => {
    expect(normalizePseudo('a')).toBeNull();
    expect(normalizePseudo('a'.repeat(25))).toBeNull();
    expect(normalizePseudo('jean luc')).toBeNull();
    expect(normalizePseudo('../jeff')).toBeNull();
    expect(normalizePseudo('jeff/../admin')).toBeNull();
    expect(normalizePseudo('jeff.sqlite')).toBeNull();
    expect(normalizePseudo(42)).toBeNull();
  });

  it('refuse les noms réservés par les routes du serveur', () => {
    for (const reserved of ['api', 'admin', 'player', 'world', '__proto__']) {
      expect(normalizePseudo(reserved), reserved).toBeNull();
    }
  });

  it('pose et efface un cookie HttpOnly de 30 jours', () => {
    const cookie = playerCookie('jeff', true);
    expect(cookie).toContain(`${PLAYER_COOKIE}=jeff`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=2592000');
    expect(cookie).toContain('Secure');
    const clear = clearPlayerCookie(false);
    expect(clear).toContain('Max-Age=0');
    expect(clear).not.toContain('Secure');
  });
});
