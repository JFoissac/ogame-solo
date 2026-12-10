import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createGameServer, type GameServer } from '../src/server.ts';

const dirs: string[] = [];
const servers: GameServer[] = [];

function config(): Parameters<typeof createGameServer>[0] {
  const dir = mkdtempSync(join(tmpdir(), 'ogame-http-test-'));
  dirs.push(dir);
  return {
    port: 0,
    host: '127.0.0.1',
    dataDir: dir,
    dbPath: join(dir, 'world.sqlite'),
    password: 'test-password',
    timeScale: 1,
    allowedOrigins: ['http://127.0.0.1:5173'],
    secureCookie: false,
  };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close().catch(() => undefined);
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

async function start(
  overrides: Partial<Parameters<typeof createGameServer>[0]> = {},
): Promise<{ server: GameServer; base: string; cookie: string }> {
  const server = createGameServer({ ...config(), ...overrides });
  servers.push(server);
  const port = await server.listen();
  const base = `http://127.0.0.1:${port}`;
  const login = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'test-password' }),
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? '';
  return { server, base, cookie };
}

async function postCommand(
  base: string,
  cookie: string,
  command: Record<string, unknown>,
): Promise<{ ok: boolean; seq: number; code?: string; message?: string }> {
  const response = await fetch(`${base}/api/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ commandId: crypto.randomUUID(), command }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { ok: boolean; seq: number; code?: string; message?: string };
}

describe('protocole HTTP', () => {
  it('sert health sans auth et refuse le monde sans cookie', async () => {
    const { base } = await start();
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);
    const body = (await health.json()) as { ok: boolean; seq: number; hash: string };
    expect(body.ok).toBe(true);
    expect(body.seq).toBe(0);
    expect(body.hash.length).toBeGreaterThan(8);
    expect((await fetch(`${base}/api/world`)).status).toBe(401);
  });

  it('applique une commande, renvoie le doublon sans rejouer et refuse le JSON invalide', async () => {
    const { base, cookie } = await start();
    const commandId = '33333333-3333-4333-8333-333333333333';
    const payload = {
      commandId,
      command: { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' },
    };
    const first = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(payload),
    });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, seq: 1 });
    const duplicate = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(payload),
    });
    expect(await duplicate.json()).toEqual({ ok: true, seq: 1 });

    const malformed = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: '{',
    });
    expect(malformed.status).toBe(400);
    expect((await malformed.json()) as { code: string }).toMatchObject({ code: 'JSON_INVALID' });
  });

  it('une commande pousse un state WebSocket ; l’horloge seule ne pousse que des tick', async () => {
    const { server, base, cookie } = await start();
    server.service.getWorld().queue = [];
    const frames: { type: string; seq: number; gameMs?: number; world?: unknown }[] = [];
    const socket = new WebSocket(`${base.replace('http', 'ws')}/ws`, {
      headers: { Cookie: cookie, Origin: 'http://127.0.0.1:5173' },
    });
    socket.on('message', (raw: Buffer) => {
      frames.push(JSON.parse(raw.toString('utf8')) as (typeof frames)[number]);
    });
    const count = (type: string): number => frames.filter((frame) => frame.type === type).length;
    await vi.waitFor(() => expect(count('tick')).toBeGreaterThanOrEqual(2), { timeout: 10_000 });
    expect(count('state')).toBe(1);
    const tick = frames.find((frame) => frame.type === 'tick');
    expect(Object.keys(tick ?? {}).sort()).toEqual(['gameMs', 'seq', 'type']);

    const result = await postCommand(base, cookie, {
      type: 'enqueueBuilding',
      planetId: 1,
      buildingId: 'metalMine',
    });
    await vi.waitFor(
      () =>
        expect(frames.some((frame) => frame.type === 'state' && frame.seq === result.seq)).toBe(
          true,
        ),
      { timeout: 5_000 },
    );
    socket.terminate();
  }, 20_000);

  it('refuse une commande trop grosse et une commande inconnue', async () => {
    const { base, cookie } = await start();
    const tooLarge = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        commandId: '44444444-4444-4444-8444-444444444444',
        command: { type: 'x'.repeat(40_000) },
      }),
    });
    expect(tooLarge.status).toBe(413);
    const unknown = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        commandId: '55555555-5555-4555-8555-555555555555',
        command: { type: 'nope' },
      }),
    });
    expect(unknown.status).toBe(400);
    expect((await unknown.json()) as { code: string }).toMatchObject({ code: 'BAD_COMMAND' });

    const recall = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        commandId: '88888888-8888-4888-8888-888888888888',
        command: { type: 'recallFleet', fleetId: 999 },
      }),
    });
    expect(recall.status).toBe(400);
    expect((await recall.json()) as { code: string }).toMatchObject({ code: 'FLEET' });

    const expedition = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        commandId: '99999999-9999-4999-8999-999999999998',
        command: {
          type: 'launchFleet',
          planetId: 1,
          mission: 'expedition',
          target: { planetId: null, coord: { galaxy: 1, system: 1, position: 16 } },
          ships: { smallCargo: 1 },
          cargo: { metal: 0, crystal: 0, deuterium: 0 },
          speedPercent: 100,
        },
      }),
    });
    expect(expedition.status).toBe(400);
    expect((await expedition.json()) as { code: string }).not.toMatchObject({
      code: 'BAD_COMMAND',
    });
  });

  it('fonde une nouvelle partie explicite et refuse les entrées invalides', async () => {
    const { base, cookie } = await start();
    const initial = (await (
      await fetch(`${base}/api/world`, { headers: { Cookie: cookie } })
    ).json()) as { started: boolean };
    expect(initial.started).toBe(false);

    const anonymous = await fetch(`${base}/api/newgame`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seed: 7, empireId: 1 }),
    });
    expect(anonymous.status).toBe(401);

    const badSeed = await fetch(`${base}/api/newgame`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ seed: -3, empireId: 1 }),
    });
    expect(badSeed.status).toBe(400);
    expect((await badSeed.json()) as { code: string }).toMatchObject({ code: 'BAD_SEED' });

    const badEmpire = await fetch(`${base}/api/newgame`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ seed: 7, empireId: 99 }),
    });
    expect(badEmpire.status).toBe(400);
    expect((await badEmpire.json()) as { code: string }).toMatchObject({ code: 'BAD_EMPIRE' });

    const created = await fetch(`${base}/api/newgame`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ seed: 7, empireId: 1 }),
    });
    expect(created.status).toBe(200);
    const body = (await created.json()) as {
      ok: boolean;
      started: boolean;
      seq: number;
      world: { seed: number; humanEmpireId: number };
    };
    expect(body.ok).toBe(true);
    expect(body.started).toBe(true);
    expect(body.world.seed).toBe(7);
    expect(body.world.humanEmpireId).toBe(1);

    const after = (await (
      await fetch(`${base}/api/world`, { headers: { Cookie: cookie } })
    ).json()) as { started: boolean; seq: number; world: { seed: number } };
    expect(after.started).toBe(true);
    expect(after.seq).toBe(body.seq);
    expect(after.world.seed).toBe(7);

    const replacement = await fetch(`${base}/api/newgame`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ seed: 8, empireId: 2 }),
    });
    expect(replacement.status).toBe(409);
    expect((await replacement.json()) as { code: string }).toMatchObject({ code: 'GAME_EXISTS' });
    const unchanged = (await (
      await fetch(`${base}/api/world`, { headers: { Cookie: cookie } })
    ).json()) as { started: boolean; seq: number; world: { seed: number } };
    expect(unchanged.world.seed).toBe(7);
    expect(unchanged.seq).toBe(body.seq);
  });

  it('limite replace à un par minute et par monde, et ne garde que 3 copies', async () => {
    let clock = 1_700_000_000_000;
    const { base, cookie, server } = await start({ now: () => clock });
    const replace = (as: string): Promise<Response> =>
      fetch(`${base}/api/replace`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: as },
        body: JSON.stringify({ confirm: 'replace' }),
      });
    const dbPath = server.service.store.path;
    // Copie froide au format de deploy.sh : la purge ne doit pas la toucher.
    const cold = `${dbPath}.bak-20200101-120000`;
    writeFileSync(cold, 'copie froide');

    expect((await replace(cookie)).status).toBe(200);
    clock += 59_000;
    const limited = await replace(cookie);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('1');

    const entered = await fetch(`${base}/api/player/enter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pseudo: 'alice' }),
    });
    expect((await replace(entered.headers.get('set-cookie')?.split(';')[0] ?? '')).status).toBe(200);

    let last = '';
    for (let index = 0; index < 4; index += 1) {
      clock += 61_000;
      const response = await replace(cookie);
      expect(response.status).toBe(200);
      last = ((await response.json()) as { backup: string }).backup;
    }
    const copies = readdirSync(dirname(dbPath)).filter(
      (name) => name.startsWith(`${basename(dbPath)}.bak-`) && name !== basename(cold),
    );
    expect(copies).toHaveLength(3);
    expect(copies).toContain(last);
    expect(existsSync(cold)).toBe(true);
  });

  it('ne consomme pas la minute de replace quand le remplacement échoue', async () => {
    const { base, cookie, server } = await start();
    vi.spyOn(server.service, 'resetToWaiting').mockImplementationOnce(() => {
      throw new Error('disque plein');
    });
    const replace = (): Promise<Response> =>
      fetch(`${base}/api/replace`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ confirm: 'replace' }),
      });
    expect((await replace()).status).toBe(500);
    expect((await replace()).status).toBe(200);
    expect((await replace()).status).toBe(429);
  });

  it('exporte le monde puis le remplace avec une sauvegarde datée (B7)', async () => {
    const { base, cookie, server } = await start();
    const created = await fetch(`${base}/api/newgame`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ seed: 7, empireId: 1 }),
    });
    const createdBody = (await created.json()) as { seq: number; started: boolean };
    expect(createdBody.started).toBe(true);

    const exported = await fetch(`${base}/api/export`, { headers: { Cookie: cookie } });
    expect(exported.status).toBe(200);
    const envelope = (await exported.json()) as {
      schemaVersion: number;
      world: { seed: number; humanEmpireId: number };
      humanEmpireId: number;
      selectedPlanetId: number;
    };
    expect(envelope.schemaVersion).toBe(1);
    expect(envelope.world.seed).toBe(7);
    expect(envelope.humanEmpireId).toBe(1);
    expect(envelope.world.humanEmpireId).toBe(1);
    expect(envelope.selectedPlanetId).toBeGreaterThan(0);

    const unconfirmed = await fetch(`${base}/api/replace`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ confirm: 'nope' }),
    });
    expect(unconfirmed.status).toBe(400);
    expect((await unconfirmed.json()) as { code: string }).toMatchObject({
      code: 'CONFIRM_REQUIRED',
    });
    expect(server.service.isStarted()).toBe(true);

    const replaced = await fetch(`${base}/api/replace`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ confirm: 'replace' }),
    });
    expect(replaced.status).toBe(200);
    const replacedBody = (await replaced.json()) as {
      ok: boolean;
      started: boolean;
      seq: number;
      backup: string;
    };
    expect(replacedBody.ok).toBe(true);
    expect(replacedBody.started).toBe(false);
    expect(replacedBody.seq).toBe(createdBody.seq + 1);
    expect(replacedBody.backup).toMatch(/\.sqlite\.bak-/);
    const backupPath = join(dirname(server.service.store.path), replacedBody.backup);
    expect(existsSync(backupPath)).toBe(true);

    const after = (await (
      await fetch(`${base}/api/world`, { headers: { Cookie: cookie } })
    ).json()) as { started: boolean; seq: number; world: { seed: number; humanEmpireId: number } };
    expect(after.started).toBe(false);
    expect(after.seq).toBe(replacedBody.seq);
    expect(after.world.seed).toBe(42);
    expect(after.world.humanEmpireId).toBe(0);
    expect(server.service.store.countCommands()).toBe(0);

    const restart = await fetch(`${base}/api/newgame`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ seed: 8, empireId: 2 }),
    });
    expect(restart.status).toBe(200);
  });

  it('répond 404 à une ressource statique manquante au lieu du fallback HTML', async () => {
    const { base } = await start();
    const missing = await fetch(`${base}/assets/absent-${Date.now()}.js`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type')).toContain('application/json');
    const missingSvg = await fetch(`${base}/favicon-absent-${Date.now()}.svg`);
    expect(missingSvg.status).toBe(404);
    expect(missingSvg.headers.get('content-type')).toContain('application/json');
  });

  it('sert le favicon SVG et garde le fallback SPA pour les routes applicatives', async () => {
    const staticDir = mkdtempSync(join(tmpdir(), 'ogame-static-test-'));
    dirs.push(staticDir);
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>SPA</title>', 'utf8');
    writeFileSync(
      join(staticDir, 'favicon.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><title>H</title></svg>',
      'utf8',
    );
    const previous = process.env['STATIC_DIR'];
    process.env['STATIC_DIR'] = staticDir;
    try {
      const { base } = await start();
      const icon = await fetch(`${base}/favicon.svg`);
      expect(icon.status).toBe(200);
      expect(icon.headers.get('content-type')).toContain('image/svg+xml');
      expect(await icon.text()).toContain('<svg');
      const spa = await fetch(`${base}/une-route-applicative`);
      expect(spa.status).toBe(200);
      expect(spa.headers.get('content-type')).toContain('text/html');
      expect(await spa.text()).toContain('SPA');
    } finally {
      if (previous === undefined) delete process.env['STATIC_DIR'];
      else process.env['STATIC_DIR'] = previous;
    }
  });

  it('refuse le mauvais mot de passe et invalide le cookie au logout', async () => {
    const { base, cookie } = await start();
    const bad = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    });
    expect(bad.status).toBe(401);
    expect((await bad.json()) as { message: string }).toMatchObject({
      message: 'Identifiants invalides.',
    });
    const logout = await fetch(`${base}/api/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(logout.status).toBe(200);
    expect((await fetch(`${base}/api/world`, { headers: { Cookie: cookie } })).status).toBe(401);
  });

  it('ajoute les en-têtes de sécurité, dont HSTS', async () => {
    const { base } = await start();
    const response = await fetch(`${base}/api/health`);
    expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });

  it('protège les métriques par jeton et les rend absentes sans jeton configuré', async () => {
    const anonymous = await start();
    expect((await fetch(`${anonymous.base}/api/metrics`)).status).toBe(404);

    const configWithOps = { ...config(), opsToken: 'ops-test-token' };
    const server = createGameServer(configWithOps);
    servers.push(server);
    const base = `http://127.0.0.1:${await server.listen()}`;
    expect((await fetch(`${base}/api/metrics`)).status).toBe(401);
    expect(
      (await fetch(`${base}/api/metrics`, { headers: { 'x-ops-token': 'wrong' } })).status,
    ).toBe(401);
    const ok = await fetch(`${base}/api/metrics`, {
      headers: { 'x-ops-token': 'ops-test-token' },
    });
    expect(ok.status).toBe(200);
    const metrics = (await ok.json()) as {
      ok: boolean;
      tick: { count: number };
      commands: { total: number };
      db: { sizeBytes: number; commandRows: number };
      world: { seq: number; started: boolean };
    };
    expect(metrics.ok).toBe(true);
    expect(metrics.tick.count).toBeGreaterThanOrEqual(0);
    expect(metrics.commands.total).toBeGreaterThanOrEqual(0);
    expect(metrics.db.sizeBytes).toBeGreaterThan(0);
    expect(metrics.db.commandRows).toBe(0);
    expect(metrics.world.seq).toBe(0);
    expect(metrics.world.started).toBe(false);
  });

  it('bloque les requêtes mutantes cross-site et les corps non JSON', async () => {
    const { base } = await start();
    const evil = await fetch(`${base}/api/replace`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'text/plain' },
      body: JSON.stringify({ confirm: 'replace' }),
    });
    expect(evil.status).toBe(403);
    expect((await evil.json()) as { code: string }).toMatchObject({ code: 'ORIGIN' });

    const plain = await fetch(`${base}/api/replace`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ confirm: 'replace' }),
    });
    expect(plain.status).toBe(415);
    expect((await plain.json()) as { code: string }).toMatchObject({ code: 'CONTENT_TYPE' });

    const crossSite = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify({ commandId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }),
    });
    expect(crossSite.status).toBe(403);
  });

  it('relaie la file de recherche : ajout, déplacement et annulation', async () => {
    const { server, base, cookie } = await start();
    const world = server.service.getWorld();
    const empireId = world.humanEmpireId ?? 0;
    const empire = world.empires[empireId];
    if (empire === undefined) throw new Error('empire absent');
    for (const planet of world.planets.filter((item) => item.ownerId === empireId)) {
      planet.resources = {
        metal: 1_000_000_000_000,
        crystal: 1_000_000_000_000,
        deuterium: 1_000_000_000_000,
      };
      planet.buildings.researchLab = 3;
      planet.buildings.metalStorage = 20;
      planet.buildings.crystalStorage = 20;
      planet.buildings.deuteriumTank = 20;
    }

    // File vide : la commande démarre immédiatement la recherche.
    const first = await postCommand(base, cookie, {
      type: 'queueResearch',
      researchId: 'energyTechnology',
    });
    expect(first.ok).toBe(true);
    expect(empire.researchOrder?.researchId).toBe('energyTechnology');
    expect(empire.researchQueue).toHaveLength(0);

    const second = await postCommand(base, cookie, {
      type: 'queueResearch',
      researchId: 'computerTechnology',
    });
    expect(second.ok).toBe(true);
    expect(empire.researchQueue).toHaveLength(1);
    const firstId = empire.researchQueue[0]?.id;
    expect(firstId).toBeTypeOf('number');

    const third = await postCommand(base, cookie, {
      type: 'queueResearch',
      researchId: 'espionageTechnology',
    });
    expect(third.ok).toBe(true);
    expect(empire.researchQueue).toHaveLength(2);
    const secondId = empire.researchQueue[1]?.id;
    expect(secondId).toBeTypeOf('number');

    const moved = await postCommand(base, cookie, {
      type: 'moveQueuedResearch',
      queueId: secondId,
      direction: -1,
    });
    expect(moved.ok).toBe(true);
    expect(empire.researchQueue.map((item) => item.id)).toEqual([secondId, firstId]);

    const cancelled = await postCommand(base, cookie, {
      type: 'cancelQueuedResearch',
      queueId: secondId,
    });
    expect(cancelled.ok).toBe(true);
    expect(empire.researchQueue.map((item) => item.id)).toEqual([firstId]);
    expect(empire.researchOrder?.researchId).toBe('energyTechnology');

    const invalid = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        commandId: crypto.randomUUID(),
        command: { type: 'moveQueuedResearch', queueId: firstId, direction: 0 },
      }),
    });
    expect(invalid.status).toBe(400);
  });

  it('démarre la recherche suivante de la file à la fin de l’active', async () => {
    const { server, base, cookie } = await start();
    const world = server.service.getWorld();
    const empireId = world.humanEmpireId ?? 0;
    const empire = world.empires[empireId];
    if (empire === undefined) throw new Error('empire absent');
    for (const planet of world.planets.filter((item) => item.ownerId === empireId)) {
      planet.resources = {
        metal: 1_000_000_000_000,
        crystal: 1_000_000_000_000,
        deuterium: 1_000_000_000_000,
      };
      planet.buildings.researchLab = 3;
      planet.buildings.metalStorage = 20;
      planet.buildings.crystalStorage = 20;
      planet.buildings.deuteriumTank = 20;
    }

    const active = await postCommand(base, cookie, {
      type: 'enqueueResearch',
      researchId: 'energyTechnology',
    });
    expect(active.ok).toBe(true);
    const order = empire.researchOrder;
    if (order === null) throw new Error('recherche active absente');
    expect(order.targetLevel).toBe(1);

    const queued = await postCommand(base, cookie, {
      type: 'queueResearch',
      researchId: 'energyTechnology',
    });
    expect(queued.ok).toBe(true);
    expect(empire.researchQueue).toHaveLength(1);

    server.service.tick(Date.now() + order.durationMs + 60_000);
    const next = empire.researchOrder;
    if (next === null) throw new Error('recherche suivante non démarrée');
    expect(next.targetLevel).toBe(2);
    expect(empire.researchQueue).toHaveLength(0);
  });

  it('annuler la recherche active démarre la tête de file', async () => {
    const { server, base, cookie } = await start();
    const world = server.service.getWorld();
    const empireId = world.humanEmpireId ?? 0;
    const empire = world.empires[empireId];
    if (empire === undefined) throw new Error('empire absent');
    for (const planet of world.planets.filter((item) => item.ownerId === empireId)) {
      planet.resources = {
        metal: 1_000_000_000_000,
        crystal: 1_000_000_000_000,
        deuterium: 1_000_000_000_000,
      };
      planet.buildings.researchLab = 3;
      planet.buildings.metalStorage = 20;
      planet.buildings.crystalStorage = 20;
      planet.buildings.deuteriumTank = 20;
    }

    expect(
      (await postCommand(base, cookie, { type: 'enqueueResearch', researchId: 'energyTechnology' })).ok,
    ).toBe(true);
    expect(
      (await postCommand(base, cookie, { type: 'queueResearch', researchId: 'computerTechnology' })).ok,
    ).toBe(true);
    expect(
      (
        await postCommand(base, cookie, {
          type: 'queueResearch',
          researchId: 'espionageTechnology',
        })
      ).ok,
    ).toBe(true);
    expect(empire.researchQueue).toHaveLength(2);

    const cancelled = await postCommand(base, cookie, { type: 'cancelResearch' });
    expect(cancelled.ok).toBe(true);
    expect(empire.researchOrder?.researchId).toBe('computerTechnology');
    expect(empire.researchQueue.map((item) => item.researchId)).toEqual(['espionageTechnology']);
  });

  it('tête de file non finançable : réessai planifié puis démarrage', async () => {
    const { server, base, cookie } = await start();
    const world = server.service.getWorld();
    const empireId = world.humanEmpireId ?? 0;
    const empire = world.empires[empireId];
    if (empire === undefined) throw new Error('empire absent');
    const planets = world.planets.filter((item) => item.ownerId === empireId);
    for (const planet of planets) {
      planet.resources = { metal: 0, crystal: 0, deuterium: 0 };
      planet.lastAccrualMs = world.nowMs;
      planet.buildings.researchLab = 3;
      planet.buildings.metalStorage = 20;
      planet.buildings.crystalStorage = 20;
      planet.buildings.deuteriumTank = 20;
    }

    const queued = await postCommand(base, cookie, {
      type: 'queueResearch',
      researchId: 'energyTechnology',
    });
    expect(queued.ok).toBe(true);
    expect(empire.researchOrder).toBeNull();
    expect(empire.researchQueue).toHaveLength(1);
    expect(world.queue.some((event) => event.kind === 'researchRetry')).toBe(true);

    for (const planet of planets) {
      planet.resources = {
        metal: 1_000_000_000_000,
        crystal: 1_000_000_000_000,
        deuterium: 1_000_000_000_000,
      };
    }
    server.service.tick(Date.now() + 61_000);
    expect(empire.researchOrder?.researchId).toBe('energyTechnology');
    expect(empire.researchQueue).toHaveLength(0);
  });

  it('limite le débit des routes /api', async () => {
    const { base } = await start();
    let limited = 0;
    for (let index = 0; index < 305; index += 1) {
      const response = await fetch(`${base}/api/health`);
      if (response.status === 429) {
        limited += 1;
        expect(response.headers.get('retry-after')).toBe('60');
        break;
      }
    }
    expect(limited).toBe(1);
  });
});
