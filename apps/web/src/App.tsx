import { useEffect, useState, type JSX } from 'react';
import { SessionContext } from './gameContext.ts';
import { ToastProvider } from './components/Toast.tsx';
import { Shell, type Route } from './components/Shell.tsx';
import { NewGame } from './screens/NewGame.tsx';
import { Today } from './screens/Today.tsx';
import { Empire } from './screens/Empire.tsx';
import { Resources } from './screens/Resources.tsx';
import { Buildings } from './screens/Buildings.tsx';
import { Research } from './screens/Research.tsx';
import { Shipyard } from './screens/Shipyard.tsx';
import { Fleet } from './screens/Fleet.tsx';
import { Galaxy } from './screens/Galaxy.tsx';
import { Reports } from './screens/Reports.tsx';
import { Diplomacy } from './screens/Diplomacy.tsx';
import { Settings } from './screens/Settings.tsx';
import type { LocalGameSession } from './session/localSession.ts';
import { ErrorState, ProgressBar } from './components/ui.tsx';

const ROUTES: readonly Route[] = [
  'today',
  'empire',
  'resources',
  'buildings',
  'research',
  'shipyard',
  'fleet',
  'galaxy',
  'reports',
  'diplomacy',
  'settings',
];

let lockRequested = false;

function parseRoute(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  const match = ROUTES.find((route) => route === raw);
  return match ?? 'today';
}

export function App({ session }: { session: LocalGameSession }): JSX.Element {
  const [mode, setMode] = useState<'boot' | 'menu' | 'game'>('boot');
  const [route, setRoute] = useState<Route>(parseRoute);
  const [error, setError] = useState<string | null>(null);
  const [bootProgress, setBootProgress] = useState<{ doneMs: number; totalMs: number } | null>(null);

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
        if (result.status === 'loaded') {
          setMode('game');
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
    if (mode !== 'game') return;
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

  const navigate = (next: Route): void => {
    window.location.hash = `#/${next}`;
    setRoute(next);
  };

  if (mode === 'boot') {
    return (
      <div className="boot">
        <h1>Héritage Stellaire</h1>
        <p>Chargement de la sauvegarde locale…</p>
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

  if (mode === 'menu') {
    return (
      <ToastProvider>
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
        <GameShell route={route} navigate={navigate} />
      </ToastProvider>
    </SessionContext.Provider>
  );
}

function GameShell({ route, navigate }: { route: Route; navigate: (route: Route) => void }): JSX.Element {
  return (
    <Shell route={route} navigate={navigate}>
      <Screen route={route} navigate={navigate} />
    </Shell>
  );
}

function Screen({ route, navigate }: { route: Route; navigate: (route: Route) => void }): JSX.Element {
  switch (route) {
    case 'today':
      return <Today navigate={navigate} />;
    case 'empire':
      return <Empire />;
    case 'resources':
      return <Resources />;
    case 'buildings':
      return <Buildings />;
    case 'research':
      return <Research />;
    case 'shipyard':
      return <Shipyard />;
    case 'fleet':
      return <Fleet navigate={navigate} />;
    case 'galaxy':
      return <Galaxy navigate={navigate} />;
    case 'reports':
      return <Reports />;
    case 'diplomacy':
      return <Diplomacy />;
    case 'settings':
      return <Settings navigate={navigate} />;
  }
}
