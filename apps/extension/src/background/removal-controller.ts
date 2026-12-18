import {
  UNBOOKMARK_DELAY_MAX_MS,
  UNBOOKMARK_DELAY_MIN_MS,
  type BridgeEvent,
  type HaltReason,
  type RemovalItemOutcome,
  type RemovalProposalItem,
} from '@xbm/shared';
import { computeJitteredDelay } from './capture-controller.ts';

export type StepExecutionResult =
  | { kind: 'Succeeded' }
  | { kind: 'Failed'; reason: string }
  | { kind: 'Halt'; haltReason: HaltReason; reason: string };

export interface RemovalWaveResult {
  status: 'completed' | 'stopped' | 'halted';
  haltReason?: HaltReason;
}

export interface RemovalControllerDeps {
  emitEvent: (event: BridgeEvent) => void;
  executeItemUnbookmark: (
    tabId: number,
    tweetId: string,
    expectedAccountId: string,
    username?: string,
  ) => Promise<StepExecutionResult>;
  delay?: (ms: number) => Promise<void>;
  rng?: () => number;
  onWaveFinished: (result: RemovalWaveResult) => Promise<void>;
}

/**
 * Executes a confirmed removal wave (<=25 items, FR-REM-004..008):
 * - 2.0..4.0 s randomized jitter between items
 * - Stoppable immediately before next item
 * - 0-retry immediate halt on rate limit, auth/challenge, account mismatch, or ambiguous selector
 * - Clears active job state via onWaveFinished
 */
export class RemovalController {
  private readonly deps: RemovalControllerDeps;
  private activeJobId: string | null = null;
  private stopRequested = false;
  private pendingWake: (() => void) | null = null;

  constructor(deps: RemovalControllerDeps) {
    this.deps = deps;
  }

  isRunning(): boolean {
    return this.activeJobId !== null;
  }

  getActiveJobId(): string | null {
    return this.activeJobId;
  }

  requestStop(): void {
    this.stopRequested = true;
    // Immediately wake any pending inter-item jitter wait so Stop halts in <=1 s
    if (this.pendingWake) {
      const wake = this.pendingWake;
      this.pendingWake = null;
      wake();
    }
  }

  private async abortableDelay(ms: number): Promise<void> {
    if (this.deps.delay) {
      await this.deps.delay(ms);
      return;
    }
    if (this.stopRequested) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingWake = null;
        resolve();
      }, ms);
      this.pendingWake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  async executeWave(options: {
    jobId: string;
    requestId: string;
    tabId: number;
    accountId: string;
    items: readonly RemovalProposalItem[];
  }): Promise<RemovalItemOutcome[]> {
    const { jobId, requestId, tabId, accountId, items } = options;
    this.activeJobId = jobId;
    this.stopRequested = false;
    const outcomes: RemovalItemOutcome[] = [];
    const total = items.length;
    let finalStatus: 'completed' | 'stopped' | 'halted' = 'completed';
    let haltReason: HaltReason | undefined;

    for (let i = 0; i < total; i += 1) {
      const item = items[i];
      if (!item) continue;

      if (this.stopRequested) {
        finalStatus = 'stopped';
        haltReason = 'USER_STOPPED';
        for (let j = i; j < total; j += 1) {
          const skipped = items[j];
          if (skipped) {
            outcomes.push({ tweetId: skipped.tweetId, status: 'Skipped', reason: 'Stopped by user' });
          }
        }
        break;
      }

      const stepRes = await this.deps.executeItemUnbookmark(
        tabId,
        item.tweetId,
        accountId,
        item.username,
      );

      if (stepRes.kind === 'Succeeded') {
        const outcome: RemovalItemOutcome = { tweetId: item.tweetId, status: 'Succeeded' };
        outcomes.push(outcome);
        this.deps.emitEvent({
          type: 'REMOVAL_PROGRESS',
          jobId,
          requestId,
          itemOutcome: outcome,
          completed: outcomes.length,
          total,
        });
      } else if (stepRes.kind === 'Failed') {
        const outcome: RemovalItemOutcome = {
          tweetId: item.tweetId,
          status: 'Failed',
          reason: stepRes.reason,
        };
        outcomes.push(outcome);
        this.deps.emitEvent({
          type: 'REMOVAL_PROGRESS',
          jobId,
          requestId,
          itemOutcome: outcome,
          completed: outcomes.length,
          total,
        });
      } else {
        // Immediate 0-retry halt (FR-REM-006, NFR-SEC-006)
        finalStatus = 'halted';
        haltReason = stepRes.haltReason;
        const failedOutcome: RemovalItemOutcome = {
          tweetId: item.tweetId,
          status: 'Failed',
          reason: stepRes.reason,
        };
        outcomes.push(failedOutcome);
        for (let j = i + 1; j < total; j += 1) {
          const skipped = items[j];
          if (skipped) {
            outcomes.push({
              tweetId: skipped.tweetId,
              status: 'Skipped',
              reason: `Halted (${stepRes.haltReason})`,
            });
          }
        }
        break;
      }

      if (i < total - 1 && !this.stopRequested) {
        const jitter = computeJitteredDelay(
          UNBOOKMARK_DELAY_MIN_MS,
          UNBOOKMARK_DELAY_MAX_MS,
          this.deps.rng,
        );
        await this.abortableDelay(jitter);
      }
    }

    this.activeJobId = null;
    this.deps.emitEvent({
      type: 'REMOVAL_COMPLETE',
      jobId,
      requestId,
      status: finalStatus,
      ...(haltReason ? { haltReason } : {}),
      outcomes,
    });

    await this.deps.onWaveFinished({
      status: finalStatus,
      ...(haltReason ? { haltReason } : {}),
    });
    return outcomes;
  }
}
