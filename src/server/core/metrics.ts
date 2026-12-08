import type { DayKey } from '../../shared/dates.ts';
import type { Deps } from '../deps.ts';
import { K, TTL } from './keys.ts';

/**
 * Section 17: small game events as per-day counters. No raw inputs, no
 * account ids, nothing sent to an external service (RR-METRIC-001).
 */

export const CLIENT_EVENTS = {
  preview_opened: ['current', 'archive'],
  expanded_opened: ['catch', 'journey', 'home'],
  tutorial_completed: ['completed', 'skipped'],
  practice_completed: ['training', 'archive', 'replay', 'today'],
  journey_revisited: ['unchanged', 'new_receiver', 'new_hop', 'final'],
  next_day_recap_viewed: ['sent', 'tried'],
  share_previewed: ['result'],
  share_copied: ['result'],
  share_posted: ['result'],
} as const;

export type ClientEvent = keyof typeof CLIENT_EVENTS;

export const isClientEvent = (
  name: unknown,
  dim: unknown
): name is ClientEvent =>
  typeof name === 'string' &&
  name in CLIENT_EVENTS &&
  (CLIENT_EVENTS[name as ClientEvent] as readonly string[]).includes(
    String(dim)
  );

export const countEvent = async (
  deps: Deps,
  day: DayKey,
  name: string,
  dim: string
): Promise<void> => {
  try {
    const key = K.metrics(day);
    await deps.redis.hIncrBy(key, `${name}|${dim}`, 1);
    await deps.redis.expire(key, TTL.month);
  } catch {
    // Metrics never block gameplay.
  }
};

export const readMetrics = async (
  deps: Deps,
  day: DayKey
): Promise<Record<string, number>> =>
  Object.fromEntries(
    Object.entries(await deps.redis.hGetAll(K.metrics(day))).map(([k, v]) => [
      k,
      Number(v) || 0,
    ])
  );
