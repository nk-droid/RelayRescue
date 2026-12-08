import type { DayKey } from '../../shared/dates.ts';

/** Section 12: every key, inside the installation's namespace. */
export const K = {
  settings: 'rr:v1:settings',
  manifest: (d: DayKey) => `rr:v1:manifest:${d}`,
  days: 'rr:v1:days',
  publication: (d: DayKey) => `rr:v1:publication:${d}`,
  postday: 'rr:v1:postday',
  queue: (d: DayKey) => `rr:v1:queue:${d}`,
  leases: (d: DayKey) => `rr:v1:leases:${d}`,
  chains: (d: DayKey) => `rr:v1:chains:${d}`,
  handoff: (id: string) => `rr:v1:handoff:${id}`,
  reservation: (id: string) => `rr:v1:reservation:${id}`,
  attempt: (id: string) => `rr:v1:attempt:${id}`,
  receipt: (id: string) => `rr:v1:receipt:${id}`,
  hop: (id: string) => `rr:v1:hop:${id}`,
  chain: (id: string) => `rr:v1:chain:${id}`,
  player: (u: string, d: DayKey) => `rr:v1:player:${u}:${d}`,
  profile: (u: string) => `rr:v1:profile:${u}`,
  community: (d: DayKey) => `rr:v1:community:${d}`,
  userkeys: (u: string) => `rr:v1:userkeys:${u}`,
  dependencies: (handoffId: string) => `rr:v1:dependencies:${handoffId}`,
  daykeys: (d: DayKey) => `rr:v1:daykeys:${d}`,
  idem: (u: string, op: string, key: string) => `rr:v1:idem:${u}:${op}:${key}`,
  ops: 'rr:v1:ops',
  opsSeq: 'rr:v1:ops:seq',
  reports: 'rr:v1:reports',
  rate: (bucket: string, who: string, minute: number) =>
    `rr:v1:rate:${bucket}:${who}:${minute}`,
  modCache: (u: string) => `rr:v1:modcache:${u}`,
  metrics: (d: DayKey) => `rr:v1:metrics:${d}`,
  shared: (d: DayKey) => `rr:v1:shared:${d}`,
  lock: (name: string) => `rr:v1:lock:${name}`,
} as const;

/** Retention (Section 12), in seconds. */
export const TTL = {
  day: 86_400,
  week: 7 * 86_400,
  month: 30 * 86_400,
  quarter: 90 * 86_400,
  startIdem: 3_600,
} as const;
