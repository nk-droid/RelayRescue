import { ENGINE_VERSION, TENSION_MAX } from '../../shared/core/constants.ts';
import { simulate } from '../../shared/core/engine.ts';
import {
  hashOf,
  hashText,
  inputBounds,
  isInt,
  parseFrames,
} from '../../shared/core/serialization.ts';
import type { CatchSetup } from '../../shared/core/types.ts';
import type { DayKey } from '../../shared/dates.ts';
import type { DailyManifest } from '../../shared/manifest.ts';
import type { Preflight } from '../../shared/api.ts';
import type { Deps, TxWrites } from '../deps.ts';
import { phaseOf } from './days.ts';
import {
  getAttempt,
  getChain,
  getHandoff,
  getPlayerDay,
  getReceipt,
  getReservation,
  indexUserKey,
  queueTtl,
} from './entities.ts';
import { refuse } from './errors.ts';
import { K, TTL } from './keys.ts';
import type {
  AttemptRecord,
  ChainRecord,
  HandoffRecord,
  PlayerDayRecord,
  ReceiptRecord,
  ReservationRecord,
} from './records.ts';
import { putJson, readJson, transact } from './store.ts';

/**
 * Section 5: one current state per handoff, conditional claims from the
 * oldest-first queue, leases that never extend, and three attempt tickets.
 */

export const LEASE_MS = 180_000;
export const TICKET_MS = 45_000;
export const MIN_LEASE_FOR_START_MS = 5_000;
export const ATTEMPTS_PER_RESERVATION = 3;
const CANDIDATES = 25;
const SWEEP = 25;

export type Actor = { id: string; name: string | null };

/** The day and post a request is bound to, resolved from trusted context. */
export type DayCtx = {
  manifest: DailyManifest;
  postRemoved: boolean;
  gameplayPaused: boolean;
};

const closesAtOf = (m: DailyManifest): number => Date.parse(m.closesAt);

/** Blocks gameplay mutations that the day or post no longer permits. */
export const gate = (
  deps: Deps,
  day: DayCtx,
  kind: 'reserve' | 'play'
): void => {
  if (day.postRemoved) {
    refuse(
      'POST_REMOVED',
      'This post was removed. Practice still works, and nothing here changes the relay.'
    );
  }
  if (day.manifest.status === 'WITHDRAWN') {
    refuse(
      'VERSION_RETIRED',
      "Today's parcel set was withdrawn by moderators."
    );
  }
  const phase = phaseOf(day.manifest, deps.now());
  if (phase === 'PREPARING') {
    refuse('DAY_PREPARING', "Today's route is being prepared.");
  }
  if (phase === 'CLOSED') {
    refuse(
      'DAY_CLOSED',
      "This day's route has closed. Your catch is practice now."
    );
  }
  if (day.gameplayPaused) {
    refuse('GAMEPLAY_PAUSED', 'Moderators paused the relay for a moment.');
  }
  if (kind === 'reserve' && phase === 'CLOSING') {
    refuse(
      'RESERVATIONS_CLOSED',
      'New reservations stop 90 seconds before the daily reset.'
    );
  }
};

// ---------------------------------------------------------------- releases

/**
 * Returns a leased packet to the queue (or closes it after the day ends).
 * The packet keeps its original creation time, so it stays oldest-first.
 */
const releaseWrites = async (
  tx: TxWrites,
  h: HandoffRecord,
  now: number,
  closesAt: number
): Promise<void> => {
  const open = now < closesAt;
  const next: HandoffRecord = {
    ...h,
    state: open ? 'AVAILABLE' : 'EXPIRED_DAY',
    version: h.version + 1,
  };
  delete next.lease;
  await putJson(tx, K.handoff(h.id), next, TTL.month);
  await tx.zRem(K.leases(h.dayKey), [h.id]);
  if (open) {
    await tx.zAdd(K.queue(h.dayKey), { member: h.id, score: h.createdAt });
    await tx.expire(K.queue(h.dayKey), queueTtl(closesAt, now));
  }
};

