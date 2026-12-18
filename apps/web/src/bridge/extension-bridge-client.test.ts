// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChromeExtensionBridgeClient } from './extension-bridge-client.ts';

afterEach(() => {
  delete (window as unknown as { chrome?: unknown }).chrome;
  delete (window as unknown as { browser?: unknown }).browser;
});

describe('ChromeExtensionBridgeClient (internal MV3 messaging)', () => {
  it('returns EXTENSION_UNAVAILABLE gracefully when chrome.runtime is absent', async () => {
    const client = new ChromeExtensionBridgeClient();
    const res = await client.pingStatus();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('EXTENSION_UNAVAILABLE');
    }
  });

  it('connects internal xbm-events port, sends internal requests without pairing tokens, and validates Zod envelopes', async () => {
    const portListeners: Array<(msg: unknown) => void> = [];
    const sendMessageSpy = vi.fn(async () => ({
      ok: true,
      connected: true,
      extensionVersion: '1.1.1',
      activeJob: null,
    }));
    const disconnectSpy = vi.fn();
    const connectSpy = vi.fn(() => ({
      postMessage: vi.fn(),
      disconnect: disconnectSpy,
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
    const unsub = client.subscribe((e) => receivedEvents.push(e));

    expect(connectSpy).toHaveBeenCalledWith({ name: 'xbm-events' });

    const ping = await client.pingStatus();
    expect(ping.ok).toBe(true);
    expect(sendMessageSpy).toHaveBeenCalledWith({ type: 'PING_STATUS' });

    await client.startRemoval('101', [
      { tweetId: '19001', username: 'alice', previewText: 'Hello' },
    ]);
    expect(sendMessageSpy).toHaveBeenCalledWith({
      type: 'START_REMOVAL',
      accountId: '101',
      items: [{ tweetId: '19001', username: 'alice', previewText: 'Hello' }],
    });

    // Malformed events are dropped cleanly; valid events are dispatched
    for (const cb of portListeners) {
      cb({ type: 'INVALID_EVENT' });
      cb({ type: 'CAPTURE_STATE', jobId: 'job-1', status: 'completed', capturedCount: 5 });
    }
    expect(receivedEvents).toHaveLength(1);

    unsub();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });

  it('supports Firefox browser.* namespace and requests optional https://x.com/* host permission before syncing', async () => {
    const containsSpy = vi.fn(async () => false);
    const requestSpy = vi.fn(async () => true);
    const sendMessageSpy = vi.fn(async () => ({ ok: true, jobId: 'cap-ff-1' }));

    (window as unknown as { browser: unknown }).browser = {
      runtime: {
        sendMessage: sendMessageSpy,
        connect: vi.fn(() => ({
          postMessage: vi.fn(),
          disconnect: vi.fn(),
          onMessage: { addListener: vi.fn() },
          onDisconnect: { addListener: vi.fn() },
        })),
      },
      permissions: {
        contains: containsSpy,
        request: requestSpy,
      },
    };

    const client = new ChromeExtensionBridgeClient();
    const res = await client.startCapture({ mode: 'quick_sync', expectedAccountId: '101' });
    expect(containsSpy).toHaveBeenCalledWith({ origins: ['https://x.com/*'] });
    expect(requestSpy).toHaveBeenCalledWith({ origins: ['https://x.com/*'] });
    expect(res.ok).toBe(true);

    // If user denies Firefox host permission, fail cleanly with UNAUTHORIZED without calling background
    requestSpy.mockResolvedValueOnce(false);
    sendMessageSpy.mockClear();
    const denied = await client.startRemoval('101', [
      { tweetId: '19001', username: 'alice', previewText: 'Hello' },
    ]);
    expect(denied.ok).toBe(false);
    if (!denied.ok) {
      expect(denied.code).toBe('UNAUTHORIZED');
    }
    expect(sendMessageSpy).not.toHaveBeenCalled();
  });
});
