import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAY_MS } from '@ogame/sim';
import { SandboxBackend } from '../src/backend.ts';
import { SandboxWorld } from '../src/sandbox.ts';
import { createToolHandlers } from '../src/tools.ts';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sandbox sans réseau ni disque', () => {
  it('avance 10 jours et lit l’état sans aucun appel réseau', () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('réseau interdit');
    });
    vi.stubGlobal('fetch', fetchSpy);
    const sandbox = new SandboxWorld({ seed: 5 });
    for (let day = 0; day < 10; day++) sandbox.advanceMs(DAY_MS);
    const tools = createToolHandlers(new SandboxBackend(sandbox));
    for (const [name, args] of [
      ['game_get_summary', {}],
      ['game_inspect', { scope: 'ai_empires' }],
      ['game_inspect', { scope: 'reports' }],
      ['game_inspect', { scope: 'llm_usage' }],
      ['sim_check_invariants', {}],
    ] as const) {
      const output = tools[name]?.run(args);
      expect(output).not.toMatchObject({ ok: false });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('aucun module source n’importe fs, sqlite ou http', () => {
    const files = readdirSync(srcDir).filter((file) => file.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(srcDir + file, 'utf8');
      for (const forbidden of ["from 'node:fs'", "from 'node:sqlite'", "from 'node:http'"]) {
        expect(source, file).not.toContain(forbidden);
      }
    }
  });
});
