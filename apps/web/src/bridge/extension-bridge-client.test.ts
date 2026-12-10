// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EXTENSION_ID, PAIRING_TOKEN_SESSION_KEY } from '@xbm/shared';
import { ChromeExtensionBridgeClient } from './extension-bridge-client.ts';

afterEach(() => {
  window.sessionStorage.clear();
  delete (window as unknown as { chrome?: unknown }).chrome;
});

describe('ChromeExtensionBridgeClient (IF-002)', () => {
  it('returns EXTENSION_UNAVAILABLE gracefully when chrome.runtime is absent', async () => {
    const client = new ChromeExtensionBridgeClient();
    const res = await client.pingStatus();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('EXTENSION_UNAVAILABLE');
    }
  });

  it('stores pairing token strictly in sessionStorage, authenticates event port, and validates Zod envelopes', async () => {
    const portMessages: unknown[] = [];
    const portListeners: Array<(msg: unknown) => void> = [];
    const sendMessageSpy = vi.fn(async () => ({
      ok: true,
      connected: true,
      activeJob: null,
    }));
    const connectSpy = vi.fn(() => ({
      postMessage: (m: unknown) => portMessages.push(m),
      disconnect: vi.fn(),
      onMessage: {
        addListener: (cb: (msg: unknown) => void) => {
          portListeners.push(cb);
        },
      },
      onDisconnect: {
        addListener: vi.fn(),
      },
    }));

    (window as unknown as { chrome: unknown }).chrome = {
      runtime: { sendMessage: sendMessageSpy, connect: connectSpy },
    };

    const client = new ChromeExtensionBridgeClient();
    const receivedEvents: unknown[] = [];
    client.subscribe((e) => receivedEvents.push(e));

    const validToken = 'b'.repeat(64);
    client.setPairingToken(validToken);

    expect(window.sessionStorage.getItem(PAIRING_TOKEN_SESSION_KEY)).toBe(validToken);
    expect(window.localStorage.getItem(PAIRING_TOKEN_SESSION_KEY)).toBeNull();
    expect(connectSpy).toHaveBeenCalledWith(EXTENSION_ID, { name: 'xbm-events' });
    expect(portMessages).toEqual([{ type: 'AUTH_PORT', pairingToken: validToken }]);

    const ping = await client.pingStatus();
    expect(ping.ok).toBe(true);
    expect(sendMessageSpy).toHaveBeenCalledWith(EXTENSION_ID, {
      type: 'PING_STATUS',
      pairingToken: validToken,
    });

    // Malformed events are dropped cleanly; valid events are dispatched
    for (const cb of portListeners) {
      cb({ type: 'INVALID_EVENT' });
      cb({ type: 'PROPOSAL_STATUS', requestId: 'req-1', status: 'awaiting_popup' });
    }
    expect(receivedEvents).toHaveLength(1);
  });
});
