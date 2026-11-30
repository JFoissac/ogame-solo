import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { audio, installAudioLifecycle } from './audio.ts';
import { LocalGameSession } from './session/localSession.ts';
import { RemoteGameSession } from './session/remoteSession.ts';
import { IndexedDbSaveStore } from './session/save.ts';
import './styles.css';

installAudioLifecycle();

const session =
  import.meta.env.VITE_GAME_MODE === 'server'
    ? new RemoteGameSession()
    : new LocalGameSession({
        store: new IndexedDbSaveStore(),
        autosave: true,
      });

const root = document.getElementById('root');
if (root === null) throw new Error('Élément #root absent');
createRoot(root).render(<App session={session} />);

declare global {
  interface Window {
    __game?: LocalGameSession | RemoteGameSession;
    __audio?: typeof audio;
  }
}

if (import.meta.env.DEV || import.meta.env['VITE_EXPOSE_GAME'] === '1') {
  window.__game = session;
  window.__audio = audio;
}
