/** UTC calendar days (RR-DAY-001): the server clock alone picks the day. */

export type DayKey = string;

const DAY_MS = 86_400_000;
const PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const isDayKey = (value: unknown): value is DayKey => {
  if (typeof value !== 'string' || !PATTERN.test(value)) return false;
  const at = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(at) && new Date(at).toISOString().startsWith(value);
};

export const dayKeyOf = (ms: number): DayKey =>
  new Date(ms).toISOString().slice(0, 10);

export const dayStart = (day: DayKey): number =>
  Date.parse(`${day}T00:00:00Z`);

export const dayEnd = (day: DayKey): number => dayStart(day) + DAY_MS;

export const addDays = (day: DayKey, n: number): DayKey =>
  dayKeyOf(dayStart(day) + n * DAY_MS);

/** Whole days since 1970-01-01, used to walk the content calendar. */
export const dayNumber = (day: DayKey): number =>
  Math.round(dayStart(day) / DAY_MS);

/** "3 Dec 2026" */
export const formatDay = (day: DayKey): string => {
  const [y, m, d] = day.split('-').map(Number);
  return `${d ?? ''} ${MONTHS[(m ?? 1) - 1] ?? ''} ${y ?? ''}`;
};

/** "Thu 3 Dec" */
export const formatShortDay = (day: DayKey): string => {
  const at = new Date(dayStart(day));
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return `${names[at.getUTCDay()] ?? ''} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()] ?? ''}`;
};

/** "4h 12m" or "38s": a compact countdown for the reset and leases. */
export const formatCountdown = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m.toString().padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${(s % 60).toString().padStart(2, '0')}s`;
  return `${s}s`;
};
