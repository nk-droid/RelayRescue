import type {
  CatchResult,
  IncomingVector,
  InputFrame,
  MissSide,
} from './core/types.ts';
import type { DayKey } from './dates.ts';
import type { DailyManifest } from './manifest.ts';

/** Stable error codes (Section 13.2). The client maps codes, never text. */
export type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'DAY_PREPARING'
  | 'DAY_CLOSED'
  | 'RESERVATIONS_CLOSED'
  | 'ALREADY_RESERVED'
  | 'LEASE_EXPIRED'
  | 'ATTEMPTS_EXHAUSTED'
  | 'INVALID_INPUT'
  | 'VERSION_RETIRED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'BUSY_RETRY'
  | 'FORBIDDEN'
  | 'CONTENT_UNAVAILABLE'
  | 'POST_REMOVED'
  | 'GAMEPLAY_PAUSED';

export type ApiErrorBody = {
  code: ErrorCode;
  message: string;
  retryable: boolean;
  serverNow: string;
  operationId?: string;
};

export type PostData = {
  game: 'relay-rescue';
  dayKey: DayKey;
  manifestId: string;
  schemaVersion: 1;
  publicationMarker: string;
};

export type DayPhase = 'PREPARING' | 'OPEN' | 'CLOSING' | 'CLOSED';

export type Milestones = { reached: number[]; next: number | null };

export type CommunitySummary = {
  dayKey: DayKey;
  revision: number;
  uniqueCompletedHops: number;
  activeChains: number;
  deliveredChains: number;
  longestChain: number;
  final: boolean;
  updatedAt: string;
  milestones: Milestones;
};

/** Section 5.2: what the sender may truthfully be told. */
export type ReceiverStatus =
  | 'PENDING'
  | 'AT_STATION'
  | 'CONTINUED'
  | 'WAITING_AGAIN'
  | 'DELIVERED'
  | 'DAY_CLOSED'
  | 'UNAVAILABLE';

export type StampView = {
  number: number;
  styleId: string;
  committedAt: string;
  state: 'ACTIVE' | 'WITHDRAWN';
  mine: boolean;
  /** Generic by default; a username only when its owner opted in. */
  name: string | null;
};

export type ChainState = 'ACTIVE' | 'DELIVERED' | 'DAY_CLOSED' | 'WITHDRAWN';

export type JourneyView = {
  chainId: string;
  dayKey: DayKey;
  state: ChainState;
  historicalHopCount: number;
  eligibleHopCount: number;
  stamps: StampView[];
  myHopNumber: number | null;
  receiver: { status: ReceiverStatus; message: string } | null;
  seeded: boolean;
  updatedAt: string;
};

export type FailureCause = 'MISS' | 'SIDE_ESCAPE' | 'BOTTOM_OUT' | 'SHOCK';

export type ReceiptView = {
  id: string;
  attemptId: string;
  attemptNumber: number;
  result: CatchResult;
  careScore: number | null;
  contactTick: number | null;
  compression: number | null;
  room: number | null;
  shock: number | null;
  safeShock: number;
  sideDrift: number | null;
  missSide: MissSide | null;
  inputHash: string;
  validatedAt: string;
};

export type ReservationStatus =
  'ACTIVE' | 'CAUGHT' | 'SENT' | 'FAILED' | 'EXPIRED';

export type ReservationView = {
  id: string;
  dayKey: DayKey;
  status: ReservationStatus;
  createdAt: string;
  expiresAt: string;
  attemptCount: number;
  attemptsLeft: number;
  /** Null once the source was withdrawn: no cached replay (RR-PRIV-003). */
  incoming: IncomingVector | null;
  source: 'SYSTEM_SEED' | 'PLAYER';
  hopNumber: number;
  chainId: string;
  /** Stamps already on this parcel when it arrived. */
  incomingStamps: StampView[];
  activeAttempt: { id: string; number: number; expiresAt: string } | null;
  receipt: ReceiptView | null;
  lastFailure: ReceiptView | null;
  endedReason: 'ATTEMPTS' | 'LEASE' | 'WITHDRAWN' | 'DAY' | null;
};

export type HopView = {
  id: string;
  chainId: string;
  number: number;
  careScore: number;
  styleId: string;
  committedAt: string;
  outgoingChoiceId: string | null;
  delivered: boolean;
  status: 'ACTIVE' | 'WITHDRAWN';
};

export type PlayerDayStatus =
  'NOT_STARTED' | 'RESERVED' | 'COMPLETED' | 'ENDED';

export type PersonalDay = {
  status: PlayerDayStatus;
  reservation: ReservationView | null;
  hop: HopView | null;
  journey: JourneyView | null;
  /** A one-off replacement after a withdrawal retired a live lease. */
  replacementAllowed: boolean;
  /** Journey revision the player saw last, for "what changed". */
  lastSeenRevision: number;
};

export type PassportMark = 'SENT' | 'TRIED' | 'NONE';
export type PassportDay = { dayKey: DayKey; mark: PassportMark };

export type Profile = {
  stampStyleId: string;
  earnedStyles: string[];
  showName: boolean;
  hopsTotal: number;
};

export type YesterdayCard = {
  dayKey: DayKey;
  title: string;
  hopNumber: number | null;
  finalHops: number;
  delivered: boolean;
  withdrawn: boolean;
  tried: boolean;
};

