import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { LOOPBACK_HOST, LOOPBACK_PORT, SPA_ORIGIN } from '@xbm/shared';

export const EXPECTED_LOOPBACK_HOST = `${LOOPBACK_HOST}:${LOOPBACK_PORT}`;

const styleNonceContext = new AsyncLocalStorage<string>();

export function getCurrentStyleNonce(): string | undefined {
  return styleNonceContext.getStore();
}

export function isAllowedLoopbackHost(hostHeader: string | undefined): boolean {
  return hostHeader === EXPECTED_LOOPBACK_HOST;
}

export function isAllowedOriginHeader(originHeader: string | undefined): boolean {
  return originHeader === undefined || originHeader === SPA_ORIGIN;
}

export function generateStyleNonce(): string {
  return randomBytes(16).toString('base64');
}

export function buildSpaCspHeader(options: { styleNonce: string; isDev: boolean }): string {
  const connectSrc = options.isDev
    ? `'self' ws://${EXPECTED_LOOPBACK_HOST}`
    : `'self'`;

  const directives = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    `style-src-elem 'self' 'nonce-${options.styleNonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' https://pbs.twimg.com https://abs.twimg.com",
    'media-src https://video.twimg.com',
    `connect-src ${connectSrc}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
  ];

  return directives.join('; ');
}

export function buildSecurityHeaders(options: {
  styleNonce: string;
  isDev: boolean;
}): Record<string, string> {
  return {
    'Content-Security-Policy': buildSpaCspHeader(options),
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
}

export function injectStyleNonceMeta(html: string, styleNonce: string): string {
  return html.replace(
    /<meta\s+name="csp-style-nonce"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="csp-style-nonce" content="${styleNonce}" />`,
  );
}

/**
 * Serves built index.html directly in preview mode with fresh per-request nonce,
 * Cache-Control: no-store, and exact Content-Length (avoiding sirv writeHead/304 conflicts).
 */
export function handlePreviewHtmlRequest(
  req: IncomingMessage,
  res: ServerResponse,
  distIndexPath: string,
  styleNonce: string,
): boolean {
  const urlPath = (req.url ?? '/').split('?')[0];
  if (urlPath !== '/' && urlPath !== '/index.html') {
    return false;
  }
  if (!existsSync(distIndexPath)) {
    return false;
  }
  const rawHtml = readFileSync(distIndexPath, 'utf8');
  const html = injectStyleNonceMeta(rawHtml, styleNonce);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(html, 'utf8'));
  res.end(html, 'utf8');
  return true;
}

export function createHardenedLoopbackMiddleware(options: {
  isDev: boolean;
  distIndexPath?: string;
}) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    if (!isAllowedLoopbackHost(req.headers.host)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(`Forbidden: Host must be ${EXPECTED_LOOPBACK_HOST}`);
      return;
    }

    if (!isAllowedOriginHeader(req.headers.origin)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(`Forbidden: Origin must be ${SPA_ORIGIN}`);
      return;
    }

    const styleNonce = generateStyleNonce();
    const headers = buildSecurityHeaders({ styleNonce, isDev: options.isDev });
    for (const [key, value] of Object.entries(headers)) {
      res.setHeader(key, value);
    }

    if (!options.isDev && options.distIndexPath) {
      if (handlePreviewHtmlRequest(req, res, options.distIndexPath, styleNonce)) {
        return;
      }
    }

    if (options.isDev) {
      const urlPath = (req.url ?? '/').split('?')[0];
      if (urlPath === '/' || urlPath === '/index.html') {
        res.setHeader('Cache-Control', 'no-store');
      }
    }

    styleNonceContext.run(styleNonce, next);
  };
}

export function hardenedLoopbackServerPlugin(): Plugin {
  let rootDir = process.cwd();

  return {
    name: 'xbm-hardened-loopback-server',
    configResolved(config) {
      rootDir = config.root;
    },
    configureServer(server) {
      server.middlewares.use(createHardenedLoopbackMiddleware({ isDev: true }));
    },
    configurePreviewServer(server) {
      const distIndexPath = resolve(rootDir, 'dist/index.html');
      server.middlewares.use(
        createHardenedLoopbackMiddleware({ isDev: false, distIndexPath }),
      );
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const nonce = styleNonceContext.getStore();
        return nonce ? injectStyleNonceMeta(html, nonce) : html;
      },
    },
  };
}
