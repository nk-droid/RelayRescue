import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ErrorCode } from '../../shared/api.ts';

const STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  AUTH_REQUIRED: 401,
  FORBIDDEN: 403,
  INVALID_INPUT: 400,
  DAY_PREPARING: 409,
  DAY_CLOSED: 409,
  RESERVATIONS_CLOSED: 409,
  ALREADY_RESERVED: 409,
  LEASE_EXPIRED: 409,
  ATTEMPTS_EXHAUSTED: 409,
  VERSION_RETIRED: 409,
  IDEMPOTENCY_CONFLICT: 409,
  GAMEPLAY_PAUSED: 423,
  CONTENT_UNAVAILABLE: 410,
  POST_REMOVED: 410,
  BUSY_RETRY: 503,
};

const RETRYABLE: ReadonlySet<ErrorCode> = new Set(['BUSY_RETRY']);

/** A refusal with a stable code (Section 13.2). It never mutates state. */
export class GameError extends Error {
  readonly code: ErrorCode;
  readonly status: ContentfulStatusCode;
  readonly retryable: boolean;
  readonly operationId: string | undefined;

  constructor(code: ErrorCode, message: string, operationId?: string) {
    super(message);
    this.code = code;
    this.status = STATUS[code];
    this.retryable = RETRYABLE.has(code);
    this.operationId = operationId;
  }
}

export const refuse = (
  code: ErrorCode,
  message: string,
  operationId?: string
): never => {
  throw new GameError(code, message, operationId);
};
