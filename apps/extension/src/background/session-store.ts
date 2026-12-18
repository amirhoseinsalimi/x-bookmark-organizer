export interface ActiveJobRecord {
  jobId: string;
  kind: 'capture' | 'removal';
  startedAt: number;
}

export interface ExtensionSessionState {
  activeJob: ActiveJobRecord | null;
}

export interface SessionStorageLike {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

const SESSION_STATE_KEY = 'xbm_session_state_v2';

export function generateSecureHexToken(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function getSessionState(
  storage: SessionStorageLike,
): Promise<ExtensionSessionState> {
  const raw = (await storage.get(SESSION_STATE_KEY))[SESSION_STATE_KEY] as
    | ExtensionSessionState
    | undefined;

  if (!raw || typeof raw !== 'object') {
    const fresh: ExtensionSessionState = { activeJob: null };
    await storage.set({ [SESSION_STATE_KEY]: fresh });
    return fresh;
  }

  return {
    activeJob: raw.activeJob ?? null,
  };
}

export async function saveSessionState(
  storage: SessionStorageLike,
  state: ExtensionSessionState,
): Promise<void> {
  await storage.set({ [SESSION_STATE_KEY]: state });
}
