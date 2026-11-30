import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

export interface StaticServer {
  url: string;
  close(): Promise<void>;
}

export async function startStaticServer(root: string): Promise<StaticServer> {
  const handler = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const pathname = decodeURIComponent(
      new URL(request.url ?? '/', 'http://127.0.0.1').pathname,
    );
    const requested = normalize(join(root, pathname === '/' ? 'index.html' : pathname));
    let file = requested;
    let body: Buffer;
    try {
      body = await readFile(file);
    } catch {
      file = join(root, 'index.html');
      body = await readFile(file);
    }
    const type = MIME[extname(file)] ?? 'application/octet-stream';
    response.setHeader('Content-Type', type);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Vary', 'Accept-Encoding');
    // La production sert les assets compressés (Caddy). On reproduit ce
    // comportement pour que la mesure réseau soit comparable.
    const compressible = /\.(html|js|css|svg|json)$/.test(file);
    if (compressible && request.headers['accept-encoding']?.includes('gzip') === true) {
      const compressed = gzipSync(body, { level: 9 });
      response.setHeader('Content-Encoding', 'gzip');
      response.end(compressed);
      return;
    }
    response.end(body);
  };
  const server: Server = createServer((request, response) => {
    void handler(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Serveur statique sans port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)));
      }),
  };
}

export function buildWeb(env: Record<string, string> = {}): void {
  execFileSync('pnpm', ['--filter', '@ogame/web', 'build'], {
    stdio: 'inherit',
    env: { ...process.env, VITE_GAME_MODE: '', VITE_EXPOSE_GAME: '', ...env },
  });
}
