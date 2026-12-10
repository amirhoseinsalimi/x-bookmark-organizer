import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildSecurityHeaders,
  buildSpaCspHeader,
  createHardenedLoopbackMiddleware,
  EXPECTED_LOOPBACK_HOST,
  generateStyleNonce,
  getCurrentStyleNonce,
  injectStyleNonceMeta,
  isAllowedLoopbackHost,
} from '../../apps/web/src/server/hardened-loopback.ts';
import { createProductionRequestHandler } from '../../apps/web/src/server/prod-server.ts';

function createMockReqRes(options: {
  host?: string;
  origin?: string;
  url?: string;
  method?: string;
}) {
  const headers: Record<string, string> = {};
  if (options.host !== undefined) headers['host'] = options.host;
  if (options.origin !== undefined) headers['origin'] = options.origin;

  const sentHeaders: Record<string, string> = {};
  let statusCode = 200;
  let body = '';

  const req = {
    headers,
    url: options.url ?? '/',
    method: options.method ?? 'GET',
  } as unknown as IncomingMessage;

  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(val: number) {
      statusCode = val;
    },
    setHeader: vi.fn((name: string, value: string | number) => {
      sentHeaders[name.toLowerCase()] = String(value);
    }),
    end: vi.fn((chunk?: string | Buffer) => {
      if (chunk) {
        body += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      }
    }),
  } as unknown as ServerResponse;

  return {
    req,
    res,
    getStatus: () => statusCode,
    getHeaders: () => sentHeaders,
    getBody: () => body,
  };
}

