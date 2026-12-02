import { STAMP_STYLES, STAMP_UNLOCKS, type Profile } from '../../shared/api.ts';
import { hashText } from '../../shared/core/serialization.ts';
import type { DayKey } from '../../shared/dates.ts';
import type { Deps, TxWrites } from '../deps.ts';
import { K, TTL } from './keys.ts';
import type {
  AttemptRecord,
  ChainRecord,
  HandoffRecord,
  HopRecord,
  PlayerDayRecord,
  ProfileRecord,
  ReceiptRecord,
  ReservationRecord,
} from './records.ts';
import { readJson, readMany } from './store.ts';

/** Typed record access. Reads happen outside transactions' write queues. */

export const getHandoff = (deps: Deps, id: string) =>
  readJson<HandoffRecord>(deps, K.handoff(id));
export const getReservation = (deps: Deps, id: string) =>
  readJson<ReservationRecord>(deps, K.reservation(id));
export const getAttempt = (deps: Deps, id: string) =>
  readJson<AttemptRecord>(deps, K.attempt(id));
export const getReceipt = (deps: Deps, id: string) =>
  readJson<ReceiptRecord>(deps, K.receipt(id));
export const getHop = (deps: Deps, id: string) =>
  readJson<HopRecord>(deps, K.hop(id));
export const getChain = (deps: Deps, id: string) =>
  readJson<ChainRecord>(deps, K.chain(id));
export const getHops = async (
  deps: Deps,
  ids: readonly string[]
): Promise<HopRecord[]> =>
  (await readMany<HopRecord>(deps, ids.map(K.hop))).filter(
    (h): h is HopRecord => h !== null
  );

export const freshPlayerDay = (dayKey: DayKey): PlayerDayRecord => ({
  dayKey,
  status: 'NOT_STARTED',
  lastSeenJourneyRevision: 0,
  practiceBestByChallenge: {},
});

export const getPlayerDay = async (
  deps: Deps,
  userId: string,
  dayKey: DayKey
): Promise<PlayerDayRecord> =>
  (await readJson<PlayerDayRecord>(deps, K.player(userId, dayKey))) ??
  freshPlayerDay(dayKey);

export const DEFAULT_PROFILE: ProfileRecord = {
  stampStyleId: '',
  showName: false,
  hopsTotal: 0,
  lastUsed: 0,
};

/** A starter design picked from the free ones, so journeys look varied. */
export const starterStyle = (userId: string): string => {
  const free = STAMP_STYLES.filter((_, i) => (STAMP_UNLOCKS[i] ?? 1) === 0);
  return (
    free[parseInt(hashText(userId).slice(0, 6), 16) % free.length] ?? 'swallow'
  );
};

export const getProfile = async (
  deps: Deps,
  userId: string
): Promise<ProfileRecord> => {
  const stored = await readJson<ProfileRecord>(deps, K.profile(userId));
  return {
    ...DEFAULT_PROFILE,
    stampStyleId: starterStyle(userId),
    ...(stored ?? {}),
  };
};

export const earnedStyles = (hopsTotal: number): string[] =>
  STAMP_STYLES.filter((_, i) => hopsTotal >= (STAMP_UNLOCKS[i] ?? Infinity));

export const profileView = (p: ProfileRecord): Profile => {
  const earned = earnedStyles(p.hopsTotal);
  return {
    stampStyleId: earned.includes(p.stampStyleId)
      ? p.stampStyleId
      : (earned[0] ?? 'swallow'),
    earnedStyles: earned,
    showName: p.showName,
    hopsTotal: p.hopsTotal,
  };
};

/**
 * Every user-indexed key is registered so deletion and retention never
 * need a SCAN (RR-STORE-002).
 */
export const indexUserKey = async (
  tx: TxWrites,
  userId: string,
  key: string,
  at: number
): Promise<void> => {
  await tx.zAdd(K.userkeys(userId), { member: key, score: at });
  await tx.expire(K.userkeys(userId), TTL.month);
};

/** Seconds until a day's queue may be dropped: close plus one day. */
export const queueTtl = (closesAt: number, now: number): number =>
  Math.max(60, Math.ceil((closesAt + 86_400_000 - now) / 1000));
