import { HOPS_TO_DELIVER } from '../../shared/core/constants.ts';
import { hashOf } from '../../shared/core/serialization.ts';
import type { DayKey } from '../../shared/dates.ts';
import type { Deps } from '../deps.ts';
import { getManifest } from './days.ts';
import {
  getChain,
  getHandoff,
  getHop,
  getPlayerDay,
  getProfile,
  getReceipt,
  getReservation,
  indexUserKey,
  profileView,
  queueTtl,
} from './entities.ts';
import { refuse } from './errors.ts';
import { K, TTL } from './keys.ts';
import { logOp } from './ops.ts';
import type {
  ChainRecord,
  HandoffRecord,
  HopRecord,
  PlayerDayRecord,
  ReservationRecord,
} from './records.ts';
import { gate, refreshReservation, type Actor, type DayCtx } from './relay.ts';
import { putJson, readJson, readMany, transact } from './store.ts';

/**
 * RR-RELAY-006 / RR-VERIFY-003: one commit consumes the incoming packet,
 * appends the stamp, records the player's day and the community counters,
 * and creates exactly one successor (none on the twelfth hop).
 */

export type Committed = {
  hop: HopRecord;
  chain: ChainRecord;
  delivered: boolean;
  replayed: boolean;
};

const committedFrom = async (deps: Deps, hopId: string): Promise<Committed> => {
  const hop = await getHop(deps, hopId);
  const chain = hop ? await getChain(deps, hop.chainId) : null;
  if (!hop || !chain) {
    return refuse('CONTENT_UNAVAILABLE', 'That stamp is no longer available.');
  }
  return {
    hop,
    chain,
    delivered: hop.number >= HOPS_TO_DELIVER,
    replayed: true,
  };
};

