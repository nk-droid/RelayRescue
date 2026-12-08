import type {
  AbandonResponse,
  AdminSettings,
  AdminStatus,
  ApiErrorBody,
  BootstrapResponse,
  CommunitySummary,
  DeleteScope,
  ErrorCode,
  FinishResponse,
  HistoryResponse,
  JourneyView,
  Preflight,
  Profile,
  ProfileRequest,
  PublicationView,
  ReportReason,
  ReserveResponse,
  SendResponse,
  StartResponse,
} from '../shared/api.ts';
import { isRecord } from '../shared/core/serialization.ts';
import type { InputFrame } from '../shared/core/types.ts';

const TIMEOUT_MS = 12_000;

/** `NETWORK` means the server could not be reached or did not answer. */
export class ApiError extends Error {
  readonly code: ErrorCode | 'NETWORK';
  readonly status: number;
  readonly retryable: boolean;
  constructor(
    code: ErrorCode | 'NETWORK',
    status: number,
    message: string,
    retryable: boolean
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

let offset = 0;
/** Server time, for countdowns; the device clock never picks the day. */
export const serverNow = (): number => Date.now() + offset;

/** A fresh idempotency key for one logical operation (RR-DATA-003). */
export const newKey = (): string => {
  try {
    return crypto.randomUUID();
  } catch {
    return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
};

const request = async <T>(path: string, body?: unknown): Promise<T> => {
  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      signal: abort.signal,
      ...(body === undefined
        ? {}
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }),
    });
  } catch {
    throw new ApiError(
      'NETWORK',
      0,
      'The workshop could not be reached.',
      true
    );
  } finally {
    window.clearTimeout(timer);
  }
  const data: unknown = await response.json().catch(() => null);
  if (isRecord(data) && typeof data.serverNow === 'string') {
    const at = Date.parse(data.serverNow);
    if (Number.isFinite(at)) offset = at - Date.now();
  }
  if (!response.ok) {
    const e = data as Partial<ApiErrorBody> | null;
    if (e && typeof e.code === 'string') {
      throw new ApiError(
        e.code,
        response.status,
        e.message ?? 'Something went wrong.',
        e.retryable === true
      );
    }
    throw new ApiError(
      'NETWORK',
      response.status,
      'The workshop did not answer.',
      true
    );
  }
  return data as T;
};

/** Bounded retry with jitter on the same operation key (BUSY_RETRY). */
export const withRetry = async <T>(
  task: () => Promise<T>,
  tries = 3
): Promise<T> => {
  for (let i = 0; ; i += 1) {
    try {
      return await task();
    } catch (error) {
      const busy = error instanceof ApiError && error.code === 'BUSY_RETRY';
      if (!busy || i >= tries - 1) throw error;
      await new Promise((r) =>
        setTimeout(r, 300 + Math.random() * 500 * (i + 1))
      );
    }
  }
};

/** Fire-and-forget counters (Section 17); failures are ignored. */
export const track = (name: string, dim: string): void => {
  void request('/events', { name, dim }).catch(() => undefined);
};

export const api = {
  bootstrap: () => request<BootstrapResponse>('/bootstrap'),
  community: () => request<CommunitySummary>('/community'),
  reserve: (idempotencyKey: string) =>
    request<ReserveResponse>('/reservations', { idempotencyKey }),
  start: (
    reservationId: string,
    idempotencyKey: string,
    preflight: Preflight
  ) =>
    request<StartResponse>('/attempts/start', {
      reservationId,
      idempotencyKey,
      preflight,
    }),
  finish: (
    attemptId: string,
    nonce: string,
    frames: InputFrame[],
    idempotencyKey: string
  ) =>
    request<FinishResponse>('/attempts/finish', {
      attemptId,
      nonce,
      frames,
      idempotencyKey,
    }),
  abandon: (attemptId: string, idempotencyKey: string) =>
    request<AbandonResponse>('/attempts/abandon', {
      attemptId,
      idempotencyKey,
    }),
  send: (body: {
    receiptId: string;
    choiceId?: string;
    deliver?: boolean;
    idempotencyKey: string;
  }) => request<SendResponse>('/hops/send', body),
  journey: (chainId?: string) =>
    request<{ journey: JourneyView; serverNow: string }>(
      `/journey${chainId ? `?chainId=${encodeURIComponent(chainId)}` : ''}`
    ),
  seen: (revision: number) =>
    request<{ ok: true }>('/journey/seen', { revision }),
  history: () => request<HistoryResponse>('/history'),
  profile: (body: ProfileRequest) => request<Profile>('/profile', body),
  report: (contentId: string, reason: ReportReason) =>
    request<{ receiptId: string }>('/report', {
      contentId,
      reason,
      idempotencyKey: newKey(),
    }),
  deleteData: (scope: DeleteScope) =>
    request<{ status: string }>('/privacy/delete', {
      scope,
      confirm: 'DELETE',
      idempotencyKey: newKey(),
    }),
  share: (dayKey?: string) =>
    request<{ posted: boolean }>('/share', dayKey ? { dayKey } : {}),
  admin: {
    status: () => request<AdminStatus>('/admin/status'),
    settings: (patch: Partial<Omit<AdminSettings, 'version'>>) =>
      request<{ settings: AdminSettings }>('/admin/settings', {
        patch,
        idempotencyKey: newKey(),
      }),
    publish: () =>
      request<{ state: string; postId: string | null }>('/admin/publish', {
        idempotencyKey: newKey(),
      }),
    recover: (publicationId: string, decision: string, postId?: string) =>
      request<{ publication: PublicationView }>('/admin/recover-post', {
        publicationId,
        decision,
        ...(postId ? { postId } : {}),
        idempotencyKey: newKey(),
      }),
    withdraw: (chainId: string) =>
      request<{ withdrawn: boolean }>('/admin/withdraw', {
        chainId,
        idempotencyKey: newKey(),
      }),
  },
};
