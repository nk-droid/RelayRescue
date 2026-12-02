import type { DeleteScope, ReportReason } from '../../shared/api.ts';
import { dayEnd, dayKeyOf } from '../../shared/dates.ts';
import type { Deps } from '../deps.ts';
import {
  getChain,
  getHandoff,
  getHop,
  getPlayerDay,
  getReservation,
} from './entities.ts';
import { K, TTL } from './keys.ts';
import { logOp } from './ops.ts';
import type {
  ChainRecord,
  HandoffRecord,
  HopRecord,
  PlayerDayRecord,
  ReservationRecord,
} from './records.ts';
import { expireLease } from './relay.ts';
import { putJson, transact } from './store.ts';

/**
 * Section 15: withdrawal and deletion. Removal is an explicit exception to
 * immutability: the chain is withdrawn as a whole, historical positions are
 * never renumbered, and counts are recomputed from what is still permitted.
 */

const DEPENDENCY_LIMIT = 200;

/** Retire a live receiver's lease and transfer (not duplicate) their allowance. */
const retireLease = async (
  deps: Deps,
  h: HandoffRecord,
  reason: string
): Promise<void> => {
  if (!h.lease) return;
  const { reservationId, userId } = h.lease;
  await transact(
    deps,
    [K.reservation(reservationId), K.player(userId, h.dayKey)],
    async () => {
      const [res, player] = await Promise.all([
        getReservation(deps, reservationId),
        getPlayerDay(deps, userId, h.dayKey),
      ]);
      return {
        value: undefined,
        writes: async (tx) => {
          if (res && (res.status === 'ACTIVE' || res.status === 'CAUGHT')) {
            const ended: ReservationRecord = {
              ...res,
              status: 'EXPIRED',
              endedReason: 'WITHDRAWN',
              sourceWithdrawn: true,
            };
            delete ended.activeAttemptId;
            await putJson(tx, K.reservation(res.id), ended, TTL.week);
            if (
              player.reservationId === res.id &&
              player.status !== 'COMPLETED'
            ) {
              const next: PlayerDayRecord = {
                ...player,
                status: 'ENDED',
                replacementAllowed: true,
              };
              await putJson(tx, K.player(userId, h.dayKey), next, TTL.month);
            }
          }
        },
      };
    }
  );
  await logOp(deps, 'replacement_allowance', { day: h.dayKey, reason });
};

/** Invalidate recipients' snapshots derived from withdrawn handoffs. */
const invalidateDependents = async (
  deps: Deps,
  handoffIds: readonly string[]
): Promise<number> => {
  let n = 0;
  for (const id of handoffIds) {
    const rows = await deps.redis.zRange(
      K.dependencies(id),
      0,
      DEPENDENCY_LIMIT - 1
    );
    for (const row of rows) {
      const res = await getReservation(deps, row.member);
      if (res && !res.sourceWithdrawn) {
        await deps.redis.set(
          K.reservation(res.id),
          JSON.stringify({ ...res, sourceWithdrawn: true })
        );
        await deps.redis.expire(K.reservation(res.id), TTL.week);
        n += 1;
      }
    }
  }
  return n;
};

/**
 * Withdraws a whole chain (RR-PRIV-003): its live packet closes, a live
 * lease is retired with a replacement allowance, dependent replays are
 * invalidated and community counts are adjusted from permitted records.
 */
export const withdrawChain = async (
  deps: Deps,
  chainId: string,
  reason: string
): Promise<boolean> => {
  const c0 = await getChain(deps, chainId);
  if (!c0 || c0.state === 'WITHDRAWN') return false;
  const watch = [K.chain(chainId)];
  if (c0.currentHandoffId) watch.push(K.handoff(c0.currentHandoffId));
  const outcome = await transact(deps, watch, async () => {
    const chain = await getChain(deps, chainId);
    if (!chain || chain.state === 'WITHDRAWN') {
      return { value: null, writes: async () => undefined };
    }
    const live = chain.currentHandoffId
      ? await getHandoff(deps, chain.currentHandoffId)
      : null;
    const hops = await Promise.all(chain.hopIds.map((id) => getHop(deps, id)));
    const activeHops = hops.filter((h) => h?.status === 'ACTIVE').length;
    const next: ChainRecord = {
      ...chain,
      state: 'WITHDRAWN',
      updatedAt: deps.now(),
    };
    const community = K.community(chain.dayKey);
    return {
      value: { chain, live, activeHops },
      writes: async (tx) => {
        await putJson(tx, K.chain(chain.id), next, TTL.month);
        await tx.zRem(K.chains(chain.dayKey), [chain.id]);
        if (live && (live.state === 'AVAILABLE' || live.state === 'LEASED')) {
          const closed: HandoffRecord = {
            ...live,
            state: 'WITHDRAWN',
            version: live.version + 1,
          };
          delete closed.lease;
          await putJson(tx, K.handoff(live.id), closed, TTL.month);
          await tx.zRem(K.queue(chain.dayKey), [live.id]);
          await tx.zRem(K.leases(chain.dayKey), [live.id]);
        }
        if (chain.state === 'ACTIVE' && activeHops > 0) {
          await tx.hIncrBy(community, 'activeChains', -1);
        }
        if (chain.state === 'DELIVERED') {
          await tx.hIncrBy(community, 'deliveredChains', -1);
        }
        await tx.hIncrBy(community, 'revision', 1);
      },
    };
  });
  if (!outcome) return false;
  if (outcome.live?.state === 'LEASED') {
    await retireLease(deps, outcome.live, reason);
  }
  const invalidated = await invalidateDependents(
    deps,
    outcome.chain.handoffIds
  );
  await logOp(deps, 'chain_withdrawn', {
    day: outcome.chain.dayKey,
    chain: chainId,
    reason,
    historical: outcome.chain.historicalHopCount,
    invalidated,
  });
  return true;
};

