import type { RedisLike, Tx } from '../deps.ts';

type ZMember = { member: string; score: number };

export type MemoryRedis = RedisLike & {
  /** Every live key, for tests that check nothing leaks or grows unbounded. */
  keys(): string[];
  /** Runs a hook once just before the next EXEC applies, to stage races. */
  beforeNextExec(hook: () => Promise<void>): void;
};

/**
 * An in-memory stand-in for Devvit's Redis, for tests and local play. WATCH
 * tracks a per-key version; EXEC applies its queue synchronously, so it is
 * as atomic here as it is in Redis.
 */
export const createMemoryRedis = (
  now: () => number = Date.now
): MemoryRedis => {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const sets = new Map<string, Map<string, number>>();
  const expiry = new Map<string, number>();
  const versions = new Map<string, number>();
  let hook: (() => Promise<void>) | null = null;

  const bump = (key: string): void => {
    versions.set(key, (versions.get(key) ?? 0) + 1);
  };
  const drop = (key: string): void => {
    strings.delete(key);
    hashes.delete(key);
    sets.delete(key);
    expiry.delete(key);
    bump(key);
  };
  const fresh = (key: string): void => {
    const at = expiry.get(key);
    if (at !== undefined && now() >= at) drop(key);
  };
  const hash = (key: string, create = false): Map<string, string> => {
    fresh(key);
    const found = hashes.get(key);
    if (found) return found;
    const made = new Map<string, string>();
    if (create) hashes.set(key, made);
    return made;
  };
  const zset = (key: string, create = false): Map<string, number> => {
    fresh(key);
    const found = sets.get(key);
    if (found) return found;
    const made = new Map<string, number>();
    if (create) sets.set(key, made);
    return made;
  };
  const sorted = (key: string): ZMember[] =>
    [...zset(key)]
      .map(([member, score]) => ({ member, score }))
      .sort(
        (a, b) =>
          a.score - b.score ||
          (a.member < b.member ? -1 : a.member > b.member ? 1 : 0)
      );
  const slice = <T>(rows: T[], start: number, stop: number): T[] => {
    const n = rows.length;
    const from = start < 0 ? Math.max(0, n + start) : start;
    const to = stop < 0 ? n + stop : stop;
    return rows.slice(from, to + 1);
  };
  const tick = async <T>(value: T): Promise<T> => {
    await new Promise((resolve) => setImmediate(resolve));
    return value;
  };

  // Synchronous writers shared by direct calls and EXEC.
  const w = {
    set: (key: string, value: string): void => {
      drop(key);
      strings.set(key, value);
    },
    del: (...keys: string[]): void => keys.forEach(drop),
    expire: (key: string, seconds: number): void => {
      fresh(key);
      if (strings.has(key) || hashes.has(key) || sets.has(key)) {
        expiry.set(key, now() + seconds * 1000);
      }
    },
    incrBy: (key: string, value: number): number => {
      fresh(key);
      const next = Number(strings.get(key) ?? 0) + value;
      strings.set(key, String(next));
      bump(key);
      return next;
    },
    hSet: (key: string, values: Record<string, string>): void => {
      const h = hash(key, true);
      for (const [f, v] of Object.entries(values)) h.set(f, v);
      bump(key);
    },
    hDel: (key: string, fields: string[]): void => {
      const h = hash(key);
      fields.forEach((f) => h.delete(f));
      if (h.size === 0) hashes.delete(key);
      bump(key);
    },
    hIncrBy: (key: string, field: string, value: number): number => {
      const h = hash(key, true);
      const next = Number(h.get(field) ?? 0) + value;
      h.set(field, String(next));
      bump(key);
      return next;
    },
    zAdd: (key: string, ...members: ZMember[]): void => {
      const z = zset(key, true);
      for (const { member, score } of members) z.set(member, score);
      bump(key);
    },
    zRem: (key: string, members: string[]): void => {
      const z = zset(key);
      members.forEach((m) => z.delete(m));
      if (z.size === 0) sets.delete(key);
      bump(key);
    },
  };

  const redis: MemoryRedis = {
    keys: () => {
      const all = new Set([
        ...strings.keys(),
        ...hashes.keys(),
        ...sets.keys(),
      ]);
      return [...all].filter((k) => {
        fresh(k);
        return strings.has(k) || hashes.has(k) || sets.has(k);
      });
    },
    beforeNextExec: (fn) => {
      hook = fn;
    },
    get: (key) => {
      fresh(key);
      return tick(strings.get(key));
    },
    mGet: (keys) =>
      tick(
        keys.map((k) => {
          fresh(k);
          return strings.get(k) ?? null;
        })
      ),
    set: (key, value) => tick(w.set(key, value)),
    del: (...keys) => tick(w.del(...keys)),
    incrBy: (key, value) => tick(w.incrBy(key, value)),
    expire: (key, seconds) => tick(w.expire(key, seconds)),
    hGet: (key, field) => tick(hash(key).get(field)),
    hGetAll: (key) => tick(Object.fromEntries(hash(key))),
    hSet: (key, values) => tick(w.hSet(key, values)),
    hDel: (key, fields) => tick(w.hDel(key, fields)),
    hIncrBy: (key, field, value) => tick(w.hIncrBy(key, field, value)),
    zAdd: (key, ...members) => tick(w.zAdd(key, ...members)),
    zRange: (key, start, stop, options) => {
      const rows = sorted(key);
      return tick(slice(options?.reverse ? rows.reverse() : rows, start, stop));
    },
    zRangeByScore: (key, min, max, limit) =>
      tick(
        sorted(key)
          .filter((r) => r.score >= min && r.score <= max)
          .slice(0, limit)
      ),
    zScore: (key, member) => tick(zset(key).get(member)),
    zCard: (key) => tick(zset(key).size),
    zRem: (key, members) => tick(w.zRem(key, members)),
    zRemRangeByRank: (key, start, stop) => {
      const rows = slice(sorted(key), start, stop);
      return tick(
        w.zRem(
          key,
          rows.map((r) => r.member)
        )
      );
    },
    watch: async (...watched) => {
      watched.forEach(fresh);
      const seen = new Map(watched.map((k) => [k, versions.get(k) ?? 0]));
      const queue: (() => void)[] = [];
      let open = true;
      const push =
        <A extends unknown[]>(fn: (...args: A) => unknown) =>
        async (...args: A): Promise<void> => {
          queue.push(() => {
            fn(...args);
          });
          await tick(null);
        };
      const tx: Tx = {
        multi: async () => {
          await tick(null);
        },
        exec: async () => {
          if (!open) return false;
          open = false;
          if (hook) {
            const run = hook;
            hook = null;
            await run();
          }
          watched.forEach(fresh);
          const moved = watched.some(
            (k) => (versions.get(k) ?? 0) !== seen.get(k)
          );
          if (moved) return tick(false);
          queue.forEach((apply) => apply());
          return tick(true);
        },
        discard: async () => {
          open = false;
          await tick(null);
        },
        set: push(w.set),
        del: push(w.del),
        expire: push(w.expire),
        incrBy: push(w.incrBy),
        hSet: push(w.hSet),
        hDel: push(w.hDel),
        hIncrBy: push(w.hIncrBy),
        zAdd: push(w.zAdd),
        zRem: push(w.zRem),
      };
      return tx;
    },
  };
  return redis;
};