/** Ends a reservation whose lease ran out (RR-RELAY-007). */
export const expireLease = async (
  deps: Deps,
  handoffId: string,
  closesAt: number,
  /** Release now even if the lease has time left (deletion, withdrawal). */
  force = false
): Promise<void> => {
  const h0 = await getHandoff(deps, handoffId);
  if (!h0?.lease) {
    if (h0) await deps.redis.zRem(K.leases(h0.dayKey), [handoffId]);
    return;
  }
  const reservationId = h0.lease.reservationId;
  const userId = h0.lease.userId;
  await transact(
    deps,
    [
      K.handoff(handoffId),
      K.reservation(reservationId),
      K.player(userId, h0.dayKey),
    ],
    async () => {
      const now = deps.now();
      const [h, res, player] = await Promise.all([
        getHandoff(deps, handoffId),
        getReservation(deps, reservationId),
        getPlayerDay(deps, userId, h0.dayKey),
      ]);
      const stillLeased =
        h?.state === 'LEASED' &&
        h.lease?.id === h0.lease?.id &&
        (force || (h.lease?.expiresAt ?? 0) <= now);
      if (!h || !stillLeased) {
        return { value: undefined, writes: async () => undefined };
      }
      return {
        value: undefined,
        writes: async (tx) => {
          await releaseWrites(tx, h, now, closesAt);
          if (res && (res.status === 'ACTIVE' || res.status === 'CAUGHT')) {
            const ended: ReservationRecord = {
              ...res,
              status: 'EXPIRED',
              endedReason: now >= closesAt ? 'DAY' : 'LEASE',
            };
            delete ended.activeAttemptId;
            await putJson(tx, K.reservation(res.id), ended, TTL.week);
            if (
              player.reservationId === res.id &&
              player.status === 'RESERVED'
            ) {
              await putJson(
                tx,
                K.player(userId, h.dayKey),
                { ...player, status: 'ENDED' },
                TTL.month
              );
            }
          }
        },
      };
    }
  );
};

/** Claim-time lazy expiry (Section 8.4): release overdue leases first. */
export const sweepLeases = async (
  deps: Deps,
  day: DailyManifest,
  limit = SWEEP
): Promise<number> => {
  const due = await deps.redis.zRangeByScore(
    K.leases(day.dayKey),
    0,
    deps.now(),
    limit
  );
  for (const row of due) {
    await expireLease(deps, row.member, closesAtOf(day));
  }
  return due.length;
};

/**
 * Brings a reservation up to date before anyone acts on it: an overdue
 * lease ends it; an overdue ticket becomes a failed attempt.
 */
export const refreshReservation = async (
  deps: Deps,
  res: ReservationRecord,
  manifest: DailyManifest
): Promise<ReservationRecord> => {
  const now = deps.now();
  if (
    (res.status === 'ACTIVE' || res.status === 'CAUGHT') &&
    now >= res.expiresAt
  ) {
    await expireLease(deps, res.handoffId, closesAtOf(manifest));
    const after = (await getReservation(deps, res.id)) ?? res;
    if (after.status === 'ACTIVE' || after.status === 'CAUGHT') {
      // The packet already moved on (or was withdrawn); end it here too.
      const ended: ReservationRecord = {
        ...after,
        status: 'EXPIRED',
        endedReason: now >= Date.parse(manifest.closesAt) ? 'DAY' : 'LEASE',
      };
      delete ended.activeAttemptId;
      await deps.redis.set(K.reservation(res.id), JSON.stringify(ended));
      await deps.redis.expire(K.reservation(res.id), TTL.week);
      return ended;
    }
    return after;
  }
  if (res.status === 'ACTIVE' && res.activeAttemptId) {
    const attempt = await getAttempt(deps, res.activeAttemptId);
    if (attempt && attempt.state === 'ISSUED' && now >= attempt.expiresAt) {
      await resolveFailedTicket(deps, attempt, 'EXPIRED', manifest);
      return (await getReservation(deps, res.id)) ?? res;
    }
  }
  return res;
};

// ------------------------------------------------------------ reservations

const idemKey = (userId: string, op: string, key: string): string =>
  K.idem(userId, op, key);

export const validKey = (value: unknown): string => {
  if (typeof value === 'string' && /^[\w-]{8,64}$/.test(value)) return value;
  return refuse('INVALID_INPUT', 'Every change needs a request id.');
};

type IdemRecord = { hash: string; ref: string; extra?: string };

const readIdem = (deps: Deps, key: string) => readJson<IdemRecord>(deps, key);