const userKeyList = async (deps: Deps, userId: string): Promise<string[]> =>
  (await deps.redis.zRange(K.userkeys(userId), 0, -1)).map((r) => r.member);

/**
 * RR-PRIV-002: hide the user's public content at once, remove their
 * choice payloads and replays, and recompute counts. Contribution deletion
 * keeps only today's "allowance used" flag; full deletion removes that too.
 */
export const deleteUserData = async (
  deps: Deps,
  userId: string,
  scope: DeleteScope
): Promise<{ hops: number; keys: number }> => {
  const keys = await userKeyList(deps, userId);
  const hopKeys = keys.filter((k) => k.startsWith('rr:v1:hop:'));
  let hops = 0;
  for (const key of hopKeys) {
    const hop = await getHop(deps, key.slice('rr:v1:hop:'.length));
    if (!hop || hop.userId !== userId) continue;
    if (hop.status === 'ACTIVE') {
      await deps.redis.hIncrBy(
        K.community(hop.dayKey),
        'uniqueCompletedHops',
        -1
      );
      hops += 1;
    }
    const anonymous: HopRecord = {
      ...hop,
      status: 'WITHDRAWN',
      careScore: 0,
      // Full deletion removes the identity link; positions stay historical.
      userId: scope === 'all' ? 'deleted' : hop.userId,
    };
    delete anonymous.displayName;
    delete anonymous.outgoingChoiceId;
    await deps.redis.set(K.hop(hop.id), JSON.stringify(anonymous));
    await deps.redis.expire(K.hop(hop.id), TTL.month);
    await withdrawChain(deps, hop.chainId, 'user-deletion');
  }
  // Their own catch receipts and the replay snapshots they were given.
  for (const key of keys) {
    if (key.startsWith('rr:v1:receipt:') || key.startsWith('rr:v1:attempt:')) {
      await deps.redis.del(key);
    }
    if (key.startsWith('rr:v1:reservation:')) {
      const res = await getReservation(
        deps,
        key.slice('rr:v1:reservation:'.length)
      );
      if (res && res.status === 'ACTIVE') {
        // A live lease returns its packet to the queue at once.
        const h = await getHandoff(deps, res.handoffId);
        if (h?.lease?.reservationId === res.id) {
          await expireLease(deps, h.id, dayEnd(h.dayKey), true);
        }
      }
      if (res) {
        await deps.redis.set(
          key,
          JSON.stringify({
            ...res,
            sourceWithdrawn: true,
            status:
              res.status === 'ACTIVE' || res.status === 'CAUGHT'
                ? 'EXPIRED'
                : res.status,
          })
        );
        await deps.redis.expire(key, TTL.week);
      }
    }
  }
  const today = dayKeyOf(deps.now());
  const playerKeys = keys.filter((k) =>
    k.startsWith(`rr:v1:player:${userId}:`)
  );
  for (const key of playerKeys) {
    const day = key.slice(`rr:v1:player:${userId}:`.length);
    if (scope === 'contribution' && day === today) {
      const p = await getPlayerDay(deps, userId, day);
      const minimal: PlayerDayRecord = {
        dayKey: day,
        status: p.status === 'NOT_STARTED' ? 'NOT_STARTED' : 'ENDED',
        lastSeenJourneyRevision: 0,
        practiceBestByChallenge: {},
        ...(p.status !== 'NOT_STARTED' ? { consumed: true } : {}),
      };
      await deps.redis.set(key, JSON.stringify(minimal));
      await deps.redis.expire(key, TTL.month);
    } else {
      await deps.redis.del(key);
    }
  }
  if (scope === 'all') {
    for (const key of keys) {
      if (!key.startsWith('rr:v1:hop:')) await deps.redis.del(key);
    }
    await deps.redis.del(
      K.profile(userId),
      K.userkeys(userId),
      K.modCache(userId)
    );
  } else {
    await deps.redis.zRem(K.userkeys(userId), [
      ...keys.filter(
        (k) =>
          k.startsWith('rr:v1:receipt:') ||
          k.startsWith('rr:v1:attempt:') ||
          (k.startsWith(`rr:v1:player:${userId}:`) && !k.endsWith(today))
      ),
    ]);
  }
  await logOp(deps, 'user_data_deleted', { scope, hops, keys: keys.length });
  return { hops, keys: keys.length };
};

/** A bounded report with a predefined reason and no free text. */
export const fileReport = async (
  deps: Deps,
  contentId: string,
  reason: ReportReason
): Promise<string> => {
  const at = deps.now();
  const id = `report-${deps.randomId()}`;
  await deps.redis.zAdd(K.reports, {
    member: JSON.stringify({ id, at, contentId, reason }),
    score: at,
  });
  await deps.redis.zRemRangeByRank(K.reports, 0, -201);
  await logOp(deps, 'report_filed', { reason });
  return id;
};

export const readReports = async (
  deps: Deps,
  limit: number
): Promise<{ at: string; contentId: string; reason: string }[]> =>
  (await deps.redis.zRange(K.reports, 0, limit - 1, { reverse: true })).flatMap(
    (row) => {
      try {
        const r = JSON.parse(row.member) as {
          at: number;
          contentId: string;
          reason: string;
        };
        return [
          {
            at: new Date(r.at).toISOString(),
            contentId: r.contentId,
            reason: r.reason,
          },
        ];
      } catch {
        return [];
      }
    }
  );
