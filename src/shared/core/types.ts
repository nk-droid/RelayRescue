/** Data shared by the engine, the server and the renderer (Section 11). */

export type IncomingVector = {
  x0: number;
  y0: number;
  vx0: number;
  vy0: number;
};

export type Geometry = {
  radius: number;
  netWidth: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};

export type MaterialId = 'padded' | 'porcelain' | 'heavy';

export type Material = { id: MaterialId; mass: number; safeShock: number };

/** Everything that decides a flight, apart from the player's inputs. */
export type CatchSetup = {
  incoming: IncomingVector;
  geometry: Geometry;
  material: Material;
  gravity: number;
  windAx: number;
};

export type InputFrame = {
  tick: number;
  targetX1000: number;
  targetY1000: number;
  tensionIndex: number;
};

export type CatchResult =
  'SAFE' | 'MISS' | 'SIDE_ESCAPE' | 'BOTTOM_OUT' | 'SHOCK';

/** The state frozen at first contact; the score uses only this. */
export type Contact = {
  tick: number;
  fraction: number;
  time: number;
  contactX: number;
  parcelVx: number;
  parcelVy: number;
  catcherX: number;
  catcherY: number;
  catcherVx: number;
  catcherVy: number;
  tensionIndex: number;
};

export type Diagnostics = {
  force: number;
  vDown: number;
  vSide: number;
  energy: number;
  compression: number;
  room: number;
  shock: number;
  safeShock: number;
  stopTime: number;
  drift: number;
  halfOpening: number;
  xEnd: number;
};

export type MissSide = 'left' | 'right';

export type CatchOutcome = {
  result: CatchResult;
  /** Only a safe catch has a care score (RR-SCORE-001). */
  careScore: number | null;
  /** The tick the flight ended on, contact or not. */
  endTick: number;
  contact: Contact | null;
  diagnostics: Diagnostics | null;
  /** Which side of the net a miss went past, for "Move left/right". */
  missSide: MissSide | null;
  /** Where the parcel finished, for the renderer's miss animation. */
  endX: number;
  endY: number;
};

export type WindowLabel = 'broad' | 'balanced' | 'precise';

export type LaunchChoice = {
  id: string;
  angleIndex: 0 | 1 | 2;
  powerIndex: 0 | 1 | 2;
  incoming: IncomingVector;
  windowLabel: WindowLabel;
};

/** A stationary catcher configuration proven safe (RR-SIM-006). */
export type Witness = { x1000: number; y1000: number; tensionIndex: number };