/** RR-DATA-003: same key and payload repeats; a different payload conflicts. */
const replay = async (
  deps: Deps,
  key: string,
  hash: string
): Promise<IdemRecord | null> => {
  const found = await readIdem(deps, key);
  if (!found) return null;
  if (found.hash !== hash) {
    refuse(
      'IDEMPOTENCY_CONFLICT',
      'That request id was already used for something else.'
    );
  }
  return found;
};

const eligible = (player: PlayerDayRecord): boolean =>
  player.replacementAllowed === true ||
  (!player.reservationId && !player.consumed);

const newReservation = (
  deps: Deps,
  actor: Actor,
  h: HandoffRecord,
  closesAt: number
): { res: ReservationRecord; lease: NonNullable<HandoffRecord['lease']> } => {
  const now = deps.now();
  const id = `res-${deps.randomId()}`;
  const expiresAt = Math.min(now + LEASE_MS, closesAt);
  const lease = {
    id: `lease-${deps.randomId()}`,
    userId: actor.id,
    reservationId: id,
    expiresAt,
  };
  return {
    lease,
    res: {
      id,
      userId: actor.id,
      dayKey: h.dayKey,
      handoffId: h.id,
      handoffVersion: h.version + 1,
      leaseId: lease.id,
      manifestId: h.manifestId,
      chainId: h.chainId,
      hopNumber: h.completedHops + 1,
      source: h.source,
      createdAt: now,
      expiresAt,
      attemptCount: 0,
      status: 'ACTIVE',
    },
  };
};

const reservationWrites = async (
  tx: TxWrites,
  deps: Deps,
  actor: Actor,
  res: ReservationRecord,
  leased: HandoffRecord,
  player: PlayerDayRecord,
  idem: { key: string; hash: string }
): Promise<void> => {
  const now = deps.now();
  await putJson(tx, K.handoff(leased.id), leased, TTL.month);
  await tx.zAdd(K.leases(res.dayKey), {
    member: leased.id,
    score: res.expiresAt,
  });
  await tx.expire(K.leases(res.dayKey), TTL.week);
  await putJson(tx, K.reservation(res.id), res, TTL.week);
  const nextPlayer: PlayerDayRecord = {
    ...player,
    reservationId: res.id,
    status: 'RESERVED',
  };
  delete nextPlayer.replacementAllowed;
  await putJson(tx, K.player(actor.id, res.dayKey), nextPlayer, TTL.month);
  await putJson(tx, idem.key, { hash: idem.hash, ref: res.id }, TTL.week);
  await tx.zAdd(K.dependencies(leased.id), { member: res.id, score: now });
  await tx.expire(K.dependencies(leased.id), TTL.month);
  await indexUserKey(tx, actor.id, K.reservation(res.id), now);
  await indexUserKey(tx, actor.id, K.player(actor.id, res.dayKey), now);
  await indexUserKey(tx, actor.id, idem.key, now);
};

/**
 * RR-RELAY-002/003: reserve the oldest eligible packet with a conditional
 * claim, or start a certified seed chain when none is eligible.
 */
