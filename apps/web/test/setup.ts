import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

/**
 * Node 22+ expose un `localStorage` expérimental sans `setItem` quand
 * `--localstorage-file` n'a pas de chemin valide ; jsdom, lui, en fournit un
 * vrai. Selon l'ordre d'installation, le stub Node peut masquer celui de jsdom
 * et faire échouer silencieusement la persistance (tutoriel, réglages).
 * On installe donc un stockage mémoire complet quand l'API est incomplète.
 */
function installLocalStorage(): void {
  const current = (globalThis as { localStorage?: Storage }).localStorage;
  if (current !== undefined && typeof current.setItem === 'function') return;
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => {
      store.clear();
    },
    getItem: (key: string) => store.get(String(key)) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => {
      store.delete(String(key));
    },
    setItem: (key: string, value: string) => {
      store.set(String(key), String(value));
    },
  };
  for (const target of [globalThis, globalThis.window] as unknown[]) {
    if (target === undefined || target === null) continue;
    try {
      Object.defineProperty(target, 'localStorage', {
        value: storage,
        configurable: true,
        writable: true,
      });
    } catch {
      /* propriété non redéfinissable : le stockage existant reste utilisé */
    }
  }
}

installLocalStorage();

afterEach(() => {
  cleanup();
});
