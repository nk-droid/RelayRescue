import type { Deps, Tx, TxWrites } from '../deps.ts';
import { refuse } from './errors.ts';

/** JSON records, conditional transactions and bounded retries. */

export const readJson = async <T>(
  { redis }: Deps,
  key: string
): Promise<T | null> => {
  const raw = await redis.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

export const readMany = async <T>(
  { redis }: Deps,
  keys: string[]
): Promise<(T | null)[]> => {
  if (keys.length === 0) return [];
  const raws = await redis.mGet(keys);
  return raws.map((raw) => {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  });
};

/** Writes a JSON record with its retention, inside a transaction. */
export const putJson = async (
  tx: TxWrites,
  key: string,
  value: unknown,
  ttlSeconds: number
): Promise<void> => {
  await tx.set(key, JSON.stringify(value));
  await tx.expire(key, ttlSeconds);
};

/** The same, outside a transaction (records nobody races for). */
export const writeJson = async (
  { redis }: Deps,
  key: string,
  value: unknown,
  ttlSeconds: number
): Promise<void> => {
  await redis.set(key, JSON.stringify(value));
  await redis.expire(key, ttlSeconds);
};

/** What a transaction body decides after reading: writes plus a result. */
export type Plan<T> = { value: T; writes: (tx: TxWrites) => Promise<void> };

const ATTEMPTS = 3;

const jitter = (attempt: number): Promise<void> =>
  new Promise((resolve) =>
    setTimeout(resolve, 5 + Math.floor(Math.random() * 20 * (attempt + 1)))
  );

/**
 * RR-VERIFY-002: watch the keys, read and check inside the short critical
 * section, then queue the writes. A conflict retries at most three times
 * with jitter, then answers BUSY_RETRY with no side effects. A body that
 * throws discards the transaction.
 */
export const transact = async <T>(
  deps: Deps,
  keys: string[],
  body: () => Promise<Plan<T>>
): Promise<T> => {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const tx: Tx = await deps.redis.watch(...keys);
    let plan: Plan<T>;
    try {
      plan = await body();
    } catch (error) {
      await tx.discard().catch(() => undefined);
      throw error;
    }
    await tx.multi();
    await plan.writes(tx);
    if (await tx.exec()) return plan.value;
    await jitter(attempt);
  }
  return refuse('BUSY_RETRY', 'The workshop is busy. Trying again shortly.');
};

/** A transaction that may decide there is nothing to write. */
export const noWrites = async (): Promise<void> => undefined;
