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
  /** One short visible line. */
  detail: string;
  /** The whole story as a sentence, for screen readers. */
  spoken: string;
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
  const copy = (
    title: string,
    detail: string,
    icon: IconName,
    tone: ReceiverCopy['tone']
  ): ReceiverCopy => ({
    title,
    detail,
    spoken: `${you}${title}. ${detail}.`,
    icon,
    tone,
  });
  switch (status) {
    case 'PENDING':
      return copy(
        'Next receiver pending',
        'Still waiting for another receiver',
        'hourglass',
        'wait'
      );
    case 'AT_STATION':
      return copy(
        'At the next station',
        'Another player has it reserved',
        'people',
        'wait'
      );
    case 'CONTINUED':
      return copy(
        `Your parcel reached safe hand #${hops}`,
        'Another player caught it and sent it on',
        'route',
        'ok'
      );
    case 'WAITING_AGAIN':
      return copy(
        'Waiting again',
        'A reservation lapsed, so it is back in the queue',
        'refresh',
        'wait'
      );
    case 'DELIVERED':
      return copy(
        `Delivered after ${hops} safe hands`,
        'It reached its destination',
        'star',
        'ok'
      );
    case 'DAY_CLOSED':
      return copy(
        "The day's route closed",
        `Final length: ${hops}`,
        'calendar',
        'wait'
      );
    case 'UNAVAILABLE':
      return copy(
        'This journey is unavailable',
        mine
          ? `Historical hand #${mine}; journey withdrawn`
          : 'It was withdrawn',
        'lock',
        'bad'
      );
  }
};

export const clockTime = (iso: string): string => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime())
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : '';
};

export const leaseText = (ms: number): string => formatCountdown(ms);
