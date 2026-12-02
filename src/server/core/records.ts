import type {
  AdminSettings,
  ChainState,
  PlayerDayStatus,
  PublicationState,
  ReservationStatus,
} from '../../shared/api.ts';
import type {
  CatchResult,
  IncomingVector,
  MissSide,
} from '../../shared/core/types.ts';
import type { DayKey } from '../../shared/dates.ts';

/** Private server records (Section 11). Times are epoch milliseconds. */

export type HandoffState =
  'AVAILABLE' | 'LEASED' | 'CONSUMED' | 'EXPIRED_DAY' | 'WITHDRAWN';

export type HandoffRecord = {
  id: string;
  dayKey: DayKey;
  manifestId: string;
  chainId: string;
  /** Completed hops before this one, 0..11. */
  completedHops: number;
  source: 'SYSTEM_SEED' | 'PLAYER';
  senderUserId?: string;
  launchChoiceId: string;
  incoming: IncomingVector;
  state: HandoffState;
  version: number;
  createdAt: number;
  lease?: {
    id: string;
    userId: string;
    reservationId: string;
    expiresAt: number;
  };
  /** How many leases it has had: a released one is "waiting again". */
  leaseCount: number;
  consumedByHopId?: string;
};

export type ReservationRecord = {
  id: string;
  userId: string;
  dayKey: DayKey;
  handoffId: string;
  handoffVersion: number;
  leaseId: string;
  manifestId: string;
  chainId: string;
  hopNumber: number;
  source: 'SYSTEM_SEED' | 'PLAYER';
  createdAt: number;
  expiresAt: number;
  attemptCount: number;
  activeAttemptId?: string;
  safeCatchReceiptId?: string;
  lastReceiptId?: string;
  status: ReservationStatus;
  endedReason?: 'ATTEMPTS' | 'LEASE' | 'WITHDRAWN' | 'DAY';
  sentHopId?: string;
  /** The source was withdrawn: its snapshot may no longer be replayed. */
  sourceWithdrawn?: boolean;
};

export type AttemptState =
  'ISSUED' | 'VERIFIED_SAFE' | 'VERIFIED_FAILED' | 'ABANDONED' | 'EXPIRED';

export type AttemptRecord = {
  id: string;
  reservationId: string;
  userId: string;
  leaseId: string;
  handoffVersion: number;
  number: number;
  issuedAt: number;
  expiresAt: number;
  nonceHash: string;
  preflight: { targetX1000: number; targetY1000: number; tensionIndex: number };
  state: AttemptState;
  receiptId?: string;
};

export type ReceiptRecord = {
  id: string;
  reservationId: string;
  attemptId: string;
  attemptNumber: number;
  userId: string;
  manifestId: string;
  inputHash: string;
  engineVersion: string;
  result: CatchResult;
  careScore: number | null;
  contactTick: number | null;
  compression: number | null;
  room: number | null;
  shock: number | null;
  safeShock: number;
  sideDrift: number | null;
  missSide: MissSide | null;
  validatedAt: number;
};

export type HopRecord = {
  id: string;
  userId: string;
  chainId: string;
  dayKey: DayKey;
  number: number;
  incomingHandoffId: string;
  catchReceiptId: string;
  outgoingChoiceId?: string;
  outgoingHandoffId?: string;
  careScore: number;
  stampStyleId: string;
  /** Present only when the player chose to show their name. */
  displayName?: string;
  committedAt: number;
  status: 'ACTIVE' | 'WITHDRAWN';
};

export type ChainRecord = {
  id: string;
  dayKey: DayKey;
  manifestId: string;
  state: ChainState;
  /** Positions ever assigned; never renumbered (RR-PRIV-003). */
  historicalHopCount: number;
  hopIds: string[];
  /** Every handoff this chain has had, for withdrawal traversal. */
  handoffIds: string[];
  currentHandoffId?: string;
  createdAt: number;
  updatedAt: number;
};

export type PlayerDayRecord = {
  dayKey: DayKey;
  reservationId?: string;
  hopId?: string;
  chainId?: string;
  hopNumber?: number;
  status: PlayerDayStatus;
  lastSeenJourneyRevision: number;
  practiceBestByChallenge: Record<string, number>;
  /** One server-issued replacement after a withdrawal (RR-PRIV-003). */
  replacementAllowed?: boolean;
  /** Contribution deleted: the day's allowance stays used (RR-PRIV-002). */
  consumed?: boolean;
};

export type ProfileRecord = {
  stampStyleId: string;
  showName: boolean;
  hopsTotal: number;
  lastUsed: number;
};

export type PublicationRecord = {
  id: string;
  dayKey: DayKey;
  manifestId: string;
  marker: string;
  title: string;
  state: PublicationState;
  sendStartedAt?: number;
  observedPostId?: string;
  workerLease?: { owner: string; expiresAt: number };
  attemptCount: number;
  lastErrorCode?: string;
  nextAttemptAt?: number;
  candidates?: string[];
};

export type SettingsRecord = AdminSettings;

export const DEFAULT_SETTINGS: SettingsRecord = {
  postingEnabled: false,
  gameplayPaused: false,
  postingPaused: false,
  disabledTemplates: [],
  version: 0,
};
