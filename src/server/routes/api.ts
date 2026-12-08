import { Hono, type Context } from 'hono';
import {
  REPORT_REASONS,
  STAMP_STYLES,
  type AdminSettings,
  type AdminStatus,
  type ApiErrorBody,
  type BootstrapResponse,
  type FinishResponse,
  type HistoryResponse,
  type JourneyView,
  type ReportReason,
  type ReserveResponse,
  type SendResponse,
  type StartResponse,
} from '../../shared/api.ts';
import {
  hasOnlyKeys,
  isInt,
  isRecord,
} from '../../shared/core/serialization.ts';
import { dayKeyOf, formatDay, isDayKey } from '../../shared/dates.ts';
import type { Deps } from '../deps.ts';
import {
  ensureManifest,
  getManifest,
  getSettings,
  phaseOf,
  readCommunity,
  RESERVATION_CUTOFF_MS,
  withLiveStatus,
} from '../core/days.ts';
import {
  getPlayerDay,
  getProfile,
  indexUserKey,
  profileView,
} from '../core/entities.ts';
import { GameError, refuse } from '../core/errors.ts';
import { closeDay, sendHop } from '../core/hops.ts';
import { K, TTL } from '../core/keys.ts';
import { limit, type Bucket } from '../core/limits.ts';
import { countEvent, isClientEvent, readMetrics } from '../core/metrics.ts';
import { logOp, readOps } from '../core/ops.ts';
import {
  history,
  passport,
  personalDay,
  yesterdayCard,
} from '../core/players.ts';
import {
  canonicalPost,
  getPublication,
  postStateOf,
  publicationView,
  publishDay,
  recoverPublication,
  routeOf,
  type Recovery,
} from '../core/posts.ts';
import {
  deleteUserData,
  fileReport,
  readReports,
  withdrawChain,
} from '../core/privacy.ts';
import type { SettingsRecord } from '../core/records.ts';
import {
  abandonAttempt,
  finishAttempt,
  parsePreflight,
  reserve,
  startAttempt,
  validKey,
  type Actor,
  type DayCtx,
} from '../core/relay.ts';
import { putJson, readJson, transact } from '../core/store.ts';
import { journeyView, receiptView, reservationView } from '../core/views.ts';

/** Section 13: the application endpoints. Identity comes from context only. */

const MAX_BODY = 16_384;
const ID = /^[\w-]{4,80}$/;

const iso = (ms: number): string => new Date(ms).toISOString();