export const reserve = async (
  deps: Deps,
  actor: Actor,
  day: DayCtx,
  idempotencyKey: string
): Promise<ReservationRecord> => {
  const { manifest } = day;
  const dayKey = manifest.dayKey;
  const key = idemKey(actor.id, 'reserve', idempotencyKey);
  const hash = hashOf({ op: 'reserve', dayKey });
  const seen = await replay(deps, key, hash);
  if (seen) {
    const res = await getReservation(deps, seen.ref);
    if (res) return refreshReservation(deps, res, manifest);
  }
  gate(deps, day, 'reserve');
  const playerKey = K.player(actor.id, dayKey);
  const before = await getPlayerDay(deps, actor.id, dayKey);
  if (!eligible(before)) {
    refuse('ALREADY_RESERVED', 'You already have today’s reservation.');
  }
  await sweepLeases(deps, manifest);
  const closesAt = closesAtOf(manifest);

  let conflicts = 0;
  const candidates = await deps.redis.zRange(
    K.queue(dayKey),
    0,
    CANDIDATES - 1
  );
  for (const row of candidates) {
    const h0 = await getHandoff(deps, row.member);
    if (!h0 || h0.state !== 'AVAILABLE') {
      // A stale queue entry: the packet moved on already.
      await deps.redis.zRem(K.queue(dayKey), [row.member]);
      continue;
    }
    if (
      h0.senderUserId === actor.id ||
      h0.manifestId !== manifest.manifestId ||
      h0.dayKey !== dayKey
    ) {
      continue;
    }
    let tries = 0;
    while (tries < 3) {
      tries += 1;
      const tx = await deps.redis.watch(K.handoff(h0.id), playerKey);
      const [h, player] = await Promise.all([
        getHandoff(deps, h0.id),
        getPlayerDay(deps, actor.id, dayKey),
      ]);
      if (!eligible(player)) {
        await tx.discard();
        return refuse(
          'ALREADY_RESERVED',
          'You already have today’s reservation.'
        );
      }
      if (!h || h.state !== 'AVAILABLE' || h.version !== h0.version) {
        await tx.discard();
        break;
      }
      const chain = await getChain(deps, h.chainId);
      if (!chain || chain.state !== 'ACTIVE') {
        await tx.discard();
        break;
      }
      const { res, lease } = newReservation(deps, actor, h, closesAt);
      const leased: HandoffRecord = {
        ...h,
        state: 'LEASED',
        version: h.version + 1,
        lease,
        leaseCount: h.leaseCount + 1,
      };
      await tx.multi();
      await tx.zRem(K.queue(dayKey), [h.id]);
      await reservationWrites(tx, deps, actor, res, leased, player, {
        key,
        hash,
      });
      if (await tx.exec()) return res;
      conflicts += 1;
      // The packet may have gone to someone else; check before retrying it.
    }
    if (conflicts >= 6) {
      refuse('BUSY_RETRY', 'The workshop is busy. Trying again shortly.');
    }
  }

  // RR-RELAY-003: nothing eligible, so start a new certified seed chain.
  const seedChoice =
    manifest.launches.find((l) => l.id === manifest.seedChoiceId) ??
    manifest.launches[0];
  if (!seedChoice)
    return refuse('VERSION_RETIRED', 'No certified launch exists.');
  return transact(deps, [playerKey], async () => {
    const player = await getPlayerDay(deps, actor.id, dayKey);
    if (!eligible(player)) {
      refuse('ALREADY_RESERVED', 'You already have today’s reservation.');
    }
    const now = deps.now();
    const chainId = `chain-${deps.randomId()}`;
    const seed: HandoffRecord = {
      id: `handoff-${deps.randomId()}`,
      dayKey,
      manifestId: manifest.manifestId,
      chainId,
      completedHops: 0,
      source: 'SYSTEM_SEED',
      launchChoiceId: seedChoice.id,
      incoming: seedChoice.incoming,
      state: 'AVAILABLE',
      version: 0,
      createdAt: now,
      leaseCount: 0,
    };
    const { res, lease } = newReservation(deps, actor, seed, closesAt);
    const leased: HandoffRecord = {
      ...seed,
      state: 'LEASED',
      version: 1,
      lease,
      leaseCount: 1,
    };
    const chain: ChainRecord = {
      id: chainId,
      dayKey,
      manifestId: manifest.manifestId,
      state: 'ACTIVE',
      historicalHopCount: 0,
      hopIds: [],
      handoffIds: [seed.id],
      currentHandoffId: seed.id,
      createdAt: now,
      updatedAt: now,
    };
    return {
      value: res,
      writes: async (tx) => {
        await putJson(tx, K.chain(chainId), chain, TTL.month);
        await tx.zAdd(K.chains(dayKey), { member: chainId, score: 0 });
        await tx.expire(K.chains(dayKey), TTL.month);
        await reservationWrites(tx, deps, actor, res, leased, player, {
          key,
          hash,
        });
      },
    };
  });
};

// ----------------------------------------------------------------- tickets

export const parsePreflight = (
  value: unknown,
  manifest: DailyManifest
): Preflight => {
  const b = inputBounds(manifest.geometry);
  const v = value as Record<string, unknown> | null;
  if (
    v &&
    typeof v === 'object' &&
    Object.keys(v).length === 3 &&
    isInt(v.targetX1000, b.minX, b.maxX) &&
    isInt(v.targetY1000, b.minY, b.maxY) &&
    isInt(v.tensionIndex, 0, TENSION_MAX)
  ) {
    return {
      targetX1000: v.targetX1000,
      targetY1000: v.targetY1000,
      tensionIndex: v.tensionIndex,
    };
  }
  return refuse('INVALID_INPUT', 'The catcher setup is out of bounds.');
};

