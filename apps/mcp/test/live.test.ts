import { describe, expect, it } from 'vitest';
import { LiveBackend } from '../src/backend.ts';
import { AdminHttpError, LiveClient, assertLiveTarget, bootLive, readLiveEnv } from '../src/live.ts';
import { createToolHandlers } from '../src/tools.ts';

const token = 'secret-jeton-de-test-123456';
const baseEnv = { MCP_SERVER_URL: 'https://staging.exemple', MCP_ADMIN_TOKEN: token, MCP_WORLD: 'jeff' };

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** fetch simulé : enregistre chaque appel, répond via `reply(url, method)`. */
function fakeFetch(reply: (url: string, method: string) => { status: number; body: unknown; headers?: Record<string, string> }) {
  const calls: Call[] = [];
  const impl: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    calls.push({
      method,
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const r = reply(url, method);
    return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status, headers: r.headers ?? {} }));
  };
  return { calls, impl };
}

const serverOk = (appEnv: string | undefined) => (url: string) =>
  url.endsWith('/health')
    ? { status: 200, body: { ok: true, production: true, env: 'production', ...(appEnv ? { appEnv } : {}) } }
    : { status: 200, body: { ok: true, worlds: [{ slug: 'jeff' }, { slug: 'demo' }] } };

describe('garde de démarrage live', () => {
  it('refuse une cible appEnv=production (code 1 via null, message stderr)', async () => {
    const logs: string[] = [];
    const { impl } = fakeFetch(serverOk('production'));
    const client = await bootLive({ ...baseEnv, MCP_LIVE_CONFIRM: '1' }, (m) => logs.push(m), impl);
    expect(client).toBeNull();
    expect(logs.join('\n')).toContain('refus : cible en production (appEnv=production)');
  });

  it('refuse sans MCP_LIVE_CONFIRM, même en staging, sans appel réseau', async () => {
    const logs: string[] = [];
    const { calls, impl } = fakeFetch(serverOk('staging'));
    expect(await bootLive(baseEnv, (m) => logs.push(m), impl)).toBeNull();
    expect(logs[0]).toContain('MCP_LIVE_CONFIRM=1');
    expect(calls).toHaveLength(0);
    expect(() => readLiveEnv({ MCP_LIVE_CONFIRM: '1' })).toThrow(/MCP_SERVER_URL/);
  });

  it('démarre en staging confirmé avec un monde existant ; NODE_ENV=production ne bloque pas', async () => {
    const logs: string[] = [];
    const { calls, impl } = fakeFetch(serverOk('staging'));
    const client = await bootLive({ ...baseEnv, MCP_LIVE_CONFIRM: '1' }, (m) => logs.push(m), impl);
    expect(client).not.toBeNull();
    expect(calls[0]?.headers['X-Admin-Token']).toBe(token);
    expect(calls[0]?.headers['Authorization']).toBeUndefined();
    expect(logs.join('\n')).not.toContain(token);
  });

  it('assertLiveTarget : appEnv absent, monde inconnu', () => {
    expect(() => assertLiveTarget({ ok: true, production: false }, [{ slug: 'jeff' }], 'jeff')).toThrow(/appEnv/);
    expect(() =>
      assertLiveTarget({ ok: true, production: false, appEnv: 'staging' }, [{ slug: 'a1' }, { slug: 'b2' }], 'jeff'),
    ).toThrow('disponibles : a1, b2');
    expect(() =>
      assertLiveTarget({ ok: true, production: true, appEnv: 'staging' }, [{ slug: 'jeff' }], 'jeff'),
    ).not.toThrow();
  });
});

