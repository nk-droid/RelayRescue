import { randomUUID } from 'node:crypto';
import { context, reddit, redis } from '@devvit/web/server';
import type { Deps, RedisLike, Tx } from './deps.ts';

/**
 * Devvit's client can return undefined where Redis has a zero or an empty
 * collection, so every reply is normalized here and nowhere else.
 */
const adapted: RedisLike = {
  get: (key) => redis.get(key),
  mGet: async (keys) => {
    if (keys.length === 0) return [];
    const values = (await redis.mGet(keys)) ?? [];
    return keys.map((_, i) => values[i] ?? null);
  },
  set: async (key, value) => {
    await redis.set(key, value);
  },
  del: async (...keys) => {
    if (keys.length > 0) await redis.del(...keys);
  },
  incrBy: async (key, value) => Number(await redis.incrBy(key, value)),
  expire: (key, seconds) => redis.expire(key, seconds),
  hGet: (key, field) => redis.hGet(key, field),
  hGetAll: async (key) => (await redis.hGetAll(key)) ?? {},
  hSet: async (key, values) => {
    await redis.hSet(key, values);
  },
  hDel: async (key, fields) => {
    if (fields.length > 0) await redis.hDel(key, fields);
  },
  hIncrBy: async (key, field, value) =>
    Number(await redis.hIncrBy(key, field, value)),
  zAdd: async (key, ...members) => {
    if (members.length > 0) await redis.zAdd(key, ...members);
  },
  zRange: async (key, start, stop, options) =>
    (await redis.zRange(key, start, stop, {
      by: 'rank',
      ...(options?.reverse ? { reverse: true } : {}),
    })) ?? [],
  zRangeByScore: async (key, min, max, limit) =>
    (await redis.zRange(key, min, max, {
      by: 'score',
      limit: { offset: 0, count: limit },
    })) ?? [],
  zScore: async (key, member) => {
    const score = await redis.zScore(key, member);
    return typeof score === 'number' ? score : undefined;
  },
  zCard: async (key) => Number((await redis.zCard(key)) ?? 0),
  zRem: async (key, members) => {
    if (members.length > 0) await redis.zRem(key, members);
  },
  zRemRangeByRank: async (key, start, stop) => {
    await redis.zRemRangeByRank(key, start, stop);
  },
  watch: async (...keys) => {
    const txn = await redis.watch(...keys);
    let queued = 0;
    let started = false;
    const q = async (task: Promise<unknown>): Promise<void> => {
      queued += 1;
      await task;
    };
    const tx: Tx = {
      multi: async () => {
        started = true;
        await txn.multi();
      },
      exec: async () => {
        try {
          const replies: unknown = await txn.exec();
          // An aborted EXEC answers nil (or nothing) instead of replies.
          return Array.isArray(replies) && replies.length >= queued;
        } catch {
          return false;
        }
      },
      // DISCARD needs MULTI first; before that, just drop the watch.
      discard: async () => {
        await (started ? txn.discard() : txn.unwatch()).catch(() => undefined);
      },
      set: (key, value) => q(txn.set(key, value)),
      del: (...k) => q(txn.del(...k)),
      expire: (key, seconds) => q(txn.expire(key, seconds)),
      incrBy: (key, value) => q(txn.incrBy(key, value)),
      hSet: (key, values) => q(txn.hSet(key, values)),
      hDel: (key, fields) => q(txn.hDel(key, fields)),
      hIncrBy: (key, field, value) => q(txn.hIncrBy(key, field, value)),
      zAdd: (key, ...members) => q(txn.zAdd(key, ...members)),
      zRem: (key, members) => q(txn.zRem(key, members)),
    };
    return tx;
  },
};

export const devvitDeps: Deps = {
  redis: adapted,
  reddit: {
    submitPost: async (post) => {
      const made = await reddit.submitCustomPost({
        ...post,
        subredditName: context.subredditName,
        entry: 'default',
      });
      return { id: made.id };
    },
    recentAppPosts: async (limit) => {
      const subredditName = context.subredditName;
      if (!subredditName) return [];
      const app = await reddit.getAppUser();
      const posts = await reddit
        .getNewPosts({ subredditName, limit, pageSize: limit })
        .all();
      return posts
        .filter((p) => !app || p.authorName === app.username)
        .map((p) => ({
          id: p.id,
          title: p.title,
          createdAt: p.createdAt.getTime(),
        }));
    },
    isModerator: async (username) => {
      const subredditName = context.subredditName;
      if (!subredditName) return false;
      const mods = await reddit
        .getModerators({ subredditName, username })
        .all();
      return mods.some(
        (m) => m.username.toLowerCase() === username.toLowerCase()
      );
    },
    submitComment: async (postId, text) => {
      const id = postId.startsWith('t3_') ? postId : `t3_${postId}`;
      await reddit.submitComment({ id: id as `t3_${string}`, text });
    },
  },
  context: () => ({
    userId: context.userId,
    username: context.username,
    postId: context.postId,
    subredditName: context.subredditName,
  }),
  now: () => Date.now(),
  randomId: () => randomUUID(),
};
