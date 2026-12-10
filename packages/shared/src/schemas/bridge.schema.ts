import { z } from 'zod';
import {
  ACCOUNT_ID_REGEX,
  MAX_REMOTE_REMOVAL_WAVE,
  MAX_URL_LENGTH,
  TWEET_ID_REGEX,
} from '../constants.ts';
import { BookmarkRecordSchema } from './entities.schema.ts';

export const AccountSummarySchema = z
  .object({
    accountId: z.string().regex(ACCOUNT_ID_REGEX),
    username: z.string().max(50),
    displayName: z.string().max(200),
    avatarUrl: z.string().max(MAX_URL_LENGTH).optional(),
  })
  .strict();

export const RemovalProposalItemSchema = z
  .object({
    tweetId: z.string().regex(TWEET_ID_REGEX),
    username: z.string().max(50),
    previewText: z.string().max(280),
  })
  .strict();

export type RemovalProposalItem = z.infer<typeof RemovalProposalItemSchema>;

export const HaltReasonSchema = z.enum([
  'RATE_LIMIT_429',
  'AUTH_EXPIRED',
  'CHALLENGE_DETECTED',
  'ACCOUNT_MISMATCH',
  'TAB_NAVIGATED_AWAY',
  'AMBIGUOUS_SELECTOR',
  'GRAPHQL_ERROR',
  'USER_STOPPED',
]);

export type HaltReason = z.infer<typeof HaltReasonSchema>;

export const RemovalItemOutcomeSchema = z
  .object({
    tweetId: z.string().regex(TWEET_ID_REGEX),
    status: z.enum(['Succeeded', 'Failed', 'Skipped']),
    reason: z.string().max(200).optional(),
  })
  .strict();

export type RemovalItemOutcome = z.infer<typeof RemovalItemOutcomeSchema>;

export const DriftDiagnosticSchema = z
  .object({
    code: z.string().max(64),
    fieldPath: z.string().max(200),
    message: z.string().max(300),
  })
  .strict();

const TokenField = z.string().min(32).max(128);

/**
 * External SPA -> MV3 Service Worker requests.
 */
export const BridgeRequestSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('PING_STATUS'),
      pairingToken: TokenField,
    })
    .strict(),
  z
    .object({
      type: z.literal('START_CAPTURE'),
      pairingToken: TokenField,
      mode: z.enum(['refetch_all', 'quick_sync']),
      expectedAccountId: z.string().regex(ACCOUNT_ID_REGEX).nullable(),
      knownTweetIds: z.array(z.string().regex(TWEET_ID_REGEX)).max(1000).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('STOP_JOB'),
      pairingToken: TokenField,
      jobId: z.string().min(1).max(128),
    })
    .strict(),
  z
    .object({
      type: z.literal('PROPOSE_REMOVAL'),
      pairingToken: TokenField,
      accountId: z.string().regex(ACCOUNT_ID_REGEX),
      items: z.array(RemovalProposalItemSchema).min(1).max(MAX_REMOTE_REMOVAL_WAVE),
    })
    .strict(),
  z
    .object({
      type: z.literal('CANCEL_PROPOSAL'),
      pairingToken: TokenField,
      requestId: z.string().min(1).max(128),
    })
    .strict(),
]);

export type BridgeRequest = z.infer<typeof BridgeRequestSchema>;

export const PortAuthMessageSchema = z
  .object({
    type: z.literal('AUTH_PORT'),
    pairingToken: TokenField,
  })
  .strict();

export const BridgeErrorCodeSchema = z.enum([
  'UNAUTHORIZED',
  'INVALID_REQUEST',
  'JOB_IN_PROGRESS',
  'NO_X_TAB',
  'ACCOUNT_MISMATCH',
  'PROPOSAL_NOT_FOUND',
  'PROPOSAL_EXPIRED',
  'EXTENSION_UNAVAILABLE',
]);

export type BridgeErrorCode = z.infer<typeof BridgeErrorCodeSchema>;

export const BridgeResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      connected: z.boolean().optional(),
      extensionVersion: z.string().min(1).max(32).optional(),
      activeJob: z.enum(['capture', 'removal']).nullable().optional(),
      jobId: z.string().optional(),
      requestId: z.string().optional(),
      expiresAt: z.number().optional(),
      pendingProposalId: z.string().nullable().optional(),
      xTab: z
        .object({
          available: z.boolean(),
          onBookmarksPage: z.boolean(),
          account: AccountSummarySchema.nullable(),
        })
        .strict()
        .optional(),
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      code: BridgeErrorCodeSchema,
      message: z.string().max(300),
      detectedAccount: AccountSummarySchema.optional(),
    })
    .strict(),
]);

export type BridgeResponse = z.infer<typeof BridgeResponseSchema>;

export const BridgeEventSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('CAPTURE_PAGE'),
      jobId: z.string(),
      account: AccountSummarySchema,
      bookmarks: z.array(BookmarkRecordSchema),
      driftDiagnostics: z.array(DriftDiagnosticSchema),
      capturedCount: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      type: z.literal('CAPTURE_STATE'),
      jobId: z.string(),
      status: z.enum(['running', 'completed', 'interrupted', 'halted']),
      reason: HaltReasonSchema.optional(),
      capturedCount: z.number().int().min(0),
      suspectedCeiling: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('PROPOSAL_STATUS'),
      requestId: z.string(),
      status: z.enum(['awaiting_popup', 'confirmed', 'rejected', 'expired']),
    })
    .strict(),
  z
    .object({
      type: z.literal('REMOVAL_PROGRESS'),
      jobId: z.string(),
      requestId: z.string(),
      itemOutcome: RemovalItemOutcomeSchema,
      completed: z.number().int().min(0),
      total: z.number().int().min(1),
    })
    .strict(),
  z
    .object({
      type: z.literal('REMOVAL_COMPLETE'),
      jobId: z.string(),
      requestId: z.string(),
      status: z.enum(['completed', 'stopped', 'halted']),
      haltReason: HaltReasonSchema.optional(),
      outcomes: z.array(RemovalItemOutcomeSchema),
    })
    .strict(),
]);

export type BridgeEvent = z.infer<typeof BridgeEventSchema>;

export const PopupMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('POPUP_GET_STATE') }).strict(),
  z.object({ type: z.literal('POPUP_ROTATE_TOKEN') }).strict(),
  z
    .object({ type: z.literal('POPUP_CONFIRM_PROPOSAL'), requestId: z.string().min(8).max(128) })
    .strict(),
  z
    .object({ type: z.literal('POPUP_REJECT_PROPOSAL'), requestId: z.string().min(8).max(128) })
    .strict(),
]);

export type PopupMessage = z.infer<typeof PopupMessageSchema>;

export const ContentRelayMessageSchema = z
  .object({
    type: z.literal('CONTENT_CAPTURED_PAGE'),
    account: AccountSummarySchema.nullable(),
    bookmarks: z.array(BookmarkRecordSchema).max(500),
    bottomCursor: z.string().max(1024).nullable(),
    driftDiagnostics: z.array(DriftDiagnosticSchema).max(200),
    httpStatus: z.number().int().min(0).max(599),
    graphqlErrorKind: HaltReasonSchema.nullable().optional(),
  })
  .strict();

export type ContentRelayMessage = z.infer<typeof ContentRelayMessageSchema>;
