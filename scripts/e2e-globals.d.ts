import type { LocalGameSession } from '../apps/web/src/session/localSession.ts';
import type { RemoteGameSession } from '../apps/web/src/session/remoteSession.ts';

declare global {
  interface Window {
    __game?: LocalGameSession | RemoteGameSession;
  }
}

export {};
