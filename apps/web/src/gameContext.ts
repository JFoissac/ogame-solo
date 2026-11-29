import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import type { ClientSession } from './session/types.ts';
import type { GameView, Previews } from './session/types.ts';

export const SessionContext = createContext<ClientSession | null>(null);

export function useSession(): ClientSession {
  const session = useContext(SessionContext);
  if (session === null) throw new Error('SessionContext absent');
  return session;
}

export function useGame(): { view: GameView; previews: Previews; session: ClientSession } {
  const session = useSession();
  const subscribe = useCallback((listener: () => void) => session.subscribe(listener), [session]);
  const getSnapshot = useCallback(() => session.getView(), [session]);
  const view = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const previews = session.getPreviews();
  return { view, previews, session };
}
