import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  ApiErrorBody,
  BootstrapResponse,
  FinishResponse,
  ReserveResponse,
  SendResponse,
  StartResponse,
} from '../shared/api.ts';
import type { InputFrame } from '../shared/core/types.ts';
import { createApp } from './app.ts';
import {
  createWorld,
  missFrames,
  safeFrames,
  type TestWorld,
} from './testing/fixtures.ts';

/** Whole relays through the real Hono app on memory Redis. */

let n = 0;
const key = (): string => `e2e-${(n += 1).toString().padStart(6, '0')}`;

type Client = ReturnType<typeof client>;

const client = (w: TestWorld) => {
  const app = createApp(w.deps);
  const call = async <T>(
    user: string | null,
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    postId = 't3_p1'
  ): Promise<{ status: number; body: T }> => {
    w.as(user, postId);
    const res = await app.request(path, {
      method,
      ...(body === undefined
        ? {}
        : {
            body: JSON.stringify(body),
            headers: { 'Content-Type': 'application/json' },
          }),
    });
    return { status: res.status, body: (await res.json()) as T };
  };
  return {
    call,
    ok: async <T>(
      user: string | null,
      method: 'GET' | 'POST',
      path: string,
      body?: unknown,
      postId?: string
    ): Promise<T> => {
      const r = await call<T>(user, method, path, body, postId);
      assert.equal(r.status, 200, `${path}: ${JSON.stringify(r.body)}`);
      return r.body;
    },
    err: async (
      user: string | null,
      method: 'GET' | 'POST',
      path: string,
      body: unknown,
      code: string,
      postId?: string
    ): Promise<ApiErrorBody> => {
      const r = await call<ApiErrorBody>(user, method, path, body, postId);
      assert.equal(r.body.code, code, `${path}: ${JSON.stringify(r.body)}`);
      assert.equal(typeof r.body.serverNow, 'string');
      assert.equal(typeof r.body.retryable, 'boolean');
      return r.body;
    },
    internal: async (path: string, body: unknown = {}) => {
      w.as('mod');
      return app.request(`/internal${path}`, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
      });
    },
  };
};

const enablePosting = async (c: Client): Promise<void> => {
  await c.ok('mod', 'POST', '/api/admin/settings', {
    patch: { postingEnabled: true },
    idempotencyKey: key(),
  });
};

/** Reserve, catch on the first try and send. */
const relayTurn = async (
  c: Client,
  _w: TestWorld,
  user: string,
  choiceId = 'arc-a1-p1',
  postId = 't3_p1'
): Promise<SendResponse> => {
  const boot = await c.ok<BootstrapResponse>(
    user,
    'GET',
    '/api/bootstrap',
    undefined,
    postId
  );
  const manifest = boot.day.manifest;
  assert.ok(manifest);
  const { reservation } = await c.ok<ReserveResponse>(
    user,
    'POST',
    '/api/reservations',
    { idempotencyKey: key() },
    postId
  );
  assert.ok(reservation.incoming);
  const frames = safeFrames(manifest, reservation.incoming);
  const receiptId = await catchWith(c, user, reservation.id, frames, postId);
  const delivering = reservation.hopNumber >= 12;
  return c.ok<SendResponse>(
    user,
    'POST',
    '/api/hops/send',
    {
      receiptId,
      ...(delivering ? { deliver: true } : { choiceId }),
      idempotencyKey: key(),
    },
    postId
  );
};

const catchWith = async (
  c: Client,
  user: string,
  reservationId: string,
  frames: InputFrame[],
  postId = 't3_p1'
): Promise<string> => {
  const f = frames[0];
  assert.ok(f);
  const started = await c.ok<StartResponse>(
    user,
    'POST',
    '/api/attempts/start',
    {
      reservationId,
      idempotencyKey: key(),
      preflight: {
        targetX1000: f.targetX1000,
        targetY1000: f.targetY1000,
        tensionIndex: f.tensionIndex,
      },
    },
    postId
  );
  const done = await c.ok<FinishResponse>(
    user,
    'POST',
    '/api/attempts/finish',
    {
      attemptId: started.attemptId,
      nonce: started.nonce,
      frames,
      idempotencyKey: key(),
    },
    postId
  );
  return done.receipt.id;
};

