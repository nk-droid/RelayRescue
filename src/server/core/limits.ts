import type { Deps } from '../deps.ts';
import { refuse } from './errors.ts';
import { K } from './keys.ts';

/**
 * Product budgets per account per minute (RR-VERIFY-006). These are the
 * application's own limits, not platform quotas.
 */
const LIMITS = {
  mutation: 30,
  journey: 6,
  read: 60,
  report: 5,
  admin: 20,
  privacy: 5,
} as const;

export type Bucket = keyof typeof LIMITS;

export const withinLimit = async (
  { redis, now }: Deps,
  who: string,
  bucket: Bucket
): Promise<boolean> => {
  const key = K.rate(bucket, who, Math.floor(now() / 60_000));
  const used = await redis.incrBy(key, 1);
  if (used === 1) await redis.expire(key, 120);
  return used <= LIMITS[bucket];
};

export const limit = async (
  deps: Deps,
  who: string,
  bucket: Bucket
): Promise<void> => {
  if (!(await withinLimit(deps, who, bucket))) {
    refuse('BUSY_RETRY', 'That was a lot of requests. Wait a moment.');
  }
};

/**
 * A short single-holder lock for background work (the scheduler and the
 * publisher's worker lease use their own records; this guards batches).
 */
export const withLock = async <T>(
  { redis }: Deps,
  name: string,
  seconds: number,
  task: () => Promise<T>
): Promise<T | null> => {
  const key = K.lock(name);
  const holders = await redis.incrBy(key, 1);
  if (holders !== 1) {
    // The first contender re-arms the expiry in case the holder died early.
    if (holders === 2) await redis.expire(key, seconds);
    return null;
  }
  await redis.expire(key, seconds);
  try {
    return await task();
  } finally {
    await redis.del(key);
  }
};
