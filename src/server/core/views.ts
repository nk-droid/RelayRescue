import {
  receiverMessage,
  type HopView,
  type JourneyView,
  type ReceiptView,
  type ReceiverStatus,
  type ReservationView,
  type StampView,
} from '../../shared/api.ts';
import { HOPS_TO_DELIVER } from '../../shared/core/constants.ts';
import { dayEnd } from '../../shared/dates.ts';
import type { Deps } from '../deps.ts';
import {
  getAttempt,
  getChain,
  getHandoff,
  getHops,
  getReceipt,
} from './entities.ts';
import type {
  ChainRecord,
  HopRecord,
  ReceiptRecord,
  ReservationRecord,
} from './records.ts';

/**
 * Public views. Private user ids, lease owners and witnesses never leave
 * the server (RR-DATA-001); a viewer only learns which stamp is theirs.
 */

const iso = (ms: number): string => new Date(ms).toISOString();

export const receiptView = (r: ReceiptRecord): ReceiptView => ({
  id: r.id,
  attemptId: r.attemptId,
  attemptNumber: r.attemptNumber,
  result: r.result,
  careScore: r.careScore,
  contactTick: r.contactTick,
  compression: r.compression,
  room: r.room,
  shock: r.shock,
  safeShock: r.safeShock,
  sideDrift: r.sideDrift,
  missSide: r.missSide,
  inputHash: r.inputHash,
  validatedAt: iso(r.validatedAt),
});

export const hopView = (h: HopRecord): HopView => ({
  id: h.id,
  chainId: h.chainId,
  number: h.number,
  careScore: h.careScore,
  styleId: h.stampStyleId,
  committedAt: iso(h.committedAt),
  outgoingChoiceId: h.outgoingChoiceId ?? null,
  delivered: h.number >= HOPS_TO_DELIVER,
  status: h.status,
});

const stampOf = (h: HopRecord, viewer: string | undefined): StampView => ({
  number: h.number,
  styleId: h.stampStyleId,
  committedAt: iso(h.committedAt),
  state: h.status,
  mine: viewer !== undefined && h.userId === viewer,
  name: h.status === 'ACTIVE' ? (h.displayName ?? null) : null,
});

export const stampsOf = (
  chain: ChainRecord,
  hops: HopRecord[],
  viewer: string | undefined
): StampView[] =>
  chain.state === 'WITHDRAWN'
    ? []
    : hops
        .filter((h) => h.status === 'ACTIVE')
        .sort((a, b) => a.number - b.number)
        .slice(-HOPS_TO_DELIVER)
        .map((h) => stampOf(h, viewer));

/** Section 5.2: the sender's status, from server evidence only. */
export const receiverStatusFor = async (
  deps: Deps,
  chain: ChainRecord,
  hop: HopRecord,
  now: number
): Promise<ReceiverStatus> => {
  if (chain.state === 'WITHDRAWN' || hop.status === 'WITHDRAWN') {
    return 'UNAVAILABLE';
  }
  if (hop.number >= HOPS_TO_DELIVER) return 'DELIVERED';
  const next = hop.outgoingHandoffId
    ? await getHandoff(deps, hop.outgoingHandoffId)
    : null;
  if (!next) return 'UNAVAILABLE';
  switch (next.state) {
    case 'CONSUMED':
      return chain.state === 'DELIVERED' ? 'DELIVERED' : 'CONTINUED';
    case 'WITHDRAWN':
      return 'UNAVAILABLE';
    case 'EXPIRED_DAY':
      return 'DAY_CLOSED';
    default:
      break;
  }
  if (now >= dayEnd(chain.dayKey)) return 'DAY_CLOSED';
  if (
    next.state === 'LEASED' &&
    next.lease &&
    next.lease.expiresAt > now &&
    next.lease.userId !== hop.userId
  ) {
    return 'AT_STATION';
  }
  return next.leaseCount > 0 ? 'WAITING_AGAIN' : 'PENDING';
};

export const journeyView = async (
  deps: Deps,
  chainId: string,
  viewer: string | undefined
): Promise<JourneyView | null> => {
  const chain = await getChain(deps, chainId);
  if (!chain) return null;
  const now = deps.now();
  const hops = await getHops(deps, chain.hopIds);
  const mine = viewer ? hops.find((h) => h.userId === viewer) : undefined;
  const status = mine ? await receiverStatusFor(deps, chain, mine, now) : null;
  return {
    chainId: chain.id,
    dayKey: chain.dayKey,
    state:
      chain.state === 'ACTIVE' && now >= dayEnd(chain.dayKey)
        ? 'DAY_CLOSED'
        : chain.state,
    historicalHopCount: chain.historicalHopCount,
    eligibleHopCount: hops.filter((h) => h.status === 'ACTIVE').length,
    stamps: stampsOf(chain, hops, viewer),
    myHopNumber: mine?.number ?? null,
    receiver: status
      ? {
          status,
          message: receiverMessage(status, chain.historicalHopCount),
        }
      : null,
    seeded: true,
    updatedAt: iso(now),
  };
};

export const reservationView = async (
  deps: Deps,
  res: ReservationRecord
): Promise<ReservationView> => {
  const now = deps.now();
  const [handoff, chain, attempt, safe, last] = await Promise.all([
    getHandoff(deps, res.handoffId),
    getChain(deps, res.chainId),
    res.activeAttemptId ? getAttempt(deps, res.activeAttemptId) : null,
    res.safeCatchReceiptId ? getReceipt(deps, res.safeCatchReceiptId) : null,
    res.lastReceiptId ? getReceipt(deps, res.lastReceiptId) : null,
  ]);
  const withdrawn =
    res.sourceWithdrawn === true ||
    !handoff ||
    !chain ||
    chain.state === 'WITHDRAWN';
  const hops =
    chain && !withdrawn
      ? (await getHops(deps, chain.hopIds)).filter(
          (h) => h.number < res.hopNumber
        )
      : [];
  return {
    id: res.id,
    dayKey: res.dayKey,
    status: res.status,
    createdAt: iso(res.createdAt),
    expiresAt: iso(res.expiresAt),
    attemptCount: res.attemptCount,
    attemptsLeft: Math.max(0, 3 - res.attemptCount),
    incoming: withdrawn || !handoff ? null : handoff.incoming,
    source: res.source,
    hopNumber: res.hopNumber,
    chainId: res.chainId,
    incomingStamps: chain ? stampsOf(chain, hops, res.userId) : [],
    activeAttempt:
      attempt && attempt.state === 'ISSUED' && attempt.expiresAt > now
        ? {
            id: attempt.id,
            number: attempt.number,
            expiresAt: iso(attempt.expiresAt),
          }
        : null,
    receipt: safe ? receiptView(safe) : null,
    lastFailure: last && last.result !== 'SAFE' ? receiptView(last) : null,
    endedReason: res.endedReason ?? null,
  };
};