export const sendHop = async (
  deps: Deps,
  actor: Actor,
  day: DayCtx,
  body: {
    receiptId: string;
    choiceId: string | undefined;
    deliver: boolean;
    idempotencyKey: string;
  }
): Promise<Committed> => {
  const { manifest } = day;
  const key = K.idem(actor.id, 'send', body.idempotencyKey);
  const hash = hashOf({
    op: 'send',
    receiptId: body.receiptId,
    choiceId: body.choiceId ?? null,
    deliver: body.deliver,
  });
  const seen = await readJson<{ hash: string; ref: string }>(deps, key);
  if (seen) {
    if (seen.hash !== hash) {
      refuse(
        'IDEMPOTENCY_CONFLICT',
        'That send was already made with another choice.'
      );
    }
    // A committed receipt survives the cutoff for same-payload retries.
    return committedFrom(deps, seen.ref);
  }
  const receipt = await getReceipt(deps, body.receiptId);
  if (!receipt || receipt.userId !== actor.id) {
    return refuse('FORBIDDEN', 'That catch is not yours.');
  }
  if (receipt.result !== 'SAFE') {
    refuse('INVALID_INPUT', 'Only a safe catch can be sent on.');
  }
  const found = await getReservation(deps, receipt.reservationId);
  if (!found) return refuse('CONTENT_UNAVAILABLE', 'That reservation is gone.');
  if (found.status === 'SENT' && found.sentHopId) {
    // A second tab receives the first receipt, never another stamp.
    return committedFrom(deps, found.sentHopId);
  }
  gate(deps, day, 'play');
  const res0 = await refreshReservation(deps, found, manifest);
  if (res0.status === 'EXPIRED' || deps.now() >= res0.expiresAt) {
    refuse(
      'LEASE_EXPIRED',
      'Your reservation ended before Send. This catch is practice now.'
    );
  }
  if (res0.status !== 'CAUGHT' || res0.safeCatchReceiptId !== receipt.id) {
    refuse('INVALID_INPUT', 'This catch is not waiting to be sent.');
  }
  if (receipt.manifestId !== manifest.manifestId) {
    refuse('VERSION_RETIRED', 'This catch belongs to another day.');
  }
  const h0 = await getHandoff(deps, res0.handoffId);
  if (!h0) return refuse('CONTENT_UNAVAILABLE', 'That parcel is unavailable.');
  const hopNumber = h0.completedHops + 1;
  const delivering = hopNumber >= HOPS_TO_DELIVER;
  const launch = delivering
    ? null
    : manifest.launches.find((l) => l.id === body.choiceId);
  if (delivering ? !body.deliver || body.choiceId : !launch || body.deliver) {
    refuse(
      'INVALID_INPUT',
      delivering
        ? 'This is the twelfth hop: deliver the parcel.'
        : 'Pick one of the nine certified launches.'
    );
  }

  const playerKey = K.player(actor.id, manifest.dayKey);
  return transact(
    deps,
    [
      K.handoff(h0.id),
      K.reservation(res0.id),
      K.chain(h0.chainId),
      playerKey,
      K.profile(actor.id),
    ],
    async () => {
      const now = deps.now();
      const [h, res, chain, player, profile] = await Promise.all([
        getHandoff(deps, h0.id),
        getReservation(deps, res0.id),
        getChain(deps, h0.chainId),
        getPlayerDay(deps, actor.id, manifest.dayKey),
        getProfile(deps, actor.id),
      ]);
      // RR-RELAY-008: a stale lease never takes a packet back.
      if (
        !h ||
        !res ||
        h.state !== 'LEASED' ||
        h.lease?.id !== res.leaseId ||
        (h.lease?.expiresAt ?? 0) <= now ||
        res.status !== 'CAUGHT'
      ) {
        return refuse(
          'LEASE_EXPIRED',
          'Your reservation ended before Send. This catch is practice now.'
        );
      }
      if (now >= Date.parse(manifest.closesAt)) {
        return refuse(
          'DAY_CLOSED',
          "Today's route closed before Send. This catch is practice now."
        );
      }
      if (!chain || chain.state !== 'ACTIVE') {
        return refuse('CONTENT_UNAVAILABLE', 'This journey is unavailable.');
      }
      const hop: HopRecord = {
        id: `hop-${deps.randomId()}`,
        userId: actor.id,
        chainId: chain.id,
        dayKey: manifest.dayKey,
        number: hopNumber,
        incomingHandoffId: h.id,
        catchReceiptId: receipt.id,
        careScore: receipt.careScore ?? 0,
        stampStyleId: profileView(profile).stampStyleId,
        committedAt: now,
        status: 'ACTIVE',
        ...(profile.showName && actor.name ? { displayName: actor.name } : {}),
      };
      const successor: HandoffRecord | null = launch
        ? {
            id: `handoff-${deps.randomId()}`,
            dayKey: manifest.dayKey,
            manifestId: manifest.manifestId,
            chainId: chain.id,
            completedHops: hopNumber,
            source: 'PLAYER',
            senderUserId: actor.id,
            launchChoiceId: launch.id,
            incoming: launch.incoming,
            state: 'AVAILABLE',
            version: 0,
            createdAt: now,
            leaseCount: 0,
          }
        : null;
      if (successor) {
        hop.outgoingChoiceId = successor.launchChoiceId;
        hop.outgoingHandoffId = successor.id;
      }
      const nextChain: ChainRecord = {
        ...chain,
        state: delivering ? 'DELIVERED' : 'ACTIVE',
        historicalHopCount: hopNumber,
        hopIds: [...chain.hopIds, hop.id],
        handoffIds: successor
          ? [...chain.handoffIds, successor.id]
          : chain.handoffIds,
        updatedAt: now,
      };
      if (successor) nextChain.currentHandoffId = successor.id;
      else delete nextChain.currentHandoffId;
      const consumed: HandoffRecord = {
        ...h,
        state: 'CONSUMED',
        version: h.version + 1,
        consumedByHopId: hop.id,
      };
      delete consumed.lease;
      const nextRes: ReservationRecord = {
        ...res,
        status: 'SENT',
        sentHopId: hop.id,
      };
      const nextPlayer: PlayerDayRecord = {
        ...player,
        status: 'COMPLETED',
        hopId: hop.id,
        chainId: chain.id,
        hopNumber,
      };
      const community = K.community(manifest.dayKey);
      const closesAt = Date.parse(manifest.closesAt);
      return {
        value: {
          hop,
          chain: nextChain,
          delivered: delivering,
          replayed: false,
        },
        writes: async (tx) => {
          await putJson(tx, K.handoff(h.id), consumed, TTL.month);
          await tx.zRem(K.leases(manifest.dayKey), [h.id]);
          await putJson(tx, K.hop(hop.id), hop, TTL.month);
          if (successor) {
            await putJson(tx, K.handoff(successor.id), successor, TTL.month);
            await tx.zAdd(K.queue(manifest.dayKey), {
              member: successor.id,
              score: now,
            });
            await tx.expire(K.queue(manifest.dayKey), queueTtl(closesAt, now));
          }
          await putJson(tx, K.chain(chain.id), nextChain, TTL.month);
          await tx.zAdd(K.chains(manifest.dayKey), {
            member: chain.id,
            score: hopNumber,
          });
          await putJson(tx, K.reservation(res.id), nextRes, TTL.week);
          await putJson(tx, playerKey, nextPlayer, TTL.month);
          await tx.hIncrBy(community, 'uniqueCompletedHops', 1);
          await tx.hIncrBy(community, 'revision', 1);
          if (hopNumber === 1) await tx.hIncrBy(community, 'activeChains', 1);
          if (delivering) {
            await tx.hIncrBy(community, 'deliveredChains', 1);
            await tx.hIncrBy(community, 'activeChains', -1);
          }
          await tx.hSet(community, { updatedAt: String(now) });
          await tx.expire(community, TTL.month);
          await putJson(
            tx,
            K.profile(actor.id),
            { ...profile, hopsTotal: profile.hopsTotal + 1, lastUsed: now },
            TTL.month
          );
          await putJson(tx, key, { hash, ref: hop.id }, TTL.week);
          await indexUserKey(tx, actor.id, K.hop(hop.id), now);
          await indexUserKey(tx, actor.id, key, now);
          await indexUserKey(tx, actor.id, K.profile(actor.id), now);
        },
      };
    }
  );
};

