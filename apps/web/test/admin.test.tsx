import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApp } from '../src/admin/AdminApp.tsx';

type Handler = (init?: RequestInit) => { status: number; body: unknown };
type Routes = Record<string, Handler>;

const ME = { ok: true, actor: 'cookie', adminEnabled: true, production: false, expiresAtMs: 1 };
const HEALTH = {
  ok: true,
  version: '0.1.0',
  uptimeMs: 3_725_000,
  env: 'development',
  production: false,
  worlds: { open: 1, maxOpen: 8, defaultPseudo: 'jeff', openSlugs: ['jeff'] },
  memory: { rssBytes: 50 * 1024 * 1024, heapUsedBytes: 20 * 1024 * 1024 },
  admin: { sessions: 2, auditRows: 17 },
  flags: {},
  allowTimeWarp: false,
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
          { id: 'c1', seq: 12, appliedAtMs: 1_700_000_000_000, gameMs: 1, type: 'build', payload: {}, result: { ok: true } },
        ],
      },
    }),
    'GET /api/admin/worlds/alice/commands': () => ({ status: 200, body: { ok: true, commands: [] } }),
    'GET /api/admin/worlds/jeff/llm': () => ({ status: 200, body: LLM }),
    'GET /api/admin/worlds/jeff/ai/empires': () => ({ status: 200, body: { ok: true, empires: EMPIRES } }),
    'GET /api/admin/worlds/jeff/tuning': () => ({ status: 200, body: { ok: true, tuning: TUNING, specs: SPECS } }),
    'GET /api/admin/worlds/jeff/events': () => ({ status: 200, body: { ok: true, events: [] } }),
    'GET /api/admin/worlds/jeff/gifts': () => ({ status: 200, body: { ok: true, gifts: [] } }),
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

  it('onglet LiveOps : curseurs phase 1 actifs, phase 2 désactivés avec badge, vides', async () => {
    window.history.replaceState(null, '', '/admin?tab=liveops&world=jeff');
    render(<AdminApp />);
    expect(await screen.findByRole('heading', { name: 'Tuning' })).toBeInTheDocument();
    expect(screen.getAllByRole('slider')).toHaveLength(Object.keys(SPECS).length);
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toHaveValue('150');
    expect(screen.getByRole('slider', { name: 'Production des mines' })).toBeEnabled();
    expect(screen.getAllByText('non branché')).toHaveLength(4);
    for (const key of ['calmDayProbPct', 'expeditionAmbushPct', 'rareDropChancePct', 'dailyRewardMultPct']) {
      const box = screen.getByTestId(`tuning-${key}`);
      expect(within(box).getByText('non branché')).toBeInTheDocument();
      expect(within(box).getByRole('slider')).toBeDisabled();
    }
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
