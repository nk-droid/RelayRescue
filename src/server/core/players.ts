import type {
  HistoryDay,
  PassportDay,
  PersonalDay,
  YesterdayCard,
} from '../../shared/api.ts';
import { addDays, type DayKey } from '../../shared/dates.ts';
import type { DailyManifest } from '../../shared/manifest.ts';
import type { Deps } from '../deps.ts';
import { getManifest } from './days.ts';
import {
  freshPlayerDay,
  getChain,
  getHop,
  getPlayerDay,
  getReservation,
} from './entities.ts';
import { K } from './keys.ts';
import type { PlayerDayRecord } from './records.ts';
import { refreshReservation } from './relay.ts';
import { readMany } from './store.ts';
import { hopView, journeyView, reservationView } from './views.ts';

/** Personal state: today's record, the passport, history and recaps. */

export const personalDay = async (
  deps: Deps,
  userId: string,
  manifest: DailyManifest
): Promise<PersonalDay> => {
  const player = await getPlayerDay(deps, userId, manifest.dayKey);
  let res = player.reservationId
    ? await getReservation(deps, player.reservationId)
    : null;
  if (res) res = await refreshReservation(deps, res, manifest);
  const after =
    res && res.status !== 'ACTIVE' && res.status !== 'CAUGHT'
      ? await getPlayerDay(deps, userId, manifest.dayKey)
      : player;
  const hop = after.hopId ? await getHop(deps, after.hopId) : null;
  const visibleHop = hop && hop.userId === userId ? hop : null;
  return {
    status: after.status,
    reservation: res ? await reservationView(deps, res) : null,
    hop: visibleHop ? hopView(visibleHop) : null,
    journey: visibleHop
      ? await journeyView(deps, visibleHop.chainId, userId)
      : null,
    replacementAllowed: after.replacementAllowed === true,
    lastSeenRevision: after.lastSeenJourneyRevision,
  };
};

const recentDays = (today: DayKey, n: number): DayKey[] =>
  Array.from({ length: n }, (_, i) => addDays(today, i - (n - 1)));

const playerDays = async (
  deps: Deps,
  userId: string,
  days: DayKey[]
): Promise<PlayerDayRecord[]> =>
  (
    await readMany<PlayerDayRecord>(
      deps,
      days.map((d) => K.player(userId, d))
    )
  ).map((p, i) => p ?? freshPlayerDay(days[i] ?? ''));

/** RR-ENG-004: a rolling seven-day passport; marks are never erased. */
export const passport = async (
  deps: Deps,
  userId: string,
  today: DayKey
): Promise<PassportDay[]> =>
  (await playerDays(deps, userId, recentDays(today, 7))).map((p) => ({
    dayKey: p.dayKey,
    mark:
      p.status === 'COMPLETED'
        ? 'SENT'
        : p.reservationId || p.consumed
          ? 'TRIED'
          : 'NONE',
  }));

/** RR-ENG-003: yesterday's actual final chain and the player's position. */
export const yesterdayCard = async (
  deps: Deps,
  userId: string,
  today: DayKey
): Promise<YesterdayCard | null> => {
  const day = addDays(today, -1);
  const [p, manifest] = await Promise.all([
    getPlayerDay(deps, userId, day),
    getManifest(deps, day),
  ]);
  if (!manifest || (!p.reservationId && !p.hopId)) return null;
  const hop = p.hopId ? await getHop(deps, p.hopId) : null;
  const chain = hop ? await getChain(deps, hop.chainId) : null;
  return {
    dayKey: day,
    title: manifest.title,
    hopNumber: hop && hop.userId === userId ? hop.number : null,
    finalHops: chain?.historicalHopCount ?? 0,
    delivered: chain?.state === 'DELIVERED',
    withdrawn: chain?.state === 'WITHDRAWN',
    tried: !hop,
  };
};

export const history = async (
  deps: Deps,
  userId: string,
  today: DayKey
): Promise<HistoryDay[]> => {
  const days = recentDays(today, 7).reverse();
  const [players, manifests] = await Promise.all([
    playerDays(deps, userId, days),
    Promise.all(days.map((d) => getManifest(deps, d))),
  ]);
  const out: HistoryDay[] = [];
  for (const [i, p] of players.entries()) {
    const m = manifests[i];
    if (!m || (!p.reservationId && !p.hopId && !p.consumed)) continue;
    const hop = p.hopId ? await getHop(deps, p.hopId) : null;
    const chain = hop ? await getChain(deps, hop.chainId) : null;
    out.push({
      dayKey: p.dayKey,
      title: m.title,
      status: p.status,
      hopNumber: hop?.number ?? null,
      careScore: hop?.status === 'ACTIVE' ? hop.careScore : null,
      chainLength: chain?.historicalHopCount ?? null,
      delivered: chain?.state === 'DELIVERED',
      withdrawn: chain?.state === 'WITHDRAWN' || hop?.status === 'WITHDRAWN',
    });
  }
  return out;
};
