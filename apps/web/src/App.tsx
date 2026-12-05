import { lazy, Suspense, useEffect, useState, useSyncExternalStore, type JSX } from 'react';
import { SessionContext, useGame } from './gameContext.ts';
import { routeHash } from './navigation.ts';
import { ToastProvider } from './components/Toast.tsx';
import { Background3D } from './components/Background3D.tsx';
import { hasActiveScene, subscribeActiveScenes } from './render/activeScenes.ts';
import { Shell, type Route } from './components/Shell.tsx';
import { NewGame } from './screens/NewGame.tsx';
import { Demo3D } from './screens/Demo3D.tsx';
import { Today } from './screens/Today.tsx';
import { PlayerEntry } from './screens/PlayerEntry.tsx';
import { setTutorialScope } from './tutorial.ts';

const Empire = lazy(() => import('./screens/Empire.tsx').then((m) => ({ default: m.Empire })));
const Buildings = lazy(() => import('./screens/Buildings.tsx').then((m) => ({ default: m.Buildings })));
const Research = lazy(() => import('./screens/Research.tsx').then((m) => ({ default: m.Research })));
const Shipyard = lazy(() => import('./screens/Shipyard.tsx').then((m) => ({ default: m.Shipyard })));
const Moon = lazy(() => import('./screens/Moon.tsx'));
const Reports = lazy(() => import('./screens/Reports.tsx').then((m) => ({ default: m.Reports })));
const Fleet = lazy(() => import('./screens/Fleet.tsx').then((m) => ({ default: m.Fleet })));
const Galaxy = lazy(() => import('./screens/Galaxy.tsx').then((m) => ({ default: m.Galaxy })));
const Diplomacy = lazy(() => import('./screens/Diplomacy.tsx').then((m) => ({ default: m.Diplomacy })));
const Settings = lazy(() => import('./screens/Settings.tsx').then((m) => ({ default: m.Settings })));
const Help = lazy(() => import('./screens/Help.tsx').then((m) => ({ default: m.Help })));
import type { ClientSession } from './session/types.ts';
import { ErrorState, ProgressBar } from './components/ui.tsx';
import { Illustration } from './components/Illustration.tsx';
import { screenIllustration } from './illustration.ts';
import { LockedScreen } from './components/LockedScreen.tsx';
import { routeLock } from './unlocks.ts';

const ROUTES: readonly Route[] = [
  'today',
  'empire',
  'buildings',
  'research',
  'shipyard',
  'fleet',
  'galaxy',
  'moon',
  'reports',
  'diplomacy',
  'settings',
  'help',
];

const LEGACY_ROUTES: Record<string, Route> = {
  resources: 'buildings',
};

let lockRequested = false;

function parseRoute(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0] ?? '';
  const match = ROUTES.find((route) => route === raw);
  return match ?? LEGACY_ROUTES[raw] ?? 'today';
}

