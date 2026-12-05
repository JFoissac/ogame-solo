import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SandboxWorld } from './sandbox.ts';
import { registerTools } from './tools.ts';

/** stdout est réservé au protocole MCP : tout log passe par stderr. */
function logStderr(message: string): void {
  process.stderr.write(`[mcp] ${message}\n`);
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) {
    logStderr(`${name} invalide (${raw}) : entier attendu`);
    process.exit(1);
  }
  return value;
}

const mode = process.env['MCP_MODE'] ?? 'sandbox';
if (mode === 'live') {
  logStderr('mode live non livré dans cette version');
  process.exit(1);
}
if (mode !== 'sandbox') {
  logStderr(`MCP_MODE inconnu : ${mode} (sandbox ou live)`);
  process.exit(1);
}

const sandbox = new SandboxWorld({
  seed: intEnv('SIM_SEED', 42),
  empireCount: intEnv('SIM_EMPIRES', 6),
  humanEmpireId: intEnv('SIM_HUMAN', 0),
});
const server = new McpServer({ name: 'heritage-stellaire-sandbox', version: '0.1.0' });
registerTools(server, { mode: 'sandbox', sandbox });
await server.connect(new StdioServerTransport());
logStderr(`sandbox prêt (hash ${sandbox.hash()})`);
