import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Deps } from './deps.ts';
import { GameError } from './core/errors.ts';
import { transact } from './core/store.ts';
import { createMemoryRedis } from './testing/memoryRedis.ts';

const depsWith = (redis = createMemoryRedis()): Deps => ({
  redis,
  reddit: {
    submitPost: async () => ({ id: 't3_x' }),
    recentAppPosts: async () => [],
    isModerator: async () => false,
    submitComment: async () => undefined,
  },
  context: () => ({
    userId: undefined,
    username: undefined,
    postId: undefined,
    subredditName: undefined,
  }),
  now: () => Date.now(),
  randomId: () => Math.random().toString(36).slice(2),
});

describe('memory redis transactions', () => {
  it('commits queued writes atomically when nothing moved', async () => {
    const redis = createMemoryRedis();
    const tx = await redis.watch('a');
    await tx.multi();
    await tx.set('a', '1');
    await tx.hSet('h', { f: 'v' });
    assert.equal(await redis.get('a'), undefined, 'queued, not applied');
    assert.equal(await tx.exec(), true);
    assert.equal(await redis.get('a'), '1');
    assert.equal(await redis.hGet('h', 'f'), 'v');
  });

  it('aborts when a watched key changes before EXEC', async () => {
    const redis = createMemoryRedis();
    const tx = await redis.watch('a');
    await redis.set('a', 'other');
    await tx.multi();
    await tx.set('a', 'mine');
    assert.equal(await tx.exec(), false);
    assert.equal(await redis.get('a'), 'other');
  });

  it('retries a conflicting transaction, then gives up with BUSY_RETRY', async () => {
    const redis = createMemoryRedis();
    const deps = depsWith(redis);
    let runs = 0;
    const result = await transact(deps, ['k'], async () => {
      runs += 1;
      if (runs === 1) redis.beforeNextExec(() => redis.set('k', 'race'));
      return { value: runs, writes: async (tx) => tx.set('k', 'won') };
    });
    assert.equal(result, 2);
    assert.equal(await redis.get('k'), 'won');

    await assert.rejects(
      transact(deps, ['k'], async () => {
        redis.beforeNextExec(() => redis.set('k', String(Math.random())));
        return { value: 0, writes: async (tx) => tx.set('k', 'never') };
      }),
      (e) => e instanceof GameError && e.code === 'BUSY_RETRY'
    );
    assert.notEqual(await redis.get('k'), 'never');
  });

  it('expires keys on the injected clock', async () => {
    let t = 1_000;
    const redis = createMemoryRedis(() => t);
    await redis.set('x', '1');
    await redis.expire('x', 10);
    t += 9_000;
    assert.equal(await redis.get('x'), '1');
    t += 1_000;
    assert.equal(await redis.get('x'), undefined);
  });
});
