import type { JSX } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { audio } from '../audio.ts';

type ToastKind = 'info' | 'success' | 'error';

interface ToastState {
  id: number;
  kind: ToastKind;
  message: string;
  closing: boolean;
}

interface ToastApi {
  notify: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastApi>({ notify: () => undefined });

function isReducedMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.dataset['motion'] === 'reduced') {
    return true;
  }
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function ToastProvider({ children }: { children: ReactNode }): JSX.Element {
  const [toast, setToast] = useState<ToastState | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback((): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const notify = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      if (kind === 'error') audio.play('error');
      clearTimers();
      const id = Date.now();
      setToast({ id, kind, message, closing: false });
      const exitDurationMs = isReducedMotion() ? 0 : 220;
      closeTimerRef.current = window.setTimeout(() => {
        if (exitDurationMs === 0) {
          setToast((current) => (current?.id === id ? null : current));
          return;
        }
        setToast((current) => (current?.id === id ? { ...current, closing: true } : current));
        unmountTimerRef.current = window.setTimeout(() => {
          setToast((current) => (current?.id === id ? null : current));
        }, exitDurationMs);
      }, 3_780);
    },
    [clearTimers],
  );
  const api = useMemo(() => ({ notify }), [notify]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-host" aria-live="polite" aria-atomic="true">
        {toast === null ? null : (
          <div
            key={toast.id}
            className={`toast toast--${toast.kind}${toast.closing ? ' toast--closing' : ''}`}
            role="status"
          >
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
