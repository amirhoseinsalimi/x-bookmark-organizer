import {
  BridgeEventSchema,
  BridgeResponseSchema,
  EXTENSION_ID,
  PAIRING_TOKEN_SESSION_KEY,
  type BridgeEventListener,
  type BridgeRequest,
  type BridgeResponse,
  type RemovalProposalItem,
  type XBridgeClient,
} from '@xbm/shared';

interface ChromePortLike {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(cb: (msg: unknown) => void): void };
  onDisconnect: { addListener(cb: () => void): void };
}

interface ChromeRuntimeLike {
  sendMessage(extensionId: string, message: unknown): Promise<unknown>;
  connect(extensionId: string, connectInfo: { name: string }): ChromePortLike;
}

function getChromeRuntime(): ChromeRuntimeLike | null {
  const win = typeof window !== 'undefined' ? (window as unknown as { chrome?: { runtime?: ChromeRuntimeLike } }) : undefined;
  const runtime = win?.chrome?.runtime;
  if (!runtime || typeof runtime.sendMessage !== 'function') {
    return null;
  }
  return runtime;
}

/**
 * Hardened SPA client for communicating with the unpacked MV3 extension bridge (IF-002):
 * - Stores pairing token strictly in window.sessionStorage (never localStorage or URLs)
 * - Validates every response and streaming event via Zod schemas
 */
export class ChromeExtensionBridgeClient implements XBridgeClient {
  private readonly listeners = new Set<BridgeEventListener>();
  private port: ChromePortLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  getPairingToken(): string | null {
    try {
      return window.sessionStorage.getItem(PAIRING_TOKEN_SESSION_KEY);
    } catch {
      return null;
    }
  }

  setPairingToken(token: string | null): void {
    try {
      if (token && token.trim().length > 0) {
        window.sessionStorage.setItem(PAIRING_TOKEN_SESSION_KEY, token.trim());
        this.connectEventPort(token.trim());
      } else {
        window.sessionStorage.removeItem(PAIRING_TOKEN_SESSION_KEY);
        this.disconnectPort();
      }
    } catch {
      // Ignore unavailable sessionStorage
    }
  }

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

  private connectEventPort(token: string): void {
    this.disconnectPort();
    const runtime = getChromeRuntime();
    if (!runtime || typeof runtime.connect !== 'function') return;

    try {
      const connectedAt = Date.now();
      const port = runtime.connect(EXTENSION_ID, { name: 'xbm-events' });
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
        // MV3 service workers go idle after ~30s and close open ports.
        // If the port stayed alive (meaning AUTH_PORT succeeded) and the tab is visible,
        // automatically re-establish it so extension events arrive immediately.
        const livedMs = Date.now() - connectedAt;
        const currentToken = this.getPairingToken();
        const isVisible =
          typeof document === 'undefined' || document.visibilityState === 'visible';
        if (livedMs >= 1500 && currentToken && this.listeners.size > 0 && isVisible) {
          this.clearReconnectTimer();
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            const latestToken = this.getPairingToken();
            if (!this.port && latestToken && this.listeners.size > 0) {
              this.connectEventPort(latestToken);
            }
          }, 1000);
        }
      });
      port.postMessage({ type: 'AUTH_PORT', pairingToken: token });
      this.port = port;
    } catch {
      this.port = null;
    }
  }

  async sendRequest(request: Omit<BridgeRequest, 'pairingToken'>): Promise<BridgeResponse> {
    const runtime = getChromeRuntime();
    if (!runtime) {
      return {
        ok: false,
        code: 'EXTENSION_UNAVAILABLE',
        message: 'Extension not detected. Make sure X Bookmark Organizer Bridge is installed and enabled in your browser.',
      };
    }

    const token = this.getPairingToken();
    if (!token) {
      return {
        ok: false,
        code: 'UNAUTHORIZED',
        message: 'Paste the pairing token from the extension popup first.',
      };
    }

    // Re-establish streaming event port automatically if the MV3 service worker went idle and disconnected it
    if (!this.port && this.listeners.size > 0) {
      this.connectEventPort(token);
    }

    try {
      const raw = await runtime.sendMessage(EXTENSION_ID, { ...request, pairingToken: token });
      const parsed = BridgeResponseSchema.safeParse(raw);
      if (!parsed.success) {
        return {
          ok: false,
          code: 'INVALID_REQUEST',
          message: 'Received an unexpected response from the extension.',
        };
      }
      return parsed.data;
    } catch {
      return {
        ok: false,
        code: 'EXTENSION_UNAVAILABLE',
        message: 'Could not reach the extension. Make sure it is enabled in your browser.',
      };
    }
  }

  pingStatus(): Promise<BridgeResponse> {
    return this.sendRequest({ type: 'PING_STATUS' });
  }

  startCapture(options: {
    mode: 'refetch_all' | 'quick_sync';
    expectedAccountId: string | null;
    knownTweetIds?: string[];
  }): Promise<BridgeResponse> {
    return this.sendRequest({
      type: 'START_CAPTURE',
      mode: options.mode,
      expectedAccountId: options.expectedAccountId,
      ...(options.knownTweetIds ? { knownTweetIds: options.knownTweetIds } : {}),
    } as Omit<BridgeRequest, 'pairingToken'>);
  }

  stopJob(jobId: string): Promise<BridgeResponse> {
    return this.sendRequest({ type: 'STOP_JOB', jobId } as Omit<BridgeRequest, 'pairingToken'>);
  }

  proposeRemoval(accountId: string, items: RemovalProposalItem[]): Promise<BridgeResponse> {
    return this.sendRequest({
      type: 'PROPOSE_REMOVAL',
      accountId,
      items,
    } as Omit<BridgeRequest, 'pairingToken'>);
  }

  cancelProposal(requestId: string): Promise<BridgeResponse> {
    return this.sendRequest({
      type: 'CANCEL_PROPOSAL',
      requestId,
    } as Omit<BridgeRequest, 'pairingToken'>);
  }

  subscribe(listener: BridgeEventListener): () => void {
    this.listeners.add(listener);
    const existingToken = this.getPairingToken();
    if (existingToken && !this.port) {
      this.connectEventPort(existingToken);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }
}
