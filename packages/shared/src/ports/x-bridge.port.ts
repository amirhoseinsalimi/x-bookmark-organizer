import type {
  BridgeEvent,
  BridgeRequest,
  BridgeResponse,
  RemovalProposalItem,
} from '../schemas/bridge.schema.ts';

export type BridgeEventListener = (event: BridgeEvent) => void;

export interface XBridgeClient {
  sendRequest(request: BridgeRequest): Promise<BridgeResponse>;
  pingStatus(): Promise<BridgeResponse>;
  startCapture(options: {
    mode: 'refetch_all' | 'quick_sync';
    expectedAccountId: string | null;
    knownTweetIds?: string[];
    slowSync?: boolean;
  }): Promise<BridgeResponse>;
  stopJob(jobId: string): Promise<BridgeResponse>;
  startRemoval(accountId: string, items: RemovalProposalItem[]): Promise<BridgeResponse>;
  subscribe(listener: BridgeEventListener): () => void;
}
