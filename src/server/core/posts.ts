import type { PostData, PostState, PublicationView } from '../../shared/api.ts';
import { formatDay, type DayKey } from '../../shared/dates.ts';
import type { DailyManifest } from '../../shared/manifest.ts';
import type { Deps } from '../deps.ts';
import { ensureManifest, getSettings, markerFor } from './days.ts';
import { refuse } from './errors.ts';
import { K, TTL } from './keys.ts';
import { logOp } from './ops.ts';
import type { PublicationRecord } from './records.ts';
import { putJson, readJson, transact } from './store.ts';

/**
 * Section 8.3: a persisted outbox per day. A Redis lock is not exactly-once
 * posting, so the start of the external call is recorded first; an unknown
 * outcome goes to NEEDS_REVIEW and is reconciled, never blindly reposted.
 */

const WORKER_MS = 60_000;
const MAX_RETRIES = 5;
const RECONCILE_LIMIT = 25;

export const titleFor = (m: DailyManifest): string =>
  `Relay Rescue · ${formatDay(m.dayKey)} · ${m.title}`;

export const postDataFor = (m: DailyManifest): PostData => ({
  game: 'relay-rescue',
  dayKey: m.dayKey,
  manifestId: m.manifestId,
  schemaVersion: 1,
  publicationMarker: markerFor(m.dayKey),
});

export const fallbackText = (m: DailyManifest): string =>
  `Catch a parcel, then send it to the next player. Open this post in a supported Reddit client to play. Day: ${m.dayKey}.`;

export const getPublication = (deps: Deps, dayKey: DayKey) =>
  readJson<PublicationRecord>(deps, K.publication(dayKey));

export const publicationView = (p: PublicationRecord): PublicationView => ({
  id: p.id,
  dayKey: p.dayKey,
  marker: p.marker,
  state: p.state,
  observedPostId: p.observedPostId ?? null,
  attemptCount: p.attemptCount,
  lastErrorCode: p.lastErrorCode ?? null,
  sendStartedAt: p.sendStartedAt
    ? new Date(p.sendStartedAt).toISOString()
    : null,
  candidates: p.candidates ?? [],
});

type Route = { dayKey: DayKey; state: 'LIVE' | 'REMOVED' };

/** Trusted post routing: the post id from context, never a body field. */
export const routeOf = async (
  deps: Deps,
  postId: string | undefined
): Promise<Route | null> => {
  if (!postId) return null;
  const raw = await deps.redis.hGet(K.postday, postId);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Route;
  } catch {
    return null;
  }
};

export const postStateOf = (route: Route | null, today: DayKey): PostState =>
  !route
    ? 'UNBOUND'
    : route.state === 'REMOVED'
      ? 'REMOVED'
      : route.dayKey < today
        ? 'ARCHIVED'
        : 'LIVE';

const bindPost = async (
  deps: Deps,
  dayKey: DayKey,
  postId: string
): Promise<void> => {
  const existing = await routeOf(deps, postId);
  if (existing?.state === 'REMOVED') return;
  await deps.redis.hSet(K.postday, {
    [postId]: JSON.stringify({ dayKey, state: 'LIVE' }),
  });
};

const ensureRecord = async (
  deps: Deps,
  m: DailyManifest
): Promise<PublicationRecord> => {
  const found = await getPublication(deps, m.dayKey);
  if (found) return found;
  const record: PublicationRecord = {
    id: `pub-${m.dayKey}`,
    dayKey: m.dayKey,
    manifestId: m.manifestId,
    marker: markerFor(m.dayKey),
    title: titleFor(m),
    state: 'PREPARED',
    attemptCount: 0,
  };
  return transact(deps, [K.publication(m.dayKey)], async () => {
    const raced = await getPublication(deps, m.dayKey);
    if (raced) return { value: raced, writes: async () => undefined };
    return {
      value: record,
      writes: (tx) => putJson(tx, K.publication(m.dayKey), record, TTL.quarter),
    };
  });
};

const save = async (deps: Deps, p: PublicationRecord): Promise<void> => {
  await deps.redis.set(K.publication(p.dayKey), JSON.stringify(p));
  await deps.redis.expire(K.publication(p.dayKey), TTL.quarter);
};

const setState = async (
  deps: Deps,
  p: PublicationRecord,
  patch: Partial<PublicationRecord>
): Promise<PublicationRecord> => {
  const next = { ...p, ...patch };
  if (next.state !== 'SENDING') delete next.workerLease;
  await save(deps, next);
  if (patch.state && patch.state !== p.state) {
    await logOp(deps, 'publication_status_changed', {
      day: p.dayKey,
      from: p.state,
      to: patch.state,
      ...(patch.lastErrorCode ? { code: patch.lastErrorCode } : {}),
    });
  }
  return next;
};

