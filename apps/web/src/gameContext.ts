import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import type { LocalGameSession } from './session/localSession.ts';
import type { GameView, Previews } from './session/types.ts';

export const SessionContext = createContext<LocalGameSession | null>(null);

export function useSession(): LocalGameSession {
  const session = useContext(SessionContext);
  if (session === null) throw new Error('SessionContext absent');
  return session;
}

export function useGame(): { view: GameView; previews: Previews; session: LocalGameSession } {
  const session = useSession();
  const subscribe = useCallback((listener: () => void) => session.subscribe(listener), [session]);
  const getSnapshot = useCallback(() => session.getView(), [session]);
  const view = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const previews = session.getPreviews();
  return { view, previews, session };
}