export type PostState = 'LIVE' | 'ARCHIVED' | 'REMOVED' | 'UNBOUND';

export type BootstrapResponse = {
  serverNow: string;
  today: DayKey;
  post: {
    postId: string | null;
    dayKey: DayKey;
    state: PostState;
    mode: 'official' | 'archive';
    canonicalPostId: string | null;
    canonicalUrl: string | null;
  };
  day: {
    dayKey: DayKey;
    phase: DayPhase;
    manifest: DailyManifest | null;
    opensAt: string;
    closesAt: string;
    reservationsCloseAt: string;
  };
  community: CommunitySummary;
  user: { signedIn: boolean; username: string | null; isModerator: boolean };
  personal: PersonalDay | null;
  passport: PassportDay[];
  profile: Profile | null;
  yesterday: YesterdayCard | null;
  paused: { gameplay: boolean };
};

export type ReserveRequest = { idempotencyKey: string };
export type ReserveResponse = {
  reservation: ReservationView;
  serverNow: string;
};

export type Preflight = {
  targetX1000: number;
  targetY1000: number;
  tensionIndex: number;
};

export type StartRequest = {
  reservationId: string;
  idempotencyKey: string;
  preflight: Preflight;
};
export type StartResponse = {
  attemptId: string;
  nonce: string;
  number: number;
  engineVersion: string;
  issuedAt: string;
  expiresAt: string;
  reservation: ReservationView;
  serverNow: string;
};

export type FinishRequest = {
  attemptId: string;
  nonce: string;
  frames: InputFrame[];
  idempotencyKey: string;
};
export type FinishResponse = {
  receipt: ReceiptView;
  reservation: ReservationView;
  serverNow: string;
};

export type AbandonRequest = { attemptId: string; idempotencyKey: string };
export type AbandonResponse = {
  reservation: ReservationView;
  serverNow: string;
};

export type SendRequest = {
  receiptId: string;
  choiceId?: string;
  deliver?: boolean;
  idempotencyKey: string;
};
export type SendResponse = {
  status: 'COMMITTED';
  hopId: string;
  chainId: string;
  hopNumber: number;
  careScore: number;
  delivered: boolean;
  outgoingState: 'AVAILABLE' | 'NONE';
  receiverMessage: string;
  communityRevision: number;
  committedAt: string;
  journey: JourneyView;
  serverNow: string;
};

export type HistoryDay = {
  dayKey: DayKey;
  title: string;
  status: PlayerDayStatus;
  hopNumber: number | null;
  careScore: number | null;
  chainLength: number | null;
  delivered: boolean;
  withdrawn: boolean;
};
export type HistoryResponse = { days: HistoryDay[]; serverNow: string };

export const REPORT_REASONS = [
  'offensive-name',
  'exploit',
  'broken-parcel',
  'spam',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export type DeleteScope = 'contribution' | 'all';

export type ProfileRequest = { showName?: boolean; stampStyleId?: string };

export type PublicationState =
  | 'PREPARED'
  | 'SENDING'
  | 'PUBLISHED'
  | 'RETRYABLE'
  | 'NEEDS_REVIEW'
  | 'ARCHIVED'
  | 'REMOVED';

export type PublicationView = {
  id: string;
  dayKey: DayKey;
  marker: string;
  state: PublicationState;
  observedPostId: string | null;
  attemptCount: number;
  lastErrorCode: string | null;
  sendStartedAt: string | null;
  candidates: string[];
};

export type AdminSettings = {
  postingEnabled: boolean;
  gameplayPaused: boolean;
  postingPaused: boolean;
  disabledTemplates: string[];
  version: number;
};

export type AdminStatus = {
  settings: AdminSettings;
  today: DayKey;
  manifest: Pick<
    DailyManifest,
    'manifestId' | 'title' | 'templateId' | 'certificationId' | 'status'
  > | null;
  publication: PublicationView | null;
  incidents: PublicationView[];
  reports: { at: string; contentId: string; reason: string }[];
  ops: { at: string; event: string; detail: string }[];
  community: CommunitySummary;
  metrics: Record<string, number>;
  serverNow: string;
};

export const MILESTONES = [5, 20, 50] as const;

export const milestonesFor = (hops: number): Milestones => ({
  reached: MILESTONES.filter((m) => hops >= m),
  next: MILESTONES.find((m) => hops < m) ?? null,
});

/** Seven cosmetic stamp designs (RR-ENG-004); earned, never physics. */
export const STAMP_STYLES = [
  'swallow',
  'heart',
  'star',
  'leaf',
  'anchor',
  'moon',
  'crown',
] as const;
export type StampStyle = (typeof STAMP_STYLES)[number];

/** Hops needed to unlock each design, in order. */
export const STAMP_UNLOCKS = [0, 0, 0, 1, 3, 5, 10];

export const receiverMessage = (
  status: ReceiverStatus,
  hops: number
): string => {
  switch (status) {
    case 'PENDING':
      return 'Next receiver pending';
    case 'AT_STATION':
      return 'At the next station';
    case 'CONTINUED':
      return `Another player continued it: ${hops} safe hands so far`;
    case 'WAITING_AGAIN':
      return 'Waiting again for the next receiver';
    case 'DELIVERED':
      return `Delivered after ${hops} safe hands`;
    case 'DAY_CLOSED':
      return "Today's route closed";
    case 'UNAVAILABLE':
      return 'Journey unavailable';
  }
};