/**
 * RR-POST-008: look for the exact day's title among recent app posts. One
 * match binds it; none stays unresolved; several are a duplicate incident.
 */
export const reconcile = async (
  deps: Deps,
  dayKey: DayKey
): Promise<PublicationRecord | null> => {
  const p = await getPublication(deps, dayKey);
  if (!p || p.state !== 'NEEDS_REVIEW') return p;
  let seen: { id: string; title: string }[];
  try {
    seen = await deps.reddit.recentAppPosts(RECONCILE_LIMIT);
  } catch {
    return setState(deps, p, { lastErrorCode: 'RECONCILE_UNAVAILABLE' });
  }
  const matches = seen.filter((post) => post.title === p.title);
  if (matches.length === 1 && matches[0]) {
    await bindPost(deps, dayKey, matches[0].id);
    return setState(deps, p, {
      state: 'PUBLISHED',
      observedPostId: matches[0].id,
      lastErrorCode: 'RECONCILED',
    });
  }
  if (matches.length > 1) {
    const candidates = matches.map((m) => m.id);
    // Every instance routes to the same day; a moderator picks the canonical.
    for (const id of candidates) await bindPost(deps, dayKey, id);
    return setState(deps, p, { candidates, lastErrorCode: 'DUPLICATE' });
  }
  return setState(deps, p, { lastErrorCode: 'UNCONFIRMED' });
};

export type PublishResult = {
  state: PublicationRecord['state'];
  postId: string | null;
  skipped?: 'disabled' | 'paused' | 'busy' | 'waiting';
};

/**
 * The one publication workflow, used by the scheduler, install and the
 * moderator's manual action alike (RR-POST-003).
 */
export const publishDay = async (
  deps: Deps,
  dayKey: DayKey,
  options: { manual?: boolean } = {}
): Promise<PublishResult> => {
  const settings = await getSettings(deps);
  const manifest = await ensureManifest(deps, dayKey);
  let p = await ensureRecord(deps, manifest);
  const done = (skipped?: PublishResult['skipped']): PublishResult => ({
    state: p.state,
    postId: p.observedPostId ?? null,
    ...(skipped ? { skipped } : {}),
  });
  if (
    p.state === 'PUBLISHED' ||
    p.state === 'ARCHIVED' ||
    p.state === 'REMOVED'
  ) {
    return done();
  }
  const now = deps.now();
  if (p.state === 'SENDING') {
    if ((p.workerLease?.expiresAt ?? 0) > now) return done('busy');
    // The call began and the worker vanished: the outcome is unknown.
    p = await setState(deps, p, {
      state: 'NEEDS_REVIEW',
      lastErrorCode: 'WORKER_LOST',
    });
  }
  if (p.state === 'NEEDS_REVIEW') {
    p = (await reconcile(deps, dayKey)) ?? p;
    return done();
  }
  if (settings.postingPaused) return done('paused');
  if (!settings.postingEnabled && !options.manual) return done('disabled');
  if (
    p.state === 'RETRYABLE' &&
    (p.nextAttemptAt ?? 0) > now &&
    !options.manual
  ) {
    return done('waiting');
  }

  const owner = deps.randomId();
  const claimed = await transact(deps, [K.publication(dayKey)], async () => {
    const cur = await getPublication(deps, dayKey);
    if (!cur || (cur.state !== 'PREPARED' && cur.state !== 'RETRYABLE')) {
      return { value: null, writes: async () => undefined };
    }
    const next: PublicationRecord = {
      ...cur,
      state: 'SENDING',
      sendStartedAt: now,
      workerLease: { owner, expiresAt: now + WORKER_MS },
      attemptCount: cur.attemptCount + 1,
    };
    return {
      value: next,
      writes: (tx) => putJson(tx, K.publication(dayKey), next, TTL.quarter),
    };
  });
  if (!claimed) {
    p = (await getPublication(deps, dayKey)) ?? p;
    return done('busy');
  }
  p = claimed;
  await logOp(deps, 'publication_status_changed', {
    day: dayKey,
    to: 'SENDING',
    attempt: p.attemptCount,
  });

  if (!deps.context().subredditName) {
    // Confirmed before the external call: nothing was sent.
    const retry = p.attemptCount < MAX_RETRIES;
    p = await setState(deps, p, {
      state: retry ? 'RETRYABLE' : 'NEEDS_REVIEW',
      lastErrorCode: 'NO_SUBREDDIT',
      nextAttemptAt: now + 60_000 * 2 ** p.attemptCount,
    });
    return done();
  }
  try {
    const post = await deps.reddit.submitPost({
      title: p.title,
      postData: postDataFor(manifest),
      textFallback: { text: fallbackText(manifest) },
    });
    await bindPost(deps, dayKey, post.id);
    p = await setState(deps, p, {
      state: 'PUBLISHED',
      observedPostId: post.id,
    });
    await logOp(deps, 'daily_post_created', { day: dayKey, post: post.id });
  } catch (error) {
    p = await setState(deps, p, {
      state: 'NEEDS_REVIEW',
      lastErrorCode: 'UNKNOWN_OUTCOME',
    });
    console.error('Daily post outcome unknown:', error);
    p = (await reconcile(deps, dayKey)) ?? p;
  }
  return done();
};

