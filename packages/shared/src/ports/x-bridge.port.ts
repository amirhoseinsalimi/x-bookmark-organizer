import type {
  BridgeEvent,
  BridgeRequest,
  BridgeResponse,
  RemovalProposalItem,
} from '../schemas/bridge.schema.ts';

export type BridgeEventListener = (event: BridgeEvent) => void;

export interface XBridgeClient {
  getPairingToken(): string | null;
  setPairingToken(token: string | null): void;
  sendRequest(request: Omit<BridgeRequest, 'pairingToken'>): Promise<BridgeResponse>;
  pingStatus(): Promise<BridgeResponse>;
  startCapture(options: {
    mode: 'refetch_all' | 'quick_sync';
    expectedAccountId: string | null;
    knownTweetIds?: string[];
  }): Promise<BridgeResponse>;
  stopJob(jobId: string): Promise<BridgeResponse>;
  proposeRemoval(accountId: string, items: RemovalProposalItem[]): Promise<BridgeResponse>;
  cancelProposal(requestId: string): Promise<BridgeResponse>;
  subscribe(listener: BridgeEventListener): () => void;
}
