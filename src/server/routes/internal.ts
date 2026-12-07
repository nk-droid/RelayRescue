import { Hono, type Context } from 'hono';
import type { TaskResponse } from '@devvit/web/server';
import type { TriggerResponse, UiResponse } from '@devvit/web/shared';
import { isRecord } from '../../shared/core/serialization.ts';
import { addDays, dayKeyOf, formatDay } from '../../shared/dates.ts';
import type { Deps } from '../deps.ts';
import {
  ensureManifest,
  getManifest,
  getSettings,
  readCommunity,
  withLiveStatus,
} from '../core/days.ts';
import { closeDay } from '../core/hops.ts';
import { K } from '../core/keys.ts';
import { withLock } from '../core/limits.ts';
import { logOp, readOps } from '../core/ops.ts';
import {
  archivePublication,
  getPublication,
  markPostRemoved,
  publishDay,
  recoverPublication,
  titleFor,
} from '../core/posts.ts';
import type { SettingsRecord } from '../core/records.ts';
import { sweepLeases } from '../core/relay.ts';
import { putJson, transact } from '../core/store.ts';

/**
 * Platform-only endpoints: scheduler, triggers, menu actions and forms.
 * Each one is idempotent, and menu/form actions re-check moderator status.
 */

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const RETAIN_DAYS = 90;