const world = async (start = '2026-12-03T09:00:00Z') => {
  const w = createWorld(start);
  const c = client(w);
  await enablePosting(c);
  const res = await c.internal('/scheduler/dispatch');
  assert.equal(res.status, 200);
  return { w, c };
};

describe('end to end relay', () => {
  it('runs a solo round, then a real handoff to a second player (AT-01, AT-02)', async () => {
    const { w, c } = await world();
    assert.equal(w.posts.length, 1, 'the dispatcher published today');
    const guest = await c.ok<BootstrapResponse>(null, 'GET', '/api/bootstrap');
    assert.equal(guest.user.signedIn, false);
    assert.equal(guest.personal, null);
    assert.equal(guest.post.state, 'LIVE');
    await c.err(
      null,
      'POST',
      '/api/reservations',
      { idempotencyKey: key() },
      'AUTH_REQUIRED'
    );

    const a = await relayTurn(c, w, 'ann', 'arc-a2-p0');
    assert.equal(a.status, 'COMMITTED');
    assert.equal(a.hopNumber, 1);
    assert.equal(a.receiverMessage, 'Next receiver pending');
    assert.equal(a.journey.stamps.length, 1);

    const annBoot = await c.ok<BootstrapResponse>(
      'ann',
      'GET',
      '/api/bootstrap'
    );
    assert.equal(annBoot.personal?.status, 'COMPLETED');
    assert.equal(annBoot.personal?.journey?.receiver?.status, 'PENDING');
    assert.equal(annBoot.community.uniqueCompletedHops, 1);
    assert.deepEqual(annBoot.passport.at(-1), {
      dayKey: '2026-12-03',
      mark: 'SENT',
    });

    const bobRes = await c.ok<ReserveResponse>(
      'bob',
      'POST',
      '/api/reservations',
      { idempotencyKey: key() }
    );
    assert.equal(bobRes.reservation.source, 'PLAYER');
    assert.equal(bobRes.reservation.incomingStamps.length, 1);
    assert.equal(bobRes.reservation.incomingStamps[0]?.mine, false);
    assert.equal(
      bobRes.reservation.incomingStamps[0]?.name,
      null,
      'generic by default'
    );
    const manifest = annBoot.day.manifest;
    assert.deepEqual(
      bobRes.reservation.incoming,
      manifest?.launches.find((l) => l.id === 'arc-a2-p0')?.incoming
    );
    const atStation = await c.ok<{ journey: { receiver: { status: string } } }>(
      'ann',
      'GET',
      '/api/journey'
    );
    assert.equal(atStation.journey.receiver.status, 'AT_STATION');

    assert.ok(manifest && bobRes.reservation.incoming);
    const receiptId = await catchWith(
      c,
      'bob',
      bobRes.reservation.id,
      safeFrames(manifest, bobRes.reservation.incoming)
    );
    await c.ok('bob', 'POST', '/api/hops/send', {
      receiptId,
      choiceId: 'arc-a0-p0',
      idempotencyKey: key(),
    });
    const after = await c.ok<{
      journey: {
        receiver: { status: string; message: string };
        historicalHopCount: number;
      };
    }>('ann', 'GET', '/api/journey');
    assert.equal(after.journey.receiver.status, 'CONTINUED');
    assert.equal(after.journey.historicalHopCount, 2);

    // Nothing private leaks into public payloads.
    const text = JSON.stringify(
      await c.ok(null, 'GET', `/api/journey?chainId=${a.chainId}`)
    );
    assert.doesNotMatch(text, /t2_/);
    assert.doesNotMatch(JSON.stringify(annBoot), /t2_bob|lease-|witness/);
  });

  it('uses three tries on one parcel and refuses a fourth (AT-03)', async () => {
    const { c } = await world();
    const boot = await c.ok<BootstrapResponse>('cat', 'GET', '/api/bootstrap');
    const { reservation } = await c.ok<ReserveResponse>(
      'cat',
      'POST',
      '/api/reservations',
      { idempotencyKey: key() }
    );
    assert.ok(reservation.incoming && boot.day.manifest);
    await catchWith(c, 'cat', reservation.id, missFrames(reservation.incoming));
    const mid = await c.ok<BootstrapResponse>('cat', 'GET', '/api/bootstrap');
    assert.equal(
      mid.personal?.reservation?.attemptsLeft,
      2,
      'refresh cannot restore tries'
    );
    assert.equal(mid.personal?.reservation?.lastFailure?.result, 'MISS');
    await catchWith(c, 'cat', reservation.id, missFrames(reservation.incoming));
    await catchWith(
      c,
      'cat',
      reservation.id,
      safeFrames(boot.day.manifest, reservation.incoming)
    );
    await c.err(
      'cat',
      'POST',
      '/api/attempts/start',
      {
        reservationId: reservation.id,
        idempotencyKey: key(),
        preflight: { targetX1000: 500, targetY1000: 300, tensionIndex: 5 },
      },
      'ATTEMPTS_EXHAUSTED'
    );
  });

  it('sends once for retries and second tabs, and conflicts on a changed payload (AT-07, AT-08, AT-17)', async () => {
    const { c, w } = await world();
    const boot = await c.ok<BootstrapResponse>('dan', 'GET', '/api/bootstrap');
    const { reservation } = await c.ok<ReserveResponse>(
      'dan',
      'POST',
      '/api/reservations',
      { idempotencyKey: key() }
    );
    assert.ok(reservation.incoming && boot.day.manifest);
    const receiptId = await catchWith(
      c,
      'dan',
      reservation.id,
      safeFrames(boot.day.manifest, reservation.incoming)
    );
    const body = { receiptId, choiceId: 'arc-a1-p2', idempotencyKey: key() };
    const all = await Promise.all(
      Array.from({ length: 10 }, () =>
        c.call<SendResponse>('dan', 'POST', '/api/hops/send', body)
      )
    );
    const ok = all.filter((r) => r.status === 200).map((r) => r.body);
    assert.ok(ok.length >= 1);
    assert.equal(new Set(ok.map((r) => r.hopId)).size, 1);
    const tab2 = await c.ok<SendResponse>('dan', 'POST', '/api/hops/send', {
      ...body,
      idempotencyKey: key(),
      choiceId: 'arc-a0-p0',
    });
    assert.equal(tab2.hopId, ok[0]?.hopId);
    await c.err(
      'dan',
      'POST',
      '/api/hops/send',
      { ...body, choiceId: 'arc-a2-p2' },
      'IDEMPOTENCY_CONFLICT'
    );
    const community = await c.ok<{ uniqueCompletedHops: number }>(
      null,
      'GET',
      '/api/community'
    );
    assert.equal(community.uniqueCompletedHops, 1);
    assert.equal(await w.redis.zCard('rr:v1:queue:2026-12-03'), 1);
  });

  it('expires an abandoned draft and gives the packet to the next player (AT-09, AT-10)', async () => {
    const { c, w } = await world();
    await relayTurn(c, w, 'ann');
    const boot = await c.ok<BootstrapResponse>('bob', 'GET', '/api/bootstrap');
    const { reservation } = await c.ok<ReserveResponse>(
      'bob',
      'POST',
      '/api/reservations',
      { idempotencyKey: key() }
    );
    assert.ok(reservation.incoming && boot.day.manifest);
    const receiptId = await catchWith(
      c,
      'bob',
      reservation.id,
      safeFrames(boot.day.manifest, reservation.incoming)
    );
    w.clock.now += 181_000;
    const waiting = await c.ok<{ journey: { receiver: { status: string } } }>(
      'ann',
      'GET',
      '/api/journey'
    );
    assert.equal(waiting.journey.receiver.status, 'WAITING_AGAIN');
    const cat = await c.ok<ReserveResponse>(
      'cat',
      'POST',
      '/api/reservations',
      { idempotencyKey: key() }
    );
    assert.equal(cat.reservation.hopNumber, 2);
    await c.err(
      'bob',
      'POST',
      '/api/hops/send',
      { receiptId, choiceId: 'arc-a0-p0', idempotencyKey: key() },
      'LEASE_EXPIRED'
    );
    const bobBoot = await c.ok<BootstrapResponse>(
      'bob',
      'GET',
      '/api/bootstrap'
    );
    assert.equal(bobBoot.personal?.reservation?.status, 'EXPIRED');
    assert.equal(
      bobBoot.personal?.reservation?.receipt?.result,
      'SAFE',
      'kept as practice history'
    );
    assert.equal(bobBoot.passport.at(-1)?.mark, 'TRIED');
  });

  it('keeps old posts frozen and routes them honestly (AT-12)', async () => {
    const { c, w } = await world('2026-12-03T20:00:00Z');
    await relayTurn(c, w, 'ann');
    w.clock.now = Date.parse('2026-12-04T00:03:00Z');
    await c.internal('/scheduler/dispatch');
    assert.equal(w.posts.length, 2);
    const old = await c.ok<BootstrapResponse>(
      'ann',
      'GET',
      '/api/bootstrap',
      undefined,
      't3_p1'
    );
    assert.equal(old.post.mode, 'archive');
    assert.equal(old.post.state, 'ARCHIVED');
    assert.equal(old.day.dayKey, '2026-12-03');
    assert.equal(old.community.final, true);
    assert.equal(old.community.uniqueCompletedHops, 1);
    assert.equal(
      old.post.canonicalPostId,
      't3_p2',
      'the current link is observed, not guessed'
    );
    await c.err(
      'bob',
      'POST',
      '/api/reservations',
      { idempotencyKey: key() },
      'DAY_CLOSED',
      't3_p1'
    );
    const fresh = await c.ok<BootstrapResponse>(
      'ann',
      'GET',
      '/api/bootstrap',
      undefined,
      't3_p2'
    );
    assert.equal(fresh.post.mode, 'official');
    assert.equal(fresh.yesterday?.hopNumber, 1);
    assert.equal(fresh.yesterday?.finalHops, 1);
    assert.notEqual(
      fresh.day.manifest?.manifestId,
      old.day.manifest?.manifestId
    );
  });

  it('publishes once under parallel dispatchers (AT-13)', async () => {
    const w = createWorld('2026-12-03T00:01:00Z');
    const c = client(w);
    await enablePosting(c);
    await Promise.all(
      Array.from({ length: 5 }, () => c.internal('/scheduler/dispatch'))
    );
    await Promise.all(
      Array.from({ length: 3 }, () =>
        c.ok('mod', 'POST', '/api/admin/publish', { idempotencyKey: key() })
      )
    );
    assert.equal(w.posts.length, 1);
    const status = await c.ok<{
      publication: { state: string; observedPostId: string };
    }>('mod', 'GET', '/api/admin/status');
    assert.equal(status.publication.state, 'PUBLISHED');
    assert.equal(status.publication.observedPostId, 't3_p1');
  });

  it('reconciles an unknown post outcome and never reposts blindly (AT-14)', async () => {
    const w = createWorld('2026-12-03T00:01:00Z');
    const c = client(w);
    await enablePosting(c);
    w.failNextPost('after');
    await c.internal('/scheduler/dispatch');
    assert.equal(w.posts.length, 1);
    const s1 = await c.ok<{
      publication: {
        state: string;
        observedPostId: string;
        lastErrorCode: string;
      };
    }>('mod', 'GET', '/api/admin/status');
    assert.equal(s1.publication.state, 'PUBLISHED');
    assert.equal(s1.publication.lastErrorCode, 'RECONCILED');

    const w2 = createWorld('2026-12-03T00:01:00Z');
    const c2 = client(w2);
    await enablePosting(c2);
    w2.failNextPost('before');
    await c2.internal('/scheduler/dispatch');
    await c2.internal('/scheduler/dispatch');
    assert.equal(w2.posts.length, 0, 'an unknown outcome is never resent');
    const s2 = await c2.ok<{ publication: { state: string; id: string } }>(
      'mod',
      'GET',
      '/api/admin/status'
    );
    assert.equal(s2.publication.state, 'NEEDS_REVIEW');
    await c2.ok('mod', 'POST', '/api/admin/recover-post', {
      publicationId: s2.publication.id,
      decision: 'CONFIRM_ABSENT',
      idempotencyKey: key(),
    });
    await c2.internal('/scheduler/dispatch');
    assert.equal(w2.posts.length, 1);
  });

  it('blocks play from a removed post and never recreates it (AT-15)', async () => {
    const { c, w } = await world();
    const boot = await c.ok<BootstrapResponse>('ann', 'GET', '/api/bootstrap');
    const { reservation } = await c.ok<ReserveResponse>(
      'ann',
      'POST',
      '/api/reservations',
      { idempotencyKey: key() }
    );
    await c.internal('/triggers/post-delete', { postId: 't3_p1' });
    await c.internal('/triggers/post-delete', { postId: 't3_p1' });
    assert.ok(reservation.incoming && boot.day.manifest);
    const f = safeFrames(boot.day.manifest, reservation.incoming)[0];
    await c.err(
      'ann',
      'POST',
      '/api/attempts/start',
      {
        reservationId: reservation.id,
        idempotencyKey: key(),
        preflight: {
          targetX1000: f?.targetX1000,
          targetY1000: f?.targetY1000,
          tensionIndex: f?.tensionIndex,
        },
      },
      'POST_REMOVED'
    );
    const after = await c.ok<BootstrapResponse>(null, 'GET', '/api/bootstrap');
    assert.equal(after.post.state, 'REMOVED');
    await c.internal('/scheduler/dispatch');
    assert.equal(w.posts.length, 1, 'no automatic recreation');
    const status = await c.ok<{ publication: { state: string } }>(
      'mod',
      'GET',
      '/api/admin/status'
    );
    assert.equal(status.publication.state, 'REMOVED');
  });

  it('withdraws a deleted contributor and keeps history honest (AT-18)', async () => {
    const { c, w } = await world();
    const a = await relayTurn(c, w, 'ann');
    await relayTurn(c, w, 'bob');
    // Cat is mid-reservation on Bob's packet when Bob deletes his data.
    const catRes = await c.ok<ReserveResponse>(
      'cat',
      'POST',
      '/api/reservations',
      { idempotencyKey: key() }
    );
    assert.equal(catRes.reservation.hopNumber, 3);
    await c.err(
      'bob',
      'POST',
      '/api/privacy/delete',
      { scope: 'all', confirm: 'nope', idempotencyKey: key() },
      'INVALID_INPUT'
    );
    await c.ok('bob', 'POST', '/api/privacy/delete', {
      scope: 'all',
      confirm: 'DELETE',
      idempotencyKey: key(),
    });

    // Only two-minute rate counters may remain; every record is gone.
    const left = w.redis
      .keys()
      .filter((k) => k.includes('t2_bob') && !k.startsWith('rr:v1:rate:'));
    assert.deepEqual(left, [], 'no records left for bob');

    const annJourney = await c.ok<{
      journey: {
        state: string;
        stamps: unknown[];
        historicalHopCount: number;
        eligibleHopCount: number;
        myHopNumber: number;
        receiver: { status: string };
      };
    }>('ann', 'GET', `/api/journey?chainId=${a.chainId}`);
    assert.equal(annJourney.journey.state, 'WITHDRAWN');
    assert.equal(annJourney.journey.stamps.length, 0, 'replay unavailable');
    assert.equal(
      annJourney.journey.historicalHopCount,
      2,
      'positions never renumbered'
    );
    assert.equal(annJourney.journey.eligibleHopCount, 1);
    assert.equal(annJourney.journey.myHopNumber, 1);
    assert.equal(annJourney.journey.receiver.status, 'UNAVAILABLE');

    const community = await c.ok<{
      uniqueCompletedHops: number;
      activeChains: number;
      longestChain: number;
    }>(null, 'GET', '/api/community');
    assert.equal(community.uniqueCompletedHops, 1, "Ann's hop still counts");
    assert.equal(community.activeChains, 0);
    assert.equal(community.longestChain, 0);

    const catBoot = await c.ok<BootstrapResponse>(
      'cat',
      'GET',
      '/api/bootstrap'
    );
    assert.equal(catBoot.personal?.reservation?.endedReason, 'WITHDRAWN');
    assert.equal(
      catBoot.personal?.reservation?.incoming,
      null,
      'no cached replay'
    );
    assert.equal(catBoot.personal?.replacementAllowed, true);
    const replacement = await c.ok<ReserveResponse>(
      'cat',
      'POST',
      '/api/reservations',
      { idempotencyKey: key() }
    );
    assert.equal(replacement.reservation.source, 'SYSTEM_SEED');
    await c.err(
      'cat',
      'POST',
      '/api/reservations',
      { idempotencyKey: key() },
      'ALREADY_RESERVED'
    );

    const bobBoot = await c.ok<BootstrapResponse>(
      'bob',
      'GET',
      '/api/bootstrap'
    );
    assert.equal(
      bobBoot.personal?.status,
      'NOT_STARTED',
      'full deletion forgets eligibility'
    );
  });

  it('refuses forged identity on admin and moderator actions (AT-19)', async () => {
    const { c, w } = await world();
    await c.err(
      'eve',
      'POST',
      '/api/admin/settings',
      { patch: { postingEnabled: false }, idempotencyKey: key() },
      'FORBIDDEN'
    );
    await c.err(
      'eve',
      'POST',
      '/api/admin/settings',
      {
        patch: { postingEnabled: false },
        idempotencyKey: key(),
        userId: 't2_mod',
      },
      'FORBIDDEN'
    );
    await c.err(null, 'GET', '/api/admin/status', undefined, 'AUTH_REQUIRED');
    await c.err(
      'eve',
      'POST',
      '/api/admin/publish',
      { idempotencyKey: key() },
      'FORBIDDEN'
    );
    w.as('eve');
    const app = createApp(w.deps);
    const menu = await app.request('/internal/form/setup', {
      method: 'POST',
      body: JSON.stringify({ postingEnabled: false }),
    });
    assert.equal(menu.status, 200);
    const status = await c.ok<{ settings: { postingEnabled: boolean } }>(
      'mod',
      'GET',
      '/api/admin/status'
    );
    assert.equal(status.settings.postingEnabled, true, 'nothing changed');
  });

  it('runs a three-day community with honest reports (AT-23)', async () => {
    const { c, w } = await world('2026-12-03T10:00:00Z');
    const day1 = await Promise.all(
      ['ann', 'bob', 'cat'].map(async (u, i) => {
        w.clock.now += i * 1000;
        return u;
      })
    );
    let last: SendResponse | null = null;
    for (const u of day1) last = await relayTurn(c, w, u);
    assert.equal(last?.hopNumber, 3, 'three players continued one chain');

    w.clock.now = Date.parse('2026-12-04T00:02:00Z');
    await c.internal('/scheduler/dispatch');
    const d2 = await c.ok<BootstrapResponse>(
      'ann',
      'GET',
      '/api/bootstrap',
      undefined,
      't3_p2'
    );
    assert.equal(d2.day.dayKey, '2026-12-04');
    assert.equal(d2.yesterday?.hopNumber, 1);
    assert.equal(d2.yesterday?.finalHops, 3);
    assert.equal(d2.community.uniqueCompletedHops, 0);

    w.clock.now = Date.parse('2026-12-05T00:02:00Z');
    await c.internal('/scheduler/dispatch');
    assert.equal(w.posts.length, 3);
    const titles = new Set(w.posts.map((p) => p.title));
    assert.equal(titles.size, 3, 'each day has its own post');
    const d3 = await c.ok<BootstrapResponse>(
      'dan',
      'GET',
      '/api/bootstrap',
      undefined,
      't3_p3'
    );
    assert.equal(d3.yesterday, null);
    const solo = await relayTurn(c, w, 'dan', 'arc-a0-p0', 't3_p3');
    assert.equal(solo.hopNumber, 1, 'cold start always works');
    const back = await c.ok<BootstrapResponse>(
      'cat',
      'GET',
      '/api/bootstrap',
      undefined,
      't3_p1'
    );
    assert.equal(back.community.final, true);
    assert.equal(back.community.uniqueCompletedHops, 3);
    assert.equal(back.community.longestChain, 3);
    const history = await c.ok<{
      days: { dayKey: string; hopNumber: number; chainLength: number }[];
    }>('cat', 'GET', '/api/history');
    assert.equal(history.days[0]?.dayKey, '2026-12-03');
    assert.equal(history.days[0]?.hopNumber, 3);
    const journey = await c.ok<{
      journey: { state: string; stamps: unknown[] };
    }>('cat', 'GET', `/api/journey?chainId=${last?.chainId}`);
    assert.equal(journey.journey.state, 'DAY_CLOSED');
    assert.equal(
      journey.journey.stamps.length,
      3,
      'prior journeys stay visible'
    );
  });

  it('keeps storage bounded and never stores raw input logs (AT-24)', async () => {
    const { c, w } = await world();
    for (const u of ['a1', 'a2', 'a3', 'a4']) await relayTurn(c, w, u);
    const values = await Promise.all(
      w.redis.keys().map((k) => w.redis.get(k).catch(() => null))
    );
    assert.ok(
      values.every(
        (v) => !v || !v.includes('targetX1000') || v.includes('preflight')
      ),
      'no frame logs kept'
    );
    assert.ok(
      w.redis.keys().every((k) => k.startsWith('rr:v1:')),
      'every key is namespaced'
    );
    const big = values.filter((v) => v && v.length > 16_384);
    assert.equal(big.length, 0, 'records stay inside their budgets');
  });

  it('rejects malformed and unknown-field requests', async () => {
    const { c } = await world();
    await c.err(
      'ann',
      'POST',
      '/api/reservations',
      { idempotencyKey: key(), extra: 1 },
      'INVALID_INPUT'
    );
    await c.err(
      'ann',
      'POST',
      '/api/reservations',
      { idempotencyKey: 'x' },
      'INVALID_INPUT'
    );
    await c.err(
      'ann',
      'POST',
      '/api/report',
      { contentId: 'chain-1', reason: 'because', idempotencyKey: key() },
      'INVALID_INPUT'
    );
    await c.ok('ann', 'POST', '/api/report', {
      contentId: 'chain-1',
      reason: 'spam',
      idempotencyKey: key(),
    });
  });
});