/**
 * A failed, abandoned or expired ticket (RR-RELAY-005). The third failure
 * ends the reservation and releases its unconsumed packet at once.
 */
export const resolveFailedTicket = async (
  deps: Deps,
  attempt: AttemptRecord,
  state: 'VERIFIED_FAILED' | 'ABANDONED' | 'EXPIRED',
  manifest: DailyManifest,
  receiptWrites?: (tx: TxWrites) => Promise<void>,
  receiptId?: string
): Promise<ReservationRecord> => {
  const res0 = await getReservation(deps, attempt.reservationId);
  if (!res0) return refuse('CONTENT_UNAVAILABLE', 'That reservation is gone.');
  return transact(
    deps,
    [
      K.attempt(attempt.id),
      K.reservation(res0.id),
      K.handoff(res0.handoffId),
      K.player(res0.userId, res0.dayKey),
    ],
    async () => {
      const now = deps.now();
      const [a, res, h, player] = await Promise.all([
        getAttempt(deps, attempt.id),
        getReservation(deps, res0.id),
        getHandoff(deps, res0.handoffId),
        getPlayerDay(deps, res0.userId, res0.dayKey),
      ]);
      if (!a || !res || a.state !== 'ISSUED') {
        return { value: res ?? res0, writes: async () => undefined };
      }
      const last = res.attemptCount >= ATTEMPTS_PER_RESERVATION;
      const next: ReservationRecord = {
        ...res,
        ...(receiptId ? { lastReceiptId: receiptId } : {}),
        status: res.status === 'ACTIVE' && last ? 'FAILED' : res.status,
        ...(res.status === 'ACTIVE' && last
          ? { endedReason: 'ATTEMPTS' as const }
          : {}),
      };
      delete next.activeAttemptId;
      return {
        value: next,
        writes: async (tx) => {
          await putJson(
            tx,
            K.attempt(a.id),
            { ...a, state, ...(receiptId ? { receiptId } : {}) },
            TTL.week
          );
          if (receiptWrites) await receiptWrites(tx);
          await putJson(tx, K.reservation(res.id), next, TTL.week);
          if (next.status === 'FAILED') {
            await putJson(
              tx,
              K.player(res.userId, res.dayKey),
              { ...player, status: 'ENDED' },
              TTL.month
            );
            if (h && h.state === 'LEASED' && h.lease?.id === res.leaseId) {
              await releaseWrites(tx, h, now, Date.parse(manifest.closesAt));
            }
          }
        },
      };
    }
  );
};

export const startAttempt = async (
  deps: Deps,
  actor: Actor,
  day: DayCtx,
  reservationId: string,
  idempotencyKey: string,
  preflight: Preflight
): Promise<{
  attempt: AttemptRecord;
  nonce: string;
  res: ReservationRecord;
}> => {
  const key = idemKey(actor.id, 'start', idempotencyKey);
  const hash = hashOf({ op: 'start', reservationId, preflight });
  const seen = await replay(deps, key, hash);
  if (seen) {
    const [attempt, res] = await Promise.all([
      getAttempt(deps, seen.ref),
      getReservation(deps, reservationId),
    ]);
    if (attempt && res && seen.extra) {
      return { attempt, nonce: seen.extra, res };
    }
  }
  const found = await getReservation(deps, reservationId);
  if (!found || found.userId !== actor.id) {
    return refuse('FORBIDDEN', 'That reservation is not yours.');
  }
  gate(deps, day, 'play');
  const res0 = await refreshReservation(deps, found, day.manifest);
  if (res0.status === 'EXPIRED') {
    refuse(
      'LEASE_EXPIRED',
      'Your reservation ended. This catch is practice now.'
    );
  }
  if (res0.status !== 'ACTIVE') {
    refuse('ATTEMPTS_EXHAUSTED', 'No official tries are left on this parcel.');
  }
  return transact(deps, [K.reservation(res0.id)], async () => {
    const now = deps.now();
    const res = await getReservation(deps, res0.id);
    if (!res || res.status !== 'ACTIVE') {
      return refuse(
        'ATTEMPTS_EXHAUSTED',
        'No official tries are left on this parcel.'
      );
    }
    if (res.attemptCount >= ATTEMPTS_PER_RESERVATION) {
      refuse('ATTEMPTS_EXHAUSTED', 'All three tries on this parcel are used.');
    }
    if (res.activeAttemptId) {
      const open = await getAttempt(deps, res.activeAttemptId);
      if (open && open.state === 'ISSUED' && open.expiresAt > now) {
        refuse(
          'INVALID_INPUT',
          'A try is already in flight. Finish or abandon it first.'
        );
      }
    }
    if (res.expiresAt - now < MIN_LEASE_FOR_START_MS) {
      refuse(
        'LEASE_EXPIRED',
        'Too little time is left on your reservation to start a try.'
      );
    }
    const nonce = deps.randomId();
    const attempt: AttemptRecord = {
      id: `attempt-${deps.randomId()}`,
      reservationId: res.id,
      userId: actor.id,
      leaseId: res.leaseId,
      handoffVersion: res.handoffVersion,
      number: res.attemptCount + 1,
      issuedAt: now,
      expiresAt: Math.min(now + TICKET_MS, res.expiresAt),
      nonceHash: hashText(nonce),
      preflight,
      state: 'ISSUED',
    };
    const next: ReservationRecord = {
      ...res,
      attemptCount: res.attemptCount + 1,
      activeAttemptId: attempt.id,
    };
    return {
      value: { attempt, nonce, res: next },
      writes: async (tx) => {
        await putJson(tx, K.attempt(attempt.id), attempt, TTL.week);
        await putJson(tx, K.reservation(res.id), next, TTL.week);
        await putJson(
          tx,
          key,
          { hash, ref: attempt.id, extra: nonce },
          TTL.startIdem
        );
        await indexUserKey(tx, actor.id, K.attempt(attempt.id), now);
        await indexUserKey(tx, actor.id, key, now);
      },
    };
  });
};

