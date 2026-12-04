import type { ErrorCode } from '../../shared/api.ts';
import type { IconName } from './icons.ts';

/**
 * Stable codes to player copy (Section 13.2); English is never parsed.
 * A short title, one short line and a glyph for each.
 */
export const errorCopy = (
  code: ErrorCode | 'NETWORK'
): { title: string; detail: string; icon: IconName } => {
  switch (code) {
    case 'AUTH_REQUIRED':
      return {
        title: 'Sign in to join the relay',
        detail: 'Practice works without an account.',
        icon: 'person',
      };
    case 'DAY_PREPARING':
      return {
        title: "Today's route is being prepared",
        detail: 'A training parcel is ready meanwhile.',
        icon: 'clock',
      };
    case 'DAY_CLOSED':
      return {
        title: "This day's route has closed",
        detail: 'Your catch is practice now. New parcel at the reset.',
        icon: 'calendar',
      };
    case 'RESERVATIONS_CLOSED':
      return {
        title: 'Reservations have closed',
        detail: 'They stop 90 seconds before the daily reset.',
        icon: 'clock',
      };
    case 'ALREADY_RESERVED':
      return {
        title: 'You already have today’s parcel',
        detail: 'One reservation a day. Reopen to see it.',
        icon: 'parcel',
      };
    case 'LEASE_EXPIRED':
      return {
        title: 'Your reservation ended',
        detail: 'This catch is practice now. The parcel may be someone else’s.',
        icon: 'clock',
      };
    case 'ATTEMPTS_EXHAUSTED':
      return {
        title: 'No official tries left',
        detail: 'Practice is still open on this parcel.',
        icon: 'practice',
      };
    case 'INVALID_INPUT':
      return {
        title: 'That did not add up',
        detail: 'Nothing was scored or changed.',
        icon: 'help',
      };
    case 'VERSION_RETIRED':
      return {
        title: 'This parcel set was withdrawn',
        detail: 'A training parcel is ready instead.',
        icon: 'lock',
      };
    case 'IDEMPOTENCY_CONFLICT':
      return {
        title: 'Already handled',
        detail: 'That was already sent with other choices. Nothing repeated.',
        icon: 'check',
      };
    case 'BUSY_RETRY':
      return {
        title: 'The workshop is busy',
        detail: 'Try again in a moment. Nothing changed.',
        icon: 'hourglass',
      };
    case 'FORBIDDEN':
      return {
        title: 'Not allowed',
        detail: 'That action belongs to someone else.',
        icon: 'lock',
      };
    case 'CONTENT_UNAVAILABLE':
      return {
        title: 'This journey is unavailable',
        detail: 'It was withdrawn or deleted.',
        icon: 'lock',
      };
    case 'POST_REMOVED':
      return {
        title: 'This post was removed',
        detail: 'It no longer runs the relay. Practice still works.',
        icon: 'lock',
      };
    case 'GAMEPLAY_PAUSED':
      return {
        title: 'The relay is paused',
        detail: 'Moderators paused it. Practice stays open.',
        icon: 'shield',
      };
    case 'NETWORK':
      return {
        title: 'The workshop could not be reached',
        detail: 'Check your connection and try again.',
        icon: 'refresh',
      };
  }
};
