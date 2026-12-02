/**
 * Small per-viewer memories: a pending send that must be reconciled
 * before any new Send (RR-VERIFY-005), the tutorial flag, dismissed recaps
 * and practice bests. Storage may be missing; everything still works.
 */

const read = <T>(key: string): T | null => {
  try {
    const raw = window.localStorage.getItem(`relay-rescue:${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const write = (key: string, value: unknown): void => {
  try {
    if (value === null) window.localStorage.removeItem(`relay-rescue:${key}`);
    else
      window.localStorage.setItem(`relay-rescue:${key}`, JSON.stringify(value));
  } catch {
    // Not persisted; the server stays authoritative.
  }
};

export type PendingSend = {
  receiptId: string;
  choiceId: string | null;
  deliver: boolean;
  key: string;
  at: number;
};

export const local = {
  pendingSend: (): PendingSend | null => read<PendingSend>('pending-send'),
  setPendingSend: (p: PendingSend | null): void => write('pending-send', p),
  tutorialDone: (): boolean => read<boolean>('tutorial') === true,
  setTutorialDone: (): void => write('tutorial', true),
  dismissedRecap: (): string | null => read<string>('recap'),
  dismissRecap: (day: string): void => write('recap', day),
  lastJourney: (): { chainId: string; status: string; hops: number } | null =>
    read('journey'),
  setLastJourney: (v: {
    chainId: string;
    status: string;
    hops: number;
  }): void => write('journey', v),
  practiceBest: (challenge: string): number | null =>
    read<Record<string, number>>('practice')?.[challenge] ?? null,
  setPracticeBest: (challenge: string, score: number): void => {
    const all = read<Record<string, number>>('practice') ?? {};
    all[challenge] = Math.max(score, all[challenge] ?? 0);
    const keys = Object.keys(all);
    // Bounded to ten challenges, as the player-day record is.
    for (const k of keys.slice(0, Math.max(0, keys.length - 10))) delete all[k];
    write('practice', all);
  },
};
