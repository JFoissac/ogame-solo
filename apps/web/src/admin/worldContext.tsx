import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { adminFetch, type AdminWorldRow } from './api.ts';

const STORAGE_KEY = 'ogame_admin_world';

interface WorldSelection {
  worlds: AdminWorldRow[];
  loading: boolean;
  error: unknown;
  selected: string | null;
  select: (slug: string) => void;
  reload: () => Promise<void>;
}

const WorldContext = createContext<WorldSelection | null>(null);

function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function pickInitial(worlds: AdminWorldRow[]): string | null {
  const slugs = new Set(worlds.map((world) => world.slug));
  const fromUrl = new URLSearchParams(window.location.search).get('world');
  if (fromUrl !== null && slugs.has(fromUrl)) return fromUrl;
  const stored = readStored();
  if (stored !== null && slugs.has(stored)) return stored;
  return worlds[0]?.slug ?? null;
}

export function WorldProvider({ children }: { children: ReactNode }) {
  const [worlds, setWorlds] = useState<AdminWorldRow[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const onWorlds = useCallback((data: { worlds: AdminWorldRow[] }) => {
    setWorlds(data.worlds);
    setError(null);
    setSelected((current) =>
      current !== null && data.worlds.some((world) => world.slug === current) ? current : pickInitial(data.worlds),
    );
  }, []);
  const reload = useCallback(
    () => adminFetch<{ worlds: AdminWorldRow[] }>('/api/admin/worlds').then(onWorlds, setError),
    [onWorlds],
  );

  useEffect(() => {
    adminFetch<{ worlds: AdminWorldRow[] }>('/api/admin/worlds').then(onWorlds, setError);
  }, [onWorlds]);
  const loading = worlds === null && error === null;

  const select = useCallback((slug: string) => {
    setSelected(slug);
    const url = new URL(window.location.href);
    url.searchParams.set('world', slug);
    window.history.replaceState(null, '', url);
    try {
      localStorage.setItem(STORAGE_KEY, slug);
    } catch {
      /* stockage indisponible : l'URL suffit */
    }
  }, []);

  const value = useMemo(
    () => ({ worlds: worlds ?? [], loading, error, selected, select, reload }),
    [worlds, loading, error, selected, select, reload],
  );
  return <WorldContext.Provider value={value}>{children}</WorldContext.Provider>;
}

export function useWorldSelection(): WorldSelection {
  const value = useContext(WorldContext);
  if (value === null) throw new Error('useWorldSelection hors de WorldProvider');
  return value;
}