export type Recovery = 'CONFIRM_ABSENT' | 'BIND' | 'RECONCILE';

/** RR-POST-009: a moderator applies a confirmed recovery to the outbox. */
export const recoverPublication = async (
  deps: Deps,
  dayKey: DayKey,
  decision: Recovery,
  operator: string,
  postId?: string
): Promise<PublicationRecord> => {
  const p = await getPublication(deps, dayKey);
  if (!p)
    return refuse('CONTENT_UNAVAILABLE', 'There is no outbox for that day.');
  let next: PublicationRecord | null;
  if (decision === 'RECONCILE') {
    next = await reconcile(deps, dayKey);
  } else if (decision === 'CONFIRM_ABSENT') {
    if (p.state !== 'NEEDS_REVIEW') {
      refuse(
        'INVALID_INPUT',
        'Only an unresolved send can be confirmed absent.'
      );
    }
    next = await setState(deps, p, {
      state: 'RETRYABLE',
      lastErrorCode: 'CONFIRMED_ABSENT',
      nextAttemptAt: deps.now(),
    });
  } else {
    if (p.state !== 'NEEDS_REVIEW' || !postId) {
      refuse('INVALID_INPUT', 'Choose one of the matching posts to bind.');
    }
    const known = (p.candidates ?? []).includes(postId ?? '');
    const seen = known
      ? true
      : (await deps.reddit.recentAppPosts(RECONCILE_LIMIT)).some(
          (post) => post.id === postId && post.title === p.title
        );
    if (!seen || !postId) {
      return refuse('INVALID_INPUT', 'That post does not match this day.');
    }
    await bindPost(deps, dayKey, postId);
    next = await setState(deps, p, {
      state: 'PUBLISHED',
      observedPostId: postId,
      lastErrorCode: 'BOUND_BY_MODERATOR',
    });
  }
  await logOp(deps, 'publication_recovered', {
    day: dayKey,
    decision,
    operator,
  });
  return next ?? p;
};

/**
 * RR-POST-010 / RR-PRIV-005: a removed or deleted post stops routing
 * gameplay, loses its copied text, and is never recreated automatically.
 */
export const markPostRemoved = async (
  deps: Deps,
  postId: string,
  source: string
): Promise<boolean> => {
  const route = await routeOf(deps, postId);
  if (!route) return false;
  if (route.state === 'REMOVED') return true;
  await deps.redis.hSet(K.postday, {
    [postId]: JSON.stringify({ dayKey: route.dayKey, state: 'REMOVED' }),
  });
  const p = await getPublication(deps, route.dayKey);
  if (p && p.observedPostId === postId) {
    await setState(deps, p, { state: 'REMOVED', title: '' });
  }
  await logOp(deps, 'post_removed', {
    day: route.dayKey,
    post: postId,
    source,
  });
  return true;
};

/** Published becomes Archived once its day closes. */
export const archivePublication = async (
  deps: Deps,
  dayKey: DayKey
): Promise<void> => {
  const p = await getPublication(deps, dayKey);
  if (p?.state === 'PUBLISHED') await setState(deps, p, { state: 'ARCHIVED' });
};

/** Today's canonical post, if one was observed; never a guessed URL. */
export const canonicalPost = async (
  deps: Deps,
  dayKey: DayKey
): Promise<string | null> => {
  const p = await getPublication(deps, dayKey);
  return p && (p.state === 'PUBLISHED' || p.state === 'ARCHIVED')
    ? (p.observedPostId ?? null)
    : null;
};