export const createApi = (deps: Deps): Hono => {
  const api = new Hono();
  const today = (): string => dayKeyOf(deps.now());

  api.onError((error, c) => {
    const serverNow = iso(deps.now());
    if (error instanceof GameError) {
      return c.json<ApiErrorBody>(
        {
          code: error.code,
          message: error.message,
          retryable: error.retryable,
          serverNow,
          ...(error.operationId ? { operationId: error.operationId } : {}),
        },
        error.status
      );
    }
    console.error('API error:', error);
    return c.json<ApiErrorBody>(
      {
        code: 'BUSY_RETRY',
        message: 'Something went wrong on our side. Please try again.',
        retryable: true,
        serverNow,
      },
      500
    );
  });

  const bodyOf = async (
    c: Context,
    allowed: readonly string[],
    required: readonly string[] = allowed
  ): Promise<Record<string, unknown>> => {
    const text = await c.req.text();
    if (text.length > MAX_BODY)
      refuse('INVALID_INPUT', 'That request is too big.');
    let value: unknown;
    try {
      value = text === '' ? {} : JSON.parse(text);
    } catch {
      return refuse('INVALID_INPUT', 'That request could not be read.');
    }
    if (!isRecord(value) || !hasOnlyKeys(value, allowed, required)) {
      return refuse('INVALID_INPUT', 'That request has unexpected fields.');
    }
    return value;
  };

  const idOf = (value: unknown, what: string): string =>
    typeof value === 'string' && ID.test(value)
      ? value
      : refuse('INVALID_INPUT', `That is not a valid ${what}.`);

  const actorOf = (): Actor => {
    const ctx = deps.context();
    if (!ctx.userId) {
      return refuse(
        'AUTH_REQUIRED',
        'Sign in to join the relay. Practice works without an account.'
      );
    }
    return { id: ctx.userId, name: ctx.username ?? null };
  };

  const limited = async (who: string, bucket: Bucket): Promise<void> =>
    limit(deps, who, bucket);

  const isModerator = async (): Promise<boolean> => {
    const ctx = deps.context();
    if (!ctx.userId || !ctx.username) return false;
    const cached = await deps.redis.get(K.modCache(ctx.userId));
    if (cached) return cached === 'yes';
    const yes = await deps.reddit.isModerator(ctx.username).catch(() => false);
    await deps.redis.set(K.modCache(ctx.userId), yes ? 'yes' : 'no');
    await deps.redis.expire(K.modCache(ctx.userId), 600);
    return yes;
  };

  const requireMod = async (): Promise<Actor> => {
    const actor = actorOf();
    if (!(await isModerator())) {
      refuse('FORBIDDEN', 'Only moderators of this community can do that.');
    }
    await limited(actor.id, 'admin');
    return actor;
  };

  /** The day a gameplay mutation acts on: today's, from this post only. */
  const dayCtx = async (): Promise<DayCtx> => {
    const route = await routeOf(deps, deps.context().postId);
    const now = today();
    if (route && route.state !== 'REMOVED' && route.dayKey !== now) {
      refuse(
        'DAY_CLOSED',
        "This post's day has ended. Practice here, or open today's post to join the relay."
      );
    }
    const [manifest, settings] = await Promise.all([
      ensureManifest(deps, now),
      getSettings(deps),
    ]);
    return {
      manifest: withLiveStatus(manifest, deps.now()),
      postRemoved: route?.state === 'REMOVED',
      gameplayPaused: settings.gameplayPaused,
    };
  };

  const postUrl = (postId: string): string | null => {
    const sub = deps.context().subredditName;
    return sub
      ? `https://www.reddit.com/r/${sub}/comments/${postId.replace(/^t3_/, '')}/`
      : null;
  };

  // ------------------------------------------------------------- reads

  api.get('/bootstrap', async (c) => {
    const ctx = deps.context();
    const now = deps.now();
    const day0 = today();
    const route = await routeOf(deps, ctx.postId);
    const state = postStateOf(route, day0);
    const viewDay = route && route.dayKey <= day0 ? route.dayKey : day0;
    const archive = viewDay !== day0;
    if (ctx.userId) await limited(ctx.userId, 'read');
    if (archive) await closeDay(deps, viewDay);
    const [stored, settings, canonicalId] = await Promise.all([
      archive ? getManifest(deps, viewDay) : ensureManifest(deps, day0),
      getSettings(deps),
      canonicalPost(deps, day0),
    ]);
    const manifest = stored ? withLiveStatus(stored, now) : null;
    const community = await readCommunity(deps, viewDay);
    const signedIn = Boolean(ctx.userId);
    const userId = ctx.userId;
    const [personal, pass, profile, yesterday, mod] = await Promise.all([
      userId && manifest ? personalDay(deps, userId, manifest) : null,
      userId ? passport(deps, userId, day0) : [],
      userId ? getProfile(deps, userId).then(profileView) : null,
      userId && !archive ? yesterdayCard(deps, userId, day0) : null,
      isModerator(),
    ]);
    const closesAt = manifest ? Date.parse(manifest.closesAt) : now;
    const body: BootstrapResponse = {
      serverNow: iso(now),
      today: day0,
      post: {
        postId: ctx.postId ?? null,
        dayKey: viewDay,
        state,
        mode: archive ? 'archive' : 'official',
        canonicalPostId: canonicalId,
        canonicalUrl: canonicalId ? postUrl(canonicalId) : null,
      },
      day: {
        dayKey: viewDay,
        phase: manifest ? phaseOf(manifest, now) : 'CLOSED',
        manifest,
        opensAt: manifest?.opensAt ?? iso(now),
        closesAt: iso(closesAt),
        reservationsCloseAt: iso(closesAt - RESERVATION_CUTOFF_MS),
      },
      community,
      user: { signedIn, username: ctx.username ?? null, isModerator: mod },
      personal,
      passport: pass,
      profile,
      yesterday,
      paused: { gameplay: settings.gameplayPaused },
    };
    // RR-NFR-010: personal state never sits in a shared cache.
    c.header('Cache-Control', 'private, no-store');
    return c.json(body);
  });

  api.get('/community', async (c) => {
    const route = await routeOf(deps, deps.context().postId);
    const day = route && route.dayKey <= today() ? route.dayKey : today();
    c.header('Cache-Control', 'public, max-age=15');
    return c.json(await readCommunity(deps, day));
  });

  api.get('/journey', async (c) => {
    const ctx = deps.context();
    await limited(ctx.userId ?? 'anonymous', 'journey');
    let chainId = c.req.query('chainId');
    if (chainId !== undefined) chainId = idOf(chainId, 'journey');
    if (!chainId) {
      const actor = actorOf();
      const player = await getPlayerDay(deps, actor.id, today());
      chainId = player.chainId;
    }
    const journey: JourneyView | null = chainId
      ? await journeyView(deps, chainId, ctx.userId)
      : null;
    if (!journey) refuse('CONTENT_UNAVAILABLE', 'This journey is unavailable.');
    c.header('Cache-Control', 'private, no-store');
    return c.json({ journey, serverNow: iso(deps.now()) });
  });

  api.post('/journey/seen', async (c) => {
    const actor = actorOf();
    const body = await bodyOf(c, ['revision']);
    if (!isInt(body.revision, 0, 1_000_000))
      refuse('INVALID_INPUT', 'Bad revision.');
    const key = K.player(actor.id, today());
    const player = await readJson<Record<string, unknown>>(deps, key);
    if (player) {
      await deps.redis.set(
        key,
        JSON.stringify({ ...player, lastSeenJourneyRevision: body.revision })
      );
      await deps.redis.expire(key, TTL.month);
    }
    return c.json({ ok: true });
  });

  api.get('/history', async (c) => {
    const actor = actorOf();
    await limited(actor.id, 'read');
    const body: HistoryResponse = {
      days: await history(deps, actor.id, today()),
      serverNow: iso(deps.now()),
    };
    c.header('Cache-Control', 'private, no-store');
    return c.json(body);
  });

  // --------------------------------------------------------- mutations

  api.post('/reservations', async (c) => {
    const actor = actorOf();
    await limited(actor.id, 'mutation');
    const body = await bodyOf(c, ['idempotencyKey']);
    const day = await dayCtx();
    const res = await reserve(deps, actor, day, validKey(body.idempotencyKey));
    await logOp(deps, 'reservation_created', {
      source: res.source,
      hop: res.hopNumber,
    });
    await countEvent(
      deps,
      today(),
      'reservation_created',
      res.source === 'SYSTEM_SEED' ? 'seeded' : 'human'
    );
    return c.json<ReserveResponse>({
      reservation: await reservationView(deps, res),
      serverNow: iso(deps.now()),
    });
  });

  api.post('/attempts/start', async (c) => {
    const actor = actorOf();
    await limited(actor.id, 'mutation');
    const body = await bodyOf(c, [
      'reservationId',
      'idempotencyKey',
      'preflight',
    ]);
    const day = await dayCtx();
    const { attempt, nonce, res } = await startAttempt(
      deps,
      actor,
      day,
      idOf(body.reservationId, 'reservation'),
      validKey(body.idempotencyKey),
      parsePreflight(body.preflight, day.manifest)
    );
    return c.json<StartResponse>({
      attemptId: attempt.id,
      nonce,
      number: attempt.number,
      engineVersion: day.manifest.engineVersion,
      issuedAt: iso(attempt.issuedAt),
      expiresAt: iso(attempt.expiresAt),
      reservation: await reservationView(deps, res),
      serverNow: iso(deps.now()),
    });
  });

  api.post('/attempts/finish', async (c) => {
    const actor = actorOf();
    await limited(actor.id, 'mutation');
    const body = await bodyOf(c, [
      'attemptId',
      'nonce',
      'frames',
      'idempotencyKey',
    ]);
    const day = await dayCtx();
    const { receipt, res } = await finishAttempt(deps, actor, day, {
      attemptId: idOf(body.attemptId, 'try'),
      nonce: body.nonce,
      frames: body.frames,
      idempotencyKey: validKey(body.idempotencyKey),
    });
    await logOp(deps, 'catch_attempt_finished', {
      attempt: receipt.attemptNumber,
      outcome: receipt.result,
    });
    await countEvent(
      deps,
      today(),
      'catch_attempt_finished',
      `${receipt.attemptNumber}:${receipt.result}`
    );
    return c.json<FinishResponse>({
      receipt: receiptView(receipt),
      reservation: await reservationView(deps, res),
      serverNow: iso(deps.now()),
    });
  });

  api.post('/attempts/abandon', async (c) => {
    const actor = actorOf();
    await limited(actor.id, 'mutation');
    const body = await bodyOf(c, ['attemptId', 'idempotencyKey']);
    validKey(body.idempotencyKey);
    const day = await dayCtx();
    const res = await abandonAttempt(
      deps,
      actor,
      day,
      idOf(body.attemptId, 'try')
    );
    return c.json({
      reservation: await reservationView(deps, res),
      serverNow: iso(deps.now()),
    });
  });

  api.post('/hops/send', async (c) => {
    const actor = actorOf();
    await limited(actor.id, 'mutation');
    const body = await bodyOf(
      c,
      ['receiptId', 'choiceId', 'deliver', 'idempotencyKey'],
      ['receiptId', 'idempotencyKey']
    );
    if (body.deliver !== undefined && typeof body.deliver !== 'boolean') {
      refuse('INVALID_INPUT', 'Deliver is yes or no.');
    }
    const day = await dayCtx();
    const sent = await sendHop(deps, actor, day, {
      receiptId: idOf(body.receiptId, 'catch'),
      choiceId:
        body.choiceId === undefined ? undefined : idOf(body.choiceId, 'launch'),
      deliver: body.deliver === true,
      idempotencyKey: validKey(body.idempotencyKey),
    });
    const [journey, community] = await Promise.all([
      journeyView(deps, sent.chain.id, actor.id),
      readCommunity(deps, sent.hop.dayKey),
    ]);
    if (!journey)
      return refuse('CONTENT_UNAVAILABLE', 'This journey is unavailable.');
    if (!sent.replayed) {
      await logOp(deps, 'hop_committed', {
        hop: sent.hop.number,
        care: Math.floor(sent.hop.careScore / 10) * 10,
        choice: sent.hop.outgoingChoiceId ?? 'deliver',
      });
      await countEvent(
        deps,
        sent.hop.dayKey,
        'hop_committed',
        `care${Math.floor(sent.hop.careScore / 10) * 10}`
      );
    }
    return c.json<SendResponse>({
      status: 'COMMITTED',
      hopId: sent.hop.id,
      chainId: sent.chain.id,
      hopNumber: sent.hop.number,
      careScore: sent.hop.careScore,
      delivered: sent.delivered,
      outgoingState: sent.delivered ? 'NONE' : 'AVAILABLE',
      receiverMessage: journey.receiver?.message ?? 'Next receiver pending',
      communityRevision: community.revision,
      committedAt: iso(sent.hop.committedAt),
      journey,
      serverNow: iso(deps.now()),
    });
  });

  api.post('/profile', async (c) => {
    const actor = actorOf();
    await limited(actor.id, 'mutation');
    const body = await bodyOf(c, ['showName', 'stampStyleId'], []);
    if (body.showName !== undefined && typeof body.showName !== 'boolean') {
      refuse('INVALID_INPUT', 'Show name is yes or no.');
    }
    const style = body.stampStyleId;
    if (
      style !== undefined &&
      !(
        typeof style === 'string' &&
        (STAMP_STYLES as readonly string[]).includes(style)
      )
    ) {
      refuse('INVALID_INPUT', 'Unknown stamp design.');
    }
    const profile = await getProfile(deps, actor.id);
    const view = profileView(profile);
    if (typeof style === 'string' && !view.earnedStyles.includes(style)) {
      refuse('FORBIDDEN', 'That stamp design is not earned yet.');
    }
    const next = {
      ...profile,
      ...(typeof body.showName === 'boolean'
        ? { showName: body.showName }
        : {}),
      ...(typeof style === 'string' ? { stampStyleId: style } : {}),
      lastUsed: deps.now(),
    };
    await transact(deps, [K.profile(actor.id)], async () => ({
      value: undefined,
      writes: async (tx) => {
        await putJson(tx, K.profile(actor.id), next, TTL.month);
        await indexUserKey(tx, actor.id, K.profile(actor.id), deps.now());
      },
    }));
    return c.json(profileView(next));
  });

  api.post('/report', async (c) => {
    const actor = actorOf();
    await limited(actor.id, 'report');
    const body = await bodyOf(c, ['contentId', 'reason', 'idempotencyKey']);
    validKey(body.idempotencyKey);
    const reason = body.reason;
    if (!(REPORT_REASONS as readonly unknown[]).includes(reason)) {
      refuse('INVALID_INPUT', 'Choose one of the listed reasons.');
    }
    const id = await fileReport(
      deps,
      idOf(body.contentId, 'journey'),
      reason as ReportReason
    );
    return c.json({ receiptId: id, serverNow: iso(deps.now()) });
  });

  api.post('/privacy/delete', async (c) => {
    const actor = actorOf();
    await limited(actor.id, 'privacy');
    const body = await bodyOf(c, ['scope', 'confirm', 'idempotencyKey']);
    validKey(body.idempotencyKey);
    if (body.scope !== 'contribution' && body.scope !== 'all') {
      refuse('INVALID_INPUT', 'Choose what to delete.');
    }
    if (body.confirm !== 'DELETE') {
      refuse('INVALID_INPUT', 'Deletion needs confirming.');
    }
    const scope = body.scope === 'all' ? 'all' : 'contribution';
    const done = await deleteUserData(deps, actor.id, scope);
    return c.json({
      status: 'DELETED',
      jobId: `delete-${deps.randomId()}`,
      hopsWithdrawn: done.hops,
      serverNow: iso(deps.now()),
    });
  });

  /** Whitelisted client events (Section 17); no ids beyond the day. */
  api.post('/events', async (c) => {
    const who = deps.context().userId ?? 'anonymous';
    await limited(who, 'read');
    const body = await bodyOf(c, ['name', 'dim']);
    if (!isClientEvent(body.name, body.dim)) {
      refuse('INVALID_INPUT', 'Unknown event.');
    }
    await countEvent(deps, today(), String(body.name), String(body.dim));
    return c.json({ ok: true });
  });

  // ------------------------------------------------------- moderators

  api.get('/admin/status', async (c) => {
    await requireMod();
    const day = today();
    const [settings, manifest, publication, community, reports, ops, metrics] =
      await Promise.all([
        getSettings(deps),
        ensureManifest(deps, day),
        getPublication(deps, day),
        readCommunity(deps, day),
        readReports(deps, 10),
        readOps(deps, 15),
        readMetrics(deps, day),
      ]);
    const incidents = [];
    for (let back = 1; back <= 3; back += 1) {
      const p = await getPublication(
        deps,
        dayKeyOf(deps.now() - back * 86_400_000)
      );
      if (p && p.state === 'NEEDS_REVIEW') incidents.push(publicationView(p));
    }
    if (publication?.state === 'NEEDS_REVIEW')
      incidents.unshift(publicationView(publication));
    const live = withLiveStatus(manifest, deps.now());
    const body: AdminStatus = {
      settings,
      today: day,
      manifest: {
        manifestId: live.manifestId,
        title: live.title,
        templateId: live.templateId,
        certificationId: live.certificationId,
        status: live.status,
      },
      publication: publication ? publicationView(publication) : null,
      incidents,
      reports,
      ops,
      community,
      metrics,
      serverNow: iso(deps.now()),
    };
    c.header('Cache-Control', 'private, no-store');
    return c.json(body);
  });

  api.post('/admin/settings', async (c) => {
    const actor = await requireMod();
    const body = await bodyOf(c, ['patch', 'idempotencyKey']);
    validKey(body.idempotencyKey);
    const patch = body.patch;
    const flags = [
      'postingEnabled',
      'gameplayPaused',
      'postingPaused',
    ] as const;
    if (
      !isRecord(patch) ||
      !hasOnlyKeys(patch, [...flags, 'disabledTemplates'], []) ||
      flags.some(
        (f) => patch[f] !== undefined && typeof patch[f] !== 'boolean'
      ) ||
      (patch.disabledTemplates !== undefined &&
        !(
          Array.isArray(patch.disabledTemplates) &&
          patch.disabledTemplates.length <= 20 &&
          patch.disabledTemplates.every(
            (t) => typeof t === 'string' && ID.test(t)
          )
        ))
    ) {
      refuse('INVALID_INPUT', 'That settings change is not valid.');
    }
    const next = await transact(deps, [K.settings], async () => {
      const cur = await getSettings(deps);
      const merged: SettingsRecord = {
        ...cur,
        ...(patch as Partial<AdminSettings>),
        version: cur.version + 1,
      };
      return {
        value: merged,
        writes: (tx) => putJson(tx, K.settings, merged, 10 * 365 * 86_400),
      };
    });
    const receipt = await logOp(deps, 'settings_changed', {
      by: actor.name ?? 'moderator',
      version: next.version,
      changed: Object.keys(patch as object).join(','),
    });
    return c.json({ settings: next, auditId: receipt });
  });

  api.post('/admin/publish', async (c) => {
    const actor = await requireMod();
    const body = await bodyOf(c, ['idempotencyKey']);
    validKey(body.idempotencyKey);
    const result = await publishDay(deps, today(), { manual: true });
    await logOp(deps, 'manual_publish', {
      by: actor.name ?? 'moderator',
      state: result.state,
    });
    return c.json({ ...result, serverNow: iso(deps.now()) });
  });

  api.post('/admin/recover-post', async (c) => {
    const actor = await requireMod();
    const body = await bodyOf(
      c,
      ['publicationId', 'decision', 'postId', 'idempotencyKey'],
      ['publicationId', 'decision', 'idempotencyKey']
    );
    validKey(body.idempotencyKey);
    const day =
      typeof body.publicationId === 'string'
        ? body.publicationId.replace(/^pub-/, '')
        : '';
    if (!isDayKey(day)) refuse('INVALID_INPUT', 'Unknown publication.');
    const decisions: Recovery[] = ['CONFIRM_ABSENT', 'BIND', 'RECONCILE'];
    if (!decisions.includes(body.decision as Recovery)) {
      refuse('INVALID_INPUT', 'Unknown recovery decision.');
    }
    const postId =
      body.postId === undefined ? undefined : idOf(body.postId, 'post');
    const p = await recoverPublication(
      deps,
      day,
      body.decision as Recovery,
      actor.name ?? 'moderator',
      postId
    );
    return c.json({
      publication: publicationView(p),
      serverNow: iso(deps.now()),
    });
  });

  api.post('/admin/withdraw', async (c) => {
    const actor = await requireMod();
    const body = await bodyOf(c, ['chainId', 'idempotencyKey']);
    validKey(body.idempotencyKey);
    const done = await withdrawChain(
      deps,
      idOf(body.chainId, 'journey'),
      'moderator'
    );
    const auditId = await logOp(deps, 'moderator_withdrawal', {
      by: actor.name ?? 'moderator',
      applied: done,
    });
    return c.json({ withdrawn: done, auditId, serverNow: iso(deps.now()) });
  });

  api.post('/share', async (c) => {
    const actor = actorOf();
    await limited(actor.id, 'mutation');
    const body = await bodyOf(c, ['dayKey'], []);
    const ctx = deps.context();
    const route = await routeOf(deps, ctx.postId);
    if (route?.state === 'REMOVED') {
      refuse('POST_REMOVED', 'This post was removed.');
    }
    const requestedDay = body.dayKey;
    if (requestedDay !== undefined && !isDayKey(requestedDay)) {
      refuse('INVALID_INPUT', 'Unknown day.');
    }
    const dayKey =
      route?.dayKey ??
      (typeof requestedDay === 'string' ? requestedDay : today());
    const manifest = await ensureManifest(deps, dayKey);
    const personal = await personalDay(deps, actor.id, manifest);
    const hop = personal.hop;
    if (!hop) {
      return refuse(
        'INVALID_INPUT',
        'Send a safe catch before sharing your result to the thread.'
      );
    }
    const postId = ctx.postId ?? (await canonicalPost(deps, dayKey));
    if (!postId) {
      return refuse(
        'CONTENT_UNAVAILABLE',
        'The daily post is not open for comments yet.'
      );
    }
    const claimed = await transact(deps, [K.shared(dayKey)], async () => {
      const existing = await deps.redis.hGet(K.shared(dayKey), actor.id);
      if (existing) {
        return { value: false, writes: async () => undefined };
      }
      return {
        value: true,
        writes: async (tx) => {
          await tx.hSet(K.shared(dayKey), { [actor.id]: '1' });
          await tx.expire(K.shared(dayKey), TTL.month);
        },
      };
    });
    if (!claimed) {
      refuse('IDEMPOTENCY_CONFLICT', 'Result already shared to this thread.');
    }
    const status =
      personal.journey?.receiver?.message ?? 'Next receiver pending';
    const author = actor.name ? `u/${actor.name}` : 'Safe hand';
    const text = `${author} · Relay Rescue — ${formatDay(dayKey)}: safe hand #${hop.number}, care ${hop.careScore}. ${status}.`;
    try {
      await deps.reddit.submitComment(postId, text);
    } catch {
      await deps.redis.hDel(K.shared(dayKey), [actor.id]).catch(() => undefined);
      refuse('BUSY_RETRY', 'Could not post your comment right now.');
    }
    await countEvent(deps, dayKey, 'share_posted', 'result');
    return c.json({ posted: true });
  });

  return api;
};
