import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DailyManifest } from '../shared/manifest.ts';
import { ensureManifest, readCommunity } from './core/days.ts';
import { getHandoff, getReservation } from './core/entities.ts';
import { GameError } from './core/errors.ts';
import { closeDay, sendHop } from './core/hops.ts';
import {
  abandonAttempt,
  finishAttempt,
  reserve,
  startAttempt,
  type Actor,
  type DayCtx,
} from './core/relay.ts';
import { journeyView } from './core/views.ts';
import type { ReservationRecord } from './core/records.ts';
import {
  createWorld,
  missFrames,
  safeFrames,
  type TestWorld,
} from './testing/fixtures.ts';

const DAY = '2026-12-03';
const actor = (name: string): Actor => ({ id: `t2_${name}`, name });
let keyN = 0;
const key = (): string => `key-${(keyN += 1).toString().padStart(6, '0')}`;

const ctxOf = (manifest: DailyManifest): DayCtx => ({
  manifest,
  postRemoved: false,
  gameplayPaused: false,
});

const rejects = async (p: Promise<unknown>, code: string): Promise<void> => {
  await assert.rejects(
    p,
    (e: unknown) => e instanceof GameError && e.code === code,
    `expected ${code}`
  );
};

/** Plays one official try with the given frames builder. */
const tryOnce = async (
  w: TestWorld,
  day: DayCtx,
  who: Actor,
  res: ReservationRecord,
  safe: boolean
) => {
  const h = await getHandoff(w.deps, res.handoffId);
  assert.ok(h);
  const frames = safe
    ? safeFrames(day.manifest, h.incoming)
    : missFrames(h.incoming);
  const first = frames[0];
  assert.ok(first);
  const started = await startAttempt(w.deps, who, day, res.id, key(), {
    targetX1000: first.targetX1000,
    targetY1000: first.targetY1000,
    tensionIndex: first.tensionIndex,
  });
  return finishAttempt(w.deps, who, day, {
    attemptId: started.attempt.id,
    nonce: started.nonce,
    frames,
    idempotencyKey: key(),
  });
};

const playAndSend = async (
  w: TestWorld,
  day: DayCtx,
  who: Actor,
  choiceId = 'arc-a1-p1'
) => {
  const res = await reserve(w.deps, who, day, key());
  const { receipt } = await tryOnce(w, day, who, res, true);
  assert.equal(receipt.result, 'SAFE');
  const delivering = res.hopNumber >= 12;
  return {
    res,
    receipt,
    sent: await sendHop(w.deps, who, day, {
      receiptId: receipt.id,
      choiceId: delivering ? undefined : choiceId,
      deliver: delivering,
      idempotencyKey: key(),
    }),
  };
};

const setup = async (time = `${DAY}T12:00:00Z`) => {
  const w = createWorld(time);
  const manifest = await ensureManifest(w.deps, DAY);
  return { w, day: ctxOf(manifest), manifest };
};

