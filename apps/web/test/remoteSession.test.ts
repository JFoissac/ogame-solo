import { afterEach, describe, expect, it, vi } from 'vitest';
import { catalog } from '@ogame/data';
import { createWorld, DEFAULT_CONFIG, hashWorld } from '@ogame/sim';
import { RemoteGameSession } from '../src/session/remoteSession.ts';
import { LATEST_CHANGELOG } from '../src/changelog.ts';

class FakeSocket {
  static instances: FakeSocket[] = [];
  readonly listeners = new Map<string, (event: { data?: string }) => void>();
  readyState = 1;
  constructor() {
    FakeSocket.instances.push(this);
  }
  addEventListener(type: string, listener: (event: { data?: string }) => void): void {
    this.listeners.set(type, listener);
  }
  send(): void {}
  close(): void {
    this.readyState = 3;
  }
  emit(type: string, event: { data?: string } = {}): void {
    this.listeners.get(type)?.(event);
  }
}

function state(seq = 3, started = true) {
  const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
  world.nowMs = 12_345;
  return { saveVersion: 4, seq, started, hash: hashWorld(world), gameMs: world.nowMs, world };
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeSocket.instances = [];
});

describe('RemoteGameSession', () => {
  it('charge un snapshot serveur et garde selectPlanet local', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(state()), { status: 200 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const session = new RemoteGameSession();
    const result = await session.load();
    expect(result.status).toBe('loaded');
    expect(session.getView().world.nowMs).toBe(12_345);
    expect(session.getPreviews().buildings.length).toBeGreaterThan(0);
    const select = await session.command({ type: 'selectPlanet', planetId: 1 });
    expect(select.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('applique les snapshots WebSocket sans sauter les séquences', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(state(3)), { status: 200 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const session = new RemoteGameSession();
    await session.load();
    const socket = FakeSocket.instances[0];
    if (socket === undefined) throw new Error('socket absent');
    socket.emit('message', {
      data: JSON.stringify({ type: 'state', ...state(4) }),
    });
    expect(session.getView().world.nowMs).toBe(12_345);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('une trame tick avance l’horloge sans remplacer l’état', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(state(3)), { status: 200 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const session = new RemoteGameSession();
    await session.load();
    const before = session.getView().world;
    const tick = (seq: number, gameMs: number): void =>
      FakeSocket.instances[0]?.emit('message', {
        data: JSON.stringify({ type: 'tick', seq, gameMs }),
      });
    tick(3, 20_000);
    expect(session.getView().world.nowMs).toBe(20_000);
    expect(session.getView().world.planets).toBe(before.planets);
    tick(3, 15_000);
    tick(2, 30_000);
    tick(4, 30_000);
    expect(session.getView().world.nowMs).toBe(20_000);
    const calls = fetchMock.mock.calls.length;
    tick(5, 30_000);
    expect(session.getView().world.nowMs).toBe(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(calls + 1);
  });

  it('un état de même seq est accepté quand l’horloge avance (fin d’événement), jamais quand elle recule', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify(state(3)), { status: 200 }))),
    );
    const session = new RemoteGameSession();
    await session.load();
    const socket = FakeSocket.instances[0];
    if (socket === undefined) throw new Error('socket absent');
    const push = (snapshot: ReturnType<typeof state>): void =>
      socket.emit('message', { data: JSON.stringify({ type: 'state', ...snapshot }) });
    const later = state(3);
    later.world = { ...later.world, nowMs: 50_000 };
    push(later);
    expect(session.getView().world.nowMs).toBe(50_000);
    const earlier = state(3);
    earlier.world = { ...earlier.world, nowMs: 10_000 };
    push(earlier);
    expect(session.getView().world.nowMs).toBe(50_000);
  });

  it('demande une connexion quand le serveur répond 401', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 401 }))),
    );
    const session = new RemoteGameSession();
    const result = await session.load();
    expect(result.status).toBe('error');
    expect(session.needsLogin()).toBe(true);
  });

  it('se reconnecte après logout puis login sans recharger la page', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const fetchMock = vi.fn((input: unknown) => {
      const url = String(input);
      if (url.includes('/api/logout')) {
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify(state()), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const session = new RemoteGameSession();
    await session.load();
    expect(FakeSocket.instances).toHaveLength(1);
    await session.logout();
    expect(session.needsLogin()).toBe(true);
    await session.load();
    expect(session.needsLogin()).toBe(false);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(session.isConnected()).toBe(true);
  });

  it('réclame une nouvelle partie quand le monde serveur n’est pas fondé', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify(state(0, false)), { status: 200 }))),
    );
    const session = new RemoteGameSession();
    await session.load();
    expect(session.needsNewGame()).toBe(true);
    expect(session.listEmpires(7)).toHaveLength(10);
  });

  it('fonde une nouvelle partie et applique le snapshot renvoyé', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const fetchMock = vi.fn((input: unknown) =>
      Promise.resolve(
        new Response(
          String(input).includes('/api/newgame')
            ? JSON.stringify({ ok: true, ...state(4, true) })
            : JSON.stringify(state(0, false)),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const session = new RemoteGameSession();
    await session.load();
    await session.newGame({ seed: 7, empireId: 3 });
    const call = fetchMock.mock.calls.at(-1) as [string, RequestInit] | undefined;
    if (call === undefined) throw new Error('appel absent');
    expect(call[0]).toBe('/api/newgame');
    expect(JSON.parse(call[1].body as string)).toEqual({ seed: 7, empireId: 3 });
    expect(session.needsNewGame()).toBe(false);
    expect(session.getView().selectedPlanetId).toBeGreaterThan(0);
  });

  it('demande un pseudo puis entre dans un monde isolé', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const fetchMock = vi.fn((input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/player/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ pseudo: null, isDefault: false }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/api/changelog/seen')) {
        expect(JSON.parse(init?.body as string)).toEqual({ version: LATEST_CHANGELOG.version });
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.includes('/api/player/enter')) {
        expect(init?.method).toBe('POST');
        expect(JSON.parse(init?.body as string)).toEqual({ pseudo: 'alice' });
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              pseudo: 'alice',
              existing: false,
              isDefault: false,
              ...state(3),
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: false, code: 'PLAYER_REQUIRED' }), { status: 401 }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const session = new RemoteGameSession();
    await session.load();
    expect(session.needsPlayer()).toBe(true);
    expect(session.needsLogin()).toBe(false);
    await session.enterPlayer('alice');
    expect(session.needsPlayer()).toBe(false);
    expect(session.getPlayerPseudo()).toBe('alice');
    expect(session.getTutorialScope()).toBe('alice');
    expect(session.getView().world.nowMs).toBe(12_345);
    // Nouveau monde : le changelog courant est marqué lu, sans popup au reload.
    expect(session.changelogSeen).toBe(LATEST_CHANGELOG.version);
    expect(session.changelogEligible).toBe(false);
  });

  it('efface le pseudo sans supprimer le monde', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const fetchMock = vi.fn((input: unknown) => {
      const url = String(input);
      if (url.includes('/api/player/logout')) {
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }
      return Promise.resolve(
        new Response(JSON.stringify(state()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const session = new RemoteGameSession();
    await session.load();
    await session.logoutPlayer();
    expect(session.needsPlayer()).toBe(true);
    expect(session.getPlayerPseudo()).toBeNull();
  });

  it('exporte le monde serveur et le remplace avec sauvegarde (B7)', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const fetchMock = vi.fn((input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/export')) {
        return Promise.resolve(
          new Response(JSON.stringify({ schemaVersion: 1, world: state(0, false).world }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.includes('/api/replace')) {
        expect(init?.method).toBe('POST');
        expect(JSON.parse(init?.body as string)).toEqual({ confirm: 'replace' });
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              backup: 'world.sqlite.bak-20261129-220000-000',
              ...state(4, false),
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify(state(0, false)), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const session = new RemoteGameSession();
    await session.load();
    const exported = JSON.parse(await session.exportSave()) as { schemaVersion: number };
    expect(exported.schemaVersion).toBe(1);
    const result = await session.replaceGame?.();
    expect(result?.backup).toContain('world.sqlite.bak-');
    expect(session.needsNewGame()).toBe(true);
  });

  it('remonte le refus du serveur pour une nouvelle partie', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: unknown) =>
        Promise.resolve(
          String(input).includes('/api/newgame')
            ? new Response(JSON.stringify({ ok: false, message: 'Graine invalide.' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
              })
            : new Response(JSON.stringify(state(0, false)), { status: 200 }),
        ),
      ),
    );
    const session = new RemoteGameSession();
    await session.load();
    await expect(session.newGame({ seed: -1, empireId: 0 })).rejects.toThrow('Graine invalide.');
  });
});
