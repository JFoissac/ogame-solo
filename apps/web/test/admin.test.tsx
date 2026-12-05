import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApp } from '../src/admin/AdminApp.tsx';

type Handler = (init?: RequestInit) => { status: number; body: unknown };
type Routes = Record<string, Handler>;

const ME = { ok: true, actor: 'cookie', adminEnabled: true, production: false, appEnv: 'development', expiresAtMs: 1 };
const HEALTH = {
  ok: true,
  version: '0.1.0',
  uptimeMs: 3_725_000,
  env: 'development',
  production: false,
  appEnv: 'development',
  worlds: { open: 1, maxOpen: 8, defaultPseudo: 'jeff', openSlugs: ['jeff'] },
  memory: { rssBytes: 50 * 1024 * 1024, heapUsedBytes: 20 * 1024 * 1024 },
  admin: { sessions: 2, auditRows: 17 },
  flags: {},
  allowTimeWarp: false,
  allowWorldDelete: false,
};
const PROD_LOCKED = { ...HEALTH, production: true, env: 'production', appEnv: 'production' as const };
const SUMMARY = {
  ok: true,
  day: 1,
  gameMs: 90_000_000,
  seq: 12,
  hash: 'abcdef0123456789',
  planets: [
    {
      id: 1,
      coord: { galaxy: 1, system: 42, position: 7 },
      name: 'Mère',
      resources: { metal: 0, crystal: 0, deuterium: 0 },
      ratesPerHour: { metal: 1234, crystal: 567, deuterium: 89 },
      buildingQueue: [],
    },
  ],
  fleetsEnVol: 0,
  attaquesEntrantes: 0,
  retention: { jour: 1, cadeauxNonReclames: 0, evenementDuJour: null },
};
const SESSIONS = {
  ok: true,
  adminSessions: [
    { tokenHash: 'SECRET-admin-hash', createdAtMs: 1_700_000_000_000, expiresAtMs: 1_800_000_000_000, lastSeenAtMs: 1, userAgent: 'Firefox test', ipHash: 'ip-abc' },
  ],
  playerSessions: [{ key: 'SECRET-player-hash', expiresAt: 1_800_000_000_000 }],
};
const row = (slug: string) => ({
  slug,
  legacy: false,
  sizeBytes: 4096,
  mtimeMs: 1_700_000_000_000,
  open: slug === 'jeff',
  started: true,
  saveVersion: 17,
  hash: `${slug}-hash-0123456789abcdef`,
  gameMs: 90_000_000,
  seq: 12,
});
const detail = (slug: string) => ({
  ok: true,
  world: {
    slug,
    started: true,
    saveVersion: 17,
    seq: slug === 'alice' ? 99 : 12,
    hash: `${slug}-hash`,
    gameMs: 90_000_000,
    planets: 3,
    empires: 4,
    tuning: {},
    llmActif: false,
    adminEvents: [],
    cadeauxNonReclames: 0,
  },
});

const LLM = {
  ok: true,
  metrics: {},
  llmEnabledMeta: '1',
  worldLlm: false,
  usage24h: { calls: 7, tokensIn: 1200, tokensOut: 300, costUsd: 0.0123, invalid: 1 },
  pendingJobs: [
    { decisionKey: 'strategy:2:5', kind: 'strategy', empireId: 2, attempts: 1, nextAttemptWallMs: 1_700_000_000_000, lastError: 'timeout' },
    { decisionKey: 'news:9', kind: 'world_news', empireId: null, attempts: 0, nextAttemptWallMs: 1_700_000_000_000, lastError: null },
  ],
  messages: [
    { decisionKey: 'news:1', kind: 'world_news', empireId: null, otherId: null, atGameMs: 3_600_000, text: 'Bref', source: 'llm', provider: 'x', createdWallMs: 1 },
    { decisionKey: 'dip:1', kind: 'diplomacy_message', empireId: 3, otherId: 1, atGameMs: 7_200_000, text: 'x'.repeat(200), source: 'fallback', provider: null, createdWallMs: 1 },
  ],
  state: {
    enabled: false,
    diplomacy: [],
    news: [],
    counters: { dayCalls: 3, monthCalls: 40, tokensIn: 5000, tokensOut: 900, costUsd: 0.4, budgetUsd: 5, invalid: 2 },
  },
};
const mem = (n: number) => ({ at: n * 3_600_000, kind: 'raided', otherId: 1, planetId: null, magnitude: n * 10 });
const empireRow = (id: number, name: string, power: number, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  alive: true,
  personality: 'warlord',
  posture: 'aggressive',
  plan: { goal: 'military', since: 0 },
  power,
  planets: 2,
  resourcesMilli: { metal: 5_000_000, crystal: 2_000_000, deuterium: 1_000_000 },
  fleets: 1,
  researchOrder: null,
  memory: [],
  ...extra,
});
const EMPIRES = [
  empireRow(2, 'Faible', 10),
  empireRow(3, 'Moyen', 500, { memory: [1, 2, 3, 4, 5].map(mem), aiLastError: 'boom' }),
  empireRow(4, 'Fort', 9000),
];
const spec = (label: string, max = 500) => ({ min: 0, max, step: 1, unit: 'pct', label });
const SPECS = {
  economyPct: spec('Production des mines'),
  directorIncidentCooldownDays: { min: 1, max: 30, step: 1, unit: 'days', label: 'Délai incidents' },
  calmDayProbPct: spec('Probabilité de journée calme', 60),
  expeditionAmbushPct: spec("Risque d'embuscade en expédition", 40),
  rareDropChancePct: spec('Chance de butin rare', 50),
  dailyRewardMultPct: spec('Récompense quotidienne'),
};
const TUNING = {
  economyPct: 150,
  directorIncidentCooldownDays: 5,
  calmDayProbPct: 12,
  expeditionAmbushPct: 13,
  rareDropChancePct: 10,
  dailyRewardMultPct: 100,
};

