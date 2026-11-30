import type { JSX } from 'react';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { audio } from '../audio.ts';

type ToastKind = 'info' | 'success' | 'error';

interface ToastState {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastApi {
  notify: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastApi>({ notify: () => undefined });

export function ToastProvider({ children }: { children: ReactNode }): JSX.Element {
  const [toast, setToast] = useState<ToastState | null>(null);
  const notify = useCallback((message: string, kind: ToastKind = 'info') => {
    if (kind === 'error') audio.play('error');
    setToast({ id: Date.now(), kind, message });
    window.setTimeout(() => {
      setToast((current) => (current?.message === message ? null : current));
    }, 4_000);
  }, []);
  const api = useMemo(() => ({ notify }), [notify]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-host" aria-live="polite" aria-atomic="true">
        {toast === null ? null : (
          <div className={`toast toast--${toast.kind}`} role="status">
            {toast.message}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