export const dayKeyOfReservation = (res: ReservationRecord): DayKey =>
  res.dayKey;

// ------------------------------------------------------------ verification

export const setupFor = (
  manifest: DailyManifest,
  h: HandoffRecord
): CatchSetup => ({
  incoming: h.incoming,
  geometry: manifest.geometry,
  material: manifest.material,
  gravity: manifest.gravity,
  windAx: manifest.windAx,
});

/**
 * RR-VERIFY-001: rebuild the attempt from the stored incoming vector, the
 * manifest, the ticket's preflight and the validated log. A client score or
 * success flag is never read.
 */
export const finishAttempt = async (
  deps: Deps,
  actor: Actor,
  day: DayCtx,
  body: {
    attemptId: string;
    nonce: unknown;
    frames: unknown;
    idempotencyKey: string;
  }
): Promise<{ receipt: ReceiptRecord; res: ReservationRecord }> => {
  const { manifest } = day;
  const attempt = await getAttempt(deps, body.attemptId);
  if (!attempt || attempt.userId !== actor.id) {
    return refuse('FORBIDDEN', 'That try is not yours.');
  }
  const frames = parseFrames(body.frames, manifest.geometry);
  if (!frames) {
    return refuse(
      'INVALID_INPUT',
      'That input log is not valid, so it was not scored.'
    );
  }
  const inputHash = hashOf(frames);
  const key = idemKey(actor.id, 'finish', body.idempotencyKey);
  const hash = hashOf({ op: 'finish', attemptId: attempt.id, inputHash });
  const seen = await replay(deps, key, hash);
  const resOf = async (): Promise<ReservationRecord> => {
    const r = await getReservation(deps, attempt.reservationId);
    return r ?? refuse('CONTENT_UNAVAILABLE', 'That reservation is gone.');
  };
  if (seen) {
    const receipt = await getReceipt(deps, seen.ref);
    if (receipt) return { receipt, res: await resOf() };
  }
  if (attempt.state !== 'ISSUED') {
    const receipt = attempt.receiptId
      ? await getReceipt(deps, attempt.receiptId)
      : null;
    if (receipt && receipt.inputHash === inputHash) {
      return { receipt, res: await resOf() };
    }
    if (receipt) {
      refuse(
        'IDEMPOTENCY_CONFLICT',
        'That try was already scored with other inputs.'
      );
    }
    refuse('LEASE_EXPIRED', 'That try already ended. It counts as a used try.');
  }
  if (
    typeof body.nonce !== 'string' ||
    hashText(body.nonce) !== attempt.nonceHash
  ) {
    refuse('FORBIDDEN', 'That try ticket does not match.');
  }
  const first = frames[0];
  const p = attempt.preflight;
  if (
    !first ||
    first.targetX1000 !== p.targetX1000 ||
    first.targetY1000 !== p.targetY1000 ||
    first.tensionIndex !== p.tensionIndex
  ) {
    refuse(
      'INVALID_INPUT',
      'The log does not start from the catcher you readied.'
    );
  }
  const now = deps.now();
  if (now >= attempt.expiresAt) {
    await resolveFailedTicket(deps, attempt, 'EXPIRED', manifest);
    refuse(
      'LEASE_EXPIRED',
      'That try ran out of time. It counts as a used try.'
    );
  }
  gate(deps, day, 'play');
  const res0 = await refreshReservation(deps, await resOf(), manifest);
  const h = await getHandoff(deps, res0.handoffId);
  if (
    res0.status !== 'ACTIVE' ||
    !h ||
    h.state !== 'LEASED' ||
    h.lease?.id !== res0.leaseId
  ) {
    refuse(
      'LEASE_EXPIRED',
      'Your reservation ended. This catch is practice now.'
    );
  }
  if (!h) return refuse('LEASE_EXPIRED', 'Your reservation ended.');
  if (res0.manifestId !== manifest.manifestId) {
    refuse('VERSION_RETIRED', 'This parcel belongs to another day.');
  }

  const outcome = simulate(setupFor(manifest, h), frames);
  const d = outcome.diagnostics;
  const receipt: ReceiptRecord = {
    id: `receipt-${deps.randomId()}`,
    reservationId: res0.id,
    attemptId: attempt.id,
    attemptNumber: attempt.number,
    userId: actor.id,
    manifestId: manifest.manifestId,
    inputHash,
    engineVersion: ENGINE_VERSION,
    result: outcome.result,
    careScore: outcome.careScore,
    contactTick: outcome.contact?.tick ?? null,
    compression: d?.compression ?? null,
    room: d?.room ?? null,
    shock: d?.shock ?? null,
    safeShock: manifest.material.safeShock,
    sideDrift: d?.drift ?? null,
    missSide: outcome.missSide,
    validatedAt: now,
  };
  const receiptWrites = async (tx: TxWrites): Promise<void> => {
    await putJson(tx, K.receipt(receipt.id), receipt, TTL.month);
    await putJson(tx, key, { hash, ref: receipt.id }, TTL.week);
    await indexUserKey(tx, actor.id, K.receipt(receipt.id), now);
    await indexUserKey(tx, actor.id, key, now);
  };

  if (outcome.result !== 'SAFE') {
    const res = await resolveFailedTicket(
      deps,
      attempt,
      'VERIFIED_FAILED',
      manifest,
      receiptWrites,
      receipt.id
    );
    return { receipt, res };
  }
  return transact(
    deps,
    [K.attempt(attempt.id), K.reservation(res0.id)],
    async () => {
      const [a, res] = await Promise.all([
        getAttempt(deps, attempt.id),
        getReservation(deps, res0.id),
      ]);
      if (!a || a.state !== 'ISSUED' || !res || res.status !== 'ACTIVE') {
        return refuse('LEASE_EXPIRED', 'That try already ended.');
      }
      const next: ReservationRecord = {
        ...res,
        status: 'CAUGHT',
        safeCatchReceiptId: receipt.id,
        lastReceiptId: receipt.id,
      };
      delete next.activeAttemptId;
      return {
        value: { receipt, res: next },
        writes: async (tx) => {
          await putJson(
            tx,
            K.attempt(a.id),
            { ...a, state: 'VERIFIED_SAFE', receiptId: receipt.id },
            TTL.week
          );
          await receiptWrites(tx);
          await putJson(tx, K.reservation(res.id), next, TTL.week);
        },
      };
    }
  );
};

/** The idempotent abandon endpoint (RR-RELAY-005). */
export const abandonAttempt = async (
  deps: Deps,
  actor: Actor,
  day: DayCtx,
  attemptId: string
): Promise<ReservationRecord> => {
  const attempt = await getAttempt(deps, attemptId);
  if (!attempt || attempt.userId !== actor.id) {
    return refuse('FORBIDDEN', 'That try is not yours.');
  }
  if (attempt.state === 'ISSUED') {
    return resolveFailedTicket(deps, attempt, 'ABANDONED', day.manifest);
  }
  const res = await getReservation(deps, attempt.reservationId);
  return res ?? refuse('CONTENT_UNAVAILABLE', 'That reservation is gone.');
};
