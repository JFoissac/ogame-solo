import { afterEach, describe, expect, it, vi } from 'vitest';
import { catalog } from '@ogame/data';
import { createWorld, DEFAULT_CONFIG, hashWorld } from '@ogame/sim';
import { RemoteGameSession } from '../src/session/remoteSession.ts';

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

function state(seq = 3) {
  const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
  world.nowMs = 12_345;
  return { saveVersion: 3, seq, hash: hashWorld(world), gameMs: world.nowMs, world };
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeSocket.instances = [];
});

describe('RemoteGameSession', () => {
  it('charge un snapshot serveur et garde selectPlanet local', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(state()), { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    const session = new RemoteGameSession();
    const result = await session.load();
    expect(result.status).toBe('loaded');
    expect(session.getView().world.nowMs).toBe(12_345);
    expect(session.getPreviews().buildings.length).toBeGreaterThan(0);
    const select = await session.command({ type: 'selectPlanet', planetId: 1 });
    expect(select.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('applique les snapshots WebSocket sans sauter les séquences', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(state(3)), { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    const session = new RemoteGameSession();
    await session.load();
    const socket = FakeSocket.instances[0];
    if (socket === undefined) throw new Error('socket absent');
    socket.emit('message', {
      data: JSON.stringify({ type: 'state', ...state(4) }),
    });
    expect(session.getView().world.nowMs).toBe(12_345);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('demande une connexion quand le serveur répond 401', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 401 }))));
    const session = new RemoteGameSession();
    const result = await session.load();
    expect(result.status).toBe('error');
    expect(session.needsLogin()).toBe(true);
  });
});
