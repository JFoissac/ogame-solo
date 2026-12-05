import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { adminFetch, isAdminApiError, type AdminMe } from './api.ts';

export type AdminAuthStatus = 'loading' | 'signed-out' | 'signed-in' | 'disabled';

interface AdminAuthValue {
  status: AdminAuthStatus;
  me: AdminMe | null;
  /** Erreur réseau ou serveur au chargement de la session (hors 401/404). */
  error: unknown;
  refresh: () => Promise<void>;
  login: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Session déjà révoquée côté serveur : repasse en écran de connexion sans re-POST. */
  dropSession: () => void;
}

const AuthContext = createContext<AdminAuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AdminAuthStatus>('loading');
  const [me, setMe] = useState<AdminMe | null>(null);
  const [error, setError] = useState<unknown>(null);

  const onMe = useCallback((value: AdminMe) => {
    setMe(value);
    setError(null);
    setStatus('signed-in');
  }, []);
  const onMeError = useCallback((caught: unknown) => {
    setMe(null);
    if (isAdminApiError(caught) && caught.status === 404) {
      setStatus('disabled');
    } else {
      setError(isAdminApiError(caught) && caught.status === 401 ? null : caught);
      setStatus('signed-out');
    }
  }, []);
  const refresh = useCallback(
    () => adminFetch<AdminMe>('/api/admin/me').then(onMe, onMeError),
    [onMe, onMeError],
  );

  useEffect(() => {
    adminFetch<AdminMe>('/api/admin/me').then(onMe, onMeError);
  }, [onMe, onMeError]);

  const login = useCallback(
    async (password: string) => {
      await adminFetch<{ ok: true }>('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      await refresh();
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    try {
      await adminFetch<{ ok: true }>('/api/admin/logout', { method: 'POST', body: '{}' });
    } finally {
      setMe(null);
      setStatus('signed-out');
    }
  }, []);

  const dropSession = useCallback(() => {
    setMe(null);
    setStatus('signed-out');
  }, []);

  const value = useMemo(
    () => ({ status, me, error, refresh, login, logout, dropSession }),
    [status, me, error, refresh, login, logout, dropSession],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAdminAuth(): AdminAuthValue {
  const value = useContext(AuthContext);
  if (value === null) throw new Error('useAdminAuth hors de AuthProvider');
  return value;
}
