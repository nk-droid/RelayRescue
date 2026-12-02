import { INPUT_SCALE, INPUT_STRIDE, TICK_RATE } from './constants.ts';
import { CatchSim } from './engine.ts';
import { clamp } from './quantize.ts';
import type {
  CatchOutcome,
  CatchSetup,
  Geometry,
  InputFrame,
} from './types.ts';

/**
 * Runs the authoritative engine at a fixed 120 ticks per second, whatever
 * the frame rate (RR-NFR-003), and records the input log the server will
 * replay (RR-SIM-002): at most one record every four ticks.
 */

export type Controls = { x: number; y: number; tension: number };

const MAX_STEP_MS = 100;

export const toFrame = (
  tick: number,
  c: Controls,
  g: Geometry
): InputFrame => ({
  tick,
  targetX1000: Math.round(clamp(c.x, g.minX, g.maxX) * INPUT_SCALE),
  targetY1000: Math.round(clamp(c.y, g.minY, g.maxY) * INPUT_SCALE),
  tensionIndex: Math.round(clamp(c.tension, 0, 20)),
});

const same = (a: InputFrame, b: InputFrame): boolean =>
  a.targetX1000 === b.targetX1000 &&
  a.targetY1000 === b.targetY1000 &&
  a.tensionIndex === b.tensionIndex;

export class FlightRun {
  readonly sim: CatchSim;
  readonly frames: InputFrame[];
  private readonly geometry: Geometry;
  private acc = 0;
  private last: InputFrame;

  constructor(setup: CatchSetup, preflight: Controls) {
    this.geometry = setup.geometry;
    const first = toFrame(0, preflight, setup.geometry);
    this.frames = [first];
    this.last = first;
    this.sim = new CatchSim(setup, first);
  }

  get done(): boolean {
    return this.sim.done;
  }

  get outcome(): CatchOutcome | null {
    return this.sim.outcome;
  }

  /** Fraction of the way to the next tick, for smooth drawing. */
  get alpha(): number {
    return this.acc / (1000 / TICK_RATE);
  }

  /** Advances by real elapsed time, sampling input on eligible ticks. */
  advance(ms: number, input: () => Controls): void {
    this.acc += Math.min(ms, MAX_STEP_MS);
    const tickMs = 1000 / TICK_RATE;
    while (this.acc >= tickMs && !this.sim.done) {
      const k = this.sim.tick + 1;
      if (k % INPUT_STRIDE === 0) {
        const frame = toFrame(k, input(), this.geometry);
        if (!same(frame, this.last)) {
          this.frames.push(frame);
          this.last = frame;
          this.sim.apply(frame);
        }
      }
      this.sim.step();
      this.acc -= tickMs;
    }
    if (this.sim.done) this.acc = 0;
  }

  /** Interpolated parcel and catcher positions for this frame. */
  view(): {
    parcel: { x: number; y: number };
    catcher: { x: number; y: number };
  } {
    const a = this.sim.done ? 1 : this.alpha;
    const { parcel, prevParcel, catcher, prevCatcher } = this.sim;
    return {
      parcel: {
        x: prevParcel.x + (parcel.x - prevParcel.x) * a,
        y: prevParcel.y + (parcel.y - prevParcel.y) * a,
      },
      catcher: {
        x: prevCatcher.x + (catcher.x - prevCatcher.x) * a,
        y: prevCatcher.y + (catcher.y - prevCatcher.y) * a,
      },
    };
  }
}
