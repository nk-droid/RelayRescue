import { judge } from './absorber.ts';
import {
  CATCHER_STEP,
  INPUT_SCALE,
  MAX_TICKS,
  TENSION_STRIDE,
  TICK_RATE,
} from './constants.ts';
import { q } from './quantize.ts';
import type {
  CatchOutcome,
  CatchSetup,
  Contact,
  InputFrame,
  MissSide,
} from './types.ts';

/**
 * The authoritative fixed-step catch simulation (Section 4.1). The client
 * steps it in real time to draw the flight; the server replays the same
 * input log through it to verify a catch. Nothing here reads a clock.
 */

export type Vec = { x: number; y: number };

export type ParcelState = { x: number; y: number; vx: number; vy: number };

/** Ballistic incoming position and velocity at time t (seconds). */
export const parcelAt = (setup: CatchSetup, t: number): ParcelState => {
  const { x0, y0, vx0, vy0 } = setup.incoming;
  return {
    x: q(x0 + vx0 * t + 0.5 * setup.windAx * t * t),
    y: q(y0 + vy0 * t - 0.5 * setup.gravity * t * t),
    vx: q(vx0 + setup.windAx * t),
    vy: q(vy0 - setup.gravity * t),
  };
};

const fromInput = (n: number): number => q(n / INPUT_SCALE);

export class CatchSim {
  readonly setup: CatchSetup;
  /** The last completed tick. */
  tick = 0;
  catcher: Vec;
  prevCatcher: Vec;
  tension: number;
  parcel: ParcelState;
  prevParcel: ParcelState;
  outcome: CatchOutcome | null = null;

  private target: Vec;
  private wantTension: number;
  private passSide: MissSide | null = null;

  constructor(setup: CatchSetup, preflight: InputFrame) {
    this.setup = setup;
    const start = {
      x: fromInput(preflight.targetX1000),
      y: fromInput(preflight.targetY1000),
    };
    this.catcher = { ...start };
    this.prevCatcher = { ...start };
    this.target = { ...start };
    this.tension = preflight.tensionIndex;
    this.wantTension = preflight.tensionIndex;
    this.parcel = parcelAt(setup, 0);
    this.prevParcel = this.parcel;
  }

  get done(): boolean {
    return this.outcome !== null;
  }

  /** Queues a target for the next tick (the frame's own tick). */
  apply(frame: InputFrame): void {
    this.target = {
      x: fromInput(frame.targetX1000),
      y: fromInput(frame.targetY1000),
    };
    this.wantTension = frame.tensionIndex;
  }

  /** Advances one tick: move the catcher, move the parcel, test contact. */
  step(): CatchOutcome | null {
    if (this.outcome) return this.outcome;
    const k = this.tick + 1;
    const { setup } = this;
    const { radius, netWidth } = setup.geometry;

    // RR-GAME-004: equal vector speed in every direction.
    this.prevCatcher = this.catcher;
    const dx = this.target.x - this.catcher.x;
    const dy = this.target.y - this.catcher.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist <= CATCHER_STEP) {
      this.catcher = { x: this.target.x, y: this.target.y };
    } else {
      const s = CATCHER_STEP / dist;
      this.catcher = {
        x: q(this.catcher.x + dx * s),
        y: q(this.catcher.y + dy * s),
      };
    }
    if (k % TENSION_STRIDE === 0 && this.tension !== this.wantTension) {
      this.tension += this.tension < this.wantTension ? 1 : -1;
    }

    this.prevParcel = this.parcel;
    this.parcel = parcelAt(setup, q(k / TICK_RATE));
    this.tick = k;

    // RR-SIM-003: the parcel's bottom crosses the net's centre plane from
    // above. The crossing is interpolated inside the tick.
    const d0 = q(this.prevParcel.y - radius - this.prevCatcher.y);
    const d1 = q(this.parcel.y - radius - this.catcher.y);
    if (d0 > 0 && d1 <= 0) {
      const f = q(d0 / (d0 - d1));
      const time = q((k - 1 + f) / TICK_RATE);
      const cx = q(
        this.prevCatcher.x + f * (this.catcher.x - this.prevCatcher.x)
      );
      const cy = q(
        this.prevCatcher.y + f * (this.catcher.y - this.prevCatcher.y)
      );
      const at = parcelAt(setup, time);
      const gap = q(at.x - cx);
      if (Math.abs(gap) <= q(netWidth / 2)) {
        const contact: Contact = {
          tick: k,
          fraction: f,
          time,
          contactX: at.x,
          parcelVx: at.vx,
          parcelVy: at.vy,
          catcherX: cx,
          catcherY: cy,
          // Pre-lock velocity: this tick's quantized displacement.
          catcherVx: q((this.catcher.x - this.prevCatcher.x) * TICK_RATE),
          catcherVy: q((this.catcher.y - this.prevCatcher.y) * TICK_RATE),
          tensionIndex: this.tension,
        };
        const verdict = judge(contact, setup.material, setup.geometry);
        this.outcome = {
          result: verdict.result,
          careScore: verdict.careScore,
          endTick: k,
          contact,
          diagnostics: verdict.diagnostics,
          missSide: verdict.missSide,
          endX: at.x,
          endY: at.y,
        };
        return this.outcome;
      }
      this.passSide = gap < 0 ? 'left' : 'right';
    }

    const { x, y } = this.parcel;
    const out = y - radius <= 0 || x + radius < 0 || x - radius > 1;
    if (out || k >= MAX_TICKS) {
      this.outcome = {
        result: 'MISS',
        careScore: null,
        endTick: k,
        contact: null,
        diagnostics: null,
        missSide: this.passSide ?? (x < this.catcher.x ? 'left' : 'right'),
        endX: x,
        endY: y,
      };
    }
    return this.outcome;
  }
}

/**
 * Replays a validated input log from tick zero to the end of the flight.
 * Frames must already be parsed (see serialization.ts).
 */
export const simulate = (
  setup: CatchSetup,
  frames: readonly InputFrame[]
): CatchOutcome => {
  const [first, ...rest] = frames;
  if (!first || first.tick !== 0) {
    throw new RangeError('An input log starts with its tick-zero frame.');
  }
  const sim = new CatchSim(setup, first);
  let next = 0;
  while (!sim.done) {
    const frame = rest[next];
    if (frame && frame.tick === sim.tick + 1) {
      sim.apply(frame);
      next += 1;
    }
    sim.step();
  }
  return sim.outcome as CatchOutcome;
};

/** A stationary catcher: one frame at tick zero. */
export const simulateStill = (
  setup: CatchSetup,
  x1000: number,
  y1000: number,
  tensionIndex: number
): CatchOutcome =>
  simulate(setup, [
    { tick: 0, targetX1000: x1000, targetY1000: y1000, tensionIndex },
  ]);

/** Points along the incoming flight, for previews and the faint trail. */
export const flightPath = (
  setup: CatchSetup,
  seconds: number,
  stepTicks = 4
): ParcelState[] => {
  const out: ParcelState[] = [];
  const last = Math.min(MAX_TICKS, Math.round(seconds * TICK_RATE));
  for (let k = 0; k <= last; k += stepTicks) {
    const p = parcelAt(setup, q(k / TICK_RATE));
    out.push(p);
    if (p.y - setup.geometry.radius <= 0 || p.x < -0.1 || p.x > 1.1) break;
  }
  return out;
};