describe('analytics counters', () => {
  it('counts whitelisted events by day without account ids (Section 17)', async () => {
    const w = createWorld('2026-12-03T09:00:00Z');
    const c = client(w);
    await c.ok(null, 'POST', '/api/events', {
      name: 'preview_opened',
      dim: 'current',
    });
    await c.ok('ann', 'POST', '/api/events', {
      name: 'share_copied',
      dim: 'result',
    });
    await c.err(
      'ann',
      'POST',
      '/api/events',
      { name: 'preview_opened', dim: 't2_ann' },
      'INVALID_INPUT'
    );
    await c.err(
      'ann',
      'POST',
      '/api/events',
      { name: 'anything', dim: 'x' },
      'INVALID_INPUT'
    );
    const status = await c.ok<{ metrics: Record<string, number> }>(
      'mod',
      'GET',
      '/api/admin/status'
    );
    assert.equal(status.metrics['preview_opened|current'], 1);
    assert.equal(status.metrics['share_copied|result'], 1);
    assert.doesNotMatch(JSON.stringify(status.metrics), /t2_/);
  });

  it('publishes automatically on install, upgrade, and dispatch and handles Devvit form values', async () => {
    const w = createWorld('2026-12-03T09:00:00Z');
    const c = client(w);
    assert.equal(w.posts.length, 0);
    await c.internal('/triggers/install');
    assert.equal(w.posts.length, 1);
    await c.internal('/triggers/upgrade');
    await c.internal('/scheduler/dispatch');
    assert.equal(w.posts.length, 1);

    const disableRes = await c.internal('/form/setup', {
      values: { postingEnabled: false, postingPaused: false, gameplayPaused: false },
    });
    assert.equal(disableRes.status, 200);
    w.clock.now = Date.parse('2026-12-04T00:02:00Z');
    await c.internal('/scheduler/dispatch');
    assert.equal(w.posts.length, 1);

    const enableRes = await c.internal('/form/setup', {
      values: { postingEnabled: true, postingPaused: false, gameplayPaused: false },
    });
    assert.equal(enableRes.status, 200);
    assert.equal(w.posts.length, 2);
  });

  it('shares a completed daily result directly to the thread once', async () => {
    const w = createWorld('2026-12-03T09:00:00Z');
    const c = client(w);
    await enablePosting(c);
    await c.err('ann', 'POST', '/api/share', {}, 'INVALID_INPUT');
    await relayTurn(c, w, 'ann');
    const first = await c.ok<{ posted: boolean }>('ann', 'POST', '/api/share', {});
    assert.equal(first.posted, true);
    assert.equal(w.comments.length, 1);
    assert.equal(w.comments[0]?.postId, 't3_p1');
    assert.match(w.comments[0]?.text ?? '', /u\/ann/);
    assert.match(w.comments[0]?.text ?? '', /safe hand #1/);
    await c.err('ann', 'POST', '/api/share', {}, 'IDEMPOTENCY_CONFLICT');
    assert.equal(w.comments.length, 1);
  });
});