export const createInternal = (deps: Deps): Hono => {
  const internal = new Hono();
  const today = (): string => dayKeyOf(deps.now());

  const isMod = async (): Promise<boolean> => {
    const { username } = deps.context();
    if (!username) return false;
    try {
      return await deps.reddit.isModerator(username);
    } catch {
      return false;
    }
  };

  const json = async (c: Context): Promise<Record<string, unknown>> => {
    try {
      const value: unknown = await c.req.json();
      return isRecord(value) ? value : {};
    } catch {
      return {};
    }
  };

  /** Devvit form submissions arrive wrapped in `{ values: { ... } }`; accept flat JSON too. */
  const formValues = async (c: Context): Promise<Record<string, unknown>> => {
    const body = await json(c);
    return isRecord(body.values) ? body.values : body;
  };

  /**
   * The five-minute dispatcher (Section 8.4): open today, close and archive
   * earlier days, publish if enabled, release stale leases, prune old days.
   */
  const dispatch = async (): Promise<Record<string, unknown>> => {
    const day = today();
    const manifest = await ensureManifest(deps, day);
    const report: Record<string, unknown> = { day };
    const recent = await deps.redis.zRange(K.days, 0, 6, { reverse: true });
    for (const row of recent) {
      if (row.member >= day) continue;
      const closed = await closeDay(deps, row.member);
      await archivePublication(deps, row.member);
      if (closed === 'closed') report[`closed:${row.member}`] = true;
    }
    const published = await publishDay(deps, day);
    report.publication = published.state;
    report.released = await sweepLeases(deps, manifest, 50);
    // Retention: drop the oldest indexed day records in a bounded batch.
    const total = await deps.redis.zCard(K.days);
    if (total > RETAIN_DAYS) {
      const old = await deps.redis.zRange(
        K.days,
        0,
        Math.min(2, total - RETAIN_DAYS - 1)
      );
      for (const row of old) {
        await deps.redis.del(
          K.manifest(row.member),
          K.publication(row.member),
          K.community(row.member),
          K.queue(row.member),
          K.leases(row.member),
          K.chains(row.member)
        );
        await deps.redis.zRem(K.days, [row.member]);
      }
    }
    return report;
  };

  internal.post('/scheduler/dispatch', async (c) => {
    try {
      const report = await withLock(deps, 'dispatch', 240, dispatch);
      if (report === null)
        await logOp(deps, 'dispatch_skipped', { reason: 'busy' });
    } catch (error) {
      await logOp(deps, 'dispatch_failed', { error: message(error) });
    }
    return c.json<TaskResponse>({}, 200);
  });

  /** 23:50 UTC: freeze and certify tomorrow's manifest ahead of the reset. */
  internal.post('/scheduler/prepare', async (c) => {
    const tomorrow = addDays(today(), 1);
    try {
      await ensureManifest(deps, tomorrow);
    } catch (error) {
      await logOp(deps, 'day_preparation_failed', {
        day: tomorrow,
        error: message(error),
      });
    }
    return c.json<TaskResponse>({}, 200);
  });

  /** Installing prepares content and publishes today's parcel if enabled. */
  internal.post('/triggers/install', async (c) => {
    try {
      await ensureManifest(deps, today());
      const pub = await publishDay(deps, today());
      const settings = await getSettings(deps);
      await logOp(deps, 'installed', {
        postingEnabled: settings.postingEnabled,
        publication: pub.state,
      });
    } catch (error) {
      await logOp(deps, 'install_failed', { error: message(error) });
    }
    return c.json<TriggerResponse>({}, 200);
  });

  internal.post('/triggers/upgrade', async (c) => {
    try {
      const day = today();
      await ensureManifest(deps, day);
      const pub = await publishDay(deps, day);
      const settings = await getSettings(deps);
      await logOp(deps, 'upgraded', {
        day,
        postingEnabled: settings.postingEnabled,
        postingPaused: settings.postingPaused,
        state: pub.state,
        postId: pub.postId,
        ...(pub.skipped ? { skipped: pub.skipped } : {}),
      });
    } catch (error) {
      await logOp(deps, 'upgrade_failed', { error: message(error) });
    }
    return c.json<TriggerResponse>({}, 200);
  });

  const postIdIn = (body: Record<string, unknown>): string | null => {
    const direct = body.postId;
    if (typeof direct === 'string') return direct;
    const target = body.targetPost;
    if (isRecord(target) && typeof target.id === 'string') return target.id;
    const post = body.post;
    if (isRecord(post) && typeof post.id === 'string') return post.id;
    return null;
  };

  internal.post('/triggers/post-delete', async (c) => {
    const body = await json(c);
    const postId = postIdIn(body);
    if (postId) await markPostRemoved(deps, postId, 'deleted');
    return c.json<TriggerResponse>({}, 200);
  });

  internal.post('/triggers/mod-action', async (c) => {
    const body = await json(c);
    const action = typeof body.action === 'string' ? body.action : '';
    const postId = postIdIn(body);
    if (postId && (action === 'removelink' || action === 'spamlink')) {
      await markPostRemoved(deps, postId, action);
    }
    return c.json<TriggerResponse>({}, 200);
  });

  // ------------------------------------------------------ menu and forms

  internal.post('/menu/setup', async (c) => {
    if (!(await isMod())) {
      return c.json<UiResponse>({ showToast: 'Moderators only' }, 200);
    }
    const settings = await getSettings(deps);
    const manifest = await ensureManifest(deps, today());
    return c.json<UiResponse>(
      {
        showForm: {
          name: 'setupForm',
          form: {
            title: 'Relay Rescue daily posts',
            description: `One post a day at 00:00 UTC (05:30 IST). Example: "${titleFor(manifest)}". Pausing keeps history.`,
            acceptLabel: 'Save',
            fields: [
              {
                type: 'boolean',
                name: 'postingEnabled',
                label: 'Post a new parcel daily at 00:00 UTC',
                defaultValue: settings.postingEnabled,
              },
              {
                type: 'boolean',
                name: 'postingPaused',
                label: 'Pause posting (keeps the setting above)',
                defaultValue: settings.postingPaused,
              },
              {
                type: 'boolean',
                name: 'gameplayPaused',
                label: 'Pause official play (practice stays open)',
                defaultValue: settings.gameplayPaused,
              },
            ],
          },
        },
      },
      200
    );
  });

  internal.post('/form/setup', async (c) => {
    if (!(await isMod())) {
      return c.json<UiResponse>({ showToast: 'Moderators only' }, 200);
    }
    const body = await formValues(c);
    const flag = (name: string, fallback: boolean): boolean =>
      typeof body[name] === 'boolean' ? (body[name] as boolean) : fallback;
    const next = await transact(deps, [K.settings], async () => {
      const cur = await getSettings(deps);
      const merged: SettingsRecord = {
        ...cur,
        postingEnabled: flag('postingEnabled', cur.postingEnabled),
        postingPaused: flag('postingPaused', cur.postingPaused),
        gameplayPaused: flag('gameplayPaused', cur.gameplayPaused),
        version: cur.version + 1,
      };
      return {
        value: merged,
        writes: (tx) => putJson(tx, K.settings, merged, 10 * 365 * 86_400),
      };
    });
    await logOp(deps, 'settings_changed', {
      by: deps.context().username ?? 'moderator',
      version: next.version,
      via: 'menu',
    });
    if (next.postingEnabled && !next.postingPaused) {
      try {
        const pub = await publishDay(deps, today());
        const sub = deps.context().subredditName ?? '';
        if (pub.state === 'PUBLISHED' && pub.postId) {
          return c.json<UiResponse>(
            {
              showToast: "Daily posts are on. Today's parcel is live.",
              navigateTo: `https://www.reddit.com/r/${sub}/comments/${pub.postId.replace(/^t3_/, '')}/`,
            },
            200
          );
        }
      } catch (error) {
        await logOp(deps, 'setup_post_failed', { error: message(error) });
      }
    }
    return c.json<UiResponse>(
      {
        showToast: next.postingEnabled
          ? 'Daily posts are on. The next one opens at 00:00 UTC.'
          : 'Daily posts are off.',
      },
      200
    );
  });

  internal.post('/menu/post-today', async (c) => {
    if (!(await isMod())) {
      return c.json<UiResponse>({ showToast: 'Moderators only' }, 200);
    }
    try {
      const result = await publishDay(deps, today(), { manual: true });
      const sub = deps.context().subredditName ?? '';
      if (result.postId && result.state === 'PUBLISHED') {
        return c.json<UiResponse>(
          {
            navigateTo: `https://www.reddit.com/r/${sub}/comments/${result.postId.replace(/^t3_/, '')}/`,
          },
          200
        );
      }
      return c.json<UiResponse>(
        {
          showToast:
            result.state === 'NEEDS_REVIEW'
              ? 'The post outcome is unknown. Check Today’s status.'
              : result.skipped === 'paused'
                ? 'Posting is paused.'
                : `Publication is ${result.state.toLowerCase()}.`,
        },
        200
      );
    } catch (error) {
      await logOp(deps, 'menu_post_failed', { error: message(error) });
      return c.json<UiResponse>(
        { showToast: 'Could not run the publisher' },
        200
      );
    }
  });

  internal.post('/menu/status', async (c) => {
    if (!(await isMod())) {
      return c.json<UiResponse>({ showToast: 'Moderators only' }, 200);
    }
    const day = today();
    const [settings, manifest, pub, community, ops] = await Promise.all([
      getSettings(deps),
      getManifest(deps, day),
      getPublication(deps, day),
      readCommunity(deps, day),
      readOps(deps, 10),
    ]);
    const live = manifest ? withLiveStatus(manifest, deps.now()) : null;
    const lines = [
      `Day ${formatDay(day)} (UTC). Posting ${settings.postingEnabled ? 'on' : 'off'}${settings.postingPaused ? ', paused' : ''}; play ${settings.gameplayPaused ? 'paused' : 'open'}.`,
      live
        ? `Manifest ${live.manifestId}: "${live.title}" [${live.templateId}] ${live.status}, ${live.certificationId}.`
        : 'No manifest yet.',
      pub
        ? `Outbox: ${pub.state}${pub.observedPostId ? ` → ${pub.observedPostId}` : ''}${pub.lastErrorCode ? ` (${pub.lastErrorCode})` : ''}${pub.candidates?.length ? `; candidates ${pub.candidates.join(', ')}` : ''}.`
        : 'Outbox: nothing prepared yet.',
      `Community: ${community.uniqueCompletedHops} safe handoffs, ${community.deliveredChains} delivered, longest ${community.longestChain}.`,
      '',
      ...ops.map((o) => `${o.at.slice(11, 19)} ${o.event} ${o.detail}`),
    ];
    return c.json<UiResponse>(
      {
        showForm: {
          name: 'statusForm',
          form: {
            title: 'Relay Rescue status',
            acceptLabel: 'Apply',
            fields: [
              {
                type: 'paragraph',
                name: 'status',
                label: 'Today',
                lineHeight: 12,
                defaultValue: lines.join('\n'),
              },
              {
                type: 'select',
                name: 'recovery',
                label: 'Outbox recovery (only for an unresolved send)',
                options: [
                  { label: 'No change', value: 'none' },
                  { label: 'Look for the post again', value: 'RECONCILE' },
                  {
                    label: 'I confirmed no post exists: allow a retry',
                    value: 'CONFIRM_ABSENT',
                  },
                  {
                    label: 'Bind the post id below as canonical',
                    value: 'BIND',
                  },
                ],
                defaultValue: ['none'],
              },
              {
                type: 'string',
                name: 'postId',
                label: 'Post id to bind (t3_…)',
              },
            ],
          },
        },
      },
      200
    );
  });

  internal.post('/form/status', async (c) => {
    if (!(await isMod())) {
      return c.json<UiResponse>({ showToast: 'Moderators only' }, 200);
    }
    const body = await formValues(c);
    const picked = Array.isArray(body.recovery)
      ? body.recovery[0]
      : body.recovery;
    if (
      picked !== 'RECONCILE' &&
      picked !== 'CONFIRM_ABSENT' &&
      picked !== 'BIND'
    ) {
      return c.json<UiResponse>({}, 200);
    }
    try {
      const postId =
        typeof body.postId === 'string' && body.postId
          ? body.postId
          : undefined;
      const p = await recoverPublication(
        deps,
        today(),
        picked,
        deps.context().username ?? 'moderator',
        postId
      );
      return c.json<UiResponse>(
        { showToast: `Outbox is now ${p.state.toLowerCase()}` },
        200
      );
    } catch (error) {
      return c.json<UiResponse>({ showToast: message(error) }, 200);
    }
  });

  return internal;
};
