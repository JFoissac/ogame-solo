import { describe, expect, it } from 'vitest';
import { Auth, parseCookies } from '../src/auth.ts';
import type { IncomingMessage } from 'node:http';

function request(cookie: string): IncomingMessage {
  return { headers: { cookie } } as IncomingMessage;
}

describe('authentification single-user', () => {
  it('délivre un cookie HttpOnly et l’authentifie', () => {
    const auth = new Auth('secret', false);
    const token = auth.login('secret', '127.0.0.1', 1_000);
    expect(token).not.toBeNull();
    const cookie = auth.cookie(token ?? '');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(auth.authenticate(request(cookie.split(';')[0] ?? ''), 1_000)).toBe(true);
  });

  it('refuse le mauvais mot de passe et bloque après cinq essais', () => {
    const auth = new Auth('secret', false);
    for (let i = 0; i < 5; i += 1) {
      expect(auth.login('wrong', '10.0.0.1', 1_000 + i)).toBeNull();
    }
    expect(auth.login('secret', '10.0.0.1', 1_000 + 10)).toBeNull();
    expect(auth.login('secret', '10.0.0.1', 1_000 + 61_000)).not.toBeNull();
  });

  it('parse les cookies sans jeter sur une entrée vide', () => {
    expect(parseCookies('a=1; b=deux; malformed')).toEqual({ a: '1', b: 'deux' });
    expect(parseCookies(undefined)).toEqual({});
  });
});
