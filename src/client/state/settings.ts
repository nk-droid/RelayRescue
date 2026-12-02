/** Per-device preferences (RR-UI-003/004, RR-NFR-006). */

export type Settings = {
  sound: boolean;
  motion: 'system' | 'reduced' | 'full';
  contrast: boolean;
};

const KEY = 'relay-rescue:settings';
const DEFAULTS: Settings = { sound: true, motion: 'system', contrast: false };

const load = (): Settings => {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw
      ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) }
      : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
};

let current = load();
const listeners = new Set<(s: Settings) => void>();

export const settings = (): Settings => current;

export const updateSettings = (patch: Partial<Settings>): void => {
  current = { ...current, ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Preferences simply last for this visit.
  }
  listeners.forEach((fn) => fn(current));
};

export const onSettings = (fn: (s: Settings) => void): void => {
  listeners.add(fn);
};

export const reducedMotion = (): boolean => {
  if (current.motion === 'reduced') return true;
  if (current.motion === 'full') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};
