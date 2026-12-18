import {
  BridgeEventSchema,
  BridgeResponseSchema,
  type BridgeEventListener,
  type BridgeRequest,
  type BridgeResponse,
  type RemovalProposalItem,
  type XBridgeClient,
} from '@xbm/shared';

interface ExtensionPortLike {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(cb: (msg: unknown) => void): void };
  onDisconnect: { addListener(cb: () => void): void };
}

interface ExtensionRuntimeLike {
  id?: string;
  sendMessage(message: unknown): Promise<unknown>;
  connect(connectInfo: { name: string }): ExtensionPortLike;
}

interface ExtensionPermissionsLike {
  contains?(permissions: { origins: string[] }): Promise<boolean>;
  request?(permissions: { origins: string[] }): Promise<boolean>;
}

interface ExtensionApiLike {
  runtime?: ExtensionRuntimeLike;
  permissions?: ExtensionPermissionsLike;
}

const X_HOST_ORIGINS = ['https://x.com/*'];

function getExtensionApi(): ExtensionApiLike | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    browser?: ExtensionApiLike;
    chrome?: ExtensionApiLike;
  };
  const api = win.browser?.runtime ? win.browser : win.chrome;
  if (!api?.runtime || typeof api.runtime.sendMessage !== 'function') {
    return null;
  }
  return api;
}

/**
 * Transport adapter for communicating between the React organizer app and the
 * MV3 background worker via internal extension messaging (Chrome & Firefox).
 * Kept behind the XBridgeClient port interface so the UI stays decoupled.
 */
export class ChromeExtensionBridgeClient implements XBridgeClient {
  private readonly listeners = new Set<BridgeEventListener>();
  private port: ExtensionPortLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private disconnectPort(): void {
    this.clearReconnectTimer();
    if (this.port) {
      try {
        this.port.disconnect();
      } catch {
        // Ignore
      }
      this.port = null;
    }
  }

  private connectEventPort(): void {
    this.disconnectPort();
    const runtime = getExtensionApi()?.runtime;
    if (!runtime || typeof runtime.connect !== 'function') return;

    try {
      const connectedAt = Date.now();
      const port = runtime.connect({ name: 'xbm-events' });
      port.onMessage.addListener((raw) => {
        const parsed = BridgeEventSchema.safeParse(raw);
        if (!parsed.success) return;
        for (const listener of this.listeners) {
          listener(parsed.data);
        }
      });
      port.onDisconnect.addListener(() => {
        if (this.port !== port) return;
        this.port = null;
        // MV3 background workers/event pages go idle after ~30s and close open ports.
        // Re-establish automatically when the tab is visible so streaming events arrive seamlessly.
        const livedMs = Date.now() - connectedAt;
        const isVisible =
          typeof document === 'undefined' || document.visibilityState === 'visible';
        if (livedMs >= 1500 && this.listeners.size > 0 && isVisible) {
          this.clearReconnectTimer();
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            if (!this.port && this.listeners.size > 0) {
              this.connectEventPort();
            }
          }, 1000);
        }
      });
      this.port = port;
    } catch {
      this.port = null;
    }
  }

  /**
   * Firefox MV3 treats host_permissions as user-optional; requesting them inside a
   * button click gesture ensures seamless first-run access on Firefox while remaining
   * an instant no-op on Chromium where https://x.com/* is already granted at install.
   */
  private async ensureXHostPermission(): Promise<BridgeResponse | null> {
    const perms = getExtensionApi()?.permissions;
    if (!perms?.contains || !perms?.request) {
      return null;
    }
    try {
      const hasPermission = await perms.contains({ origins: X_HOST_ORIGINS });
      if (hasPermission) return null;
      const granted = await perms.request({ origins: X_HOST_ORIGINS });
      if (granted) return null;
      return {
        ok: false,
        code: 'UNAUTHORIZED',
        message:
          'Permission for https://x.com/* is required to sync or remove bookmarks. Grant access when prompted (or in Firefox Add-ons → X Bookmark Organizer → Permissions).',
      };
    } catch {
      return null;
    }
  }

  async sendRequest(request: BridgeRequest): Promise<BridgeResponse> {
    const runtime = getExtensionApi()?.runtime;
    if (!runtime) {
      return {
        ok: false,
        code: 'EXTENSION_UNAVAILABLE',
        message:
          'Background service worker is unavailable. Open X Bookmark Organizer from the browser extension.',
      };
    }

    // Re-establish streaming event port automatically if the MV3 background went idle
    if (!this.port && this.listeners.size > 0) {
      this.connectEventPort();
    }

    try {
      const raw = await runtime.sendMessage(request);
      const parsed = BridgeResponseSchema.safeParse(raw);
      if (!parsed.success) {
        return {
          ok: false,
          code: 'INVALID_REQUEST',
          message: 'Received an unexpected response from the extension background worker.',
        };
      }
      return parsed.data;
    } catch {
      return {
        ok: false,
        code: 'EXTENSION_UNAVAILABLE',
        message: 'Could not reach the extension background worker. Reload the extension and try again.',
      };
    }
  }

  pingStatus(): Promise<BridgeResponse> {
    return this.sendRequest({ type: 'PING_STATUS' });
  }

  async startCapture(options: {
    mode: 'refetch_all' | 'quick_sync';
    expectedAccountId: string | null;
    knownTweetIds?: string[];
    slowSync?: boolean;
  }): Promise<BridgeResponse> {
    const permDenied = await this.ensureXHostPermission();
    if (permDenied) return permDenied;
    return this.sendRequest({
      type: 'START_CAPTURE',
      mode: options.mode,
      expectedAccountId: options.expectedAccountId,
      ...(options.knownTweetIds ? { knownTweetIds: options.knownTweetIds } : {}),
      ...(options.slowSync !== undefined ? { slowSync: options.slowSync } : {}),
    });
  }

  stopJob(jobId: string): Promise<BridgeResponse> {
    return this.sendRequest({ type: 'STOP_JOB', jobId });
  }

  async startRemoval(accountId: string, items: RemovalProposalItem[]): Promise<BridgeResponse> {
    const permDenied = await this.ensureXHostPermission();
    if (permDenied) return permDenied;
    return this.sendRequest({
      type: 'START_REMOVAL',
      accountId,
      items,
    });
  }

  subscribe(listener: BridgeEventListener): () => void {
    this.listeners.add(listener);
    if (!this.port) {
      this.connectEventPort();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.disconnectPort();
      }
    };
  }
}
