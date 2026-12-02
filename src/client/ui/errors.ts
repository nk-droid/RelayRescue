import type { ErrorCode } from '../../shared/api.ts';

/** Stable codes to player copy (Section 13.2); English is never parsed. */
export const errorCopy = (
  code: ErrorCode | 'NETWORK'
): { title: string; detail: string } => {
  switch (code) {
    case 'AUTH_REQUIRED':
      return {
        title: 'Sign in to join the relay',
        detail:
          'Practice works without an account, but only signed-in players can catch and send official parcels.',
      };
    case 'DAY_PREPARING':
      return {
        title: "Today's route is being prepared",
        detail: 'Try a training parcel while the workshop opens.',
      };
    case 'DAY_CLOSED':
      return {
        title: "This day's route has closed",
        detail:
          'Your catch is practice now. A new parcel opens at the daily reset.',
      };
    case 'RESERVATIONS_CLOSED':
      return {
        title: 'Reservations have closed',
        detail:
          'New official reservations stop 90 seconds before the daily reset.',
      };
    case 'ALREADY_RESERVED':
      return {
        title: 'You already have today’s parcel',
        detail:
          'One reservation per day. Reopening the workshop shows its status.',
      };
    case 'LEASE_EXPIRED':
      return {
        title: 'Your reservation ended',
        detail:
          'This catch is practice now. The parcel may already belong to someone else.',
      };
    case 'ATTEMPTS_EXHAUSTED':
      return {
        title: 'No official tries left',
        detail: 'Practice is still open on this parcel.',
      };
    case 'INVALID_INPUT':
      return {
        title: 'That did not add up',
        detail: 'The request was not valid, so nothing was scored or changed.',
      };
    case 'VERSION_RETIRED':
      return {
        title: 'This parcel set was withdrawn',
        detail: 'Moderators retired it. A training parcel is ready instead.',
      };
    case 'IDEMPOTENCY_CONFLICT':
      return {
        title: 'Already handled',
        detail:
          'That request was already made with different choices. Nothing was repeated.',
      };
    case 'BUSY_RETRY':
      return {
        title: 'The workshop is busy',
        detail: 'Wait a moment and try again. Nothing changed.',
      };
    case 'FORBIDDEN':
      return {
        title: 'Not allowed',
        detail: 'That action belongs to someone else.',
      };
    case 'CONTENT_UNAVAILABLE':
      return {
        title: 'This journey is unavailable',
        detail: 'It was withdrawn or deleted, so it can no longer be replayed.',
      };
    case 'POST_REMOVED':
      return {
        title: 'This post was removed',
        detail: 'It no longer runs the relay. Practice still works.',
      };
    case 'GAMEPLAY_PAUSED':
      return {
        title: 'The relay is paused',
        detail:
          'Moderators paused official play for a moment. Practice stays open.',
      };
    case 'NETWORK':
      return {
        title: 'The workshop could not be reached',
        detail: 'Check your connection and try again.',
      };
  }
};
