import { createReadStream, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOOPBACK_HOST, LOOPBACK_PORT } from '@xbm/shared';
import { createHardenedLoopbackMiddleware, EXPECTED_LOOPBACK_HOST } from './hardened-loopback.ts';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function getMimeType(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

export function createProductionRequestHandler(distDir: string) {
  const resolvedDistDir = resolve(distDir);
  const distDirPrefix = resolvedDistDir.endsWith(sep)
    ? resolvedDistDir
    : `${resolvedDistDir}${sep}`;
  const distIndexPath = resolve(resolvedDistDir, 'index.html');
  const hardenedMiddleware = createHardenedLoopbackMiddleware({
    isDev: false,
    distIndexPath,
  });
  const methodGuardMiddleware = createHardenedLoopbackMiddleware({
    isDev: false,
  });

  return (req: IncomingMessage, res: ServerResponse): void => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      methodGuardMiddleware(req, res, () => {
        res.statusCode = 405;
        res.setHeader('Allow', 'GET, HEAD');
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Method Not Allowed');
      });
      return;
    }

    hardenedMiddleware(req, res, () => {
      const rawUrlPath = (req.url ?? '/').split('?')[0] ?? '/';
      let decodedPath: string;
      try {
        decodedPath = decodeURIComponent(rawUrlPath);
      } catch {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Bad Request');
        return;
      }

      if (decodedPath.includes('\0')) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Bad Request');
        return;
      }

      const relativePath = decodedPath.replace(/^\/+/, '');
      const candidatePath = resolve(resolvedDistDir, relativePath);
      if (!candidatePath.startsWith(distDirPrefix)) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Forbidden');
        return;
      }

      const stats = statSync(candidatePath, { throwIfNoEntry: false });
      if (!stats || !stats.isFile()) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Not Found');
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', getMimeType(candidatePath));
      res.setHeader('Content-Length', stats.size);
      res.setHeader(
        'Cache-Control',
        decodedPath.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      );

      if (method === 'HEAD') {
        res.end();
        return;
      }

      const stream = createReadStream(candidatePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('Internal Server Error');
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    });
  };
}

export interface StartServerOptions {
  bindHost?: string;
  port?: number;
  distDir?: string;
}

export function startProductionServer(options: StartServerOptions = {}): Server {
  const defaultDistDir = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
  const bindHost = options.bindHost ?? process.env['BIND_HOST'] ?? LOOPBACK_HOST;
  const parsedPort = process.env['PORT'] ? Number.parseInt(process.env['PORT'], 10) : LOOPBACK_PORT;
  const port = options.port ?? (Number.isNaN(parsedPort) ? LOOPBACK_PORT : parsedPort);
  const distDir = options.distDir ?? process.env['DIST_DIR'] ?? defaultDistDir;

  const server = createServer(createProductionRequestHandler(distDir));
  server.listen(port, bindHost, () => {
    console.log(
      `X Bookmark Organizer SPA listening on http://${bindHost}:${port} (accepting Host: ${EXPECTED_LOOPBACK_HOST})`,
    );
  });

  return server;
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const server = startProductionServer();
  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down...`);
    server.close(() => {
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