describe('LiveClient', () => {
  it('convertit 401/403/429 sans jamais exposer le jeton', async () => {
    const errors: unknown[] = [];
    const cases: [number, unknown, Record<string, string>][] = [
      [401, { ok: false, code: 'ADMIN_REQUIRED', message: 'Authentification admin requise.' }, {}],
      [403, { ok: false, code: 'FORBIDDEN_IN_PRODUCTION', message: 'Action interdite en production.' }, {}],
      [429, { ok: false, code: 'RATE_LIMIT', message: 'Trop.' }, { 'Retry-After': '30' }],
    ];
    for (const [status, body, headers] of cases) {
      const { impl } = fakeFetch(() => ({ status, body, headers }));
      const client = new LiveClient({ baseUrl: 'https://staging.exemple/', token, world: 'jeff', fetchImpl: impl });
      const error = await client.get('/health').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AdminHttpError);
      errors.push({ status: (error as AdminHttpError).status, code: (error as AdminHttpError).code, message: (error as AdminHttpError).message, stack: (error as AdminHttpError).stack });
    }
    expect(errors[0]).toMatchObject({ status: 401, code: 'ADMIN_REQUIRED', message: 'jeton admin refusé' });
    expect(errors[1]).toMatchObject({ status: 403, message: 'Action interdite en production.' });
    expect((errors[2] as { message: string }).message).toContain('30 s');
    expect(JSON.stringify(errors)).not.toContain(token);
  });

  it('refuse un slug invalide', () => {
    expect(() => new LiveClient({ baseUrl: 'https://x.exemple', token, world: 'Jeff!' })).toThrow(/MCP_WORLD/);
  });
});

describe('LiveBackend', () => {
  function setup(reply: Parameters<typeof fakeFetch>[0] = () => ({ status: 200, body: { ok: true } })) {
    const { calls, impl } = fakeFetch(reply);
    const client = new LiveClient({ baseUrl: 'https://staging.exemple', token, world: 'jeff', fetchImpl: impl });
    return { calls, tools: createToolHandlers(new LiveBackend(client)) };
  }

  it('sim_advance poste les minutes sur la route dev/advance du serveur', async () => {
    const { calls, tools } = setup();
    expect(await tools['sim_advance']?.run({ minutes: 60 })).toMatchObject({ ok: true });
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://staging.exemple/api/admin/dev/advance',
      body: { minutes: 60, slug: 'jeff' },
    });
    await tools['sim_advance']?.run({ hours: 2 });
    expect(calls[1]?.body).toEqual({ minutes: 120, slug: 'jeff' });
    expect(await tools['sim_advance']?.run({ untilNextEvent: true })).toEqual({
      ok: false,
      error: 'untilNextEvent non supporté en live',
    });
  });

  it('game_command poste la commande', async () => {
    const { calls, tools } = setup();
    const command = { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' };
    expect(await tools['game_command']?.run({ command })).toEqual({ ok: true });
    expect(calls[0]?.body).toEqual({ command });
    expect(calls[0]?.url).toBe('https://staging.exemple/api/admin/worlds/jeff/command');
    expect(calls[0]?.headers['Content-Type']).toBe('application/json');
  });

  it('admin_grant relaie le 403 du serveur en erreur courte', async () => {
    const { tools } = setup(() => ({
      status: 403,
      body: { ok: false, code: 'FORBIDDEN_IN_PRODUCTION', message: 'Action interdite en production.' },
    }));
    const out = await tools['admin_grant']?.run({ tokens: 10 });
    expect(out).toEqual({ ok: false, error: 'Action interdite en production.' });
    expect(JSON.stringify(out)).not.toContain(token);
  });

  it('sim_checkpoint et sim_auto_play sont sandbox uniquement', async () => {
    const { calls, tools } = setup();
    expect(await tools['sim_checkpoint']?.run({ action: 'list' })).toEqual({
      ok: false,
      error: 'outil disponible en mode sandbox uniquement',
    });
    expect(await tools['sim_auto_play']?.run({ days: 1 })).toMatchObject({ ok: false });
    expect(calls).toHaveLength(0);
  });

  it('game_get_summary ajoute hash/seq et reste sous 600 tokens', async () => {
    const { tools } = setup((url) =>
      url.endsWith('/summary')
        ? { status: 200, body: { ok: true, jour: 3, gros: 'x'.repeat(5000) } }
        : { status: 200, body: { ok: true, world: { hash: 'abc', seq: 7 } } },
    );
    const out = (await tools['game_get_summary']?.run({})) as Record<string, unknown>;
    expect(out).toMatchObject({ jour: 3, hash: 'abc', seq: 7, tronque: ['gros'] });
    expect(JSON.stringify(out).length / 4).toBeLessThanOrEqual(600);
  });
});