describe('Hardened Loopback Server & CSP Middleware (IF-001, NFR-SEC-004, DEC-027)', () => {
  it('accepts only exact 127.0.0.1:6101 Host header and rejects DNS-rebind or wrong-port hosts', () => {
    expect(isAllowedLoopbackHost(EXPECTED_LOOPBACK_HOST)).toBe(true);
    expect(isAllowedLoopbackHost('localhost:6101')).toBe(false);
    expect(isAllowedLoopbackHost('127.0.0.1:6102')).toBe(false);
    expect(isAllowedLoopbackHost('evil.com')).toBe(false);
    expect(isAllowedLoopbackHost('evil.com:6101')).toBe(false);
    expect(isAllowedLoopbackHost(undefined)).toBe(false);
  });

  it('generates unique >=128-bit base64 style nonces per request', () => {
    const nonce1 = generateStyleNonce();
    const nonce2 = generateStyleNonce();
    expect(nonce1).not.toBe(nonce2);
    expect(Buffer.from(nonce1, 'base64').byteLength).toBeGreaterThanOrEqual(16);
  });

  it('builds strict production CSP keeping script-src self (zero unsafe-inline/eval) with style nonce', () => {
    const nonce = 'testNonceValue123456==';
    const csp = buildSpaCspHeader({ styleNonce: nonce, isDev: false });

    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toMatch(/script-src[^;]*unsafe-eval/);
    expect(csp).toContain(`style-src-elem 'self' 'nonce-${nonce}'`);
    expect(csp).toContain("style-src-attr 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' https://pbs.twimg.com https://abs.twimg.com");
    expect(csp).toContain('media-src https://video.twimg.com');
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain('ws://');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'none'");
  });

  it('adds only loopback HMR websocket to connect-src in dev mode', () => {
    const csp = buildSpaCspHeader({ styleNonce: 'abc==', isDev: true });
    expect(csp).toContain(`connect-src 'self' ws://${EXPECTED_LOOPBACK_HOST}`);
  });

  it('sets X-Frame-Options, nosniff, and no-referrer headers without wildcard CORS', () => {
    const headers = buildSecurityHeaders({ styleNonce: 'abc==', isDev: false });
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(headers['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('injects the per-request style nonce into the csp-style-nonce meta tag', () => {
    const html = '<head><meta name="csp-style-nonce" content="" /></head>';
    const updated = injectStyleNonceMeta(html, 'freshNonce==');
    expect(updated).toContain('<meta name="csp-style-nonce" content="freshNonce==" />');
  });

  it('returns 403 on mismatched Host or Origin headers and keeps dev/preview nonces in exact parity (SEC B-3, SEC B-4, SEC m-5)', () => {
    const devMw = createHardenedLoopbackMiddleware({ isDev: true });

    const badHost = createMockReqRes({ host: 'evil.com:6101' });
    const nextBadHost = vi.fn();
    devMw(badHost.req, badHost.res, nextBadHost);
    expect(badHost.getStatus()).toBe(403);
    expect(nextBadHost).not.toHaveBeenCalled();

    const badOrigin = createMockReqRes({
      host: EXPECTED_LOOPBACK_HOST,
      origin: 'https://evil.com',
    });
    const nextBadOrigin = vi.fn();
    devMw(badOrigin.req, badOrigin.res, nextBadOrigin);
    expect(badOrigin.getStatus()).toBe(403);
    expect(nextBadOrigin).not.toHaveBeenCalled();

    // Valid loopback dev request sets matching nonce in CSP header and AsyncLocalStorage
    const valid = createMockReqRes({
      host: EXPECTED_LOOPBACK_HOST,
      origin: `http://${EXPECTED_LOOPBACK_HOST}`,
    });
    let alsNonce: string | undefined;
    devMw(valid.req, valid.res, () => {
      alsNonce = getCurrentStyleNonce();
    });
    expect(alsNonce).toBeTruthy();
    expect(valid.getHeaders()['content-security-policy']).toContain(`'nonce-${alsNonce}'`);
    expect(valid.getHeaders()['cache-control']).toBe('no-store');

    // Preview middleware directly serves built HTML with matching nonce, Cache-Control: no-store & exact Content-Length
    const tmpDir = mkdtempSync(join(tmpdir(), 'xbm-preview-'));
    try {
      const distIndexPath = join(tmpDir, 'index.html');
      writeFileSync(
        distIndexPath,
        '<!doctype html><head><meta name="csp-style-nonce" content="" /></head><body>ok</body>',
        'utf8',
      );
      const previewMw = createHardenedLoopbackMiddleware({ isDev: false, distIndexPath });
      const preview = createMockReqRes({ host: EXPECTED_LOOPBACK_HOST, url: '/' });
      const nextPreview = vi.fn();
      previewMw(preview.req, preview.res, nextPreview);

      expect(nextPreview).not.toHaveBeenCalled();
      const previewCsp = preview.getHeaders()['content-security-policy'] ?? '';
      const match = previewCsp.match(/'nonce-([^']+)'/);
      expect(match?.[1]).toBeTruthy();
      expect(preview.getBody()).toContain(`<meta name="csp-style-nonce" content="${match![1]}" />`);
      expect(preview.getHeaders()['cache-control']).toBe('no-store');
      expect(Number(preview.getHeaders()['content-length'])).toBe(
        Buffer.byteLength(preview.getBody(), 'utf8'),
      );
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

function createStreamableMockReqRes(options: {
  host?: string;
  origin?: string;
  url?: string;
  method?: string;
}) {
  const headers: Record<string, string> = {};
  if (options.host !== undefined) headers['host'] = options.host;
  if (options.origin !== undefined) headers['origin'] = options.origin;

  const sentHeaders: Record<string, string> = {};
  let body = '';
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const req = {
    headers,
    url: options.url ?? '/',
    method: options.method ?? 'GET',
  } as unknown as IncomingMessage;

  const emitter = new EventEmitter();
  const res = Object.assign(emitter, {
    headersSent: false,
    statusCode: 200,
    setHeader(name: string, value: string | number) {
      sentHeaders[name.toLowerCase()] = String(value);
    },
    write(chunk: string | Buffer) {
      body += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      return true;
    },
    end(chunk?: string | Buffer) {
      if (chunk) {
        body += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      }
      emitter.emit('finish');
      resolveDone();
    },
    destroy() {
      resolveDone();
    },
  }) as unknown as ServerResponse;

  return {
    req,
    res,
    done,
    getStatus: () => res.statusCode,
    getHeaders: () => sentHeaders,
    getBody: () => body,
  };
}

describe('Standalone Production Static Server Handler', () => {
  it('enforces Host/Origin, injects per-request CSP nonce, blocks path traversal, and serves static assets', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'xbm-prod-server-'));
    try {
      const distDir = join(tmpDir, 'dist');
      mkdirSync(join(distDir, 'assets'), { recursive: true });
      writeFileSync(
        join(distDir, 'index.html'),
        '<!doctype html><head><meta name="csp-style-nonce" content="" /></head><body>app</body>',
        'utf8',
      );
      writeFileSync(join(distDir, 'assets', 'app-123.js'), 'console.log("ok");', 'utf8');
      writeFileSync(join(tmpDir, 'secret.txt'), 'secret-data', 'utf8');

      const handler = createProductionRequestHandler(distDir);

      // 1. Valid GET / injects fresh nonce and sets strict headers
      const rootReq = createStreamableMockReqRes({ host: EXPECTED_LOOPBACK_HOST, url: '/' });
      handler(rootReq.req, rootReq.res);
      await rootReq.done;
      expect(rootReq.getStatus()).toBe(200);
      expect(rootReq.getHeaders()['cache-control']).toBe('no-store');
      const csp = rootReq.getHeaders()['content-security-policy'] ?? '';
      const nonceMatch = csp.match(/'nonce-([^']+)'/);
      expect(nonceMatch?.[1]).toBeTruthy();
      expect(rootReq.getBody()).toContain(
        `<meta name="csp-style-nonce" content="${nonceMatch![1]}" />`,
      );

      // 2. Rejects localhost Host header
      const badHost = createStreamableMockReqRes({ host: 'localhost:6101', url: '/' });
      handler(badHost.req, badHost.res);
      await badHost.done;
      expect(badHost.getStatus()).toBe(403);

      // 3. Rejects non-GET/HEAD methods even on /
      const postReq = createStreamableMockReqRes({
        host: EXPECTED_LOOPBACK_HOST,
        url: '/',
        method: 'POST',
      });
      handler(postReq.req, postReq.res);
      await postReq.done;
      expect(postReq.getStatus()).toBe(405);
      expect(postReq.getHeaders()['allow']).toBe('GET, HEAD');

      // 4. Blocks path traversal outside distDir
      const traversal = createStreamableMockReqRes({
        host: EXPECTED_LOOPBACK_HOST,
        url: '/%2e%2e/secret.txt',
      });
      handler(traversal.req, traversal.res);
      await traversal.done;
      expect(traversal.getStatus()).toBe(403);
      expect(traversal.getBody()).not.toContain('secret-data');

      // 5. Serves hashed asset with immutable cache header
      const assetReq = createStreamableMockReqRes({
        host: EXPECTED_LOOPBACK_HOST,
        url: '/assets/app-123.js',
      });
      handler(assetReq.req, assetReq.res);
      await assetReq.done;
      expect(assetReq.getStatus()).toBe(200);
      expect(assetReq.getHeaders()['content-type']).toBe('application/javascript; charset=utf-8');
      expect(assetReq.getHeaders()['cache-control']).toBe('public, max-age=31536000, immutable');
      expect(assetReq.getBody()).toBe('console.log("ok");');

      // 6. Returns 404 for missing asset
      const missingReq = createStreamableMockReqRes({
        host: EXPECTED_LOOPBACK_HOST,
        url: '/missing.js',
      });
      handler(missingReq.req, missingReq.res);
      await missingReq.done;
      expect(missingReq.getStatus()).toBe(404);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
