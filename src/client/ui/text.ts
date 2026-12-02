import type { ReceiverStatus } from '../../shared/api.ts';
import type {
  CatchResult,
  MaterialId,
  MissSide,
} from '../../shared/core/types.ts';
import { formatCountdown } from '../../shared/dates.ts';
import type { IconName } from './icons.ts';

/** Player-facing copy, keyed by stable codes (Section 13.2). */

export type Verdict = {
  title: string;
  detail: string;
  hint: string | null;
  icon: IconName;
};

/** RR-GAME-006: exactly one primary cause and one relevant hint. */
export const verdictFor = (
  result: CatchResult,
  missSide: MissSide | null,
  rim: boolean
): Verdict => {
  switch (result) {
    case 'SAFE':
      return {
        title: 'Safe catch',
        detail: 'The net absorbed it gently.',
        hint: null,
        icon: 'safe',
      };
    case 'MISS':
      return {
        title: rim
          ? 'It clipped the rim'
          : `Missed to the ${missSide ?? 'side'}`,
        detail: rim
          ? 'It landed on the edge of the net and bounced off.'
          : `The parcel passed the net on the ${missSide ?? 'side'}.`,
        hint: missSide === 'right' ? 'Move right' : 'Move left',
        icon: 'miss',
      };
    case 'SIDE_ESCAPE':
      return {
        title: 'It slid off the side',
        detail: 'It hit the net moving sideways and escaped before it stopped.',
        hint: 'Catch closer to the center',
        icon: 'escape',
      };
    case 'BOTTOM_OUT':
      return {
        title: 'Bottomed out',
        detail: 'The net ran out of room and the parcel touched the floor.',
        hint: 'Give the net more room',
        icon: 'bottom',
      };
    case 'SHOCK':
      return {
        title: 'Too firm a stop',
        detail: 'The net stopped it harder than this parcel can take.',
        hint: 'Try softer',
        icon: 'shock',
      };
  }
};

export const MATERIAL_LABEL: Record<MaterialId, string> = {
  padded: 'Padded parcel',
  porcelain: 'Porcelain parcel',
  heavy: 'Heavy crate',
};

export const tensionWord = (t: number): string =>
  t <= 4
    ? 'Very soft'
    : t <= 8
      ? 'Soft'
      : t <= 12
        ? 'Medium'
        : t <= 16
          ? 'Firm'
          : 'Very firm';

export type ReceiverCopy = {
  title: string;
  detail: string;
  icon: IconName;
  tone: 'ok' | 'wait' | 'bad';
};

/** Section 5.2 and RR-ENG-002: only what the server has evidence for. */
export const receiverCopy = (
  status: ReceiverStatus,
  hops: number,
  mine: number | null
): ReceiverCopy => {
  const you = mine ? `You were safe hand #${mine}. ` : '';
  switch (status) {
    case 'PENDING':
      return {
        title: 'Next receiver pending',
        detail: `${you}Still waiting for another receiver. Nobody has reserved it yet.`,
        icon: 'clock',
        tone: 'wait',
      };
    case 'AT_STATION':
      return {
        title: 'At the next station',
        detail: `${you}Another player has it reserved right now.`,
        icon: 'people',
        tone: 'wait',
      };
    case 'CONTINUED':
      return {
        title: `Your parcel reached safe hand #${hops}`,
        detail: `${you}Another player caught it and sent it on.`,
        icon: 'route',
        tone: 'ok',
      };
    case 'WAITING_AGAIN':
      return {
        title: 'Waiting again',
        detail: `${you}A receiver let their reservation lapse, so it is back in the queue.`,
        icon: 'refresh',
        tone: 'wait',
      };
    case 'DELIVERED':
      return {
        title: `Delivered after ${hops} safe hands`,
        detail: `${you}The parcel reached its destination.`,
        icon: 'star',
        tone: 'ok',
      };
    case 'DAY_CLOSED':
      return {
        title: "The day's route closed",
        detail: `${you}The day ended before another catch. Final length: ${hops}.`,
        icon: 'calendar',
        tone: 'wait',
      };
    case 'UNAVAILABLE':
      return {
        title: 'This journey is unavailable',
        detail: mine
          ? `Historical hand #${mine}; the journey was withdrawn.`
          : 'This journey was withdrawn.',
        icon: 'lock',
        tone: 'bad',
      };
  }
};

export const clockTime = (iso: string): string => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime())
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : '';
};

export const leaseText = (ms: number): string => formatCountdown(ms);
