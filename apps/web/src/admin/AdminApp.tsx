import { useEffect, useRef, useState, type ComponentType, type FormEvent, type KeyboardEvent, type SVGProps } from 'react';
import { adminFetch, isAdminApiError, type AdminHealth } from './api.ts';
import { AuthProvider, useAdminAuth } from './auth.tsx';
import {
  IconArrowLeft,
  IconBot,
  IconCpu,
  IconGlobe,
  IconLogOut,
  IconServer,
  IconSliders,
} from './components/icons.tsx';
import { Badge, Empty, ErrorBox, Spinner } from './components/ui.tsx';
import { AiTab } from './tabs/AiTab.tsx';
import { LiveOpsTab } from './tabs/LiveOpsTab.tsx';
import { LlmTab } from './tabs/LlmTab.tsx';
import { OpsTab } from './tabs/OpsTab.tsx';
import { WorldsTab } from './tabs/WorldsTab.tsx';
import { WorldProvider, useWorldSelection } from './worldContext.tsx';

interface TabDef {
  id: 'ops' | 'worlds' | 'llm' | 'ai' | 'liveops';
  label: string;
  group: 'server' | 'world';
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

const TABS: readonly TabDef[] = [
  { id: 'ops', label: 'Ops', group: 'server', icon: IconServer },
  { id: 'worlds', label: 'Mondes', group: 'server', icon: IconGlobe },
  { id: 'llm', label: 'LLM', group: 'world', icon: IconCpu },
  { id: 'ai', label: 'IA', group: 'world', icon: IconBot },
  { id: 'liveops', label: 'LiveOps', group: 'world', icon: IconSliders },
] as const;

type TabId = TabDef['id'];

function tabFromUrl(): TabId {
  const value = new URLSearchParams(window.location.search).get('tab');
  return TABS.find((tab) => tab.id === value)?.id ?? 'ops';
}

export function AdminApp() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}

