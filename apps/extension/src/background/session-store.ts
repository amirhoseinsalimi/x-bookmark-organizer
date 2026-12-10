import {
  MAX_PAIRING_AUTH_FAILURES,
  MAX_REMOTE_REMOVAL_WAVE,
  PROPOSAL_TTL_MS,
  stripDeceptiveUnicode,
  type RemovalProposalItem,
} from '@xbm/shared';

export interface FrozenRemovalProposal {
  requestId: string;
  accountId: string;
  items: readonly RemovalProposalItem[];
  createdAt: number;
  expiresAt: number;
  consumed: boolean;
}

export interface ActiveJobRecord {
  jobId: string;
  kind: 'capture' | 'removal';
  startedAt: number;
}

export interface ExtensionSessionState {
  pairingToken: string;
  failedAuthAttempts: number;
  activeJob: ActiveJobRecord | null;
  pendingProposal: FrozenRemovalProposal | null;
}

export interface SessionStorageLike {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

const SESSION_STATE_KEY = 'xbm_session_state_v1';

export function generateSecureHexToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Constant-time string comparison for pairing tokens (IF-002).
 */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function getSessionState(
  storage: SessionStorageLike,
  nowMs: number = Date.now(),
): Promise<ExtensionSessionState> {
  const raw = (await storage.get(SESSION_STATE_KEY))[SESSION_STATE_KEY] as
    | ExtensionSessionState
    | undefined;

  if (!raw || typeof raw.pairingToken !== 'string' || raw.pairingToken.length < 32) {
    const fresh: ExtensionSessionState = {
      pairingToken: generateSecureHexToken(32),
      failedAuthAttempts: 0,
      activeJob: null,
      pendingProposal: null,
    };
    await storage.set({ [SESSION_STATE_KEY]: fresh });
    return fresh;
  }

  let nextState = raw;

  // Clear expired pending proposal passively
  if (nextState.pendingProposal && nowMs >= nextState.pendingProposal.expiresAt) {
    nextState = {
      ...nextState,
      pendingProposal: null,
    };
    await storage.set({ [SESSION_STATE_KEY]: nextState });
  }

  return nextState;
}

export async function saveSessionState(
  storage: SessionStorageLike,
  state: ExtensionSessionState,
): Promise<void> {
  await storage.set({ [SESSION_STATE_KEY]: state });
}

export async function verifyAndRecordPairingToken(
  storage: SessionStorageLike,
  candidate: string,
  nowMs: number = Date.now(),
): Promise<{
  ok: boolean;
  rotated: boolean;
  state: ExtensionSessionState;
}> {
  const state = await getSessionState(storage, nowMs);
  if (timingSafeEqual(state.pairingToken, candidate)) {
    if (state.failedAuthAttempts !== 0) {
      const next: ExtensionSessionState = {
        ...state,
        failedAuthAttempts: 0,
      };
      await saveSessionState(storage, next);
      return { ok: true, rotated: false, state: next };
    }
    return { ok: true, rotated: false, state };
  }

  const nextFailures = state.failedAuthAttempts + 1;
  if (nextFailures >= MAX_PAIRING_AUTH_FAILURES) {
    const rotatedState: ExtensionSessionState = {
      ...state,
      pairingToken: generateSecureHexToken(32),
      failedAuthAttempts: 0,
      pendingProposal: null,
    };
    await saveSessionState(storage, rotatedState);
    return { ok: false, rotated: true, state: rotatedState };
  }

  const failedState: ExtensionSessionState = {
    ...state,
    failedAuthAttempts: nextFailures,
  };
  await saveSessionState(storage, failedState);
  return { ok: false, rotated: false, state: failedState };
}

export async function rotatePairingToken(
  storage: SessionStorageLike,
  nowMs: number = Date.now(),
): Promise<ExtensionSessionState> {
  const state = await getSessionState(storage, nowMs);
  const next: ExtensionSessionState = {
    ...state,
    pairingToken: generateSecureHexToken(32),
    failedAuthAttempts: 0,
    pendingProposal: null,
  };
  await saveSessionState(storage, next);
  return next;
}

export async function freezeRemovalProposal(
  storage: SessionStorageLike,
  accountId: string,
  items: readonly RemovalProposalItem[],
  nowMs: number = Date.now(),
): Promise<{ ok: true; proposal: FrozenRemovalProposal } | { ok: false; reason: string }> {
  const state = await getSessionState(storage, nowMs);
  if (items.length === 0 || items.length > MAX_REMOTE_REMOVAL_WAVE) {
    return { ok: false, reason: 'INVALID_WAVE_SIZE' };
  }
  const seenIds = new Set<string>();
  const sanitizedItems: RemovalProposalItem[] = [];
  for (const item of items) {
    if (seenIds.has(item.tweetId)) {
      return { ok: false, reason: 'DUPLICATE_TWEET_ID' };
    }
    seenIds.add(item.tweetId);
    sanitizedItems.push({
      tweetId: item.tweetId,
      username: stripDeceptiveUnicode(item.username).trim().slice(0, 50),
      previewText: stripDeceptiveUnicode(item.previewText).trim().slice(0, 280),
    });
  }
  const proposal: FrozenRemovalProposal = {
    requestId: generateSecureHexToken(16),
    accountId,
    items: sanitizedItems,
    createdAt: nowMs,
    expiresAt: nowMs + PROPOSAL_TTL_MS,
    consumed: false,
  };
  await saveSessionState(storage, {
    ...state,
    pendingProposal: proposal,
  });
  return { ok: true, proposal };
}

export async function consumeFrozenProposal(
  storage: SessionStorageLike,
  requestId: string,
  nowMs: number = Date.now(),
): Promise<
  | { ok: true; proposal: FrozenRemovalProposal }
  | { ok: false; code: 'PROPOSAL_NOT_FOUND' | 'PROPOSAL_EXPIRED' }
> {
  const state = await getSessionState(storage, nowMs);
  const proposal = state.pendingProposal;
  if (!proposal || proposal.requestId !== requestId || proposal.consumed) {
    return { ok: false, code: 'PROPOSAL_NOT_FOUND' };
  }
  if (nowMs >= proposal.expiresAt) {
    await saveSessionState(storage, { ...state, pendingProposal: null });
    return { ok: false, code: 'PROPOSAL_EXPIRED' };
  }
  const consumedProposal: FrozenRemovalProposal = { ...proposal, consumed: true };
  await saveSessionState(storage, {
    ...state,
    pendingProposal: null,
  });
  return { ok: true, proposal: consumedProposal };
}
