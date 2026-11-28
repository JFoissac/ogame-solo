import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { LocalGameSession } from './session/localSession.ts';
import { IndexedDbSaveStore } from './session/save.ts';
import './styles.css';

const session = new LocalGameSession({
  store: new IndexedDbSaveStore(),
  autosave: true,
});

const root = document.getElementById('root');
if (root === null) throw new Error('Élément #root absent');
createRoot(root).render(<App session={session} />);

declare global {
  interface Window {
    __game?: LocalGameSession;
  }
}

if (import.meta.env.DEV) {
  window.__game = session;
}