function Gate() {
  const { status } = useAdminAuth();
  if (status === 'loading') {
    return (
      <main className="adm-center">
        <Spinner label="Vérification de la session…" />
      </main>
    );
  }
  if (status === 'disabled') {
    return (
      <main className="adm-center">
        <div className="adm-card">
          <h1 className="adm-h1">Administration désactivée</h1>
          <p>
            <code>ADMIN_ENABLED=0</code> sur ce serveur : les routes <code>/api/admin/*</code> répondent 404.
          </p>
        </div>
      </main>
    );
  }
  if (status === 'signed-out') return <LoginScreen />;
  return (
    <WorldProvider>
      <Shell />
    </WorldProvider>
  );
}

function LoginScreen() {
  const { login, error: sessionError } = useAdminAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const shownError =
    error ?? (sessionError !== null ? 'Serveur injoignable ou en erreur ; réessayez.' : null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login(password);
    } catch (caught) {
      if (isAdminApiError(caught) && caught.status === 401) setError('Mot de passe incorrect.');
      else if (isAdminApiError(caught) && caught.status === 429) {
        setError(`Trop de tentatives ; réessayez dans ${caught.retryAfterSeconds ?? 60} s.`);
      } else setError('Connexion impossible : serveur injoignable ou en erreur.');
      inputRef.current?.focus();
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="adm-center">
      <form className="adm-card adm-login" onSubmit={(event) => void submit(event)}>
        <div className="adm-login__brand">
          <span className="adm-brand__kicker">Console d’exploitation</span>
          <h1 className="adm-h1">Administration — Héritage Stellaire</h1>
        </div>
        <label htmlFor="admin-password" className="adm-label">
          Mot de passe
        </label>
        <input
          ref={inputRef}
          id="admin-password"
          className="adm-input"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-describedby="admin-login-error"
          aria-invalid={shownError !== null}
        />
        <div id="admin-login-error" className="adm-login__error" role="alert" aria-live="assertive">
          {shownError}
        </div>
        <button type="submit" className="adm-btn adm-btn--primary" disabled={pending}>
          {pending ? 'Connexion…' : 'Se connecter'}
        </button>
      </form>
    </main>
  );
}

function Shell() {
  const { logout } = useAdminAuth();
  const { worlds, selected, select } = useWorldSelection();
  const [tab, setTab] = useState<TabId>(tabFromUrl);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [healthError, setHealthError] = useState<unknown>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    adminFetch<AdminHealth>('/api/admin/health').then(setHealth, setHealthError);
  }, []);

  const activate = (id: TabId) => {
    setTab(id);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', id);
    window.history.replaceState(null, '', url);
  };

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const isNext = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const isPrev = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!isNext && !isPrev) return;
    event.preventDefault();
    const next = (index + (isNext ? 1 : TABS.length - 1)) % TABS.length;
    const target = TABS[next];
    if (target === undefined) return;
    activate(target.id);
    tabRefs.current[next]?.focus();
  };

  // Le bandeau suit l'étiquette déclarée (`APP_ENV`), pas NODE_ENV : un staging
  // tourne en `NODE_ENV=production` et doit s'afficher STAGING. La garde des
  // routes dev, elle, reste basée sur `production` (NODE_ENV).
  const appEnv = health?.appEnv ?? null;
  const envLabel = appEnv === null ? null : appEnv === 'production' ? 'PROD' : appEnv === 'staging' ? 'STAGING' : 'DEV';
  const selectedWorld = worlds.find((world) => world.slug === selected) ?? null;
  const currentTab = TABS.find((item) => item.id === tab) ?? TABS[0];
  const serverTabs = TABS.filter((item) => item.group === 'server');
  const worldTabs = TABS.filter((item) => item.group === 'world');

  const renderTabButton = (item: TabDef, index: number) => {
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        ref={(node) => {
          tabRefs.current[index] = node;
        }}
        type="button"
        role="tab"
        id={`tab-${item.id}`}
        aria-selected={tab === item.id}
        aria-controls={`panel-${item.id}`}
        tabIndex={tab === item.id ? 0 : -1}
        className="adm-tab"
        onClick={() => activate(item.id)}
        onKeyDown={(event) => onTabKey(event, index)}
      >
        <Icon className="adm-tab__icon" />
        <span>{item.label}</span>
      </button>
    );
  };

  return (
    <div className="adm-shell">
      <nav className="adm-sidebar" aria-label="Navigation administration">
        <div className="adm-sidebar__brand">
          <div className="adm-brand__dot" aria-hidden="true" />
          <div>
            <p className="adm-brand__name">Héritage Stellaire</p>
            <p className="adm-brand__sub">Studio d’exploitation</p>
          </div>
        </div>
        <div className="adm-sidebar__nav" role="tablist" aria-label="Sections d'administration">
          <div className="adm-nav-group">
            <p className="adm-nav-group__label">Serveur</p>
            {serverTabs.map((item) => renderTabButton(item, TABS.indexOf(item)))}
          </div>
          <div className="adm-nav-group">
            <p className="adm-nav-group__label">Monde actif</p>
            <div className="adm-world-card">
              <div className="adm-world-card__head">
                <label htmlFor="admin-world-select" className="adm-world-card__label">
                  Monde
                </label>
                {selectedWorld !== null && (
                  <span className={`adm-status-pill ${selectedWorld.open ? 'adm-status-pill--open' : ''}`}>
                    <span className="adm-status-dot" aria-hidden="true" />
                    {selectedWorld.open ? 'ouvert' : 'fermé'}
                  </span>
                )}
              </div>
              <select
                id="admin-world-select"
                className="adm-input adm-world-card__select"
                value={selected ?? ''}
                onChange={(event) => select(event.target.value)}
                disabled={worlds.length === 0}
              >
                {worlds.length === 0 && <option value="">aucun</option>}
                {worlds.map((world) => (
                  <option key={world.slug} value={world.slug}>
                    {world.slug}
                  </option>
                ))}
              </select>
            </div>
            {worldTabs.map((item) => renderTabButton(item, TABS.indexOf(item)))}
          </div>
        </div>
      </nav>

      <div className="adm-workspace">
        <header className="adm-topbar">
          <div className="adm-topbar__crumb" aria-label="Fil d'Ariane">
            <h1 className="adm-sr-only">Administration — Héritage Stellaire</h1>
            <span className="adm-crumb__root">{selected !== null ? `Monde ${selected}` : 'Serveur'}</span>
            <span className="adm-crumb__sep" aria-hidden="true">
              /
            </span>
            <span className="adm-crumb__current">{currentTab?.label ?? 'Ops'}</span>
          </div>
          <div className="adm-topbar__actions">
            {envLabel !== null && <Badge tone={envLabel === 'PROD' ? 'danger' : 'warn'}>{envLabel}</Badge>}
            <a href="/" className="adm-topbar__back">
              <IconArrowLeft />
              <span>Retour au jeu</span>
            </a>
            <button type="button" className="adm-btn adm-btn--sm" onClick={() => void logout()}>
              <IconLogOut />
              <span>Déconnexion</span>
            </button>
          </div>
        </header>

        <main className="adm-main-wrap">
          <section className="adm-main" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {healthError !== null && isAdminApiError(healthError) && healthError.status !== 401 && (
              <ErrorBox error={healthError} />
            )}
            {tab === 'ops' && <OpsTab />}
            {tab === 'worlds' && <WorldsTab />}
            {(tab === 'llm' || tab === 'ai' || tab === 'liveops') && selected === null && (
              <Empty message="Sélectionnez un monde" />
            )}
            {tab === 'llm' && selected !== null && <LlmTab key={selected} slug={selected} />}
            {tab === 'ai' && selected !== null && <AiTab key={selected} slug={selected} />}
            {tab === 'liveops' && selected !== null && <LiveOpsTab key={selected} slug={selected} />}
          </section>
        </main>
      </div>
    </div>
  );
}