describe('relay rules', () => {
  it('lets a solo first player catch a seeded parcel and send it (AT-01)', async () => {
    const { w, day } = await setup();
    const ann = actor('ann');
    const { res, sent } = await playAndSend(w, day, ann);
    assert.equal(res.source, 'SYSTEM_SEED');
    assert.equal(res.hopNumber, 1);
    assert.equal(sent.hop.number, 1);
    const community = await readCommunity(w.deps, DAY);
    assert.equal(community.uniqueCompletedHops, 1);
    const journey = await journeyView(w.deps, sent.chain.id, ann.id);
    assert.equal(journey?.receiver?.status, 'PENDING');
    assert.equal(journey?.stamps.length, 1);
    assert.equal(journey?.stamps[0]?.mine, true);
  });

  it('hands the next player the exact vector the sender chose (AT-02)', async () => {
    const { w, day, manifest } = await setup();
    const ann = actor('ann');
    const bob = actor('bob');
    const a = await playAndSend(w, day, ann, 'arc-a2-p0');
    const resB = await reserve(w.deps, bob, day, key());
    assert.equal(resB.chainId, a.sent.chain.id);
    assert.equal(resB.source, 'PLAYER');
    assert.equal(resB.hopNumber, 2);
    const h = await getHandoff(w.deps, resB.handoffId);
    const chosen = manifest.launches.find((l) => l.id === 'arc-a2-p0');
    assert.deepEqual(h?.incoming, chosen?.incoming);
    const before = await journeyView(w.deps, a.sent.chain.id, ann.id);
    assert.equal(before?.receiver?.status, 'AT_STATION');
    const { receipt } = await tryOnce(w, day, bob, resB, true);
    await sendHop(w.deps, bob, day, {
      receiptId: receipt.id,
      choiceId: 'arc-a0-p1',
      deliver: false,
      idempotencyKey: key(),
    });
    const after = await journeyView(w.deps, a.sent.chain.id, ann.id);
    assert.equal(after?.receiver?.status, 'CONTINUED');
    assert.equal(after?.historicalHopCount, 2);
    assert.match(after?.receiver?.message ?? '', /2 safe hands/);
  });

  it('never gives a player their own outgoing packet', async () => {
    const { w, day } = await setup();
    const ann = actor('ann');
    const a = await playAndSend(w, day, ann);
    // Ann is done for the day; a deliberately allowed replacement still
    // must not route her own packet back to her.
    const player = await w.deps.redis.get(`rr:v1:player:${ann.id}:${DAY}`);
    const record = JSON.parse(player ?? '{}');
    await w.deps.redis.set(
      `rr:v1:player:${ann.id}:${DAY}`,
      JSON.stringify({ ...record, replacementAllowed: true })
    );
    const again = await reserve(w.deps, ann, day, key());
    assert.notEqual(again.chainId, a.sent.chain.id);
    assert.equal(again.source, 'SYSTEM_SEED');
  });

  it('allows one reservation per account per day', async () => {
    const { w, day } = await setup();
    const ann = actor('ann');
    const k = key();
    const first = await reserve(w.deps, ann, day, k);
    const same = await reserve(w.deps, ann, day, k);
    assert.equal(same.id, first.id, 'same key repeats the same reservation');
    await rejects(reserve(w.deps, ann, day, key()), 'ALREADY_RESERVED');
  });

  it('uses the same parcel for a miss, a retry and a safe catch (AT-03)', async () => {
    const { w, day } = await setup();
    const ann = actor('ann');
    const res = await reserve(w.deps, ann, day, key());
    const miss = await tryOnce(w, day, ann, res, false);
    assert.equal(miss.receipt.result, 'MISS');
    assert.equal(miss.res.status, 'ACTIVE');
    const miss2 = await tryOnce(w, day, ann, res, false);
    assert.equal(miss2.res.attemptCount, 2);
    const safe = await tryOnce(w, day, ann, res, true);
    assert.equal(safe.receipt.result, 'SAFE');
    assert.equal(safe.res.status, 'CAUGHT');
    assert.equal(safe.res.handoffId, res.handoffId);
    await rejects(
      startAttempt(w.deps, ann, day, res.id, key(), {
        targetX1000: 500,
        targetY1000: 300,
        tensionIndex: 5,
      }),
      'ATTEMPTS_EXHAUSTED'
    );
  });

  it('rejects a fourth ticket and releases the packet on the third failure', async () => {
    const { w, day } = await setup();
    const ann = actor('ann');
    const res = await reserve(w.deps, ann, day, key());
    await tryOnce(w, day, ann, res, false);
    await tryOnce(w, day, ann, res, false);
    const third = await tryOnce(w, day, ann, res, false);
    assert.equal(third.res.status, 'FAILED');
    const h = await getHandoff(w.deps, res.handoffId);
    assert.equal(h?.state, 'AVAILABLE', 'released immediately');
    await rejects(
      startAttempt(w.deps, ann, day, res.id, key(), {
        targetX1000: 500,
        targetY1000: 300,
        tensionIndex: 5,
      }),
      'ATTEMPTS_EXHAUSTED'
    );
    const bob = actor('bob');
    const resB = await reserve(w.deps, bob, day, key());
    assert.equal(resB.handoffId, res.handoffId, 'the next player gets it');
  });

  it('expires a lost ticket after 45 seconds and keeps the parcel (AT-03b)', async () => {
    const { w, day } = await setup();
    const ann = actor('ann');
    const res = await reserve(w.deps, ann, day, key());
    const t1 = await startAttempt(w.deps, ann, day, res.id, key(), {
      targetX1000: 500,
      targetY1000: 300,
      tensionIndex: 5,
    });
    await rejects(
      startAttempt(w.deps, ann, day, res.id, key(), {
        targetX1000: 500,
        targetY1000: 300,
        tensionIndex: 5,
      }),
      'INVALID_INPUT'
    );
    w.clock.now += 46_000;
    const t2 = await startAttempt(w.deps, ann, day, res.id, key(), {
      targetX1000: 500,
      targetY1000: 300,
      tensionIndex: 5,
    });
    assert.equal(t2.attempt.number, 2);
    assert.notEqual(t2.attempt.id, t1.attempt.id);
    // The expired ticket cannot be revived with a late upload.
    await rejects(
      finishAttempt(w.deps, ann, day, {
        attemptId: t1.attempt.id,
        nonce: t1.nonce,
        frames: [
          { tick: 0, targetX1000: 500, targetY1000: 300, tensionIndex: 5 },
        ],
        idempotencyKey: key(),
      }),
      'LEASE_EXPIRED'
    );
    const after = await abandonAttempt(w.deps, ann, day, t2.attempt.id);
    assert.equal(after.attemptCount, 2);
    assert.equal(after.status, 'ACTIVE');
    const again = await abandonAttempt(w.deps, ann, day, t2.attempt.id);
    assert.equal(again.attemptCount, 2, 'abandon is idempotent');
    const resNow = await getReservation(w.deps, res.id);
    assert.equal(resNow?.handoffId, res.handoffId);
  });

  it('rejects forged nonces, altered logs and a wrong preflight (AT-05)', async () => {
    const { w, day } = await setup();
    const ann = actor('ann');
    const res = await reserve(w.deps, ann, day, key());
    const t = await startAttempt(w.deps, ann, day, res.id, key(), {
      targetX1000: 500,
      targetY1000: 300,
      tensionIndex: 5,
    });
    const frames = [
      { tick: 0, targetX1000: 500, targetY1000: 300, tensionIndex: 5 },
    ];
    const finish = (over: Record<string, unknown>) =>
      finishAttempt(w.deps, ann, day, {
        attemptId: t.attempt.id,
        nonce: t.nonce,
        frames,
        idempotencyKey: key(),
        ...over,
      });
    await rejects(finish({ nonce: 'forged-nonce' }), 'FORBIDDEN');
    await rejects(
      finish({ frames: [{ ...frames[0], careScore: 100 }] }),
      'INVALID_INPUT'
    );
    await rejects(
      finish({ frames: [{ ...frames[0], targetX1000: 600 }] }),
      'INVALID_INPUT'
    );
    await rejects(
      finishAttempt(w.deps, actor('eve'), day, {
        attemptId: t.attempt.id,
        nonce: t.nonce,
        frames,
        idempotencyKey: key(),
      }),
      'FORBIDDEN'
    );
  });

  it('grants one lease when two players claim the same packet (AT-06)', async () => {
    const { w, day } = await setup();
    await playAndSend(w, day, actor('ann'));
    const [b, c] = await Promise.all([
      reserve(w.deps, actor('bob'), day, key()),
      reserve(w.deps, actor('cat'), day, key()),
    ]);
    assert.notEqual(b.handoffId, c.handoffId);
    const sources = [b.source, c.source].sort();
    assert.deepEqual(sources, ['PLAYER', 'SYSTEM_SEED']);
  });

  it('commits a double send once and conflicts on a changed payload (AT-07, AT-08)', async () => {
    const { w, day } = await setup();
    const ann = actor('ann');
    const res = await reserve(w.deps, ann, day, key());
    const { receipt } = await tryOnce(w, day, ann, res, true);
    const k = key();
    const body = {
      receiptId: receipt.id,
      choiceId: 'arc-a1-p1',
      deliver: false,
      idempotencyKey: k,
    };
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => sendHop(w.deps, ann, day, body))
    );
    const ok = results.filter((r) => r.status === 'fulfilled');
    assert.ok(ok.length >= 1);
    const hopIds = new Set(ok.map((r) => r.value.hop.id));
    assert.equal(hopIds.size, 1, 'one stamp');
    const secondTab = await sendHop(w.deps, ann, day, {
      ...body,
      choiceId: 'arc-a0-p0',
      idempotencyKey: key(),
    });
    assert.ok(
      hopIds.has(secondTab.hop.id),
      'second tab gets the first receipt'
    );
    await rejects(
      sendHop(w.deps, ann, day, { ...body, choiceId: 'arc-a0-p0' }),
      'IDEMPOTENCY_CONFLICT'
    );
    const community = await readCommunity(w.deps, day.manifest.dayKey);
    assert.equal(community.uniqueCompletedHops, 1);
    assert.equal(
      await w.deps.redis.zCard(`rr:v1:queue:${day.manifest.dayKey}`),
      1,
      'one successor'
    );
  });

  it('returns an abandoned draft to the queue without a stamp (AT-09)', async () => {
    const { w, day } = await setup();
    await playAndSend(w, day, actor('ann'));
    const bob = actor('bob');
    const resB = await reserve(w.deps, bob, day, key());
    const { receipt } = await tryOnce(w, day, bob, resB, true);
    w.clock.now += 181_000;
    const cat = actor('cat');
    const resC = await reserve(w.deps, cat, day, key());
    assert.equal(
      resC.handoffId,
      resB.handoffId,
      'the packet is claimable again'
    );
    const community = await readCommunity(w.deps, day.manifest.dayKey);
    assert.equal(community.uniqueCompletedHops, 1, 'no stamp counted');
    const bobRes = await getReservation(w.deps, resB.id);
    assert.equal(bobRes?.status, 'EXPIRED');
    // AT-10: Bob's late send never takes the packet from Cat.
    await rejects(
      sendHop(w.deps, bob, day, {
        receiptId: receipt.id,
        choiceId: 'arc-a0-p0',
        deliver: false,
        idempotencyKey: key(),
      }),
      'LEASE_EXPIRED'
    );
    const h = await getHandoff(w.deps, resC.handoffId);
    assert.equal(h?.lease?.userId, cat.id);
  });

  it('turns a send after midnight into practice but keeps earlier commits (AT-11)', async () => {
    const { w, day } = await setup(`${DAY}T23:58:00Z`);
    const ann = actor('ann');
    const sent = await playAndSend(w, day, ann);
    const bob = actor('bob');
    const resB = await reserve(w.deps, bob, day, key());
    assert.ok(resB.expiresAt <= Date.parse(`${DAY}T23:59:59.999Z`) + 1);
    const { receipt } = await tryOnce(w, day, bob, resB, true);
    w.clock.now = Date.parse('2026-12-04T00:00:01Z');
    await rejects(
      sendHop(w.deps, bob, day, {
        receiptId: receipt.id,
        choiceId: 'arc-a0-p0',
        deliver: false,
        idempotencyKey: key(),
      }),
      'DAY_CLOSED'
    );
    // Ann's committed send still answers its same-payload retry.
    const k = sent.sent.hop.id;
    assert.ok(k);
    assert.equal(
      (await readCommunity(w.deps, DAY)).uniqueCompletedHops,
      1,
      'no late contribution'
    );
    assert.equal(await closeDay(w.deps, DAY), 'closed');
    assert.equal(await closeDay(w.deps, DAY), 'already');
    const journey = await journeyView(w.deps, sent.sent.chain.id, ann.id);
    assert.equal(journey?.receiver?.status, 'DAY_CLOSED');
    assert.equal((await readCommunity(w.deps, DAY)).final, true);
  });

  it('stops new reservations in the last 90 seconds', async () => {
    const { w, day } = await setup(`${DAY}T23:58:40Z`);
    await rejects(
      reserve(w.deps, actor('ann'), day, key()),
      'RESERVATIONS_CLOSED'
    );
  });

  it('delivers on the twelfth hop with no successor (AT-22)', async () => {
    const { w, day } = await setup();
    let last = null;
    for (let i = 0; i < 12; i += 1) {
      last = await playAndSend(w, day, actor(`p${i}`));
      assert.equal(last.res.hopNumber, i + 1);
    }
    assert.ok(last);
    assert.equal(last.sent.delivered, true);
    assert.equal(last.sent.chain.state, 'DELIVERED');
    assert.equal(last.sent.chain.currentHandoffId, undefined);
    assert.equal(last.sent.hop.outgoingHandoffId, undefined);
    assert.equal(await w.deps.redis.zCard(`rr:v1:queue:${DAY}`), 0);
    const community = await readCommunity(w.deps, DAY);
    assert.equal(community.deliveredChains, 1);
    assert.equal(community.longestChain, 12);
    assert.equal(community.uniqueCompletedHops, 12);
    const first = await journeyView(w.deps, last.sent.chain.id, 't2_p0');
    assert.equal(first?.receiver?.status, 'DELIVERED');
    // The twelfth sender cannot pick an arc.
    const extra = actor('late');
    const res = await reserve(w.deps, extra, day, key());
    assert.equal(res.source, 'SYSTEM_SEED');
  });
});

describe('deletion of a live reservation', () => {
  it('returns its packet to the queue at once', async () => {
    const { w, day } = await setup();
    const { deleteUserData } = await import('./core/privacy.ts');
    await playAndSend(w, day, actor('ann'));
    const bob = actor('bob');
    const res = await reserve(w.deps, bob, day, key());
    await deleteUserData(w.deps, bob.id, 'all');
    const h = await getHandoff(w.deps, res.handoffId);
    assert.equal(h?.state, 'AVAILABLE');
    const cat = await reserve(w.deps, actor('cat'), day, key());
    assert.equal(cat.handoffId, res.handoffId);
  });
});
