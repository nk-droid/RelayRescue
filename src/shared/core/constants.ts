/**
 * Every number the catch model depends on lives here (RR-SIM-001). Changing
 * any of them is a new engine version, never a mid-day tweak (RR-SIM-008).
 */
export const ENGINE_VERSION = 'rr-engine-1';

/** Fixed simulation rate and flight limit. */
export const TICK_RATE = 120;
export const MAX_TICKS = 480;

/** One input record at most every four ticks, tick zero included. */
export const INPUT_STRIDE = 4;
export const MAX_FRAMES = MAX_TICKS / INPUT_STRIDE + 1;

/** Catcher slew (RR-GAME-004): vector speed in world units per second. */
export const CATCHER_SPEED = 0.75;
export const CATCHER_STEP = CATCHER_SPEED / TICK_RATE;

/** Tension is an integer index; it moves one step on ticks divisible by 4. */
export const TENSION_MAX = 20;
export const TENSION_STRIDE = 4;

/** Room geometry defaults (Section 4.1). */
export const PARCEL_RADIUS = 0.035;
export const NET_WIDTH = 0.3;
export const BOUNDS = { minX: 0.18, maxX: 0.82, minY: 0.24, maxY: 0.52 };
export const GRAVITY = 1.2;

/** Bounded absorber (Section 4.2). */
export const FORCE_BASE = 1.4;
export const FORCE_RANGE = 4.6;
export const SIDE_ENERGY_SHARE = 0.1;
export const MAX_COMPRESSION = 0.24;
export const FLOOR_CLEARANCE = 0.025;

/** Care score weights (RR-SCORE-001). */
export const SCORE_WEIGHTS = { shock: 0.45, depth: 0.35, center: 0.2 };

/** Catalog certification (RR-SIM-006). */
export const CERTIFY_CLEARANCE = 0.1;
export const CERTIFY_WITNESSES = 3;

/** The twelfth completed hop delivers the parcel (RR-GAME-009). */
export const HOPS_TO_DELIVER = 12;

/** Inputs travel as thousandths of a world unit. */
export const INPUT_SCALE = 1000;
