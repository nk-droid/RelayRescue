import type { IncomingVector, InputFrame } from '../../shared/core/types.ts';
import type { DailyManifest } from '../../shared/manifest.ts';
import { CATALOG } from '../core/days.ts';
import type { Deps, RequestContext } from '../deps.ts';
import { createMemoryRedis, type MemoryRedis } from './memoryRedis.ts';

/** Shared helpers for server tests: a clock, users and known catches. */

export type TestWorld = {
  deps: Deps;
  redis: MemoryRedis;
  clock: { now: number };
  posts: { title: string; postData: Record<string, unknown>; id: string }[];
  comments: { postId: string; text: string }[];
  as: (user: string | null, postId?: string) => void;
  mods: Set<string>;
  failNextPost: (mode: 'before' | 'after' | null) => void;
};

export const at = (iso: string): number => Date.parse(iso);

export const createWorld = (start: string): TestWorld => {
  const clock = { now: at(start) };
  const redis = createMemoryRedis(() => clock.now);
  let ctx: RequestContext = {
    userId: undefined,
    username: undefined,
    postId: undefined,
    subredditName: 'relay_dev',
  };
  let seq = 0;
  const posts: TestWorld['posts'] = [];
  const comments: TestWorld['comments'] = [];
  const mods = new Set<string>(['mod']);
  let failMode: 'before' | 'after' | null = null;
  const deps: Deps = {
    redis,
    reddit: {
      submitPost: async (post) => {
        const mode = failMode;
        failMode = null;
        if (mode === 'before') throw new Error('Reddit refused the post');
        const id = `t3_p${posts.length + 1}`;
        posts.push({ ...post, id });
        if (mode === 'after') throw new Error('The response was lost');
        return { id };
      },
      recentAppPosts: async (limit) =>
        posts
          .slice(-limit)
          .reverse()
          .map((p, i) => ({
            id: p.id,
            title: p.title,
            createdAt: clock.now - i,
          })),
      isModerator: async (username) => mods.has(username),
      submitComment: async (postId, text) => {
        comments.push({ postId, text });
      },
    },
    context: () => ctx,
    now: () => clock.now,
    randomId: () => `id${(seq += 1).toString().padStart(5, '0')}`,
  };
  return {
    deps,
    redis,
    clock,
    posts,
    comments,
    mods,
    failNextPost: (mode) => {
      failMode = mode;
    },
    as: (user, postId) => {
      ctx = {
        userId: user ? `t2_${user}` : undefined,
        username: user ?? undefined,
        postId,
        subredditName: 'relay_dev',
      };
    },
  };
};

const same = (a: IncomingVector, b: IncomingVector): boolean =>
  a.x0 === b.x0 && a.y0 === b.y0 && a.vx0 === b.vx0 && a.vy0 === b.vy0;

/** A certified still solution for a parcel flying on one of today's arcs. */
export const safeFrames = (
  manifest: DailyManifest,
  incoming: IncomingVector
): InputFrame[] => {
  const launch = manifest.launches.find((l) => same(l.incoming, incoming));
  const certified = CATALOG.templates.find(
    (c) => c.templateId === manifest.templateId
  );
  const w = launch ? certified?.witnesses[launch.id]?.[0] : undefined;
  if (!w) throw new Error('No witness for that parcel');
  return [
    {
      tick: 0,
      targetX1000: w.x1000,
      targetY1000: w.y1000,
      tensionIndex: w.tensionIndex,
    },
  ];
};

/** A net parked in the wrong corner: a guaranteed miss. */
export const missFrames = (incoming: IncomingVector): InputFrame[] => [
  {
    tick: 0,
    targetX1000: incoming.vx0 > 0 ? 180 : 820,
    targetY1000: 240,
    tensionIndex: 10,
  },
];