function baseRoutes(): Routes {
  return {
    'GET /api/admin/me': () => ({ status: 200, body: ME }),
    'GET /api/admin/health': () => ({ status: 200, body: HEALTH }),
    'GET /api/admin/worlds': () => ({ status: 200, body: { ok: true, worlds: [row('jeff'), row('alice')] } }),
    'GET /api/admin/worlds/jeff': () => ({ status: 200, body: detail('jeff') }),
    'GET /api/admin/worlds/alice': () => ({ status: 200, body: detail('alice') }),
    'GET /api/admin/worlds/jeff/backups': () => ({
      status: 200,
      body: { ok: true, backups: [{ name: 'jeff-20260101.sqlite', sizeBytes: 2048, mtimeMs: 1_700_000_000_000 }] },
    }),
    'GET /api/admin/worlds/alice/backups': () => ({ status: 200, body: { ok: true, backups: [] } }),
    'GET /api/admin/worlds/jeff/commands': () => ({
      status: 200,
      body: {
        ok: true,
        commands: [
          { id: 'c1', seq: 12, appliedAtMs: 1_700_000_000_000, gameMs: 1, type: 'enqueueBuilding', payload: { type: 'enqueueBuilding', planetId: 3, buildingId: 'metalMine', assist: true }, result: { ok: true } },
          { id: 'c2', seq: 11, appliedAtMs: 1_700_000_000_000, gameMs: 1, type: 'enqueueResearch', payload: { type: 'enqueueResearch', researchId: 'energyTechnology' }, result: { ok: true } },
          { id: 'c3', seq: 10, appliedAtMs: 1_700_000_000_000, gameMs: 1, type: 'enqueueUnit', payload: { type: 'enqueueUnit', planetId: 3, unitId: 'smallCargo', count: 5 }, result: { ok: true } },
          { id: 'c4', seq: 9, appliedAtMs: 1_700_000_000_000, gameMs: 1, type: 'launchFleet', payload: { type: 'launchFleet', mission: 'attack', target: { planetId: null, coord: { galaxy: 1, system: 42, position: 7 } } }, result: { ok: false, code: 'FLEET', message: 'x' } },
          { id: 'c5', seq: 8, appliedAtMs: 1_700_000_000_000, gameMs: 1, type: 'declareWar', payload: { type: 'declareWar', targetEmpireId: 4 }, result: { ok: true } },
          { id: 'c6', seq: 7, appliedAtMs: 1_700_000_000_000, gameMs: 1, type: 'chooseDecree', payload: { type: 'chooseDecree', buff: 'fuel' }, result: { ok: true } },
          { id: 'c7', seq: 6, appliedAtMs: 1_700_000_000_000, gameMs: 1, type: 'useItem', payload: { type: 'useItem', itemId: 'fuelCell' }, result: { ok: true } },
          { id: 'c8', seq: 5, appliedAtMs: 1_700_000_000_000, gameMs: 1, type: 'claimAdminGift', payload: { type: 'claimAdminGift', giftId: 'gift-9' }, result: { ok: true } },
          { id: 'c9', seq: 4, appliedAtMs: 1_700_000_000_000, gameMs: 1, type: 'build', payload: 'garbage', result: { ok: true } },
        ],
      },
    }),
    'GET /api/admin/worlds/alice/commands': () => ({ status: 200, body: { ok: true, commands: [] } }),
    'GET /api/admin/worlds/jeff/llm': () => ({ status: 200, body: LLM }),
    'GET /api/admin/worlds/jeff/ai/empires': () => ({ status: 200, body: { ok: true, empires: EMPIRES } }),
    'GET /api/admin/worlds/jeff/tuning': () => ({ status: 200, body: { ok: true, tuning: TUNING, specs: SPECS } }),
    'GET /api/admin/worlds/jeff/events': () => ({ status: 200, body: { ok: true, events: [] } }),
    'GET /api/admin/worlds/jeff/gifts': () => ({ status: 200, body: { ok: true, gifts: [] } }),
    'GET /api/admin/worlds/jeff/summary': () => ({ status: 200, body: SUMMARY }),
    'GET /api/admin/worlds/alice/summary': () => ({ status: 200, body: SUMMARY }),
    'GET /api/admin/worlds/jeff/invariants': () => ({ status: 200, body: { ok: true, violations: [] } }),
    'GET /api/admin/worlds/alice/invariants': () => ({ status: 200, body: { ok: true, violations: [] } }),
    'GET /api/admin/sessions': () => ({ status: 200, body: SESSIONS }),
  };
}

let routes: Routes;
const calls: string[] = [];
const requests: { method: string; path: string; body: unknown; contentType: string | null }[] = [];

