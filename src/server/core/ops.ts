import type { Deps } from '../deps.ts';
import { K } from './keys.ts';

const KEEP = 300;

/**
 * Operations and audit log (RR-MOD-001): timestamped receipts for admin
 * actions and lifecycle events. Never copies deleted content.
 */
export const logOp = async (
  { redis, now }: Deps,
  event: string,
  detail: Record<string, unknown> = {}
): Promise<string> => {
  const at = now();
  console.log(`[relay-rescue] ${event}`, JSON.stringify(detail));
  try {
    const n = await redis.incrBy(K.opsSeq, 1);
    await redis.zAdd(K.ops, {
      member: JSON.stringify({ n, at, event, ...detail }),
      score: n,
    });
    await redis.zRemRangeByRank(K.ops, 0, -KEEP - 1);
    return `op-${n}`;
  } catch (error) {
    console.error('Could not write the operations log:', error);
    return 'op-unlogged';
  }
};

export const readOps = async (
  { redis }: Deps,
  limit: number
): Promise<{ at: string; event: string; detail: string }[]> => {
  const rows = await redis.zRange(K.ops, 0, limit - 1, { reverse: true });
  return rows.flatMap((row) => {
    try {
      const {
        at,
        event,
        n: _n,
        ...detail
      } = JSON.parse(row.member) as {
        at: number;
        event: string;
        n: number;
      };
      return [
        {
          at: new Date(at).toISOString(),
          event,
          detail: JSON.stringify(detail),
        },
      ];
    } catch {
      return [];
    }
  });
};