/**
 * RR-DAY-004: close a finished day. Live packets become EXPIRED_DAY, chains
 * become DAY_CLOSED and the community report is frozen. Safe to repeat.
 */
export const closeDay = async (
  deps: Deps,
  dayKey: DayKey
): Promise<'closed' | 'already' | 'not-due' | 'missing'> => {
  const manifest = await getManifest(deps, dayKey);
  if (!manifest) return 'missing';
  if (deps.now() < Date.parse(manifest.closesAt)) return 'not-due';
  const community = K.community(dayKey);
  if ((await deps.redis.hGet(community, 'final')) === '1') return 'already';
  const ids = (await deps.redis.zRange(K.chains(dayKey), 0, -1)).map(
    (r) => r.member
  );
  for (let at = 0; at < ids.length; at += 100) {
    const batch = await readMany<ChainRecord>(
      deps,
      ids.slice(at, at + 100).map(K.chain)
    );
    for (const c of batch) {
      if (!c || c.state !== 'ACTIVE') continue;
      const watch = [K.chain(c.id)];
      if (c.currentHandoffId) watch.push(K.handoff(c.currentHandoffId));
      await transact(deps, watch, async () => {
        const chain = await getChain(deps, c.id);
        const h = c.currentHandoffId
          ? await getHandoff(deps, c.currentHandoffId)
          : null;
        return {
          value: undefined,
          writes: async (tx) => {
            if (chain && chain.state === 'ACTIVE') {
              await putJson(
                tx,
                K.chain(chain.id),
                { ...chain, state: 'DAY_CLOSED', updatedAt: deps.now() },
                TTL.month
              );
            }
            if (h && (h.state === 'AVAILABLE' || h.state === 'LEASED')) {
              const closed: HandoffRecord = {
                ...h,
                state: 'EXPIRED_DAY',
                version: h.version + 1,
              };
              delete closed.lease;
              await putJson(tx, K.handoff(h.id), closed, TTL.month);
            }
          },
        };
      });
    }
  }
  await deps.redis.del(K.queue(dayKey), K.leases(dayKey));
  await deps.redis.hSet(community, {
    final: '1',
    updatedAt: String(deps.now()),
  });
  await deps.redis.hIncrBy(community, 'revision', 1);
  await deps.redis.expire(community, TTL.month);
  await logOp(deps, 'day_closed', { day: dayKey, chains: ids.length });
  return 'closed';
};