function install(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string, init?: RequestInit) => {
      const path = input.split('?')[0] ?? input;
      const key = `${init?.method ?? 'GET'} ${path}`;
      calls.push(key);
      requests.push({
        method: init?.method ?? 'GET',
        path,
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
        contentType: new Headers(init?.headers).get('Content-Type'),
      });
      const handler = routes[key];
      const { status, body } = handler === undefined ? { status: 404, body: { ok: false, code: 'NOT_FOUND' } } : handler(init);
      return Promise.resolve(
        new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
      );
    }),
  );
}

beforeEach(() => {
  routes = baseRoutes();
  calls.length = 0;
  requests.length = 0;
  localStorage.clear();
  window.history.replaceState(null, '', '/admin');
  install();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('bandeau d’environnement', () => {
  it('affiche STAGING quand APP_ENV=staging même si NODE_ENV=production', async () => {
    routes['GET /api/admin/health'] = () => ({
      status: 200,
      body: { ...PROD_LOCKED, appEnv: 'staging' as const },
    });
    render(<AdminApp />);
    expect(await screen.findByText('STAGING')).toBeInTheDocument();
    expect(screen.queryByText('PROD')).toBeNull();
  });
});

describe('AdminApp', () => {
  it('affiche « Administration désactivée » quand /me répond 404', async () => {
    routes['GET /api/admin/me'] = () => ({ status: 404, body: { ok: false, code: 'NOT_FOUND', message: 'x' } });
    render(<AdminApp />);
    expect(await screen.findByRole('heading', { name: 'Administration désactivée' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Mot de passe')).toBeNull();
  });

  it('401 ⇒ login ; un login correct ouvre la coquille avec 5 onglets', async () => {
    let signedIn = false;
    routes['GET /api/admin/me'] = () =>
      signedIn ? { status: 200, body: ME } : { status: 401, body: { ok: false, code: 'ADMIN_REQUIRED' } };
    routes['POST /api/admin/login'] = (init) => {
      const raw = typeof init?.body === 'string' ? init.body : '{}';
      signedIn = (JSON.parse(raw) as { password?: string }).password === 'bon';
      return signedIn ? { status: 200, body: { ok: true, expiresAtMs: 1 } } : { status: 401, body: {} };
    };
    render(<AdminApp />);
    const input = await screen.findByLabelText('Mot de passe');
    await waitFor(() => {
      expect(input).toHaveFocus();
    });
    fireEvent.change(input, { target: { value: 'bon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    const tablist = await screen.findByRole('tablist');
    expect(within(tablist).getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Ops',
      'Mondes',
      'LLM',
      'IA',
      'LiveOps',
    ]);
    expect(await screen.findByText('DEV')).toBeInTheDocument();
  });

  it('mauvais mot de passe ⇒ erreur dans role="alert"', async () => {
    routes['GET /api/admin/me'] = () => ({ status: 401, body: { ok: false, code: 'ADMIN_REQUIRED' } });
    routes['POST /api/admin/login'] = () => ({ status: 401, body: { ok: false, code: 'ADMIN_REQUIRED' } });
    render(<AdminApp />);
    fireEvent.change(await screen.findByLabelText('Mot de passe'), { target: { value: 'faux' } });
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Mot de passe incorrect.');
    });
  });

  it('onglet Ops : stats réelles, puis changement de monde ⇒ ?world= et détail rechargé', async () => {
    render(<AdminApp />);
    expect(await screen.findByText('0.1.0')).toBeInTheDocument();
    expect(screen.getByText('1 h 2 min')).toBeInTheDocument();
    expect(await screen.findByText('jeff-20260101.sqlite')).toHaveAttribute(
      'href',
      '/api/admin/backups/jeff-20260101.sqlite',
    );
    fireEvent.change(screen.getByLabelText('Monde'), { target: { value: 'alice' } });
    await waitFor(() => {
      expect(window.location.search).toContain('world=alice');
    });
    expect(localStorage.getItem('ogame_admin_world')).toBe('alice');
    expect(await screen.findByText('99')).toBeInTheDocument();
    expect(calls).toContain('GET /api/admin/worlds/alice');
  });

  it('onglet Mondes : tableau, filtre et état vide des commandes', async () => {
    window.history.replaceState(null, '', '/admin?tab=worlds&world=alice');
    render(<AdminApp />);
    const table = await screen.findByRole('table', { name: /Mondes stockés/ });
    expect(within(table).getByText('jeff')).toBeInTheDocument();
    expect(within(table).getByText('alice')).toBeInTheDocument();
    expect(await screen.findByText('Aucune commande enregistrée pour ce monde.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filtrer'), { target: { value: 'JE' } });
    expect(within(table).queryByText('alice')).toBeNull();
  });

  it('onglet Mondes : colonne Action lisible, type brut en title, type inconnu générique', async () => {
    window.history.replaceState(null, '', '/admin?tab=worlds&world=jeff');
    render(<AdminApp />);
    const table = await screen.findByRole('table', { name: /Dernières commandes/ });
    expect(within(table).getByRole('columnheader', { name: 'Action' })).toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: 'Type' })).toBeNull();
    const cases: [string, string, string | null][] = [
      ['enqueueBuilding', 'Construction', 'Mine de métal · planète #3 · assisté'],
      ['enqueueResearch', 'Recherche', 'Technologie Énergie'],
      ['enqueueUnit', 'Chantier naval', '5 × Petit transporteur'],
      ['launchFleet', 'Lancement de flotte', 'Attaque · 1:42:7'],
      ['declareWar', 'Déclaration de guerre', 'empire #4'],
      ['chooseDecree', 'Choix de décret', 'carburant'],
      ['useItem', 'Utilisation d’objet', 'Cellule de carburant'],
      ['claimAdminGift', 'Réclamation de cadeau admin', 'gift-9'],
      ['build', 'Commande', null],
    ];
    for (const [type, title, detail] of cases) {
      const cell = within(table).getByTitle(type);
      expect(cell).toHaveTextContent(title);
      const row = cell.closest('tr');
      if (row === null) throw new Error('ligne absente');
      if (detail !== null) expect(within(row).getByText(detail)).toHaveClass('adm-meta');
      else expect(row.querySelector('.adm-meta')).toBeNull();
    }
  });

  it('500 sur /worlds ⇒ ErrorBox', async () => {
    routes['GET /api/admin/worlds'] = () => ({
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Erreur interne du serveur.' },
    });
    window.history.replaceState(null, '', '/admin?tab=worlds');
    render(<AdminApp />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Erreur interne du serveur.');
    expect(within(alert).getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });

  it('les onglets LLM, IA et LiveOps exigent un monde sélectionné', async () => {
    routes['GET /api/admin/worlds'] = () => ({ status: 200, body: { ok: true, worlds: [] } });
    render(<AdminApp />);
    fireEvent.click(await screen.findByRole('tab', { name: 'LLM' }));
    expect(await screen.findByText('Sélectionnez un monde')).toBeInTheDocument();
    expect(window.location.search).toContain('tab=llm');
  });

  it('onglet LLM : stats, jobs et messages', async () => {
    window.history.replaceState(null, '', '/admin?tab=llm&world=jeff');
    render(<AdminApp />);
    expect(await screen.findByText('Jobs en attente', { selector: 'h2' })).toBeInTheDocument();
    const stat = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;
    expect(stat('Interrupteur LLM du monde')).toBe('inactif');
    expect(stat('llm_enabled (base)')).toBe('1');
    expect(stat('Jobs en attente')).toBe('2');
    expect(stat('Appels jour / mois')).toBe('3 / 40');
    expect(screen.getByText(/7 appels/)).toBeInTheDocument();
    expect(screen.getByText('strategy:2:5')).toBeInTheDocument();
    expect(screen.getByTitle('Bref')).toHaveTextContent('Bref');
    const long = 'x'.repeat(200);
    expect(screen.getByTitle(long).textContent).toHaveLength(120);
    expect(screen.getByText('fallback')).toBeInTheDocument();
    expect(screen.getByText('Réponses invalides')).toBeInTheDocument();
  });

  it('onglet IA : tri par puissance et panneau de détail', async () => {
    window.history.replaceState(null, '', '/admin?tab=ai&world=jeff');
    render(<AdminApp />);
    const table = await screen.findByRole('table', { name: /Empires IA/ });
    const names = within(table)
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(names).toEqual(['Fort', 'Moyen', 'Faible']);
    expect(screen.queryByRole('complementary')).toBeNull();
    fireEvent.click(within(table).getByRole('button', { name: 'Moyen' }));
    const aside = screen.getByRole('complementary');
    expect(within(table).getByRole('button', { name: 'Moyen' })).toHaveAttribute('aria-current', 'true');
    expect(within(aside).getAllByRole('listitem')).toHaveLength(5);
    expect(within(aside).getByText(/Dernière erreur IA : boom/)).toBeInTheDocument();
  });

  it('onglet LiveOps : tous les curseurs actifs, sans badge, vides', async () => {
    window.history.replaceState(null, '', '/admin?tab=liveops&world=jeff');
    render(<AdminApp />);
    expect(await screen.findByRole('heading', { name: 'Tuning' })).toBeInTheDocument();
    expect(screen.getAllByRole('slider')).toHaveLength(Object.keys(SPECS).length);
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toHaveValue('150');
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toBeEnabled();
    expect(screen.queryByText('non branché')).toBeNull();
    for (const slider of screen.getAllByRole('slider')) expect(slider).toBeEnabled();
    expect(screen.getByText('Aucun événement.')).toBeInTheDocument();
    expect(screen.getByText('Aucun cadeau.')).toBeInTheDocument();
  });

  it('500 sur /llm ⇒ ErrorBox, Réessayer refait l’appel', async () => {
    let fail = true;
    routes['GET /api/admin/worlds/jeff/llm'] = () =>
      fail ? { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Panne LLM.' } } : { status: 200, body: LLM };
    window.history.replaceState(null, '', '/admin?tab=llm&world=jeff');
    render(<AdminApp />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Panne LLM.');
    const before = calls.filter((key) => key === 'GET /api/admin/worlds/jeff/llm').length;
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('strategy:2:5')).toBeInTheDocument();
    expect(calls.filter((key) => key === 'GET /api/admin/worlds/jeff/llm').length).toBe(before + 1);
  });

  it('aucune requête non-GET après le montage des 5 onglets', async () => {
    render(<AdminApp />);
    for (const name of ['Ops', 'Mondes', 'LLM', 'IA', 'LiveOps']) {
      fireEvent.click(await screen.findByRole('tab', { name }));
    }
    expect(await screen.findByRole('heading', { name: 'Tuning' })).toBeInTheDocument();
    await waitFor(() => {
      expect(calls).toContain('GET /api/admin/worlds/jeff/gifts');
    });
    expect(calls).toContain('GET /api/admin/worlds/jeff/llm');
    expect(calls).toContain('GET /api/admin/worlds/jeff/ai/empires');
    expect(calls.filter((key) => !key.startsWith('GET ')).length).toBe(0);
  });
});

const writes = () => requests.filter((request) => request.method !== 'GET');

async function openLiveOps(): Promise<void> {
  window.history.replaceState(null, '', '/admin?tab=liveops&world=jeff');
  render(<AdminApp />);
  await screen.findByRole('heading', { name: 'Tuning' });
}

describe('LiveOps — écritures', () => {
  it('tuning : deux curseurs ⇒ un seul POST avec les seules clés modifiées ; Annuler de la modale ⇒ rien', async () => {
    routes['POST /api/admin/worlds/jeff/tuning'] = () => ({ status: 200, body: { ok: true, before: {}, after: {} } });
    await openLiveOps();
    fireEvent.change(screen.getByRole('slider', { name: 'Production des mines' }), { target: { value: '200' } });
    fireEvent.change(screen.getByRole('slider', { name: 'Délai incidents' }), { target: { value: '7' } });
    expect(screen.getByText('2 réglages modifiés')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Appliquer' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('150 → 200 %')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Appliquer' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmer' }));
    expect(await screen.findByText('Tuning appliqué')).toBeInTheDocument();
    expect(writes()).toEqual([
      {
        method: 'POST',
        path: '/api/admin/worlds/jeff/tuning',
        body: { patch: { economyPct: 200, directorIncidentCooldownDays: 7 } },
        contentType: 'application/json',
      },
    ]);
  });

  it('tuning : un mouvement de curseur seul n’émet aucun POST', async () => {
    await openLiveOps();
    fireEvent.change(screen.getByRole('slider', { name: 'Production des mines' }), { target: { value: '180' } });
    fireEvent.change(screen.getByRole('slider', { name: 'Production des mines' }), { target: { value: '190' } });
    await waitFor(() => {
      expect(screen.getByText('1 réglage modifié')).toBeInTheDocument();
    });
    expect(writes()).toHaveLength(0);
  });

  it('tuning : 400 serveur ⇒ message affiché, brouillon intact', async () => {
    routes['POST /api/admin/worlds/jeff/tuning'] = () => ({
      status: 400,
      body: { ok: false, code: 'BAD_REQUEST', message: 'Réglage hors bornes.' },
    });
    await openLiveOps();
    fireEvent.change(screen.getByRole('slider', { name: 'Production des mines' }), { target: { value: '220' } });
    fireEvent.click(screen.getByRole('button', { name: 'Appliquer' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmer' }));
    expect(await screen.findByText('Réglage hors bornes.')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toHaveValue('220');
    expect(screen.getByText('1 réglage modifié')).toBeInTheDocument();
  });

  it('événement : validation client, convoi désactivé, création avec bornes en temps de jeu', async () => {
    routes['POST /api/admin/worlds/jeff/events'] = () => ({ status: 200, body: { ok: true, event: { id: 'evt-1' } } });
    await openLiveOps();
    fireEvent.click(screen.getByRole('button', { name: 'Créer un événement' }));
    expect(screen.getByRole('option', { name: /aucun modèle de convoi/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Durée (minutes)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Créer' }));
    expect(screen.getByLabelText('Titre')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Titre requis.')).toBeInTheDocument();
    expect(screen.getByLabelText('Durée (minutes)')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Titre'), { target: { value: 'Ruée sur le métal' } });
    fireEvent.change(screen.getByLabelText('Durée (minutes)'), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: '+10 min' }));
    expect(screen.getByText(/Boost production métal \+25 % de J2 01:10 à J2 02:10/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Créer' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmer' }));
    expect(await screen.findByText('Événement créé')).toBeInTheDocument();
    const gameMs = 90_000_000;
    expect(writes()).toEqual([
      {
        method: 'POST',
        path: '/api/admin/worlds/jeff/events',
        body: {
          event: {
            kind: 'globalModifier',
            title: 'Ruée sur le métal',
            description: '',
            startsAtMs: gameMs + 10 * 60_000,
            endsAtMs: gameMs + 70 * 60_000,
            journal: true,
            modifierKind: 'metalBoost',
            modifierPct: 25,
          },
        },
        contentType: 'application/json',
      },
    ]);
  });

  it('cadeau : aperçu puis POST au bon format ; quantité invalide ⇒ aucun appel', async () => {
    routes['POST /api/admin/worlds/jeff/gifts'] = () => ({ status: 200, body: { ok: true, gift: { id: 'gift-1' } } });
    await openLiveOps();
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer un cadeau' }));
    fireEvent.change(screen.getByLabelText('Titre'), { target: { value: 'Merci !' } });
    fireEvent.change(screen.getByLabelText('Heures de production'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter un objet' }));
    fireEvent.change(screen.getByLabelText('Objet 1'), { target: { value: 'repairKit' } });
    fireEvent.change(screen.getByLabelText('Quantité 1'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    expect(screen.getByLabelText('Quantité 1')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Quantité 1'), { target: { value: '3' } });
    const card = screen.getByRole('article', { name: 'Aperçu du colis' });
    expect(within(card).getByText('Colis spécial reçu')).toBeInTheDocument();
    expect(within(card).getByText(/2 h de production · objets Kit de réparation ×3/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmer' }));
    expect(await screen.findByText('Cadeau envoyé')).toBeInTheDocument();
    expect(writes()).toEqual([
      {
        method: 'POST',
        path: '/api/admin/worlds/jeff/gifts',
        body: {
          gift: { title: 'Merci !', message: '', payload: { hoursOfProduction: 2, items: [{ itemId: 'repairKit', count: 3 }] } },
        },
        contentType: 'application/json',
      },
    ]);
  });

  it('annuler un événement actif ⇒ DELETE avec corps JSON', async () => {
    routes['GET /api/admin/worlds/jeff/events'] = () => ({
      status: 200,
      body: {
        ok: true,
        events: [
          { id: 'evt-3', kind: 'globalModifier', title: 'Boost', description: '', startsAtMs: 0, endsAtMs: 200_000_000, journal: false },
        ],
      },
    });
    routes['DELETE /api/admin/worlds/jeff/events/evt-3'] = () => ({
      status: 200,
      body: { ok: true, eventId: 'evt-3', wasActive: true },
    });
    await openLiveOps();
    fireEvent.click(await screen.findByRole('button', { name: "Annuler l'événement Boost" }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: "Annuler l'événement" }));
    expect(await screen.findByText('Événement annulé')).toBeInTheDocument();
    expect(writes()).toEqual([
      { method: 'DELETE', path: '/api/admin/worlds/jeff/events/evt-3', body: {}, contentType: 'application/json' },
    ]);
  });
});

const count = (key: string) => calls.filter((call) => call === key).length;
const writeSummary = () => writes().map(({ method, path, body }) => ({ method, path, body }));

function openTab(tab: string, world = 'alice'): void {
  window.history.replaceState(null, '', `/admin?tab=${tab}&world=${world}`);
  render(<AdminApp />);
}

async function openWorldAction(name: 'Réinitialiser' | 'Supprimer'): Promise<HTMLElement> {
  openTab('worlds');
  fireEvent.click(await screen.findByRole('button', { name }));
  return screen.getByRole('dialog');
}

describe('Actions de monde, sessions, LLM, IA et invariants', () => {
  it('« Sauvegarder maintenant » ⇒ un POST backup puis liste rechargée', async () => {
    routes['POST /api/admin/worlds/alice/backup'] = () => ({
      status: 200,
      body: { ok: true, file: 'alice-20261205.sqlite', sizeBytes: 2048 },
    });
    openTab('worlds');
    const button = await screen.findByRole('button', { name: 'Sauvegarder maintenant' });
    const before = count('GET /api/admin/worlds/alice/backups');
    fireEvent.click(button);
    expect(await screen.findByText(/Sauvegarde créée : alice-20261205\.sqlite \(2 Ko\)/)).toBeInTheDocument();
    expect(writeSummary()).toEqual([{ method: 'POST', path: '/api/admin/worlds/alice/backup', body: {} }]);
    expect(count('GET /api/admin/worlds/alice/backups')).toBe(before + 1);
  });

  it('reset : saisie fausse ⇒ bouton désactivé ; saisie exacte ⇒ POST { confirm } ; 403 ⇒ explication sans second appel', async () => {
    routes['POST /api/admin/worlds/alice/reset'] = () => ({
      status: 403,
      body: { ok: false, code: 'FORBIDDEN_IN_PRODUCTION', message: 'Action interdite en production.' },
    });
    const dialog = await openWorldAction('Réinitialiser');
    const confirm = within(dialog).getByRole('button', { name: 'Réinitialiser' });
    fireEvent.change(within(dialog).getByLabelText(/Saisissez/), { target: { value: 'faux' } });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(writes()).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText(/Saisissez/), { target: { value: 'alice' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(await screen.findByText('Action refusée en production (ALLOW_WORLD_DELETE=1 requis).')).toBeInTheDocument();
    expect(writeSummary()).toEqual([{ method: 'POST', path: '/api/admin/worlds/alice/reset', body: { confirm: 'alice' } }]);
  });

  it('suppression : saisie exacte ⇒ un DELETE { confirm }', async () => {
    routes['DELETE /api/admin/worlds/alice/delete'] = () => ({ status: 200, body: { ok: true, removed: [] } });
    const dialog = await openWorldAction('Supprimer');
    expect(within(dialog).getByText(/irréversible/)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Supprimer définitivement' });
    fireEvent.change(within(dialog).getByLabelText(/Saisissez/), { target: { value: 'alic' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Saisissez/), { target: { value: 'alice' } });
    fireEvent.click(confirm);
    expect(await screen.findByText('Monde alice supprimé')).toBeInTheDocument();
    expect(writeSummary()).toEqual([{ method: 'DELETE', path: '/api/admin/worlds/alice/delete', body: { confirm: 'alice' } }]);
  });

  it('production sans allowWorldDelete : reset et suppression désactivés, aucun appel', async () => {
    routes['GET /api/admin/health'] = () => ({ status: 200, body: PROD_LOCKED });
    openTab('worlds');
    const reset = await screen.findByRole('button', { name: 'Réinitialiser' });
    await waitFor(() => {
      expect(reset).toBeDisabled();
    });
    const remove = screen.getByRole('button', { name: 'Supprimer' });
    expect(remove).toBeDisabled();
    fireEvent.click(reset);
    fireEvent.click(remove);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Action refusée en production (ALLOW_WORLD_DELETE=1 requis).')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it('sessions : tableau sans jeton, révocation ⇒ DELETE /api/admin/sessions après confirmation', async () => {
    routes['DELETE /api/admin/sessions'] = () => ({ status: 200, body: { ok: true, revoked: { admin: 1, players: 1 } } });
    openTab('worlds');
    const table = await screen.findByRole('table', { name: 'Sessions admin et joueur actives' });
    expect(within(table).getByText('Firefox test')).toBeInTheDocument();
    expect(within(table).getByText('ip-abc')).toBeInTheDocument();
    expect(within(table).getByText('joueur')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('SECRET');
    fireEvent.click(screen.getByRole('button', { name: 'Révoquer toutes les sessions' }));
    expect(writes()).toHaveLength(0);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Révoquer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sessions révoquées ; reconnexion nécessaire');
    expect(writeSummary()).toEqual([{ method: 'DELETE', path: '/api/admin/sessions', body: {} }]);
  });

  it('LLM : l’interrupteur envoie un seul POST { enabled: false } ; 501 sur le drain ⇒ message dédié', async () => {
    routes['GET /api/admin/worlds/jeff/llm'] = () => ({ status: 200, body: { ...LLM, worldLlm: true } });
    routes['POST /api/admin/worlds/jeff/llm'] = () => ({ status: 200, body: { ok: true, enabled: false } });
    routes['POST /api/admin/worlds/jeff/llm/drain'] = () => ({
      status: 501,
      body: { ok: false, code: 'NOT_IMPLEMENTED', message: 'brut' },
    });
    openTab('llm', 'jeff');
    const toggle = await screen.findByRole('switch', { name: /LLM du monde \(actif\)/ });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Désactiver' }));
    expect(await screen.findByText('LLM du monde désactivé')).toBeInTheDocument();
    expect(writeSummary()).toEqual([{ method: 'POST', path: '/api/admin/worlds/jeff/llm', body: { enabled: false } }]);
    fireEvent.click(screen.getByRole('button', { name: 'Vider la file (drainOnce)' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Aucun service LLM configuré sur ce serveur.');
    expect(screen.queryByText('brut')).toBeNull();
  });

  it('LLM : drain masqué en production sans allowTimeWarp', async () => {
    routes['GET /api/admin/health'] = () => ({ status: 200, body: PROD_LOCKED });
    openTab('llm', 'jeff');
    expect(await screen.findByText('drain réservé au staging')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Vider la file (drainOnce)' })).toBeNull();
  });

  it('IA : déclencheur Stratégie ⇒ POST { empireId, cycle: strategy }', async () => {
    routes['POST /api/admin/worlds/jeff/ai/trigger'] = () => ({ status: 200, body: { ok: true, cycle: 'strategy', empireId: 4 } });
    openTab('ai', 'jeff');
    fireEvent.click(within(await screen.findByRole('table', { name: /Empires IA/ })).getByRole('button', { name: 'Fort' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forcer le cycle Stratégie de Fort' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Forcer un cycle IA sur Fort ?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lancer Stratégie' }));
    expect(await screen.findByText('Cycle Stratégie exécuté pour Fort')).toBeInTheDocument();
    expect(writeSummary()).toEqual([
      { method: 'POST', path: '/api/admin/worlds/jeff/ai/trigger', body: { empireId: 4, cycle: 'strategy' } },
    ]);
  });

  it('IA : en production sans allowTimeWarp, déclencheurs désactivés', async () => {
    routes['GET /api/admin/health'] = () => ({ status: 200, body: PROD_LOCKED });
    openTab('ai', 'jeff');
    fireEvent.click(within(await screen.findByRole('table', { name: /Empires IA/ })).getByRole('button', { name: 'Moyen' }));
    for (const label of ['Stratégie', 'Opérations', 'Directeur']) {
      expect(screen.getByRole('button', { name: `Forcer le cycle ${label} de Moyen` })).toBeDisabled();
    }
    expect(screen.getByText('refusé en production (ALLOW_TIME_WARP=1 requis)')).toBeInTheDocument();
  });

  it('Ops : invariants vides ⇒ « aucune violation » ; sinon liste ; résumé par planète', async () => {
    openTab('ops', 'jeff');
    expect(await screen.findByText('aucune violation')).toBeInTheDocument();
    expect(screen.getByText('1:42:7')).toBeInTheDocument();
    expect(screen.getByText(/^1\s234$/)).toBeInTheDocument();
    routes['GET /api/admin/worlds/jeff/invariants'] = () => ({
      status: 200,
      body: { ok: true, violations: ['flotte 3 orpheline', 'stock négatif planète 1'] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Vérifier' }));
    const list = await screen.findByRole('list');
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'flotte 3 orpheline',
      'stock négatif planète 1',
    ]);
    expect(writes()).toHaveLength(0);
  });
});

describe('Refonte Studio d’Exploitation — nouvelles fonctionnalités', () => {
  it('coquille : fil d’Ariane et lien discret Retour au jeu', async () => {
    render(<AdminApp />);
    const nav = await screen.findByLabelText("Fil d'Ariane");
    await waitFor(() => {
      expect(nav).toHaveTextContent('Monde jeff');
    });
    expect(nav).toHaveTextContent('Ops');
    expect(screen.getByRole('link', { name: 'Retour au jeu' })).toHaveAttribute('href', '/');
  });

  it('presets LiveOps : Rapide (×2), Bac à sable (×4) borné, champ numérique, rétablissement individuel et Défaut', async () => {
    routes['GET /api/admin/worlds/jeff/tuning'] = () => ({
      status: 200,
      body: {
        ok: true,
        tuning: { ...TUNING, fleetSpeedPct: 100 },
        specs: { ...SPECS, fleetSpeedPct: spec('Vitesse des flottes', 300) },
      },
    });
    await openLiveOps();

    fireEvent.click(screen.getByRole('button', { name: 'Rapide (×2)' }));
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toHaveValue('200');
    expect(screen.getByRole('slider', { name: 'Vitesse des flottes' })).toHaveValue('200');
    expect(writes()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Bac à sable (×4)' }));
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toHaveValue('400');
    expect(screen.getByRole('slider', { name: 'Vitesse des flottes' })).toHaveValue('300');

    fireEvent.click(screen.getByRole('button', { name: 'Rétablir Production des mines' }));
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toHaveValue('150');
    expect(screen.getByText('1 réglage modifié')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Production des mines (valeur)' }), { target: { value: '250' } });
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toHaveValue('250');

    fireEvent.click(screen.getByRole('button', { name: 'Défaut (100 %)' }));
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toHaveValue('100');
    expect(screen.getByRole('slider', { name: 'Vitesse des flottes' })).toHaveValue('100');

    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }));
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toHaveValue('100');
  });

  it('IA : traductions FR, tri par flottes et fermeture de l’inspecteur', async () => {
    routes['GET /api/admin/worlds/jeff/ai/empires'] = () => ({
      status: 200,
      body: {
        ok: true,
        empires: [
          empireRow(10, 'Alpha', 900, {
            personality: 'raider',
            posture: 'consolidate',
            plan: { goal: 'economy', since: 0 },
            fleets: 1,
            researchOrder: { researchId: 'energyTechnology', targetLevel: 3, finishAt: 3_600_000 },
            llmDirective: { goal: 'expand', expiresAt: 7_200_000 },
            memory: [{ at: 3_600_000, kind: 'raidWon', otherId: 11, magnitude: 420 }],
          }),
          empireRow(11, 'Beta', 200, {
            personality: 'miner',
            posture: 'defend',
            plan: { goal: 'research', since: 0 },
            fleets: 6,
            resourcesMilli: { metal: 40_000_000, crystal: 10_000_000, deuterium: 0 },
          }),
        ],
      },
    });
    openTab('ai', 'jeff');

    const table = await screen.findByRole('table', { name: /Empires IA/ });
    expect(within(table).getByTitle('raider')).toHaveTextContent('Pilleur');
    expect(within(table).getByTitle('miner')).toHaveTextContent('Mineur');
    expect(within(table).getByTitle('consolidate / economy')).toHaveTextContent('Consolidation / Économie');
    expect(within(table).getByTitle('energyTechnology')).toHaveTextContent('Technologie Énergie 3');
    expect(within(table).getByTitle('expand')).toHaveTextContent('Expansion');

    fireEvent.click(within(table).getByRole('columnheader', { name: 'Flottes en vol' }));
    const sortedNames = within(table)
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(sortedNames).toEqual(['Beta', 'Alpha']);

    fireEvent.click(within(table).getByRole('button', { name: 'Alpha' }));
    const aside = screen.getByRole('complementary');
    expect(within(aside).getByTitle('raidWon')).toHaveTextContent('Raid remporté');
    fireEvent.click(within(aside).getByRole('button', { name: 'Fermer l’inspecteur' }));
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('Mondes : filtre commandes par statut/texte et pagination 15 lignes', async () => {
    const manyCommands = Array.from({ length: 18 }, (_, i) => ({
      id: `cmd-${i}`,
      seq: 100 - i,
      appliedAtMs: 1_700_000_000_000,
      gameMs: 1,
      type: i < 2 ? 'launchFleet' : 'enqueueBuilding',
      payload:
        i < 2
          ? { type: 'launchFleet', mission: 'attack', target: { planetId: null, coord: { galaxy: 1, system: 10, position: 5 } } }
          : { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' },
      result: i < 2 ? { ok: false, code: 'FLEET', message: 'impossible' } : { ok: true },
    }));
    routes['GET /api/admin/worlds/jeff/commands'] = () => ({ status: 200, body: { ok: true, commands: manyCommands } });
    openTab('worlds', 'jeff');

    const table = await screen.findByRole('table', { name: /Dernières commandes/ });
    expect(within(table).getAllByRole('row')).toHaveLength(16);

    fireEvent.click(screen.getByRole('button', { name: 'Afficher plus' }));
    expect(within(table).getAllByRole('row')).toHaveLength(19);

    fireEvent.click(screen.getByRole('button', { name: 'Refusées' }));
    expect(within(table).getAllByRole('row')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(within(table).getAllByRole('row')).toHaveLength(16);

    fireEvent.click(screen.getByRole('button', { name: 'Toutes' }));
    fireEvent.change(screen.getByLabelText('Filtrer les commandes'), { target: { value: 'flotte' } });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
  });
});