export function App({ session }: { session: ClientSession }): JSX.Element {
  const [mode, setMode] = useState<'boot' | 'menu' | 'login' | 'player' | 'game'>('boot');
  const [route, setRoute] = useState<Route>(parseRoute);
  const [error, setError] = useState<string | null>(null);
  const [bootProgress, setBootProgress] = useState<{ doneMs: number; totalMs: number } | null>(null);
  // Une scène 3D montée (galaxie, rapports) remplace le fond animé : un seul contexte WebGL.
  const sceneActive = useSyncExternalStore(subscribeActiveScenes, hasActiveScene, () => false);

  useEffect(() => {
    let cancelled = false;
    session.startAutoSave();
    void session
      .load((state) => {
        if (!cancelled && state.active) setBootProgress(state);
      })
      .then((result) => {
        if (cancelled) return;
        setBootProgress(null);
        if (session.needsPlayer?.() === true) {
          setTutorialScope(null);
          setMode('player');
          return;
        }
        if (session.needsLogin?.() === true) {
          setMode('login');
          return;
        }
        setTutorialScope(session.getTutorialScope?.() ?? null);
        if (result.status === 'loaded') {
          setMode(session.needsNewGame?.() === true ? 'menu' : 'game');
        } else {
          if (result.status === 'error') setError(result.message ?? 'Sauvegarde illisible.');
          setMode('menu');
        }
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setBootProgress(null);
        setError(caught instanceof Error ? caught.message : String(caught));
        setMode('menu');
      });
    return () => {
      cancelled = true;
      session.stopAutoSave();
    };
  }, [session]);

  useEffect(
    () =>
      session.subscribe(() => {
        if (session.needsPlayer?.() === true) {
          setTutorialScope(null);
          setMode('player');
        }
      }),
    [session],
  );

  useEffect(() => {
    const onHash = (): void => setRoute(parseRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    try {
      const motion = localStorage.getItem('hs-reduced-motion') === '1' ? 'reduced' : 'full';
      const density = localStorage.getItem('hs-compact') === '1' ? 'compact' : 'normal';
      document.documentElement.dataset.motion = motion;
      document.documentElement.dataset.density = density;
    } catch {
      /* préférences indisponibles : valeurs par défaut */
    }
  }, []);

  useEffect(() => {
    if (mode !== 'game') return;
    const tick = (): void => {
      void session.refresh();
    };
    const timer = window.setInterval(tick, 1_000);
    const onVisibility = (): void => {
      void session.refresh();
      if (document.visibilityState === 'hidden') void session.saveNow();
    };
    const onPageHide = (): void => {
      void session.saveNow();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [mode, session]);

  useEffect(() => {
    if (mode !== 'game' || session.mode !== 'local') return;
    if (lockRequested) return;
    lockRequested = true;
    const locks = navigator.locks;
    if (locks === undefined) {
      // Repli sans API Web Locks : bail localStorage avec heartbeat. Le second
      // onglet est mis en lecture seule ; si le stockage est bloqué, on refuse
      // l'écriture plutôt que risquer deux écrivains silencieux.
      const key = 'heritage-stellaire-writer';
      const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      try {
        const raw = localStorage.getItem(key);
        const [stampText] = raw?.split('|') ?? [];
        const stamp = Number(stampText);
        if (raw !== null && Number.isFinite(stamp) && Date.now() - stamp < 15_000) {
          session.setReadOnly(true);
          return;
        }
        localStorage.setItem(key, `${Date.now()}|${token}`);
        const heartbeat = window.setInterval(() => {
          if (localStorage.getItem(key)?.endsWith(token) === true) {
            localStorage.setItem(key, `${Date.now()}|${token}`);
          }
        }, 5_000);
        const onStorage = (event: StorageEvent): void => {
          if (event.key === key && event.newValue !== null && !event.newValue.endsWith(token)) {
            session.setReadOnly(true);
          }
        };
        const release = (): void => {
          if (localStorage.getItem(key)?.endsWith(token) === true) localStorage.removeItem(key);
        };
        const onPageHide = (): void => release();
        window.addEventListener('storage', onStorage);
        window.addEventListener('pagehide', onPageHide);
        return () => {
          window.clearInterval(heartbeat);
          window.removeEventListener('storage', onStorage);
          window.removeEventListener('pagehide', onPageHide);
          release();
        };
      } catch {
        session.setReadOnly(true);
        return;
      }
    }
    void locks.request(
      'heritage-stellaire-ecriture',
      { mode: 'exclusive', ifAvailable: true },
      async (lock) => {
        if (lock === null) {
          session.setReadOnly(true);
          return;
        }
        await new Promise<void>(() => {
          /* verrou tenu tant que l'onglet vit */
        });
      },
    );
    return;
  }, [mode, session]);

  const navigate = (next: Route, query?: string): void => {
    // Conserve ?target=… quand on navigue vers la route déjà demandée
    // (Galaxie -> Flotte), sinon le paramètre serait écrasé.
    window.location.hash =
      query === undefined ? routeHash(next, window.location.hash) : `#/${next}?${query}`;
    setRoute(next);
  };

  if (mode === 'boot') {
    return (
      <div className="boot">
        <Illustration src={screenIllustration('welcome')} alt="" size="thumb" />
        <h1>Héritage Stellaire</h1>
        <p>Chargement de votre empire…</p>
        {bootProgress === null ? null : (
          <ProgressBar
            value={
              bootProgress.totalMs === 0 ? 0 : bootProgress.doneMs / bootProgress.totalMs
            }
            label="rattrapage hors ligne"
          />
        )}
      </div>
    );
  }

  if (mode === 'login') {
    return (
      <LoginScreen
        session={session}
        onLogin={() => {
          if (session.needsNewGame?.() === true) {
            setMode('menu');
            return;
          }
          setMode('game');
          navigate('today');
        }}
      />
    );
  }

  if (window.location.hash === '#/demo3d') {
    return (
      <ToastProvider>
        {/* Pas de fond animé : la scène 3D est le seul canvas WebGL. */}
        <Demo3D />
      </ToastProvider>
    );
  }

  if (mode === 'player') {
    return (
      <>
        <Background3D />
        <PlayerEntry
          session={session}
          onEntered={() => {
            setTutorialScope(session.getTutorialScope?.() ?? null);
            navigate('today');
            setMode(session.needsNewGame?.() === true ? 'menu' : 'game');
          }}
        />
      </>
    );
  }

  if (mode === 'menu') {
    return (
      <ToastProvider>
        <Background3D />
        {error === null ? null : (
          <div className="menu-error">
            <ErrorState message={error} />
          </div>
        )}
        <NewGame
          session={session}
          existingSave={error !== null}
          onStart={() => {
            setError(null);
            setMode('game');
            navigate('today');
          }}
        />
      </ToastProvider>
    );
  }

  return (
    <SessionContext.Provider value={session}>
      <ToastProvider>
        {sceneActive ? null : <Background3D />}
        <GameShell route={route} navigate={navigate} />
      </ToastProvider>
    </SessionContext.Provider>
  );
}

function LoginScreen({
  session,
  onLogin,
}: {
  session: ClientSession;
  onLogin: () => void;
}): JSX.Element {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (): Promise<void> => {
    if (session.login === undefined) {
      setError('Connexion serveur indisponible.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await session.login(password);
      onLogin();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="welcome">
      <div className="welcome__panel">
        <p className="welcome__eyebrow">Héritage Stellaire</p>
        <h1>Retrouver mon empire</h1>
        <p className="welcome__lead">Le monde est sauvegardé côté serveur. Entrez le mot de passe pour reprendre la partie.</p>
        {error === null ? null : <p className="warn" role="alert">{error}</p>}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="form-row">
            <label htmlFor="server-password">Mot de passe</label>
            <input
              id="server-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Connexion…' : 'Se connecter'}
          </button>
        </form>
      </div>
    </div>
  );
}

function GameShell({ route, navigate }: { route: Route; navigate: (route: Route) => void }): JSX.Element {
  return (
    <Shell route={route} navigate={navigate}>
      <Suspense fallback={<p className="muted">Chargement de l’écran…</p>}>
        <Screen route={route} navigate={navigate} />
      </Suspense>
    </Shell>
  );
}

function Screen({ route, navigate }: { route: Route; navigate: (route: Route) => void }): JSX.Element {
  const { view } = useGame();
  if (routeLock(view, route).locked) {
    return <LockedScreen route={route} navigate={navigate} />;
  }
  switch (route) {
    case 'today':
      return <Today navigate={navigate} />;
    case 'empire':
      return <Empire />;
    case 'buildings':
      return <Buildings navigate={navigate} />;
    case 'research':
      return <Research navigate={navigate} />;
    case 'shipyard':
      return <Shipyard navigate={navigate} />;
    case 'fleet':
      return <Fleet navigate={navigate} />;
    case 'galaxy':
      return <Galaxy navigate={navigate} />;
    case 'moon':
      return <Moon navigate={navigate} />;
    case 'reports':
      return <Reports navigate={navigate} />;
    case 'diplomacy':
      return <Diplomacy navigate={navigate} />;
    case 'settings':
      return <Settings navigate={navigate} />;
    case 'help':
      return <Help navigate={navigate} />;
  }
}
